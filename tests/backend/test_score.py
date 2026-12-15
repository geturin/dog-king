from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from dog_api import COOKIE, install_dogking

DAY = "2025-12-23"
REPORT = {"uid": 1, "date": DAY, "value": "w1,w1,s1"}


def test_empty_state(client):
    assert client.get("results").json()["users"] == []
    assert client.get("history").json() == []
    assert client.get("pending").json()["registered"] == 0
    assert client.post("allDaliyScores/").json() == []


def test_authentication_and_cookie(client, db):
    creds = {"name": "飞鱼&雪", "psw": "字&?/☃"}
    assert client.get("register", params=creds).status_code == 405
    assert client.post("register", json={"name": " ", "psw": " "}).status_code == 400
    first = client.post("register", json=creds)
    assert first.json()["uid"] == 1
    assert "HttpOnly" in first.headers["set-cookie"] and "Secure" in first.headers["set-cookie"]
    assert client.post("register", json=creds).status_code == 409
    assert client.get("session").json()["user"]["name"] == creds["name"]
    with db.connection() as conn:
        stored = conn.execute("SELECT psw FROM users").fetchone()[0]
        assert stored.startswith("scrypt$") and creds["psw"] not in stored
    token = client.cookies[COOKIE]
    assert client.post("logout").is_success
    assert client.get("session").json()["user"] is None
    client.cookies.set(COOKIE, token)
    assert client.post("updateUserScore/", json=REPORT).status_code == 401
    assert client.post("login", json={**creds, "psw": "bad"}).status_code == 401
    assert client.post("login", json=creds).json()["uid"] == 1


def test_legacy_password_migrates_and_clear_expires_cookie(client, db):
    with db.connection(write=True) as conn:
        conn.execute("INSERT INTO users (name, psw) VALUES ('小王', '1234')")
    assert client.post("login", json={"name": "小王", "psw": "1234"}).is_success
    with db.connection(write=True) as conn:
        assert conn.execute("SELECT psw FROM users").fetchone()[0].startswith("scrypt$")
        conn.execute("DELETE FROM users")
        conn.execute("INSERT INTO users (uid, name) VALUES (1, '新用户')")
    assert client.get("session").json()["user"] is None


def test_concurrent_registration_is_unique(app_db):
    def register(_):
        with TestClient(app_db[0]) as client:
            return client.post("/dogking/register", json={"name": "小王", "psw": "1"}).status_code

    with ThreadPoolExecutor(max_workers=3) as pool:
        assert sorted(pool.map(register, range(3))) == [200, 409, 409]


def test_report_ownership_date_and_replacement(client, player):
    assert client.get("pending").json()["missing"] == [player]
    assert client.post("updateUserScore/", json=REPORT).json() == {DAY: "w1,w1,s1"}
    assert client.get("results").json()["users"][0]["total_score"] == 7
    assert client.get("alluserscores").json()[0]["total_score"] == 7
    assert client.post("allDaliyScores/").json()[0]["daily_score"] == 7
    for change, code in [
        ({"uid": 2}, 403),
        ({"date": "2025-12-25"}, 409),
        ({"value": "s1,missing"}, 409),
        ({"value": "w1,,"}, 400),
        ({"archive": "old"}, 422),
    ]:
        assert client.post("updateUserScore/", json={**REPORT, **change}).status_code == code
    assert client.get("results").json()["users"][0]["total_score"] == 7
    assert client.post("updateUserScore/", json={**REPORT, "value": ""}).json() == {DAY: ""}
    user = client.get("results").json()["users"][0]
    assert user["total_score"] == 0 and user["days"] == [{"score": 0, "ids": [], "date": DAY}]
    assert client.get("pending").json()["missing"] == []


def test_delayed_publication_uses_open_date_not_score_date(client, player, app_db):
    assert client.post("updateUserScore/", json=REPORT).is_success
    assert client.post("updateAdTime/?id=1&date=2025-12-25").is_success
    assert client.get("pending").json()["missing"] == [player]
    assert client.get("getadtimes").json() == [{"id": 1, "date": "2025-12-25"}, {"id": 2, "date": DAY}]
    assert client.post("updateUserScore/", json={**REPORT, "date": "2025-12-25"}).is_success
    assert client.get("getuUserScoreGroupByDate?uid=1").json()["2025-12-25"]
    with TestClient(app_db[0]) as anon:
        assert anon.get("/dogking/getuUserScoreGroupByDate?uid=1").json() == {DAY: REPORT["value"]}
    assert client.get("results").json()["users"][0]["total_score"] == 7
    assert client.post("updateAdTime/?id=2&date=2025-12-25").is_success
    assert client.get("results").json()["users"][0]["total_score"] == 14
    assert [s["daily_score"] for s in client.post("allDaliyScores/").json()] == [7, 0, 7]


