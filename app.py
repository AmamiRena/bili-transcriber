"""Starts the app. The backend is in transcriber/, the page in static/."""

from __future__ import annotations

from typing import Any

import uvicorn
from fastapi import FastAPI, Response
from fastapi.staticfiles import StaticFiles

from transcriber.config import HOST, PORT, STATIC_DIR
from transcriber.routes import ROUTERS


class FreshStaticFiles(StaticFiles):
    """Makes the browser check for changes, so an update never mixes old and new files."""

    def file_response(self, *args: Any, **kwargs: Any) -> Response:
        response = super().file_response(*args, **kwargs)
        response.headers["Cache-Control"] = "no-cache"
        return response


app = FastAPI(title="Bilibili & YouTube Transcriber (OpenRouter)")
for router in ROUTERS:
    app.include_router(router)
app.mount("/static", FreshStaticFiles(directory=STATIC_DIR), name="static")

if __name__ == "__main__":
    uvicorn.run("app:app", host=HOST, port=PORT, reload=False)
