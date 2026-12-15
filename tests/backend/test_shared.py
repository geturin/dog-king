"""Keep the existing shared FastAPI deployment working beside the new web entry point."""

import importlib

from fastapi.testclient import TestClient


def test_other_endpoints_are_independent_of_the_dogking_db(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("DOGKING_DATA_DIR", str(tmp_path / "events"))
    monkeypatch.setenv("TEXT_JSON_PATH", str(tmp_path / "texts.json"))
    shared = importlib.import_module("main")
    with TestClient(shared.app) as client:
        assert client.get("/dogking/results").json()["users"] == []
        assert client.get("/todos/output").json() == {"items": []}
        todos = {"items": [{"id": 1, "title": "待办", "completed": False, "deadline": None}]}
        assert client.post("/todos/input", json=todos).is_success
        assert client.get("/todos/output").json() == todos
        assert client.get("/read-text-json").status_code == 404
        payload = {"demo": "中文"}
        assert client.post("/write-text-json", json=payload).is_success
        assert client.get("/read-text-json").json() == payload
        assert client.post("/slove/", json={"array": [[1, 5]]}).json()["array"] == [[5.0]]
        assert client.post("/slove/", json={"array": [[1], []]}).json()["message"] == "failed"
        assert client.get("/rotation?mode=0").json()["progress"] == 100
        assert client.get("/rotation?mode=nan").status_code == 400
        assert client.get("/rotation?mode=90").is_success
        assert client.post("/items/", json={"name": "测试", "price": 1}).is_success
        assert client.get("/dogking/history").json() == []
