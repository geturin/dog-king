import pytest

import catalog
import images
import wiki_catalog
from catalog import CatalogError, CatalogSync, parse_page
from images import PLACEHOLDER, ImageError


def test_parse_lists_and_ignore_tracking_query():
    html = """<div class="grablu-table-db">
      <table><tr class="ca1 zo2 bu4" data-col1="朝日"><td>
      <img data-original="//img.gamewith.jp/a/ls10001.jpg?v=123"></td></tr></table>
    </div>"""
    item = parse_page(html, 0)[0]
    assert item["id"] == "ls10001" and item["details"] == {"ca": 1, "zo": 2, "bu": 4}
    html = """<div class="gbf-hyouka_table extra gbf-table_center">
      <tr class="get2 zo1" data-col1="空"><img src="https://img.gamewith.jp/a/55-1_m.png"></tr>
      <tr class="get3 zo1"></tr></div>"""
    assert parse_page(html, 1)[0]["id"] == "55-1_m"
    with pytest.raises(CatalogError):
        parse_page(html.replace("55-1_m.png", "missing"), 1)
    with pytest.raises(CatalogError):
        parse_page("<html></html>", 0)


def test_invalid_upload_or_source(client, db):
    for url in ["http://img.gamewith.jp/1", "https://unknown.example/1", "file:///missing"]:
        with pytest.raises(ImageError):
            db.images.download(url)
    assert (
        client.post(
            "insertCustom/?name=生菜", files={"file": ("pic.jpg", b"bad", "image/jpeg")}
        ).status_code
        == 400
    )
    assert len(client.get("getAllItems").json()) == 2
    assert client.get("images/index").status_code == 404


def test_custom_and_local_only_images(client, player, picture):
    def upload(name):
        return client.post(
            "insertCustom/",
            params={"name": name},
            files={"file": ("name.jpg", picture, "image/jpeg")},
        ).json()

    first = upload("猫爪")
    other = upload("备用")
    assert first["img"] == other["img"] and first["img"].endswith(".webp")
    assert client.get("https://testserver" + first["img"]).content == picture
    assert "immutable" in client.get("https://testserver" + first["img"]).headers["cache-control"]
    assert client.post("delCustom/", params={"id": other["id"]}).is_success
    assert client.get("https://testserver" + first["img"]).content == picture
    assert client.post(
        "updateUserScore/", json={"uid": 1, "date": "2025-12-23", "value": first["id"]}
    ).is_success
    assert client.post("delCustom/", params={"id": first["id"]}).status_code == 409
    assert client.post("delCustom/", params={"id": "w1"}).status_code == 404


def test_sync_retries_cached_files_and_preserves_scores(client, db, picture, monkeypatch):
    monkeypatch.setattr(wiki_catalog, "wiki_items", lambda *_: ([], "Wiki"))
    db.update_scores(["w1"], 15)
    db.insert_custom_item(db.images.save(picture), "鸡蛋")

    def remote():
        return [
            {
                "id": i,
                "name": i,
                "dtype": 0,
                "details": {"zo": 1},
                "img": "https://img.gamewith.jp/" + i + ".jpg",
            }
            for i in ("w1", "w2")
        ]

    monkeypatch.setattr(catalog, "get_catalog", remote)

    def fail_second(url, limit):
        if "w2" in url:
            raise ImageError("missing")
        return picture

    monkeypatch.setattr(images, "read_url", fail_second)
    assert client.post("updateItem/").status_code == 202
    status = client.get("sync").json()
    assert status["state"] == "done" and status["failed"] == 1
    items = db.fetch_items()
    assert len(items) == 4 and items[0]["score"] == 15 and items[-1]["img"] == PLACEHOLDER
    assert items[2]["name"] == "鸡蛋"
    assert all(item["img"].startswith("/dogking/images/") for item in items)

    def fail(url, limit):
        raise ImageError("offline")

    monkeypatch.setattr(images, "read_url", fail)
    job = CatalogSync(db)
    assert job.begin() and not job.begin()
    job.run(refresh=True)
    assert db.fetch_items()[0]["img"] == items[0]["img"]
    monkeypatch.setattr(catalog, "get_catalog", lambda: parse_page("<html></html>", 1))
    assert job.begin()
    job.run()
    assert job.status()["state"] == "error" and db.fetch_items() == items


def test_import_verified_offline_catalog(db, picture, monkeypatch):
    monkeypatch.setattr(wiki_catalog, "wiki_items", lambda *_: ([], "Wiki"))
    row = {
        "id": "w1",
        "name": "银杏",
        "dtype": 0,
        "details": {"bu": 1},
        "img": "https://img.gamewith.jp/w1.jpg",
    }
    monkeypatch.setattr(catalog, "get_catalog", lambda: [row.copy()])
    monkeypatch.setattr(images, "read_url", lambda url, limit: picture)
    job = CatalogSync(db)
    job.begin()
    job.run()
    assert job.status()["failed"] == 0
    manifest = db.images.root / "catalog.json"
    assert manifest.exists() and "https://" not in manifest.read_text()

    def offline(*args):
        pytest.fail("Offline imports must not make network calls")

    monkeypatch.setattr(catalog, "get_catalog", offline)
    monkeypatch.setattr(images, "read_url", offline)
    db.update_scores(["w1"], 21)
    with db.connection(write=True) as conn:
        conn.execute("UPDATE items SET name='临时名称'")
    assert catalog.import_cached(db) == 1
    saved = db.fetch_items()
    assert saved[0]["name"] == "银杏" and saved[0]["score"] == 21
    assert len(saved) == 2
    image = db.images.root / saved[0]["img"].split("/")[-1]
    image.write_bytes(b"corrupt")
    with pytest.raises(CatalogError, match="校验失败"):
        catalog.import_cached(db)
    image.unlink()
    with pytest.raises(CatalogError, match="缺少图片"):
        catalog.import_cached(db)
    for text in ["[]", "[{}]", "not valid JSON"]:
        manifest.write_text(text)
        with pytest.raises(CatalogError):
            catalog.import_cached(db)
    assert db.fetch_items()[0]["score"] == 21
