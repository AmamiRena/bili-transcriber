"""Play and remove downloaded audio."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse

from transcriber.config import MEDIA_DIR
from transcriber.storage import media_path, validate_key

router = APIRouter()


@router.get("/api/media/{key}")
def stream_media(key: str) -> FileResponse:
    validate_key(key)
    m_path = media_path(key)
    if not m_path.exists():
        raise HTTPException(status_code=404, detail="Audio file not found (removed or not downloaded).")
    return FileResponse(m_path, media_type="audio/mpeg", filename=f"{key}.mp3")


@router.delete("/api/transcripts/{key}/media")
def remove_single_media(key: str) -> dict[str, Any]:
    validate_key(key)
    m_path = media_path(key)
    if not m_path.exists():
        return {"key": key, "removed": False, "freed_bytes": 0}
    size = m_path.stat().st_size
    m_path.unlink()
    return {"key": key, "removed": True, "freed_bytes": size}


@router.delete("/api/media")
def remove_all_media() -> dict[str, Any]:
    removed_count = 0
    freed_bytes = 0
    for mp3 in MEDIA_DIR.glob("*.mp3"):
        if mp3.is_file():
            freed_bytes += mp3.stat().st_size
            mp3.unlink()
            removed_count += 1
    return {"removed_count": removed_count, "freed_bytes": freed_bytes}
