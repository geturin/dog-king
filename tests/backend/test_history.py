import hashlib
import sqlite3
from contextlib import closing

import pytest

import images
from accounts import InvalidRequest
from archives import Library
from images import PLACEHOLDER
from manage import backup, migrate_images


def test_backup_is_independent_read_only_and_excludes_credentials(client, db, player):
    with db.connection(write=True) as conn:
        conn.execute("INSERT INTO user_gacha VALUES ('1','w1','2025-12-20')")
        conn.execute("INSERT INTO user_gacha VALUES ('1','s1','2025-12-25')")
        conn.execute("UPDATE scores SET item_score=9 WHERE item_id='w1'")
    saved = backup(db, "2025 冬季赛 #1")
    original = hashlib.sha256(saved.read_bytes()).hexdigest()
    with pytest.raises(InvalidRequest):
        backup(db, "2025 冬季赛 #1")
    with db.connection(write=True) as conn:
        conn.execute("UPDATE scores SET item_score=40")
        conn.execute("UPDATE users SET name='本期新人'")
        conn.execute("UPDATE adtime SET key='2025-12-31'")
    current = client.get("results").json()
    assert current["users"][0]["total_score"] == 80
    assert current["users"][0]["name"] == "本期新人"
    summary = client.get("history").json()[0]
    assert summary["title"] == "2025 冬季赛 #1"
    assert summary["high_score"] == 9 and summary["leaders"] == [player["name"]]
    response = client.get("results", params={"archive": summary["id"]})
    assert response.json()["users"][0]["total_score"] == 9
    assert "psw" not in response.text and "scrypt" not in response.text
    assert response.json()["items"][0]["img"] == PLACEHOLDER
    with Library(db).get(summary["id"]).open() as conn:
        with pytest.raises(sqlite3.OperationalError):
            conn.execute("UPDATE users SET name='forbidden'")
    assert hashlib.sha256(saved.read_bytes()).hexdigest() == original
    assert list(saved.parent.iterdir()) == [saved]


def test_old_schema_nested_backup_and_malformed_files(client, db):
    saved = backup(db, "season")
    folder = saved.parent / "夏季赛 2024"
    folder.mkdir()
    nested = saved.rename(folder / "dogkingSQLite.db")
    with closing(sqlite3.connect(nested)) as conn, conn:
        conn.execute("DROP TABLE adtime")
        conn.execute("DROP TABLE details")
        conn.execute("INSERT INTO users (name) VALUES ('旧选手')")
        conn.execute("INSERT INTO user_gacha VALUES ('1','s1','2024-08-01')")
        conn.execute("INSERT INTO user_gacha VALUES ('1','lost','2024-08-01')")
    (saved.parent / "broken.db").write_bytes(b"not sqlite")
    (saved.parent / "skip.txt").write_text("ignore")
    (saved.parent / "unsafe.db").symlink_to(db.db_path)
    response = client.get("history").json()
    assert len(response) == 2 and response[0]["title"] == "夏季赛 2024"
    assert response[0]["last_date"] == "2024-08-01" and response[0]["high_score"] == 1
    result = client.get("results", params={"archive": response[0]["id"]}).json()
    assert result["items"][1]["name"] == "未收录道具 lost"
    assert response[1]["error"]
    assert client.get("results", params={"archive": response[1]["id"]}).status_code == 422
    for bad in ("", "../dogkingSQLite.db", str(nested), "unknown"):
        assert client.get("results", params={"archive": bad}).status_code == 404
    assert client.get("results").is_success


def test_old_images_retain_snapshot_bytes_and_never_hotlink(client, db, monkeypatch, picture, player):
    url = "https://img.gamewith.jp/article_tools/granbluefantasy/gacha/w1.jpg"
    with db.connection(write=True) as conn:
        conn.execute("UPDATE items SET img=? WHERE id='w1'", (url,))
        conn.execute("INSERT INTO user_gacha VALUES ('1','w1','2025-12-23')")
    saved = backup(db, "往期")
    before = saved.read_bytes()
    assert url not in client.get("getAllItems").text
    assert client.get("results").json()["items"][0]["img"] == PLACEHOLDER
    calls = []

    def mock_download(src, limit):
        calls.append(src)
        return picture

    monkeypatch.setattr(images, "read_url", mock_download)
    assert migrate_images(db) == {"total": 1, "missing": 0, "errors": []}
    assert migrate_images(db)["missing"] == 0
    assert calls == [url]
    with db.connection() as conn:
        assert (
            conn.execute("SELECT img FROM items WHERE id='w1'")
            .fetchone()[0]
            .startswith("/dogking/images/")
        )
    key = client.get("history").json()[0]["id"]
    past = client.get("results", params={"archive": key}).json()
    local = past["items"][0]["img"]
    assert local.endswith(".webp") and client.get("https://testserver" + local).content == picture
    assert saved.read_bytes() == before and calls == [url]


def test_published_drop_counts_and_attributes_are_snapshot_local(client, db, player):
    with db.connection(write=True) as conn:
        conn.execute("INSERT INTO users (uid,name) VALUES (2,'空报分')")
        conn.executemany(
            "INSERT INTO user_gacha VALUES (?,?,?)",
            [
                ("1", "w1", "2025-12-22"),
                ("1", "w1", "2025-12-22"),
                ("2", "", "2025-12-22"),
                ("1", "w1", "2025-12-23"),
                ("1", "s1", "2025-12-24"),
            ],
        )
        # Legacy rows can repeat a detail field and must never multiply results.
        conn.execute("INSERT INTO details VALUES ('w1','zo',1)")
    backup(db, "去冬")
    with db.connection(write=True) as conn:
        conn.execute("UPDATE details SET value=5 WHERE id='w1' AND key='zo'")
        conn.execute("UPDATE adtime SET key='2025-12-24' WHERE id=2")
    summary = client.get("history").json()[0]
    assert (summary["copies"], summary["reports"], summary["count"]) == (3, 3, 2)
    archive = client.get("results", params={"archive": summary["id"]}).json()
    assert archive["copies"] == 3
    assert [(i["id"], i["element"]) for i in archive["items"]] == [("w1", 1)]
    assert archive["users"][0]["days"][0]["ids"] == ["w1", "w1"]
    assert archive["users"][0]["total_score"] == 9
    assert archive["users"][1]["days"][0]["ids"] == []

    live = client.get("results").json()
    assert live["copies"] == 4
    assert [(i["id"], i["element"]) for i in live["items"]] == [("w1", 5), ("s1", 2)]


def test_optional_element_is_missing_for_legacy_or_invalid_details(client, db, player):
    with db.connection(write=True) as conn:
        conn.execute("INSERT INTO user_gacha VALUES ('1','w1','2025-12-23')")
        conn.execute("UPDATE details SET value=99 WHERE key='zo'")
    assert "element" not in client.get("results").json()["items"][0]
    saved = backup(db, "旧属性")
    with closing(sqlite3.connect(saved)) as conn, conn:
        conn.execute("ALTER TABLE details RENAME COLUMN value TO legacy")
    season = client.get("history").json()[0]
    result = client.get("results", params={"archive": season["id"]}).json()
    assert "element" not in result["items"][0]
    assert result["copies"] == 1
