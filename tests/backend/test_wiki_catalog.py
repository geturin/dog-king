from datetime import date

import pytest

import catalog
import images
import wiki_catalog
from catalog import CatalogError, CatalogSync
from images import PLACEHOLDER, ImageError
from wiki_catalog import WIKI, additions, discover, get_wiki_catalog, parse_release

DAY = date(2025, 12, 23)


def news(kind="Weapon", key="1040000001"):
    return f"""<div id="mw-content-text"><div class="card-whats-new">
        <h3>{DAY}</h3><h4>New {kind}s</h4>
        <div class="whatsnew-list"><a href="/Test_(Holiday)" title="Test (Holiday)">
        <img src="/images/thumb/1/12/{kind}_m_{key}.jpg/110px-image.webp"></a></div>
        <h4>New Character Uncap</h4>
        <div class="whatsnew-list"><a title="Skip" href="/Skip"><img></a></div>
    </div></div>"""


def detail(kind="Weapon", key="1040000001"):
    crop = "ls" if kind == "Weapon" else "m"
    return f"""
    <div id="mw-normal-catlinks"><a>Earth {kind}s</a><a>Harp Weapons</a>
        <a>Premium Draw {kind}s</a><a>SSR {kind}s</a><a>Holiday Premium Draw {kind}s</a></div>
    <table class="wikitable">
        <tr><th>ID</th><td>{key}</td></tr><tr><th>Summon ID</th><td>555</td></tr>
        <tr><th>JP Name</th><td></td></tr>
        <tr><th>Release Date</th><td>{DAY}</td></tr>
        <tr><th>Obtain</th><td>Holiday Premium Draw</td></tr>
    </table>
    <table class="image_assets">
        <a class="mw-file-source" href="{WIKI}/images/1/12/{kind}_{crop}_2040000000.jpg"></a>
        <a class="mw-file-source" href="{WIKI}/images/1/12/{kind}_{crop}_{key}.jpg"></a>
    </table>"""


def test_discovery_only_follows_new_items_once():
    pages = {
        WIKI + "/Main_Page": news() + news(),
        WIKI + f"/News:WhatsNew_{DAY}": news(),
        WIKI + "/Test_(Holiday)": detail(),
    }
    actual = get_wiki_catalog(pages.__getitem__)
    assert actual == get_wiki_catalog(pages.__getitem__, [DAY, DAY])
    (item,) = actual.values()
    assert item.id == "gbf_1040000001"
    assert item.name == "Test (Holiday)"
    assert item.details == {"zo": 3, "ca": 1, "bu": 9}
    assert item.img.endswith("/Weapon_ls_1040000001.jpg")


def test_summon_variant_uses_own_game_id_picture_and_category():
    release = discover(news("Summon", "2040000001"))[0]
    page = detail("Summon", "2040000001").replace("JP Name</th><td>", "Name<sup>JP</sup></th><td>月光")
    item = parse_release(release, page)
    assert item.name == "月光"
    assert item.details == {"zo": 3, "get": 2}
    assert item.img.endswith("/Summon_m_2040000001.jpg")
    normal = page.replace("Holiday Premium Draw", "Premium Draw")
    assert parse_release(release, normal).details["get"] == 1
    rare = normal.replace("</div>", "<a>Non-Ticketable Summons</a></div>")
    assert parse_release(release, rare).details["get"] == 2


def test_filter_raid_and_lower_rarity():
    release = discover(news())[0]
    assert parse_release(release, detail().replace("Premium Draw", "Raid")) is None
    assert parse_release(release, detail().replace("SSR Weapons", "SR Weapons")) is None


@pytest.mark.parametrize(
    ("before", "after"),
    [
        ("<td>1040000001", "<td>1040000002"),
        (str(DAY), "2019-01-01"),
        ("Harp Weapons", "Unknown Weapons"),
        ("<td>Holiday Premium Draw", "<td>Raid"),
        ("https://gbf.wiki/", "https://unrelated.example/"),
        ("Weapon_ls_1040000001", "Weapon_ls_1040000002"),
    ],
)
def test_inconsistent_detail_stops_preview(before, after):
    with pytest.raises(CatalogError):
        parse_release(discover(news())[0], detail().replace(before, after))


def test_unknown_page_and_external_links_are_not_followed():
    with pytest.raises(CatalogError):
        discover("<html>unavailable</html>")
    with pytest.raises(CatalogError):
        discover(news(), date(2025, 12, 24))
    with pytest.raises(CatalogError):
        discover(news().replace("whatsnew-list", "changed-list"))
    with pytest.raises(CatalogError):
        discover(news().replace('title="Test (Holiday)"', ""))
    for link in ["//other.example", "/Special:Search", "/x%2Fedit", "/path?x", "/news#section"]:
        with pytest.raises(CatalogError):
            discover(news().replace("/Test_(Holiday)", link))


