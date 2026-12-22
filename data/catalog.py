"""Synchronize GameWith and GBF Wiki without holding a SQLite write lock during downloads."""

import hashlib
import json
import logging
import re
from concurrent.futures import ThreadPoolExecutor, as_completed
from threading import Lock
from typing import Literal
from urllib.parse import urljoin, urlsplit

from bs4 import BeautifulSoup
from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError

from images import IMAGE_PREFIX, PLACEHOLDER, ImageError, ImageStore, read_url, write_atomic

SOURCE = "https://xn--bck3aza1a2if6kra4ee0hf.gamewith.jp/article/show/"
PAGES = (SOURCE + "74390", SOURCE + "21495")
SELECTORS = (
    "div.grablu-table-db tr.ca1",
    "div.gbf-table_center.gbf-hyouka_table tr.get1, div.gbf-table_center.gbf-hyouka_table tr.get2",
)
logger = logging.getLogger(__name__)


class CatalogError(ValueError):
    pass


class CachedItem(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    id: str = Field(pattern=r"^[A-Za-z0-9_-]+$")
    name: str = Field(min_length=1)
    dtype: Literal[0, 1]
    details: dict[str, int]
    img: str


def import_cached(db) -> int:
    """Validate the entire local catalog before changing the current event."""
    store = db.images
    try:
        items = TypeAdapter(list[CachedItem]).validate_json((store.root / "catalog.json").read_bytes())
        if not items or len({i.id for i in items}) != len(items):
            raise CatalogError("离线图鉴为空或有重复编号")
        for item in items:
            path = store.file(item.img.removeprefix(IMAGE_PREFIX))
            if not item.img.startswith(IMAGE_PREFIX) or not path:
                raise CatalogError(f"离线图鉴缺少图片，编号 {item.id}")
            if hashlib.sha256(path.read_bytes()).hexdigest() != path.stem:
                raise CatalogError(f"图片校验失败，编号 {item.id}")
    except (OSError, ValidationError) as exc:
        raise CatalogError("请检查 images/catalog.json 及图片文件，或先运行在线同步") from exc
    db.save_catalog([item.model_dump() for item in items])
    return len(items)


def parse_page(html: bytes | str, dtype: int) -> list[dict]:
    soup = BeautifulSoup(html, "html.parser")
    items = []
    for row in soup.select(SELECTORS[dtype]):
        picture = row.find("img")
        name = (row.get("data-col1") or "").strip()
        src = picture and (picture.get("data-original") or picture.get("data-src") or picture.get("src"))
        if not name or not src:
            raise CatalogError("来源缺少道具名称或图片，已保留旧图鉴")
        image_url = urljoin(PAGES[dtype], src)
        match = re.search(r"/([A-Za-z0-9_-]+)\.(?:jpg|jpeg|png|webp)$", urlsplit(image_url).path, re.I)
        if not match:
            raise CatalogError("来源图片命名已改变，已保留旧图鉴")
        details = {}
        for css in row.get("class", []):
            tag = re.fullmatch(r"(zo|bu|ca|sk|sw|get)(\d+)", css)
            if tag:
                details[tag[1]] = int(tag[2])
        items.append(
            {"id": match[1], "img": image_url, "name": name, "details": details, "dtype": dtype}
        )
    if not items:
        raise CatalogError("来源没有返回道具，已保留旧图鉴")
    return items


def get_catalog() -> list[dict]:
    items = []
    for dtype, url in enumerate(PAGES):
        items.extend(parse_page(read_url(url, 10 * 1024 * 1024), dtype))
    if len({item["id"] for item in items}) != len(items):
        raise CatalogError("来源有重复道具编号，已保留旧图鉴")
    return items


def localize(store: ImageStore, urls, progress=None, *, refresh=False) -> dict[str, str]:
    """Fetch each URL once, keeping usable cached copies during outages."""
    unique = set(urls)
    result = {}
    failed = 0

    def report():
        if progress:
            progress(total=len(unique), completed=len(result), failed=failed)

    report()
    with ThreadPoolExecutor(max_workers=4) as pool:
        futures = {pool.submit(store.download, url, refresh=refresh): url for url in unique}
        for future in as_completed(futures):
            url = futures[future]
            try:
                result[url] = future.result()
            except ImageError:
                failed += 1
                result[url] = store.local(url)
            report()
    return result


class CatalogSync:
    """The UI starts one job and polls its progress on this Uvicorn worker."""

    def __init__(self, db):
        self.db = db
        self._lock = Lock()
        self._status = {"state": "idle", "completed": 0, "total": 0, "failed": 0, "message": ""}

    def status(self):
        with self._lock:
            return self._status.copy()

    def begin(self):
        with self._lock:
            if self._status["state"] == "running":
                return False
            self._status.update(
                state="running", completed=0, total=0, failed=0, message="正在获取 GameWith 和 Wiki 图鉴"
            )
            return True

    def _progress(self, **kwargs):
        with self._lock:
            self._status.update(**kwargs)

    def run(self, refresh=False):
        try:
            from wiki_catalog import merge_catalog, wiki_items

            items = get_catalog()
            self._progress(message="正在保存道具图片")
            paths = localize(self.db.images, (i["img"] for i in items), self._progress, refresh=refresh)
            if all(path == PLACEHOLDER for path in paths.values()):
                raise CatalogError("全部图片获取失败，已保留旧图鉴")
            for item in items:
                item["img"] = paths[item["img"]]
            wiki, source = wiki_items(self.db.images, self._progress, refresh)
            items, added = merge_catalog(self.db.fetch_items(), items, wiki)
            self.db.save_catalog(items)
            # Keep the last complete snapshot if the source is partially unavailable.
            if not self.status()["failed"]:
                write_atomic(
                    self.db.images.root / "catalog.json", json.dumps(items, ensure_ascii=False).encode()
                )
            self._progress(
                state="done", message=f"已同步 {len(items)} 件道具。{source}，本次补充 {added} 件"
            )
        except (CatalogError, ImageError) as exc:
            self._progress(state="error", message=str(exc))
        except Exception:
            logger.exception("道具同步失败")
            self._progress(state="error", message="同步失败，请检查服务日志")
