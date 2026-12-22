"""Read GBF Wiki releases and reconcile catalog identities before the database transaction."""

import hashlib
import io
import logging
import re
import time
import unicodedata
import zipfile
from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from urllib.parse import unquote

from bs4 import BeautifulSoup

from catalog import CachedItem, CatalogError
from images import IMAGE_LIMIT, PLACEHOLDER, ImageError, read_url, write_atomic

WIKI = "https://gbf.wiki"
SNAPSHOT = "wiki-source.zip"
logger = logging.getLogger(__name__)
ELEMENTS = ("Fire", "Water", "Earth", "Wind", "Light", "Dark")
WEAPONS = ("Sabre", "Dagger", "Spear", "Axe", "Staff", "Gun", "Melee", "Bow", "Harp", "Katana")
SECTIONS = {"New Weapons": 0, "New Summons": 1}


@dataclass(frozen=True)
class Release:
    day: date
    dtype: int
    game_id: str
    title: str
    path: str


def discover(html: bytes | str, day: date | None = None) -> list[Release]:
    """The front page repeats the same updates in several responsive layouts."""
    soup = BeautifulSoup(html, "html.parser")
    news = soup.select_one(".card-whats-new" if day is None else "#mw-content-text")
    if not news:
        raise CatalogError("无法识别 Wiki 更新栏")
    releases = {}
    dates = set()
    sections = set()
    lists = set()
    current = dtype = None
    for node in news.select("h3, h4, .whatsnew-list"):
        if node.name == "h3":
            stamp = node.get_text(strip=True)
            try:
                current = date.fromisoformat(stamp)
            except ValueError:
                current = None
            if current:
                dates.add(current)
            dtype = None
        elif node.name == "h4":
            dtype = SECTIONS.get(node.get_text(strip=True))
            if dtype is not None:
                sections.add((current, dtype))
        elif current and dtype is not None:
            lists.add((current, dtype))
            for img in node.select("img"):
                link = img.find_parent("a")
                if not link or not link.get("title"):
                    raise CatalogError(f"Wiki 新品缺少详情链接 {current}")
                path = link.get("href", "")
                # Follow only ordinary item articles on the fixed origin.
                if not re.fullmatch(r"/[^/\\:?#\s]+", unquote(path)):
                    raise CatalogError(f"Wiki 道具链接异常 {link['title']}")
                prefix = ("Weapon", "Summon")[dtype]
                match = re.search(rf"/{prefix}_m_(\d{{10}})\.jpg(?:/|$)", img.get("src", ""))
                if not match:
                    raise CatalogError(f"Wiki 新品图片缺少编号 {link['title']}")
                release = Release(current, dtype, match[1], link["title"], path)
                if releases.setdefault(release.game_id, release) != release:
                    raise CatalogError(f"Wiki 新品编号冲突 {release.game_id}")
    if not dates or (day and dates != {day}) or sections != lists or (sections and not releases):
        raise CatalogError("Wiki 更新日期或新品列表不完整")
    return list(releases.values())


def _index(categories, values, kind):
    matches = [i for i, value in enumerate(values, 1) if f"{value} {kind}" in categories]
    if len(matches) != 1:
        raise CatalogError(f"Wiki 的 {kind} 属性或武器种类不明确")
    return matches[0]


def parse_release(release: Release, html: bytes | str) -> CachedItem | None:
    """Require both the item's own premium-draw category and its Obtain field."""
    soup = BeautifulSoup(html, "html.parser")
    categories = {a.get_text(strip=True) for a in soup.select("#mw-normal-catlinks a")}
    fields = {
        row.th.get_text(" ", strip=True): row.td.get_text(" ", strip=True)
        for row in soup.select("table.wikitable tr")
        if row.th and row.td
    }
    game_id = release.game_id
    if fields.get("ID") != game_id or not categories or not fields.get("Obtain"):
        raise CatalogError(f"Wiki 详情编号或来源缺失 {release.title}")
    kind = ("Weapons", "Summons")[release.dtype]
    if f"SSR {kind}" not in categories:
        return None
    premium = f"Premium Draw {kind}" in categories
    if premium != ("Premium Draw" in fields["Obtain"]):
        raise CatalogError(f"Wiki 卡池分类和获取方式不一致 {release.title}")
    if not premium:
        return None
    if fields.get("Release Date") != release.day.isoformat():
        raise CatalogError(f"Wiki 实装日期不一致 {release.title}")
    details = {"zo": _index(categories, ELEMENTS, kind)}
    if release.dtype == 0:
        details.update(ca=1, bu=_index(categories, WEAPONS, kind))
    else:
        limited = "Non-Ticketable Summons" in categories or any(
            c.endswith(" Premium Draw Summons") for c in categories
        )
        details["get"] = 2 if limited else 1

    # Use the same crop as GameWith. A version switcher may contain another item's image.
    crop = ("Weapon_ls", "Summon_m")[release.dtype]
    image = soup.select_one(f'table.image_assets a.mw-file-source[href$="/{crop}_{game_id}.jpg"]')
    if not image or not re.fullmatch(
        rf"https://gbf\.wiki/images/[a-f0-9]/[a-f0-9]{{2}}/{crop}_{game_id}\.jpg", image["href"]
    ):
        raise CatalogError(f"Wiki 缺少对应原图 {release.title}")
    return CachedItem(
        id=f"gbf_{game_id}",
        name=fields.get("JP Name") or fields.get("Name JP") or release.title,
        dtype=release.dtype,
        details=details,
        img=image["href"],
    )