@pytest.mark.parametrize("prior_key", [None, "", "previous-value"])
def test_management_works_in_fresh_and_existing_data_dirs(tmp_path, prior_key):
    path = tmp_path / ".admin-key"
    if prior_key is not None:
        path.write_text(prior_key)
    app = FastAPI()
    install_dogking(app, tmp_path)
    with TestClient(app, base_url="https://testserver/dogking/") as guest:
        assert guest.get("pending").is_success
        assert guest.get("sync").json()["state"] == "idle"
        assert guest.post("updateAdTime/?id=1&date=2025-12-24").is_success
        assert guest.get("pending").json()["score_date"] == "2025-12-24"
    if prior_key is None:
        assert not path.exists()
    else:
        assert path.read_text() == prior_key


def test_direct_management_does_not_sign_in_a_player(client):
    assert client.post("scoreUpdate/", json={"key": 12, "value": "w1"}).json() == {"12": "w1"}
    assert client.get("session").json() == {"user": None, "demo": False}
    assert client.post("updateUserScore/", json=REPORT).status_code == 401


def test_manage_custom_items_without_a_player_account(client, picture):
    created = client.post("insertCustom/?name=彩虹", files={"file": ("rainbow.webp", picture)})
    assert created.is_success
    item_id = created.json()["id"]
    assert client.post("delCustom/", params={"id": item_id}).is_success
    assert client.get("pending").json()["registered"] == 0


def test_change_tier_deduplicates_without_resetting_other_tiers(client, player):
    def change(key, value):
        return client.post("scoreUpdate/", json={"key": str(key), "value": value})

    assert change(15, "w1,w1").json() == {"15": "w1"}
    assert change(4, "s1").json() == {"4": "s1", "15": "w1"}
    assert change(15, "bad").status_code == 409
    assert change(0, "w1").status_code == 422
    assert client.get("scorelist").json() == {"4": "s1", "15": "w1"}
    assert client.post("updateUserScore/", json=REPORT).is_success
    assert client.get("results").json()["users"][0]["total_score"] == 34
    assert change(15, "s1").json() == {"15": "s1"}
    assert client.get("results").json()["users"][0]["total_score"] == 21
    assert change(15, "").json() == {}
    assert client.get("results").json()["users"][0]["total_score"] == 7


def test_date_updates_one_key_and_rejects_invalid_input(client):
    assert client.post("updateAdTime/?id=1&date=2025-12-24").json() == {
        "id": 1,
        "new_date": "2025-12-24",
    }
    assert client.post("updateAdTime/?id=2&date=2025-12-20").is_success
    for query in ["id=3&date=2025-12-21", "id=1&date=2025-02-29", "id=2&date="]:
        assert client.post("updateAdTime/?" + query).status_code in (400, 422)
    assert client.get("getadtimes").json() == [
        {"id": 1, "date": "2025-12-24"},
        {"id": 2, "date": "2025-12-20"},
    ]


def test_sign_in_with_legacy_plaintext_starting_with_hash_label(client, db):
    with db.connection(write=True) as conn:
        conn.execute("INSERT INTO users (name,psw) VALUES ('旧名','scrypt$legacy')")
    credentials = {"name": "旧名", "psw": "scrypt$legacy"}
    assert client.post("login", json=credentials).is_success
    assert client.post("login", json=credentials).is_success
    with db.connection() as conn:
        assert conn.execute("SELECT psw FROM users").fetchone()[0] != credentials["psw"]


def test_extreme_year_does_not_expand_millions_of_blank_rows(client, player):
    assert client.post("updateUserScore/", json=REPORT).is_success
    assert client.post("updateAdTime/?id=2&date=9999-12-31").is_success
    assert client.get("results").json()["users"][0]["total_score"] == 7
    assert client.post("allDaliyScores/").status_code == 422
