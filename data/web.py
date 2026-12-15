"""Serve only Dog King plus the compiled React app from one origin."""

from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException

from dog_api import install_dogking


class WebFiles(StaticFiles):
    async def get_response(self, path, scope):
        try:
            return await super().get_response(path, scope)
        except HTTPException as exc:
            if exc.status_code != 404 or path.startswith("dogking/") or Path(path).suffix:
                raise
            return FileResponse(
                Path(self.directory) / "index.html", headers={"Cache-Control": "no-cache"}
            )


app = FastAPI()
install_dogking(app)
app.mount("/", WebFiles(directory=Path(__file__).resolve().parents[1] / "build", html=True))
