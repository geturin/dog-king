"""SQLite storage for the current event. Archives never instantiate this class."""

import sqlite3
import uuid
from collections import defaultdict
from contextlib import closing, contextmanager
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from accounts import InvalidRequest
from images import PLACEHOLDER, ImageStore
from results import dates, points

SCHEMA = """
CREATE TABLE IF NOT EXISTS items (
    id TEXT PRIMARY KEY, img TEXT, name TEXT, dtype INTEGER
);
CREATE TABLE IF NOT EXISTS details (
    id TEXT REFERENCES items(id), key TEXT, value INTEGER
);
CREATE TABLE IF NOT EXISTS scores (
    item_id TEXT PRIMARY KEY REFERENCES items(id), item_score INTEGER
);
CREATE TABLE IF NOT EXISTS users (
    uid INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, psw TEXT, icon TEXT
);
CREATE TABLE IF NOT EXISTS user_gacha (uid TEXT, item_id TEXT, date TEXT);
CREATE TABLE IF NOT EXISTS adtime (id INTEGER PRIMARY KEY, key TEXT);
CREATE INDEX IF NOT EXISTS idx_gacha_user_day ON user_gacha(uid, date);
CREATE INDEX IF NOT EXISTS idx_gacha_day ON user_gacha(date);
CREATE INDEX IF NOT EXISTS idx_details_id ON details(id);
CREATE TABLE IF NOT EXISTS dogking_sessions (
    token_hash TEXT PRIMARY KEY, uid INTEGER, expires INTEGER
);
CREATE TRIGGER IF NOT EXISTS dogking_end_sessions AFTER DELETE ON users
BEGIN
    DELETE FROM dogking_sessions WHERE uid = old.uid;
END;
"""


