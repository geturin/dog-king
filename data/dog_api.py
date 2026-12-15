"""Dog King routes used by the shared API and the stand-alone Cloud web server."""

import hmac
import os
import secrets
from datetime import date
from pathlib import Path
from urllib.parse import unquote

from fastapi import APIRouter, BackgroundTasks, Depends, FastAPI, Header, Request, Response, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, ConfigDict, Field, SecretStr

import accounts
from accounts import InvalidRequest
from archives import Library
from catalog import CatalogSync
from DBManager import DBManager
from images import IMAGE_LIMIT, ImageError
from results import daily_scores, dates, standings

COOKIE = "dogking_session"
PREFIX = "/dogking"


def data_root():
    return Path(os.getenv("DOGKING_DATA_DIR") or Path(__file__).resolve().parent).resolve()


def admin_key(root):
    if os.getenv("DOGKING_OPEN_ADMIN") == "1":
        return ""
    if key := os.getenv("DOGKING_ADMIN_KEY"):
        return key
    path = root / ".admin-key"
    if not path.exists():
        try:
            with path.open("x", encoding="utf-8") as file:
                path.chmod(0o600)
                file.write(secrets.token_urlsafe(20))
        except FileExistsError:
            pass
    key = path.read_text(encoding="utf-8").strip()
    if not key:
        raise RuntimeError("管理口令文件为空")
    return key


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Credentials(Body):
    name: str = Field(min_length=1, max_length=80)
    psw: SecretStr = Field(min_length=1, max_length=128)


class Report(Body):
    uid: int
    date: str
    value: str = Field(max_length=100_000)


class Tier(Body):
    key: int = Field(gt=0, le=99999)
    value: str = Field(max_length=100_000)


def item_ids(value: str):
    if not value:
        return []
    ids = [item.strip() for item in value.split(",")]
    if "" in ids or len(ids) > 2000:
        raise InvalidRequest("道具列表格式有误或数量超过 2000")
    return ids


