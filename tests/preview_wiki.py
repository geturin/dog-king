"""Compare public catalogs in a disposable database. Never open the event database."""

import argparse
import hashlib
import re
import sys
import time
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory

PROJECT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PROJECT / "data"))

from catalog import PAGES, CatalogError, parse_page  # noqa: E402
from DBManager import DBManager  # noqa: E402
from images import IMAGE_LIMIT, PLACEHOLDER, ImageError, read_url, write_atomic  # noqa: E402
from wiki_catalog import SNAPSHOT, WIKI, additions, build_snapshot, get_wiki_catalog, signature  # noqa: E402

CACHE = PROJECT / ".preview/wiki-test/source"


class Sources:
    """Replayable public HTML and image cache. Respect the Wiki's five-second crawl delay."""

    def __init__(self, offline=False, refresh=False):
        self.offline = offline
        self.refresh = refresh
        self.next_wiki = 0

    def __call__(self, url, *, image=False):
        path = CACHE / hashlib.sha256(url.encode()).hexdigest()
        if path.is_file() and (
            self.offline or image or (not self.refresh and time.time() - path.stat().st_mtime < 3600)
        ):
            return path.read_bytes()
        if self.offline:
            raise CatalogError(f"离线缓存缺失 {url}")
        if url.startswith(WIKI + "/"):
            time.sleep(max(0, self.next_wiki - time.monotonic()))
            self.next_wiki = time.monotonic() + 5
        elif url not in PAGES and not re.fullmatch(r"https://img\.gamewith\.jp/[\w./-]+", url):
            raise CatalogError(f"未知图片来源 {url}")
        content = read_url(url, IMAGE_LIMIT if image else 10 * 1024 * 1024)
        write_atomic(path, content)
        return content


def preview(fetch, days, export=False):
    releases = get_wiki_catalog(fetch, days)
    candidates = [item.model_dump() for item in releases.values() if item]
    baseline = [row for k, url in enumerate(PAGES) for row in parse_page(fetch(url), k)]
    if len({row["id"] for row in baseline}) != len(baseline):
        raise CatalogError("GameWith 道具编号重复")

    with TemporaryDirectory(prefix="dogking-wiki-") as temp:
        db = DBManager(Path(temp) / "trial.db")
        # Only comparable GameWith rows need a real image for duplicate detection.
        groups = {signature(item) for item in candidates}
        for item in baseline + candidates:
            item["img"] = (
                db.images.save(fetch(item["img"], image=True))
                if signature(item) in groups
                else PLACEHOLDER
            )
        db.save_catalog(baseline)
        before = db.fetch_items()
        new, matches = additions(before, candidates)
        db.save_catalog(new)
        after = db.fetch_items()
        again, _ = additions(after, candidates)
        if again or after[: len(before)] != before or len(after) != len(before) + len(new):
            raise CatalogError("重复同步或旧道具保留校验失败")
        if export:
            packed, _, content = build_snapshot(Sources(offline=True), db.images)
            if packed != candidates:
                raise CatalogError("导出时 Wiki 缓存发生变化，请重新试跑")
            write_atomic(CACHE.parent / SNAPSHOT, content)
            print(f"已导出 Wiki 来源缓存 {CACHE.parent / SNAPSHOT}")
        print(
            f"GameWith {len(before)} 件，Wiki 发现 {len(releases)} 件，排除 {len(releases) - len(candidates)} 件"
        )
        for release, entry in releases.items():
            if not entry:
                result = "排除"
            elif entry.id in matches:
                result = f"已收录 {matches[entry.id]}"
            else:
                language = "英文回退" if entry.name == release.title else "日文"
                result = f"新增 {entry.name} ({language}) {entry.details}"
            print(release.day, release.game_id, release.title, "→", result)
        weapons = sum(row["dtype"] == 0 for row in after)
        print(
            f"临时库新增 {len(new)} 件，复跑新增 {len(again)} 件，武器 {weapons}，召唤石 {len(after) - weapons}"
        )


def main():
    parser = argparse.ArgumentParser(description="仅用临时 SQLite 测试 Wiki 新品，不读取正式库")
    parser.add_argument("--date", type=date.fromisoformat, action="append", help="更新日期，可多次指定")
    parser.add_argument(
        "--export", action="store_true", help="试跑成功后导出首页对应的完整 Wiki 来源缓存"
    )
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--offline", action="store_true", help="仅回放已缓存的网页和图片")
    mode.add_argument("--refresh", action="store_true", help="重新读取公开网页，复用图片")
    args = parser.parse_args()
    if args.export and args.date:
        parser.error("导出需要 Wiki 首页，请省略 --date")
    try:
        preview(Sources(args.offline, args.refresh), args.date, args.export)
    except (CatalogError, ImageError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