class DBManager:
    def __init__(self, db_path):
        self.db_path = Path(db_path).resolve()
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.images = ImageStore(self.db_path.parent / "images")
        with closing(sqlite3.connect(self.db_path)) as conn, conn:
            conn.executescript(SCHEMA)
            today = datetime.now(ZoneInfo("Asia/Shanghai")).date().isoformat()
            conn.executemany(
                "INSERT OR IGNORE INTO adtime(id, key) VALUES (?, ?)", [(1, today), (2, today)]
            )

    @contextmanager
    def connection(self, *, write=False):
        with closing(sqlite3.connect(self.db_path, timeout=10)) as conn, conn:
            if not write:
                conn.execute("PRAGMA query_only = ON")
            conn.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            yield conn

    def save_catalog(self, items):
        """Keep manual scores, custom items and previously reported discontinued IDs."""
        with self.connection(write=True) as conn:
            for item in items:
                item_id = item["id"]
                existing = conn.execute(
                    "SELECT dtype, img FROM items WHERE id = ?", (item_id,)
                ).fetchone()
                if existing and existing[0] == 2:
                    raise InvalidRequest("来源编号与自定义道具重复", 409)
                image = item["img"]
                if image == PLACEHOLDER and existing:
                    image = self.images.local(existing[1])
                conn.execute(
                    """INSERT INTO items(id, img, name, dtype) VALUES (?, ?, ?, ?)
                       ON CONFLICT(id) DO UPDATE SET img=excluded.img, name=excluded.name, dtype=excluded.dtype""",
                    (item_id, image, item["name"], item["dtype"]),
                )
                conn.execute("DELETE FROM details WHERE id = ?", (item_id,))
                conn.executemany(
                    "INSERT INTO details(id, key, value) VALUES (?, ?, ?)",
                    [(item_id, k, v) for k, v in item["details"].items()],
                )
                conn.execute("INSERT OR IGNORE INTO scores VALUES (?, 0)", (item_id,))

    def fetch_items(self):
        with self.connection() as conn:
            details = defaultdict(dict)
            for item_id, key, value in conn.execute("SELECT id, key, value FROM details"):
                details[item_id][key] = value
            rows = conn.execute(
                """SELECT i.id, i.img, i.name, i.dtype, s.item_score
                   FROM items i LEFT JOIN scores s ON s.item_id = i.id ORDER BY i.rowid"""
            ).fetchall()
        return [
            {
                "id": item_id,
                "img": self.images.local(img),
                "name": name,
                "dtype": dtype,
                "details": details[item_id],
                "score": points(dtype, override),
                "override": override or 0,
            }
            for item_id, img, name, dtype, override in rows
        ]

    @staticmethod
    def check_ids(conn, ids):
        if not ids:
            return
        existing = {row[0] for row in conn.execute("SELECT id FROM items")}
        if set(ids) - existing:
            raise InvalidRequest("有道具已不存在，请刷新图鉴", 409)

    def update_scores(self, item_ids, new_score):
        """Replace one score tier, moving selected items from any previous tier."""
        with self.connection(write=True) as conn:
            self.check_ids(conn, item_ids)
            conn.execute("UPDATE scores SET item_score = 0 WHERE item_score = ?", (new_score,))
            conn.executemany(
                """INSERT INTO scores(item_id, item_score) VALUES (?, ?)
                   ON CONFLICT(item_id) DO UPDATE SET item_score=excluded.item_score""",
                [(item_id, new_score) for item_id in dict.fromkeys(item_ids)],
            )
            return self.fetch_all_scores(conn)

    @staticmethod
    def fetch_all_scores(conn):
        return {
            str(score): ids
            for score, ids in conn.execute(
                """SELECT s.item_score, GROUP_CONCAT(s.item_id)
                   FROM scores s JOIN items i ON s.item_id=i.id
                   WHERE s.item_score > 0 GROUP BY s.item_score"""
            )
        }

    @staticmethod
    def submissions(conn, uid, *, public=False):
        sql = "SELECT date, item_id FROM user_gacha WHERE uid = ?"
        params = [str(uid)]
        if public:
            sql += " AND date <= ?"
            params.append(dates(conn)["open_date"])
        by_day = defaultdict(list)
        for day, item_id in conn.execute(sql + " ORDER BY date, rowid", params):
            by_day[day].append(item_id or "")
        return {day: ",".join(ids) for day, ids in by_day.items()}

    def update_user_gacha(self, conn, uid, item_ids, day):
        if dates(conn)["score_date"] != day:
            raise InvalidRequest("计分日期已变更，请刷新后再报分", 409)
        self.check_ids(conn, item_ids)
        conn.execute("DELETE FROM user_gacha WHERE uid = ? AND date = ?", (str(uid), day))
        # Repetitions are separate draws. An empty report still counts as submitted.
        conn.executemany(
            "INSERT INTO user_gacha(uid, item_id, date) VALUES (?, ?, ?)",
            [(str(uid), item_id, day) for item_id in item_ids or [""]],
        )
        return self.submissions(conn, uid)

    @staticmethod
    def pending(conn):
        timing = dates(conn)
        users = conn.execute(
            """SELECT u.uid, u.name FROM users u
               WHERE NOT EXISTS (SELECT 1 FROM user_gacha g
                                 WHERE g.uid=CAST(u.uid AS TEXT) AND g.date=?)
               ORDER BY u.uid""",
            (timing["score_date"],),
        )
        return {
            **timing,
            "missing": [{"uid": uid, "name": name} for uid, name in users],
            "registered": conn.execute("SELECT COUNT(*) FROM users").fetchone()[0],
        }

    def insert_custom_item(self, img, name):
        item_id = str(uuid.uuid4())
        with self.connection(write=True) as conn:
            conn.execute(
                "INSERT INTO items(id, img, name, dtype) VALUES (?, ?, ?, 2)", (item_id, img, name)
            )
            conn.execute("INSERT INTO scores(item_id, item_score) VALUES (?, 0)", (item_id,))
        return {"id": item_id, "img": img, "name": name, "dtype": 2}

    def delete_custom_item(self, item_id):
        with self.connection(write=True) as conn:
            if not conn.execute("SELECT 1 FROM items WHERE dtype=2 AND id=?", (item_id,)).fetchone():
                raise InvalidRequest("找不到自定义道具", 404)
            if conn.execute("SELECT 1 FROM user_gacha WHERE item_id=?", (item_id,)).fetchone():
                raise InvalidRequest("该道具已有报分记录，不能删除", 409)
            conn.execute("DELETE FROM scores WHERE item_id=?", (item_id,))
            conn.execute("DELETE FROM details WHERE id=?", (item_id,))
            conn.execute("DELETE FROM items WHERE id=?", (item_id,))
        # Files may still be referenced by snapshots.
        return {"deleted_items_count": 1}