def install_dogking(app: FastAPI, root: Path | None = None):
    root = root or data_root()
    db = DBManager(root / "dogkingSQLite.db")
    library = Library(db)
    sync = CatalogSync(db)
    key = admin_key(root)
    demo = os.getenv("DOGKING_DEMO") == "1"
    router = APIRouter(prefix=PREFIX)

    @app.exception_handler(InvalidRequest)
    @app.exception_handler(ImageError)
    async def explain_error(request, exc):
        return JSONResponse({"detail": str(exc)}, status_code=getattr(exc, "status", 400))

    def admin(x_dogking_admin: str = Header(default="")):
        if key and not hmac.compare_digest(unquote(x_dogking_admin).encode(), key.encode()):
            raise InvalidRequest("管理口令不正确", 403)

    admin_only = [Depends(admin)]

    @router.get("/images/{name}")
    def image(name: str):
        if name == "unknown.svg":
            return FileResponse(Path(__file__).with_name(name), media_type="image/svg+xml")
        path = db.images.file(name)
        if not path:
            raise InvalidRequest("图片不存在", 404)
        return FileResponse(
            path,
            headers={
                "Cache-Control": "public, max-age=31536000, immutable",
                "X-Content-Type-Options": "nosniff",
            },
        )

    @router.get("/history")
    def history():
        return library.listing()

    @router.get("/results")
    def results(archive: str | None = None):
        if archive is not None:
            return library.get(archive).results(db.images)
        with db.connection() as conn:
            return standings(conn, db.images)

    @router.get("/getAllItems")
    def all_items():
        return db.fetch_items()

    @router.get("/scorelist")
    def score_list():
        with db.connection() as conn:
            return db.fetch_all_scores(conn)

    @router.get("/getadtimes")
    def timing():
        with db.connection() as conn:
            timing = dates(conn)
            return [{"id": 1, "date": timing["score_date"]}, {"id": 2, "date": timing["open_date"]}]

    @router.get("/allusername")
    def user_names():
        with db.connection() as conn:
            return conn.execute("SELECT name FROM users ORDER BY uid").fetchall()

    @router.get("/alluserscores")
    def scores():
        with db.connection() as conn:
            users = standings(conn, db.images, with_items=False)["users"]
        return [
            {"uid": str(u["uid"]), "name": u["name"], "total_score": u["total_score"]} for u in users
        ]

    @router.post("/allDaliyScores/")
    def daily():
        with db.connection() as conn:
            return daily_scores(conn, db.images)

    @router.get("/getuUserScoreGroupByDate")
    def submissions(request: Request, uid: int):
        with db.connection() as conn:
            user = accounts.current_user(conn, request.cookies.get(COOKIE), required=False)
            return db.submissions(conn, uid, public=not user or user["uid"] != uid)

    def authenticate(body, request, response, register):
        with db.connection(write=True) as conn:
            user, token = accounts.sign_in(
                conn, body.name, body.psw.get_secret_value(), register=register
            )
            if old := request.cookies.get(COOKIE):
                conn.execute("DELETE FROM dogking_sessions WHERE token_hash=?", (accounts.digest(old),))
        response.set_cookie(
            COOKIE,
            token,
            max_age=accounts.SESSION_DURATION,
            httponly=True,
            samesite="lax",
            secure=request.url.scheme == "https" or os.getenv("DOGKING_SECURE_COOKIE") == "1",
            path=PREFIX,
        )
        return user

    @router.post("/register")
    def register(body: Credentials, request: Request, response: Response):
        return authenticate(body, request, response, True)

    @router.post("/login")
    def login(body: Credentials, request: Request, response: Response):
        return authenticate(body, request, response, False)

    @router.post("/logout")
    def logout(request: Request, response: Response):
        with db.connection(write=True) as conn:
            conn.execute(
                "DELETE FROM dogking_sessions WHERE token_hash=?",
                (accounts.digest(request.cookies.get(COOKIE, "")),),
            )
        response.delete_cookie(COOKIE, path=PREFIX)
        return {"ok": True}

    @router.get("/session")
    def session(request: Request, response: Response):
        response.headers["Cache-Control"] = "private, no-store"
        with db.connection() as conn:
            user = accounts.current_user(conn, request.cookies.get(COOKIE), required=False)
            return {"user": user, "demo": demo, "admin_required": bool(key)}

    @router.post("/updateUserScore/")
    def submit(body: Report, request: Request):
        with db.connection(write=True) as conn:
            user = accounts.current_user(conn, request.cookies.get(COOKIE))
            if user["uid"] != body.uid:
                raise InvalidRequest("只能为自己报分", 403)
            return db.update_user_gacha(conn, user["uid"], item_ids(body.value), body.date)

    @router.get("/pending", dependencies=admin_only)
    def pending():
        with db.connection() as conn:
            return db.pending(conn)

    @router.post("/updateAdTime/", dependencies=admin_only)
    def update_date(id: int, date: date):
        if id not in (1, 2):
            raise InvalidRequest("日期类型无效")
        with db.connection(write=True) as conn:
            conn.execute("UPDATE adtime SET key=? WHERE id=?", (date.isoformat(), id))
        return {"id": id, "new_date": date}

    @router.post("/scoreUpdate/", dependencies=admin_only)
    def update_tier(body: Tier):
        return db.update_scores(item_ids(body.value), body.key)

    @router.get("/sync", dependencies=admin_only)
    def sync_status():
        return sync.status()

    @router.post("/updateItem/", status_code=202, dependencies=admin_only)
    def refresh_items(background: BackgroundTasks):
        if sync.begin():
            background.add_task(sync.run)
        return sync.status()

    @router.post("/insertCustom/", dependencies=admin_only)
    def add_item(name: str, file: UploadFile | None = None, img: str | None = None):
        if not 0 < len(name.strip()) <= 80:
            raise InvalidRequest("道具名称需为 1 到 80 个字符")
        if file:
            local = db.images.save(file.file.read(IMAGE_LIMIT + 1))
        elif img:
            local = db.images.download(img)
        else:
            raise InvalidRequest("请上传图片")
        return db.insert_custom_item(local, name.strip())

    @router.post("/delCustom/", dependencies=admin_only)
    def delete_item(id: str):
        return db.delete_custom_item(id)

    app.include_router(router)
    return db
