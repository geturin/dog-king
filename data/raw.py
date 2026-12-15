"""Compatibility export with server-local URLs. Run manage.py sync first."""

import json
from pathlib import Path

from DBManager import DBManager
from dog_api import data_root

if __name__ == "__main__":
    db = DBManager(data_root() / "dogkingSQLite.db")
    output = Path(__file__).resolve().parents[1] / "public" / "output.json"
    output.write_text(json.dumps(db.fetch_items(), ensure_ascii=False, indent=2), encoding="utf-8")