def test_local_trial_preserves_scores_and_draws_across_replays(db, picture, player):
    image = db.images.save(picture)
    old, summon = db.fetch_items()
    db.save_catalog([{**old, "img": image}])
    db.update_scores([old["id"]], 15)
    with db.connection(write=True) as conn:
        db.update_user_gacha(conn, 1, ["w1", "w1"], DAY.isoformat())
    before = db.fetch_items()
    # Same art and weapon type across languages, plus a new element of the same summon.
    known = {**old, "id": "gbf_1040000002", "img": image, "name": "Morning Star"}
    variant = {**summon, "id": "gbf_2040000001", "img": image, "details": {"zo": 3, "get": 2}}
    items = [known, variant]
    delta, matches = additions(before, items)
    assert delta == [variant] and matches == {known["id"]: "w1"}
    db.save_catalog(delta)
    after = db.fetch_items()
    assert after[:2] == before and after[0]["score"] == 15
    assert after[2]["score"] == 1 and after[2]["img"] != PLACEHOLDER
    assert additions(after, items)[0] == []
    with db.connection() as conn:
        assert db.submissions(conn, 1) == {DAY.isoformat(): "w1,w1"}
        assert conn.execute("PRAGMA quick_check").fetchone() == ("ok",)


def test_missing_images_or_ambiguous_matches_stop_preview():
    item = {
        "id": "w1",
        "name": "テ・スト,别名",
        "img": "img1",
        "dtype": 0,
        "details": {"zo": 1, "bu": 2},
    }
    new = {**item, "id": "gbf_1040000001", "name": "テスト"}
    with pytest.raises(CatalogError):
        additions([item], [{**new, "img": PLACEHOLDER}])
    with pytest.raises(CatalogError):
        additions([item], [{**new, "img": "different"}])
    with pytest.raises(CatalogError):
        additions([item, {**item, "id": "w2"}], [new])


def test_sync_endpoint_fallback_replay_and_later_gamewith_listing(
    client, db, player, picture, monkeypatch
):
    gw = [
        {
            "id": "w1",
            "name": "晨星",
            "dtype": 0,
            "img": "https://img.gamewith.jp/w1.jpg",
            "details": {"zo": 1, "ca": 1, "bu": 2},
        }
    ]
    monkeypatch.setattr(catalog, "get_catalog", lambda: [i.copy() for i in gw])
    monkeypatch.setattr(images, "read_url", lambda *_: picture)
    monkeypatch.setattr(wiki_catalog.time, "sleep", lambda _: None)
    pages = {
        WIKI + "/Main_Page": news().encode(),
        WIKI + "/Test_(Holiday)": detail().encode(),
        WIKI + "/images/1/12/Weapon_ls_1040000001.jpg": picture,
    }
    monkeypatch.setattr(wiki_catalog, "read_url", lambda url, _: pages[url])
    assert client.post("updateItem/").status_code == 202
    assert "本次补充 1 件" in client.get("sync").json()["message"]
    key = "gbf_1040000001"
    assert db.fetch_items()[-1]["id"] == key
    db.update_scores([key], 15)
    with db.connection(write=True) as conn:
        db.update_user_gacha(conn, 1, [key], DAY.isoformat())

    def blocked(*args):
        raise ImageError("HTTP 403")

    monkeypatch.setattr(wiki_catalog, "read_url", blocked)
    job = CatalogSync(db)
    assert job.begin()
    job.run(refresh=True)
    assert "使用缓存" in job.status()["message"] and "本次补充 0 件" in job.status()["message"]
    assert db.fetch_items()[-1]["score"] == 15
    gw.append({**gw[0], "id": "ls99999", "name": "新琴", "details": {"zo": 3, "ca": 1, "bu": 9}})
    assert job.begin()
    job.run()
    assert job.status()["state"] == "done"
    assert len(db.fetch_items()) == 3
    item = db.fetch_items()[-1]
    assert item["id"] == key and item["name"] == "新琴" and item["score"] == 15
    with db.connection() as conn:
        assert db.submissions(conn, 1) == {DAY.isoformat(): key}
    assert catalog.import_cached(db) == 2
    assert len(db.fetch_items()) == 3

    before = db.fetch_items()
    (db.images.root / wiki_catalog.SNAPSHOT).write_bytes(b"invalid zip")
    gw[0]["name"] = "应当放弃的更新"
    assert job.begin()
    job.run()
    assert job.status()["state"] == "error"
    assert db.fetch_items() == before
