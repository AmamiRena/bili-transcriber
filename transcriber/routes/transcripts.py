"""List, open, export and delete transcripts."""

from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import Response

from transcriber.config import FOLDERS_PATH, MEDIA_DIR, TRANSCRIPTS_DIR
from transcriber.storage import (
    attach_media_info,
    folders_lock,
    load_folders,
    load_record,
    media_path,
    summary_item,
    transcript_path,
    transcripts_lock,
    validate_key,
    write_json,
)
from transcriber.subtitles import build_srt

router = APIRouter()


@router.get("/api/transcripts")
def list_transcripts() -> dict[str, Any]:
    folder_data = load_folders()
    items: list[dict[str, Any]] = []
    total_cost = 0.0
    for path in TRANSCRIPTS_DIR.glob("*.json"):
        try:
            record = json.loads(path.read_text(encoding="utf-8"))
            summary = summary_item(record)
            summary["folder_id"] = folder_data["assignments"].get(summary["key"])
            items.append(summary)
            total_cost += float(summary.get("total_cost") or 0.0)
        except Exception:
            continue

    items.sort(key=lambda x: x.get("created_at", ""), reverse=True)
    total_media_bytes = sum(p.stat().st_size for p in MEDIA_DIR.glob("*.mp3") if p.is_file())
    return {
        "items": items,
        "folders": folder_data["folders"],
        "total_media_bytes": total_media_bytes,
        "total_cost": round(total_cost, 6),
    }


@router.get("/api/transcripts/{key}")
def get_transcript(key: str) -> dict[str, Any]:
    return attach_media_info(load_record(key))


@router.get("/api/transcripts/{key}/export")
def export_transcript(key: str, fmt: str = Query("txt", pattern="^(txt|srt|json)$")) -> Response:
    record = load_record(key)

    if fmt == "json":
        content = json.dumps(record, ensure_ascii=False, indent=2)
        media_type = "application/json; charset=utf-8"
    elif fmt == "srt":
        content = build_srt(record.get("segments", []))
        media_type = "application/x-subrip; charset=utf-8"
    else:
        content = record.get("text") or "\n".join(s.get("text", "") for s in record.get("segments", []))
        media_type = "text/plain; charset=utf-8"

    return Response(
        content=content.encode("utf-8"),
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{key}.{fmt}"'},
    )


@router.delete("/api/transcripts/{key}")
def delete_transcript(key: str, delete_media: bool = Query(True)) -> dict[str, Any]:
    validate_key(key)
    t_path = transcript_path(key)
    m_path = media_path(key)
    deleted_transcript = False
    freed_bytes = 0

    with transcripts_lock:
        if t_path.exists():
            t_path.unlink()
            deleted_transcript = True
    with folders_lock:
        folder_data = load_folders()
        if folder_data["assignments"].pop(key, None):
            write_json(FOLDERS_PATH, folder_data)
    if delete_media and m_path.exists():
        freed_bytes = m_path.stat().st_size
        m_path.unlink()

    if not deleted_transcript and freed_bytes == 0:
        raise HTTPException(status_code=404, detail="Transcript not found.")
    return {"key": key, "deleted_transcript": deleted_transcript, "freed_bytes": freed_bytes}
