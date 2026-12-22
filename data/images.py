"""Local, content-addressed item pictures shared by current and archived events."""

import hashlib
import io
import os
import re
import tempfile
from pathlib import Path
from urllib.parse import urlsplit

import requests
from PIL import Image

IMAGE_LIMIT = 5 * 1024 * 1024
IMAGE_PREFIX = "/dogking/images/"
PLACEHOLDER = IMAGE_PREFIX + "unknown.svg"
FILE_NAME = re.compile(r"[0-9a-f]{64}\.(?:jpg|png|webp)")
FORMATS = {"JPEG": "jpg", "PNG": "png", "WEBP": "webp"}


class ImageError(ValueError):
    """A safe, user-facing download or validation error."""


def read_url(url: str, limit: int) -> bytes:
    """Call only with fixed catalog pages or URLs validated by ImageStore."""
    try:
        with requests.get(url, timeout=(6, 15), stream=True, allow_redirects=False) as response:
            if response.status_code != 200:
                raise ImageError(f"来源返回 HTTP {response.status_code}")
            chunks = bytearray()
            for chunk in response.iter_content(65536):
                chunks.extend(chunk)
                if len(chunks) > limit:
                    raise ImageError("文件超过大小限制")
            return bytes(chunks)
    except requests.RequestException as exc:
        raise ImageError("无法连接来源，请稍后重试") from exc


def write_atomic(path: Path, content: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as temp:
        try:
            temp.write(content)
            temp.close()
            os.replace(temp.name, path)
        finally:
            Path(temp.name).unlink(missing_ok=True)


def _digest(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()


class ImageStore:
    def __init__(self, root: Path):
        self.root = root
        self.allowed_hosts = {"img.gamewith.jp"} | {
            host.lower().strip()
            for host in os.getenv("DOGKING_IMAGE_HOSTS", "").split(",")
            if host.strip()
        }

    def _alias(self, url: str) -> Path:
        # Old backups still contain the original URL. The index keeps them
        # usable without writing to the snapshots or contacting the origin.
        return self.root / "index" / _digest(url.encode())

    def file(self, name: str) -> Path | None:
        if not FILE_NAME.fullmatch(name):
            return None
        path = self.root / name
        if path.is_file() and not path.is_symlink() and path.stat().st_size:
            return path
        return None

    def local(self, value: str | None) -> str:
        """Translate a DB value to a safe URL. Never fetch during a read."""
        if not value or not isinstance(value, str) or value == PLACEHOLDER:
            return PLACEHOLDER
        if value.startswith(IMAGE_PREFIX):
            name = value.removeprefix(IMAGE_PREFIX)
        else:
            try:
                name = self._alias(value).read_text(encoding="ascii")
            except (OSError, UnicodeError):
                return PLACEHOLDER
        return IMAGE_PREFIX + name if self.file(name) else PLACEHOLDER

    def save(self, content: bytes) -> str:
        if len(content) > IMAGE_LIMIT:
            raise ImageError("图片不能超过 5 MB")
        try:
            # Some upstream JPEGs have no Content-Type. Check the actual file,
            # reject oversized rasters, and decode before committing anything.
            with Image.open(io.BytesIO(content), formats=list(FORMATS)) as picture:
                if picture.width * picture.height > 12_000_000:
                    raise ImageError("图片分辨率过大")
                if getattr(picture, "is_animated", False):
                    raise ImageError("请选择静态图片")
                ext = FORMATS[picture.format]
                picture.load()
        except (Image.DecompressionBombError, OSError, SyntaxError, OverflowError) as exc:
            raise ImageError("请选择有效的 JPG、PNG 或 WebP 图片") from exc
        name = f"{_digest(content)}.{ext}"
        path = self.file(name)
        if not path or _digest(path.read_bytes()) != name.split(".")[0]:
            write_atomic(self.root / name, content)
        return IMAGE_PREFIX + name

    def download(self, url: str, *, refresh: bool = False) -> str:
        if not refresh:
            cached = self.local(url)
            if cached != PLACEHOLDER:
                return cached
        try:
            parsed = urlsplit(url)
            valid = (
                parsed.scheme == "https"
                and parsed.hostname in self.allowed_hosts
                and parsed.port in (443, None)
                and parsed.username is None
                and parsed.password is None
                and "\\" not in url
                and not any(ch.isspace() for ch in url)
            )
        except ValueError:
            valid = False
        if not valid:
            raise ImageError("图片来源未获允许，请直接上传本地文件")
        local_url = self.save(read_url(url, IMAGE_LIMIT))
        write_atomic(self._alias(url), local_url.removeprefix(IMAGE_PREFIX).encode("ascii"))
        return local_url