def get_wiki_catalog(fetch, days=()) -> dict[Release, CachedItem | None]:
    """Use the front page for discovery or explicit dated news for backfills."""
    results = {}
    for day in dict.fromkeys(days or [None]):
        page = f"/News:WhatsNew_{day.isoformat()}" if day else "/Main_Page"
        for release in discover(fetch(WIKI + page), day):
            results[release] = parse_release(release, fetch(WIKI + release.path))
    return results


def _key(url):
    return hashlib.sha256(url.encode()).hexdigest()


def _collect(fetch, store):
    releases = get_wiki_catalog(fetch)
    items = []
    for item in releases.values():
        if item:
            # parse_release pins the exact Wiki host, image crop and in-game ID.
            item.img = store.save(fetch(item.img, image=True))
            items.append(item.model_dump())
    latest = max((r.day.isoformat() for r in releases), default="")
    return items, latest


def build_snapshot(fetch, store):
    """Cache one complete set of source responses, with no DB or preselected item list."""
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED) as archive:

        def record(url, *, image=False):
            data = fetch(url, image=image)
            archive.writestr(_key(url), data)
            return data

        items, latest = _collect(record, store)
    return items, latest, output.getvalue()


def wiki_items(store, progress, refresh=False):
    path = store.root / SNAPSHOT
    next_request = 0
    requests = 0

    def online(url, *, image=False):
        nonlocal next_request, requests
        progress(message=f"正在核对英文 Wiki，第 {requests + 1} 个文件")
        time.sleep(max(0, next_request - time.monotonic()))
        next_request = time.monotonic() + 5
        requests += 1
        return read_url(url, IMAGE_LIMIT if image else 10 * 1024 * 1024)

    source = "Wiki 缓存"
    if refresh or not path.is_file() or time.time() - path.stat().st_mtime >= 3600:
        try:
            items, latest, content = build_snapshot(online, store)
        except (ImageError, CatalogError) as exc:
            if not path.is_file():
                raise CatalogError(f"Wiki 无可用缓存，已保留原图鉴。{exc}") from exc
            logger.warning("Wiki 在线读取失败，使用上次完整缓存。%s", exc)
            source = "Wiki 在线读取失败，使用缓存"
        else:
            write_atomic(path, content)
            return items, f"Wiki 在线 {latest}"

    progress(message="正在核对 Wiki 缓存")
    try:
        with zipfile.ZipFile(path) as archive:

            def replay(url, *, image=False):
                info = archive.getinfo(_key(url))
                if info.file_size > (IMAGE_LIMIT if image else 10 * 1024 * 1024):
                    raise CatalogError("Wiki 缓存文件过大")
                return archive.read(info)

            items, latest = _collect(replay, store)
    except (KeyError, OSError, zipfile.BadZipFile) as exc:
        raise CatalogError("Wiki 缓存不完整，已保留原图鉴") from exc
    return items, f"{source} {latest}"


def signature(item):
    return item["dtype"], item["details"].get("zo"), item["details"].get("bu")


def _name(value):
    name = unicodedata.normalize("NFKC", value).split(",")[0]
    return re.sub(r"[\s・]", "", name).casefold()


def additions(current, candidates):
    """Compare localized content hashes within each kind, element and weapon type."""
    known = {item["id"]: item for item in current}
    groups = defaultdict(list)
    for item in current:
        groups[signature(item)].append(item)
    new, matched = [], {}
    for item in candidates:
        key = item["id"]
        group = groups[signature(item)]
        if item["img"] == PLACEHOLDER or any(old["img"] == PLACEHOLDER for old in group):
            raise CatalogError(f"图片不完整，无法核对 {key}")
        same = [old for old in group if old["img"] == item["img"]]
        if len(same) > 1 or (key in known and known[key] not in same):
            raise CatalogError(f"编号与图片匹配冲突 {key}")
        if same:
            matched[key] = same[0]["id"]
        elif any(_name(old["name"]) == _name(item["name"]) for old in group):
            raise CatalogError(f"同名道具图片不一致，需要复核 {key}")
        else:
            new.append(item)
            known[key] = item
            group.append(item)
    return new, matched


def merge_catalog(current, gamewith, wiki):
    """Keep the first local ID even after a later GameWith listing or a news rollover."""
    existing = {row["id"]: row for row in current if row["dtype"] in (0, 1)}
    prior_wiki = [row for key, row in existing.items() if key.startswith("gbf_")]
    # A later GameWith row for an existing Wiki item inherits its ID, scores and draw history.
    incoming = [row for row in gamewith if row["id"] not in existing]
    if prior_wiki and incoming:
        _, aliases = additions(prior_wiki, incoming)
        gamewith = [{**row, "id": aliases.get(row["id"], row["id"])} for row in gamewith]
    listed = {row["id"]: row for row in gamewith}
    if len(listed) != len(gamewith):
        raise CatalogError("GameWith 和 Wiki 道具编号冲突，已保留原图鉴")
    new, _ = additions((existing | listed).values(), wiki)
    carried = [
        {k: row[k] for k in CachedItem.model_fields} for row in prior_wiki if row["id"] not in listed
    ]
    return gamewith + carried + new, len(new)
