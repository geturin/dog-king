"""Start an isolated example event, also used for browser tests. Never edits data/."""

import argparse
import os
import random
import shutil
import sqlite3
import sys
from contextlib import closing
from datetime import date, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory

import uvicorn

PROJECT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PROJECT / "data"))

from accounts import hash_password  # noqa: E402
from DBManager import DBManager  # noqa: E402
from manage import backup  # noqa: E402

NAMES = ["小麦布丁", "星野", "团子不加糖", "阿空", "咸鱼骑士", "蓝莓汽水", "小年糕", "月亮船"]


def seed_catalog(db, source):
    if source:
        db_path = (source / "dogkingSQLite.db").resolve()
        with closing(sqlite3.connect(db_path.as_uri() + "?mode=ro", uri=True)) as old:
            details = {}
            for key, field, value in old.execute("SELECT id, key, value FROM details"):
                details.setdefault(key, {})[field] = value
            items = [
                {
                    "id": key,
                    "name": name,
                    "img": image,
                    "dtype": category,
                    "details": details.get(key, {}),
                }
                for key, name, image, category in old.execute(
                    "SELECT id, name, img, dtype FROM items WHERE dtype IN (0,1) ORDER BY rowid"
                )
            ]
        shutil.copytree(source / "images", db.images.root)
    else:
        picture = db.images.save((PROJECT / "public/art/champion.webp").read_bytes())
        items = [
            {"id": "w1", "name": "晨星", "img": picture, "dtype": 0, "details": {"zo": 1, "bu": 1}},
            {"id": "s1", "name": "月光", "img": picture, "dtype": 1, "details": {"zo": 2, "get": 1}},
            {"id": "w2", "name": "冬雪", "img": picture, "dtype": 0, "details": {"zo": 2, "bu": 2}},
        ]
    db.save_catalog(items)
    return items


def seed_event(root: Path, items, when, seed):
    rng = random.Random(seed)
    db = DBManager(root / "dogkingSQLite.db")
    db.save_catalog(items)
    # The same IDs belong to different entrants in different snapshots.
    names = NAMES[seed % 8 :] + NAMES[: seed % 8]
    units = [entry["id"] for entry in items if entry["dtype"] == 1]
    weapons = [entry["id"] for entry in items if entry["dtype"] == 0]
    pool = weapons[1:] or weapons
    bonus = weapons[0]
    db.update_scores([bonus], 15)
    targets = [
        [10, 15, 6, 22, 8, 16, 13],
        [5, 19, 8, 6, 18, 8, 14],
        [12, 4, 13, 6, 11, 19, 3],
        [2, 11, 6, 7, 18, 4, 13],
        [7, 4, 4, 12, 6, 10, 6],
        [3, 5, 6, 4, 9, 11, 6],
        [2, 6, 1, 7, 8, 5, 5],
        [0, 2, 7, 4, 4, 5, 4],
    ]
    with db.connection(write=True) as conn:
        conn.execute("UPDATE adtime SET key=?", (when.isoformat(),))
        for uid, (name, values) in enumerate(zip(names, targets, strict=True), start=1):
            conn.execute(
                "INSERT INTO users(uid,name,psw) VALUES(?,?,?)", (uid, name, hash_password("demo"))
            )
            points = [n + (rng.randint(0, 4) if seed else 0) for n in values]
            for day, total in enumerate(points):
                daystr = (when - timedelta(days=6 - day)).isoformat()
                ids = []
                if total >= 15:
                    ids.append(bonus)
                    total -= 15
                ids.extend(rng.choices(pool, k=total // 3))
                ids.extend(rng.choices(units, k=total % 3))
                conn.executemany(
                    "INSERT INTO user_gacha VALUES (?,?,?)", [(str(uid), i, daystr) for i in ids or [""]]
                )
    return db


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--catalog", action="store_true", help="Use the local GameWith catalog and images only"
    )
    parser.add_argument("--port", type=int, default=3174)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--empty", action="store_true")
    parser.add_argument("--locked", action="store_true")
    args = parser.parse_args()
    with TemporaryDirectory(prefix="dogking-") as tmp:
        root = Path(tmp)
        os.environ.update(
            DOGKING_DATA_DIR=str(root), DOGKING_DEMO="1", DOGKING_OPEN_ADMIN="0" if args.locked else "1"
        )
        if args.locked:
            os.environ["DOGKING_ADMIN_KEY"] = "test-admin"
        db = DBManager(root / "dogkingSQLite.db")
        if not args.empty:
            items = seed_catalog(db, PROJECT / "data" if args.catalog else None)
            seed_event(root, items, date(2026, 12, 15), 0)
            for n, (when, title) in enumerate(
                [
                    (date(2026, 8, 17), "2026 夏季赛"),
                    (date(2025, 12, 31), "2025 冬季赛"),
                    (date(2025, 8, 17), "2025 夏季赛"),
                ],
                start=1,
            ):
                past = seed_event(root / "seasons" / str(n), items, when, n)
                saved = backup(past, title)
                destination = root / "bk" / saved.name
                destination.parent.mkdir(exist_ok=True)
                saved.rename(destination)
        uvicorn.run("web:app", host=args.host, port=args.port, log_level="warning")


if __name__ == "__main__":
    main()
