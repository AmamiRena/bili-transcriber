"""The page itself and the settings it starts with."""

from __future__ import annotations

import os
from typing import Any

from fastapi import APIRouter
from fastapi.responses import FileResponse

from transcriber.config import (
    DEFAULT_LLM_MODEL,
    DEFAULT_MODEL,
    DEFAULT_TARGET_LANGUAGE,
    DEFAULT_TRANSLATION_MODEL,
    MAX_LANGUAGE_NAME,
    PORT,
    STATIC_DIR,
)
from transcriber.openrouter import get_api_key

router = APIRouter()


@router.get("/")
def serve_index() -> FileResponse:
    return FileResponse(STATIC_DIR / "index.html")


@router.get("/api/config")
def get_config() -> dict[str, Any]:
    return {
        "default_model": DEFAULT_MODEL,
        "default_llm_model": DEFAULT_LLM_MODEL,
        "default_translation_model": DEFAULT_TRANSLATION_MODEL,
        "default_target_language": DEFAULT_TARGET_LANGUAGE,
        "max_language_name": MAX_LANGUAGE_NAME,
        "api_key_configured": bool(get_api_key()),
        "default_cookies_browser": os.getenv("YTDLP_COOKIES_FROM_BROWSER", "").strip().lower(),
        "port": PORT,
    }
