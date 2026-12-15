"""One scoring rule for both published live results and read-only snapshots."""

from datetime import date, timedelta

from accounts import InvalidRequest
from images import ImageStore


def points(dtype: int | None, override: int | None) -> int:
    if override and override > 0:
        return override
    return {0: 3, 1: 1}.get(dtype, 0)


def dates(conn) -> dict:
    keys = {}
    if conn.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='adtime'").fetchone():
        keys = dict(conn.execute("SELECT id, key FROM adtime WHERE id IN (1, 2)"))
    if not keys.get(2) or not keys.get(1):
        # Early archives did not have an adtime table.
        last = conn.execute("SELECT MAX(date) FROM user_gacha").fetchone()[0]
        keys = {k: keys.get(k) or last for k in (1, 2)}
    return {"score_date": keys[1], "open_date": keys[2]}


def score_rows(conn, cutoff):
    # Empty item IDs are intentional zero-draw submissions in the old schema.
    return conn.execute(
        """
        SELECT u.uid, u.name, g.date, g.item_id, i.img, i.name, i.dtype, s.item_score
          FROM user_gacha g JOIN users u ON u.uid = g.uid
          LEFT JOIN items i ON i.id = g.item_id
          LEFT JOIN scores s ON s.item_id = g.item_id
         WHERE g.date <= ?
         ORDER BY g.date, u.uid, g.rowid
        """,
        (cutoff,),
    )


def add_elements(conn, items):
    """Read optional attributes from this event only. Some early copies lack details."""
    columns = {column[1] for column in conn.execute("PRAGMA table_info(details)")}
    if {"id", "key", "value"} <= columns:
        # A separate pass keeps duplicate detail rows from multiplying scores.
        for item_id, value in conn.execute("SELECT id, value FROM details WHERE key='zo'"):
            if item_id in items and value in range(1, 7):
                items[item_id]["element"] = value


def standings(conn, images: ImageStore, *, with_items=True) -> dict:
    """Build the chart, totals and item details from the same published rows."""
    timing = dates(conn)
    users = {}
    items = {}
    start = None
    last = None
    copies = 0
    for uid, name, day, item_id, img, title, dtype, score in score_rows(conn, timing["open_date"]):
        start = start or day
        last = day
        user = users.setdefault(uid, {"uid": uid, "name": name, "total_score": 0, "days": []})
        entries = user["days"]
        if not entries or entries[-1]["date"] != day:
            entries.append({"date": day, "score": 0, "ids": []})
        if not item_id:
            continue
        copies += 1
        value = points(dtype, score)
        user["total_score"] += value
        entries[-1]["score"] += value
        if with_items:
            entries[-1]["ids"].append(item_id)
            if item_id not in items:
                items[item_id] = {
                    "id": item_id,
                    "name": title or f"未收录道具 {item_id}",
                    "img": images.local(img),
                    "dtype": dtype,
                    "score": value,
                }

    if items:
        add_elements(conn, items)
    ordered = sorted(users.values(), key=lambda u: (-u["total_score"], u["uid"]))
    return {
        **timing,
        "start_date": start,
        "last_date": last,
        "copies": copies,
        "users": ordered,
        "items": list(items.values()),
    }


def daily_scores(conn, images):
    """Serve the original dense daily API with a single set of score queries."""
    result = standings(conn, images, with_items=False)
    scores = {
        (user["uid"], entry["date"]): entry["score"]
        for user in result["users"]
        for entry in user["days"]
    }
    users = conn.execute("SELECT uid, name FROM users ORDER BY uid").fetchall()
    current = date.fromisoformat(result["start_date"] or result["open_date"])
    end = date.fromisoformat(result["open_date"])
    # The old API expands every gap for every user. A mistyped year can
    # otherwise allocate millions of empty rows in a single request.
    span = (end - current).days + 1
    if span * len(users) > 250_000:
        raise InvalidRequest("日期跨度过大，请检查开分日期或使用 /dogking/results", 422)
    rows = []
    for offset in range(span):
        day = (current + timedelta(days=offset)).isoformat()
        for uid, name in users:
            rows.append(
                {"uid": uid, "name": name, "date": day, "daily_score": scores.get((uid, day), 0)}
            )
    return rows
