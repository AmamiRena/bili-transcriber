"""Read and write transcripts, their audio files and folders under data/."""

from __future__ import annotations

import json
import os
import re
import threading
from collections.abc import Callable
from pathlib import Path
from typing import Any

from fastapi import HTTPException

from transcriber.config import FOLDERS_PATH, MAX_FOLDER_NAME, MEDIA_DIR, TRANSCRIPTS_DIR

KEY_RE = re.compile(r"^(?:(?:BV[0-9A-Za-z]+|av\d+)_p[1-9]\d*|yt_[0-9A-Za-z_-]{11})$")

# Endpoints run in a thread pool; these guard read-modify-write cycles on the JSON files.
transcripts_lock = threading.Lock()
folders_lock = threading.Lock()


def validate_key(key: str) -> str:
    if not KEY_RE.match(key):
        raise HTTPException(status_code=400, detail="Invalid transcript key.")
    return key


def transcript_path(key: str) -> Path:
    return TRANSCRIPTS_DIR / f"{key}.json"


def media_path(key: str) -> Path:
    return MEDIA_DIR / f"{key}.mp3"


def write_json(path: Path, data: Any) -> None:
    # Replace atomically so a concurrent reader never sees a half-written file.
    staged = path.with_suffix(".json.tmp")
    staged.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(staged, path)


def save_record(record: dict[str, Any]) -> None:
    with transcripts_lock:
        write_json(transcript_path(record["key"]), record)


def load_record(key: str) -> dict[str, Any]:
    validate_key(key)
    t_path = transcript_path(key)
    if not t_path.exists():
        raise HTTPException(status_code=404, detail="Transcript not found.")
    return json.loads(t_path.read_text(encoding="utf-8"))


def update_ai(source: dict[str, Any], change: Callable[[dict[str, Any]], None]) -> None:
    """Apply a change to the saved record's "ai" data, unless the transcript was replaced meanwhile."""
    with transcripts_lock:
        record = load_record(source["key"])
        if record.get("created_at") != source.get("created_at"):
            raise HTTPException(status_code=409, detail="The transcript was replaced in the meantime. Try again.")
        change(record.setdefault("ai", {}))
        write_json(transcript_path(record["key"]), record)


def attach_media_info(record: dict[str, Any]) -> dict[str, Any]:
    key = record["key"]
    mp3 = media_path(key)
    exists = mp3.exists()
    media_bytes = mp3.stat().st_size if exists else 0
    return {
        **record,
        "media_exists": exists,
        "media_bytes": media_bytes,
    }


def summary_item(record: dict[str, Any]) -> dict[str, Any]:
    enriched = attach_media_info(record)
    return {
        "key": enriched["key"],
        "site": enriched.get("site", "bilibili"),
        "video_id": enriched["video_id"],
        "part": enriched["part"],
        "title": enriched.get("title", enriched["key"]),
        "source_url": enriched.get("source_url", ""),
        "duration": enriched.get("duration", 0.0),
        "source": enriched.get("source", "openrouter"),
        "model": enriched.get("model", ""),
        "language": enriched.get("language", ""),
        "total_cost": enriched.get("total_cost", 0.0),
        "segment_count": len(enriched.get("segments", [])),
        "media_exists": enriched["media_exists"],
        "media_bytes": enriched["media_bytes"],
        "created_at": enriched.get("created_at", ""),
    }


def load_folders() -> dict[str, Any]:
    """Return {"folders": [{"id", "name"}], "assignments": {transcript key: folder id}}."""
    if not FOLDERS_PATH.exists():
        return {"folders": [], "assignments": {}}
    return json.loads(FOLDERS_PATH.read_text(encoding="utf-8"))


def clean_folder_name(raw: str, folders: list[dict[str, str]], own_id: str = "") -> str:
    name = " ".join(raw.split())
    if not name:
        raise HTTPException(status_code=400, detail="Folder name cannot be empty.")
    if len(name) > MAX_FOLDER_NAME:
        raise HTTPException(status_code=400, detail=f"Folder name must be {MAX_FOLDER_NAME} characters or fewer.")
    if any(f["name"].casefold() == name.casefold() and f["id"] != own_id for f in folders):
        raise HTTPException(status_code=409, detail=f'A folder named "{name}" already exists.')
    return name


def find_folder(data: dict[str, Any], folder_id: str) -> dict[str, str]:
    for folder in data["folders"]:
        if folder["id"] == folder_id:
            return folder
    raise HTTPException(status_code=404, detail="Folder not found.")
