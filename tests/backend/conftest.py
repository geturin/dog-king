from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from dog_api import install_dogking
from images import PLACEHOLDER


@pytest.fixture
def picture():
    return (Path(__file__).resolve().parents[2] / "public" / "art" / "champion.webp").read_bytes()


@pytest.fixture
def app_db(tmp_path, monkeypatch):
    monkeypatch.setenv("DOGKING_ADMIN_KEY", "test-admin")
    monkeypatch.delenv("DOGKING_OPEN_ADMIN", raising=False)
    api = FastAPI()
    db = install_dogking(api, tmp_path)
    db.save_catalog(
        [
            {"id": "w1", "name": "晨星", "img": PLACEHOLDER, "dtype": 0, "details": {"zo": 1, "bu": 2}},
            {"id": "s1", "name": "月光", "img": PLACEHOLDER, "dtype": 1, "details": {"zo": 2, "get": 2}},
        ]
    )
    with db.connection(write=True) as conn:
        conn.execute("UPDATE adtime SET key='2025-12-23'")
    return api, db


@pytest.fixture
def db(app_db):
    return app_db[1]


@pytest.fixture
def client(app_db):
    with TestClient(app_db[0], base_url="https://testserver/dogking/") as client:
        yield client


@pytest.fixture
def admin():
    return {"X-Dogking-Admin": "test-admin"}


@pytest.fixture
def player(client):
    result = client.post("register", json={"name": "飞鱼&雪", "psw": "字&?/☃"})
    assert result.status_code == 200
    return result.json()
