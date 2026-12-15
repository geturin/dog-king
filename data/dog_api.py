"""Dog King routes used by the shared API and the stand-alone Cloud web server."""

import os
from datetime import date
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, FastAPI, Request, Response, UploadFile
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
FRAME_COOKIE = "dogking_frame"
TAB_HEADER = "X-DogKing-Session"
PREFIX = "/dogking"


def cookie_name(request: Request):
    # A cross-origin embedding gets a separate cookie partition. The private API
    # must explicitly opt in, so regular requests never rely on a SameSite=None cookie.
    if request.headers.get("X-DogKing-Embedded") == "1":
        return FRAME_COOKIE
    return COOKIE


def set_session_cookie(request: Request, response: Response, token: str):
    name = cookie_name(request)
    frame = name == FRAME_COOKIE
    response.set_cookie(
        name,
        token,
        max_age=accounts.SESSION_DURATION if token else 0,
        httponly=True,
        samesite="none" if frame else "lax",
        secure=frame or request.url.scheme == "https" or os.getenv("DOGKING_SECURE_COOKIE") == "1",
        path=PREFIX,
    )
    if frame:
        # Starlette's partitioned flag requires Python 3.14; also support 3.11–3.13.
        response.headers["set-cookie"] += "; Partitioned"


def session_token(request: Request):
    # Never silently substitute a different account if a supplied tab session expired.
    return request.headers.get(TAB_HEADER, request.cookies.get(cookie_name(request)))


def data_root():
    return Path(os.getenv("DOGKING_DATA_DIR") or Path(__file__).resolve().parent).resolve()


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Credentials(Body):
    name: str = Field(min_length=1, max_length=80)
    psw: SecretStr = Field(min_length=1, max_length=128)


class Login(Credentials):
    mode: Literal["cookie", "tab"] = "cookie"


class Report(Body):
    uid: int
    date: str
    value: str = Field(max_length=100_000)
    previous: str | None = Field(default=None, max_length=100_000)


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
    demo = os.getenv("DOGKING_DEMO") == "1"
    router = APIRouter(prefix=PREFIX)

    @app.exception_handler(InvalidRequest)
    @app.exception_handler(ImageError)
    async def explain_error(request, exc):
        return JSONResponse({"detail": str(exc)}, status_code=getattr(exc, "status", 400))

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
    def submissions(request: Request, response: Response, uid: int):
        response.headers["Cache-Control"] = "private, no-store"
        with db.connection() as conn:
            user = accounts.current_user(conn, session_token(request), required=False)
            return db.submissions(conn, uid, public=not user or user["uid"] != uid)

    def authenticate(body, request, response, register, *, tab=False):
        response.headers["Cache-Control"] = "private, no-store"
        with db.connection(write=True) as conn:
            user, token = accounts.sign_in(
                conn,
                body.name,
                body.psw.get_secret_value(),
                register=register,
                duration=accounts.TAB_DURATION if tab else accounts.SESSION_DURATION,
            )
            if old := session_token(request):
                conn.execute("DELETE FROM dogking_sessions WHERE token_hash=?", (accounts.digest(old),))
        if tab:
            # Only explicitly requested after the browser failed the cookie round trip.
            # The normal 30-day HttpOnly credential never enters the JSON response.
            return {**user, "tab_token": token}
        set_session_cookie(request, response, token)
        return user

    @router.post("/register")
    def register(body: Credentials, request: Request, response: Response):
        return authenticate(body, request, response, True)

    @router.post("/login")
    def login(body: Login, request: Request, response: Response):
        return authenticate(body, request, response, False, tab=body.mode == "tab")

    @router.post("/logout")
    def logout(request: Request, response: Response):
        response.headers["Cache-Control"] = "private, no-store"
        with db.connection(write=True) as conn:
            for token in {request.cookies.get(cookie_name(request)), request.headers.get(TAB_HEADER)}:
                if token:
                    conn.execute(
                        "DELETE FROM dogking_sessions WHERE token_hash=?",
                        (accounts.digest(token),),
                    )
        set_session_cookie(request, response, "")
        return {"ok": True}

    @router.get("/session")
    def session(request: Request, response: Response):
        response.headers["Cache-Control"] = "private, no-store"
        with db.connection() as conn:
            user = accounts.current_user(conn, session_token(request), required=False)
            return {"user": user, "demo": demo}

    @router.post("/updateUserScore/")
    def submit(body: Report, request: Request):
        with db.connection(write=True) as conn:
            user = accounts.current_user(conn, session_token(request))
            if user["uid"] != body.uid:
                raise InvalidRequest("只能为自己报分", 403)
            # Compare and replace under the same write transaction. Missing and
            # intentionally empty reports are distinct. Older clients omit previous.
            if "previous" in body.model_fields_set:
                saved = db.submissions(conn, user["uid"]).get(body.date)
                if saved != body.previous:
                    raise InvalidRequest("报分已在其他页面更新，请重新加载后核对", 409)
            return db.update_user_gacha(conn, user["uid"], item_ids(body.value), body.date)

    @router.get("/pending")
    def pending():
        with db.connection() as conn:
            return db.pending(conn)

    @router.post("/updateAdTime/")
    def update_date(id: int, date: date):
        if id not in (1, 2):
            raise InvalidRequest("日期类型无效")
        with db.connection(write=True) as conn:
            conn.execute("UPDATE adtime SET key=? WHERE id=?", (date.isoformat(), id))
        return {"id": id, "new_date": date}

    @router.post("/scoreUpdate/")
    def update_tier(body: Tier):
        return db.update_scores(item_ids(body.value), body.key)

    @router.get("/sync")
    def sync_status():
        return sync.status()

    @router.post("/updateItem/", status_code=202)
    def refresh_items(background: BackgroundTasks):
        if sync.begin():
            background.add_task(sync.run)
        return sync.status()

    @router.post("/insertCustom/")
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

    @router.post("/delCustom/")
    def delete_item(id: str):
        return db.delete_custom_item(id)

    app.include_router(router)
    return db
