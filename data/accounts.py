"""Account checks and opaque, revocable browser sessions."""

import hashlib
import hmac
import re
import secrets
import time

SESSION_DURATION = 30 * 86400
TAB_DURATION = 12 * 3600
PREFIX = "scrypt$"
HASH_FORMAT = re.compile(r"scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}")


class InvalidRequest(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def hash_password(password, salt=None):
    salt = salt or secrets.token_hex(16)
    key = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=2**14, r=8, p=1)
    return f"{PREFIX}{salt}${key.hex()}"


def _verify(password, stored):
    if not stored or not isinstance(stored, str):
        return False
    if HASH_FORMAT.fullmatch(stored):
        salt = stored.split("$")[1]
        return hmac.compare_digest(hash_password(password, salt).encode(), stored.encode())
    # Only upgrade an original plaintext password after a successful login.
    return hmac.compare_digest(password.encode(), stored.encode())


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def sign_in(conn, name, password, *, register, duration=SESSION_DURATION):
    if not name.strip() or not password.strip():
        raise InvalidRequest("请输入用户名和密码")
    name = name.strip()
    if register:
        if len(name) > 10:
            raise InvalidRequest("用户名最多 10 个字符")
        if conn.execute("SELECT 1 FROM users WHERE name = ?", (name,)).fetchone():
            raise InvalidRequest("用户名已存在，请换一个名字", 409)
        uid = conn.execute(
            "INSERT INTO users(name, psw) VALUES (?, ?)", (name, hash_password(password))
        ).lastrowid
    else:
        # Legacy databases can have duplicate names. Keep their user IDs intact.
        rows = conn.execute("SELECT uid, psw FROM users WHERE name = ? ORDER BY uid", (name,))
        for uid, stored in rows:
            if _verify(password, stored):
                if not HASH_FORMAT.fullmatch(stored):
                    conn.execute(
                        "UPDATE users SET psw = ? WHERE uid = ?", (hash_password(password), uid)
                    )
                break
        else:
            raise InvalidRequest("用户名或密码错误", 401)
    token = secrets.token_urlsafe(32)
    now = int(time.time())
    conn.execute("DELETE FROM dogking_sessions WHERE expires <= ?", (now,))
    conn.execute(
        "INSERT INTO dogking_sessions(token_hash, uid, expires) VALUES (?, ?, ?)",
        (digest(token), uid, now + duration),
    )
    return {"uid": uid, "name": name}, token


def current_user(conn, token, required=True):
    row = (
        token
        and conn.execute(
            """SELECT u.uid, u.name FROM dogking_sessions s JOIN users u ON s.uid = u.uid
           WHERE token_hash = ? AND expires > ?""",
            (digest(token), int(time.time())),
        ).fetchone()
    )
    if row:
        return {"uid": row[0], "name": row[1]}
    if required:
        raise InvalidRequest("登录已过期，请重新登录", 401)
    return None
