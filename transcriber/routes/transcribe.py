"""Turn a video link into a saved transcript."""

from __future__ import annotations

import json
import os
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from transcriber.audio import download_and_normalize_audio, require_ffmpeg, split_audio_chunks
from transcriber.config import DEFAULT_MODEL
from transcriber.links import parse_video_url
from transcriber.openrouter import MODEL_SLUG_RE, call_openrouter_stt, get_api_key
from transcriber.storage import attach_media_info, media_path, save_record, transcript_path
from transcriber.subtitles import try_fetch_cc_subtitles, try_fetch_youtube_captions

router = APIRouter()

ALLOWED_BROWSERS = {"", "chrome", "firefox", "edge", "safari", "brave", "chromium"}


class TranscribeRequest(BaseModel):
    url: str
    model: str = DEFAULT_MODEL
    language: str | None = None  # None: "zh" for Bilibili, auto-detect for YouTube
    use_cc_first: bool = True
    overwrite: bool = False
    cookies_browser: str = ""


@router.post("/api/transcribe")
def transcribe(req: TranscribeRequest) -> dict[str, Any]:
    try:
        parsed = parse_video_url(req.url)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    key = parsed["key"]
    t_path = transcript_path(key)
    m_path = media_path(key)

    if t_path.exists() and not req.overwrite:
        existing = json.loads(t_path.read_text(encoding="utf-8"))
        return {"cached": True, "transcript": attach_media_info(existing)}

    model = req.model.strip() or DEFAULT_MODEL
    if not MODEL_SLUG_RE.match(model):
        raise HTTPException(status_code=400, detail=f"Invalid model ID. Use the OpenRouter format provider/model, e.g. {DEFAULT_MODEL}.")

    cookies_browser = (req.cookies_browser or os.getenv("YTDLP_COOKIES_FROM_BROWSER", "")).strip().lower()
    if cookies_browser not in ALLOWED_BROWSERS:
        raise HTTPException(status_code=400, detail="Unsupported cookies browser option.")

    is_youtube = parsed["site"] == "youtube"
    if req.language is None:
        language = "" if is_youtube else "zh"
    else:
        language = req.language.strip()
    meta: dict[str, Any] | None = None

    if req.use_cc_first:
        if is_youtube:
            meta, cc_result = try_fetch_youtube_captions(parsed["canonical_url"], language, cookies_browser)
        else:
            meta, cc_result = try_fetch_cc_subtitles(
                parsed["canonical_url"], parsed["has_explicit_p"], cookies_browser
            )
        if cc_result is not None:
            segments, cc_lang = cc_result
            full_text = "\n".join(seg["text"] for seg in segments)
            duration = float((meta or {}).get("duration") or (segments[-1]["end"] if segments else 0.0))
            record = {
                "key": key,
                "site": parsed["site"],
                "video_id": parsed["video_id"],
                "part": parsed["part"],
                "title": (meta or {}).get("title") or key,
                "source_url": parsed["canonical_url"],
                "uploader": (meta or {}).get("uploader") or "",
                "duration": round(duration, 2),
                "source": "cc",
                "model": f"cc:{cc_lang}",
                "language": cc_lang,
                "chunks": 0,
                "total_cost": 0.0,
                "created_at": datetime.now(timezone.utc).isoformat(),
                "text": full_text,
                "segments": segments,
            }
            save_record(record)
            return {"cached": False, "transcript": attach_media_info(record)}

    api_key = get_api_key()
    if not api_key:
        raise HTTPException(
            status_code=400,
            detail="OPENROUTER_API_KEY is not set in .env (and no CC subtitles were used).",
        )

    require_ffmpeg()

    try:
        dl_meta, duration = download_and_normalize_audio(
            parsed["canonical_url"], parsed["has_explicit_p"], m_path, cookies_browser
        )
        meta = dl_meta or meta or {}
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Download failed: {exc}") from exc

    all_segments: list[dict[str, Any]] = []
    full_texts: list[str] = []
    total_cost = 0.0
    used_formats: set[str] = set()

    with tempfile.TemporaryDirectory(prefix="bili_chunks_") as chunk_tmp:
        try:
            chunks = split_audio_chunks(m_path, duration, Path(chunk_tmp))
            for chunk_path, offset, chunk_dur in chunks:
                payload, fmt = call_openrouter_stt(chunk_path, model, language, api_key)
                used_formats.add(fmt)

                usage = payload.get("usage") or {}
                total_cost += float(usage.get("cost") or 0.0)

                chunk_text = str(payload.get("text") or "").strip()
                if chunk_text:
                    full_texts.append(chunk_text)

                raw_segs = payload.get("segments")
                if isinstance(raw_segs, list) and raw_segs:
                    for seg in raw_segs:
                        text = str(seg.get("text") or "").strip()
                        if not text:
                            continue
                        all_segments.append(
                            {
                                "start": round(offset + float(seg.get("start") or 0.0), 2),
                                "end": round(offset + float(seg.get("end") or 0.0), 2),
                                "text": text,
                            }
                        )
                elif chunk_text:
                    all_segments.append(
                        {
                            "start": round(offset, 2),
                            "end": round(offset + chunk_dur, 2),
                            "text": chunk_text,
                        }
                    )
        except Exception as exc:
            raise HTTPException(status_code=502, detail=str(exc)) from exc

    record = {
        "key": key,
        "site": parsed["site"],
        "video_id": parsed["video_id"],
        "part": parsed["part"],
        "title": (meta or {}).get("title") or key,
        "source_url": parsed["canonical_url"],
        "uploader": (meta or {}).get("uploader") or "",
        "duration": round(duration, 2),
        "source": "openrouter",
        "model": model,
        "response_formats": sorted(used_formats),
        "language": language or "auto",
        "chunks": len(chunks),
        "total_cost": round(total_cost, 6),
        "created_at": datetime.now(timezone.utc).isoformat(),
        "text": "\n\n".join(full_texts) if full_texts else "\n".join(s["text"] for s in all_segments),
        "segments": all_segments,
    }
    save_record(record)
    return {"cached": False, "transcript": attach_media_info(record)}
