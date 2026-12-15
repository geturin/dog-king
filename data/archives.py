"""Discover whole SQLite copies in bk/ and read them without running migrations."""

import hashlib
import sqlite3
from contextlib import closing, contextmanager
from dataclasses import dataclass
from datetime import date
from pathlib import Path

from accounts import InvalidRequest
from results import standings

SUFFIXES = {".db", ".sqlite", ".sqlite3", ".bak", ".bk"}
INVALID = "备份不可用，请检查数据库格式和完整性"


@dataclass(frozen=True)
class Archive:
    path: Path
    title: str
    id: str

    @contextmanager
    def open(self):
        # immutable prevents SQLite from creating WAL or shared-memory sidecars.
        # Only self-contained snapshots are accepted.
        if any(Path(f"{self.path}{ext}").exists() for ext in ("-wal", "-journal")):
            raise InvalidRequest("备份仍有未合并的日志，请使用 SQLite 备份命令", 422)
        try:
            with closing(sqlite3.connect(f"{self.path.as_uri()}?mode=ro&immutable=1", uri=True)) as conn:
                conn.execute("PRAGMA query_only = ON")
                conn.execute("PRAGMA trusted_schema = OFF")
                required = {"users", "user_gacha", "scores", "items"}
                tables = {
                    row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")
                }
                if not required.issubset(tables):
                    raise InvalidRequest(INVALID, 422)
                yield conn
        except (sqlite3.Error, TypeError, ValueError, OverflowError) as exc:
            raise InvalidRequest(INVALID, 422) from exc

    def results(self, images, *, summary=False):
        with self.open() as conn:
            data = standings(conn, images, with_items=not summary)
            for key in ("start_date", "last_date", "score_date", "open_date"):
                if data[key]:
                    date.fromisoformat(data[key])
        return {**data, "archive": {"id": self.id, "title": self.title}}


class Library:
    def __init__(self, db):
        self.db = db
        self.root = db.db_path.parent / "bk"

    def discover(self):
        if not self.root.is_dir() or self.root.is_symlink():
            return
        for path in sorted(self.root.rglob("*")):
            relative = path.relative_to(self.root)
            if path.suffix.lower() not in SUFFIXES or any(p.startswith(".") for p in relative.parts):
                continue
            if (
                path.is_symlink()
                or not path.is_file()
                or path.resolve() != path
                or path.samefile(self.db.db_path)
            ):
                continue
            title = path.stem
            if title.lower() == "dogkingsqlite" and len(relative.parts) > 1:
                title = path.parent.name
            # Resolve requests against the discovered allowlist, never a supplied path.
            key = hashlib.sha256(relative.as_posix().encode()).hexdigest()[:24]
            yield Archive(path, title, key)

    def get(self, key):
        for archive in self.discover():
            if archive.id == key:
                return archive
        raise InvalidRequest("未找到这份历史记录", 404)

    def listing(self):
        results = []
        for archive in self.discover():
            entry = {"id": archive.id, "title": archive.title}
            try:
                data = archive.results(self.db.images, summary=True)
                users = data["users"]
                leaders = [u["name"] for u in users if u["total_score"] == users[0]["total_score"]]
                entry.update(
                    start_date=data["start_date"],
                    last_date=data["last_date"],
                    open_date=data["open_date"],
                    count=len(users),
                    reports=sum(len(user["days"]) for user in users),
                    copies=data["copies"],
                    leaders=leaders,
                    high_score=users[0]["total_score"] if users else None,
                )
            except InvalidRequest as exc:
                entry["error"] = str(exc)
            results.append(entry)
        return sorted(
            results,
            key=lambda e: (e.get("last_date") or e.get("open_date") or "", e["title"]),
            reverse=True,
        )
