"""Maintenance commands. None of these clear registrations or scores."""

import argparse
import json
import os
import sqlite3
import tempfile
from contextlib import closing
from pathlib import Path

from accounts import InvalidRequest
from archives import Library
from catalog import CatalogError, CatalogSync, import_cached, localize
from DBManager import DBManager
from dog_api import data_root
from images import IMAGE_PREFIX, PLACEHOLDER


def backup(db, title):
    title = title.strip()
    if not title or title.startswith(".") or any(ch in title for ch in ("/", "\\", "\0")):
        raise InvalidRequest("请指定场次名，不要包含目录")
    root = Library(db).root
    root.mkdir(exist_ok=True)
    dest = root / f"{title}.db"
    if dest.exists() or root.is_symlink():
        raise InvalidRequest("备份已存在或路径不可用")
    # The SQLite backup API gives a consistent snapshot, including WAL changes.
    # Publish it atomically with no replacement, even if two backups race.
    with tempfile.TemporaryDirectory(dir=root) as temp:
        partial = Path(temp) / "snapshot"
        with closing(sqlite3.connect(db.db_path)) as source, closing(sqlite3.connect(partial)) as target:
            source.backup(target)
            if target.execute("PRAGMA quick_check").fetchone() != ("ok",):
                raise InvalidRequest("数据库完整性检查失败")
        os.link(partial, dest)
    return dest


def _remote(conn):
    return {
        item_id: value
        for item_id, value in conn.execute("SELECT id, img FROM items")
        if isinstance(value, str) and value and not value.startswith(IMAGE_PREFIX)
    }


def migrate_images(db, *, refresh=False):
    """Materialize old URLs. Only the live DB is updated, never an archive."""
    with db.connection() as conn:
        current = _remote(conn)
    urls = set(current.values())
    errors = []
    for archive in Library(db).discover():
        try:
            with archive.open() as conn:
                urls.update(_remote(conn).values())
        except InvalidRequest as exc:
            errors.append(f"{archive.title} · {exc}")
    mapped = localize(db.images, urls, refresh=refresh)
    with db.connection(write=True) as conn:
        conn.executemany(
            "UPDATE items SET img=? WHERE id=? AND img=?",
            [
                (mapped[url], item_id, url)
                for item_id, url in current.items()
                if mapped[url] != PLACEHOLDER
            ],
        )
    return {"total": len(mapped), "missing": list(mapped.values()).count(PLACEHOLDER), "errors": errors}


def main():
    parser = argparse.ArgumentParser(description="狗王赛赛前维护")
    commands = parser.add_subparsers(dest="operation", required=True)
    for name, help_text in (
        ("sync", "更新 GameWith 道具和图片"),
        ("images", "保存本期和备份中的旧图片"),
    ):
        command = commands.add_parser(name, help=help_text)
        options = command.add_mutually_exclusive_group()
        options.add_argument("--refresh", action="store_true", help="重新下载已有图片")
        if name == "sync":
            options.add_argument(
                "--offline", action="store_true", help="从 images/ 导入已缓存的完整图鉴"
            )
    commands.add_parser("backup", help="备份当前场次，保留现有数据").add_argument("title")
    args = parser.parse_args()
    db = DBManager(data_root() / "dogkingSQLite.db")
    if args.operation == "backup":
        try:
            print(backup(db, args.title))
        except (InvalidRequest, OSError, sqlite3.Error) as exc:
            parser.error(str(exc))
    elif args.operation == "images":
        report = migrate_images(db, refresh=args.refresh)
        print(json.dumps(report, ensure_ascii=False))
        if report["missing"] or report["errors"]:
            raise SystemExit(1)
    elif args.offline:
        try:
            count = import_cached(db)
        except (InvalidRequest, CatalogError) as exc:
            parser.error(str(exc))
        print(f"已从本地导入 {count} 件道具")
    else:
        job = CatalogSync(db)
        job.begin()
        job.run(args.refresh)
        result = job.status()
        print(json.dumps(result, ensure_ascii=False))
        if result["state"] != "done" or result["failed"]:
            raise SystemExit(1)


if __name__ == "__main__":
    main()
