"""Fetch existing captions, parse their formats, and write SRT."""

from __future__ import annotations

import json
import re
import tempfile
from pathlib import Path
from typing import Any

from yt_dlp import YoutubeDL

from transcriber.ytdlp import extract_meta, ydl_base_opts


def _parse_ts(ts: str) -> float:
    parts = ts.strip().replace(",", ".").split(":")
    if len(parts) == 3:
        return int(parts[0]) * 3600 + int(parts[1]) * 60 + float(parts[2])
    if len(parts) == 2:
        return int(parts[0]) * 60 + float(parts[1])
    return float(parts[0])


def _format_srt_time(seconds: float) -> str:
    total_ms = max(0, round(seconds * 1000))
    hours, rem = divmod(total_ms, 3_600_000)
    minutes, rem = divmod(rem, 60_000)
    secs, ms = divmod(rem, 1000)
    return f"{hours:02d}:{minutes:02d}:{secs:02d},{ms:03d}"


def build_srt(segments: list[dict[str, Any]]) -> str:
    blocks: list[str] = []
    for idx, seg in enumerate(segments, start=1):
        text = str(seg.get("text", "")).strip()
        if not text:
            continue
        start = _format_srt_time(float(seg.get("start", 0.0)))
        end = _format_srt_time(max(float(seg.get("end", 0.0)), float(seg.get("start", 0.0))))
        blocks.append(f"{idx}\n{start} --> {end}\n{text}")
    return "\n\n".join(blocks) + ("\n" if blocks else "")


def _parse_srt_or_vtt(content: str) -> list[dict[str, Any]]:
    segments: list[dict[str, Any]] = []
    ts_re = re.compile(r"((?:\d{1,2}:)?\d{2}:\d{2}[,.]\d{1,3})\s*-->\s*((?:\d{1,2}:)?\d{2}:\d{2}[,.]\d{1,3})")
    blocks = re.split(r"\r?\n\r?\n+", content.strip())
    for block in blocks:
        lines = [ln.strip() for ln in block.splitlines() if ln.strip()]
        if not lines:
            continue
        ts_idx = next((i for i, ln in enumerate(lines) if "-->" in ln), None)
        if ts_idx is None:
            continue
        m = ts_re.search(lines[ts_idx])
        if not m:
            continue
        text = " ".join(re.sub(r"<[^>]+>", "", ln).strip() for ln in lines[ts_idx + 1 :])
        text = re.sub(r"\s+", " ", text).strip()
        if not text:
            continue
        segments.append(
            {
                "start": round(_parse_ts(m.group(1)), 2),
                "end": round(_parse_ts(m.group(2)), 2),
                "text": text,
            }
        )
    return segments


def _parse_bili_json_subs(content: str) -> list[dict[str, Any]]:
    payload = json.loads(content)
    body = payload.get("body")
    if not isinstance(body, list):
        return []
    segments: list[dict[str, Any]] = []
    for item in body:
        text = str(item.get("content", "")).strip()
        if not text:
            continue
        segments.append(
            {
                "start": round(float(item.get("from", 0.0)), 2),
                "end": round(float(item.get("to", 0.0)), 2),
                "text": text,
            }
        )
    return segments


def _parse_youtube_json3(content: str) -> list[dict[str, Any]]:
    segments: list[dict[str, Any]] = []
    for event in json.loads(content).get("events") or []:
        text = "".join(str(seg.get("utf8") or "") for seg in event.get("segs") or [])
        text = re.sub(r"\s+", " ", text).strip()
        if not text:
            continue
        start = float(event.get("tStartMs") or 0) / 1000
        end = start + float(event.get("dDurationMs") or 0) / 1000
        # Auto captions stay on screen while the next line appears; trim so segments don't overlap.
        if segments and segments[-1]["end"] > start:
            segments[-1]["end"] = round(start, 2)
        segments.append({"start": round(start, 2), "end": round(end, 2), "text": text})
    return segments


def _pick_youtube_captions(info: dict[str, Any], language: str) -> tuple[str, str] | None:
    """Return (language label, json3 URL) for captions in the spoken language, or None.

    Uploader captions win over auto-generated ones. Translations are never used: most videos list
    100+ machine-translated tracks, and only the "<lang>-orig" auto track matches the audio.
    """

    def base(lang: str) -> str:
        low = lang.lower().split("-")[0]
        return {"iw": "he"}.get(low, low)

    manual = info.get("subtitles") or {}
    auto = {
        lang: tracks
        for lang, tracks in (info.get("automatic_captions") or {}).items()
        if lang.endswith("-orig")
    }
    manual_langs = [lang for lang in manual if lang != "live_chat"]
    target = language or info.get("language") or next(iter(auto), "").removesuffix("-orig")
    if not target and len(manual_langs) == 1:
        target = manual_langs[0]
    if not target:
        return None

    for tracks_by_lang, langs in ((manual, manual_langs), (auto, list(auto))):
        matches = [lang for lang in langs if base(lang) == base(target)]
        # An exact match (e.g. zh-TW) beats another variant of the same language.
        matches.sort(key=lambda lang: lang.lower().removesuffix("-orig") != target.lower())
        for lang in matches:
            for track in tracks_by_lang[lang]:
                if track.get("ext") == "json3" and track.get("url"):
                    label = f"{lang.removesuffix('-orig')} (auto)" if tracks_by_lang is auto else lang
                    return label, track["url"]
    return None


def _lang_priority(lang: str) -> tuple[int, str]:
    low = lang.lower()
    preferred = [
        "zh-cn",
        "zh-hans",
        "zh",
        "ai-zh",
        "zh-tw",
        "zh-hant",
        "zh-hk",
        "en",
        "en-us",
    ]
    for i, tag in enumerate(preferred):
        if low == tag:
            return (i, low)
    if low.startswith("zh"):
        return (10, low)
    if low.startswith("en"):
        return (11, low)
    return (99, low)


def try_fetch_cc_subtitles(
    canonical_url: str,
    has_explicit_p: bool,
    cookies_browser: str,
) -> tuple[dict[str, Any] | None, tuple[list[dict[str, Any]], str] | None]:
    meta: dict[str, Any] | None = None
    with tempfile.TemporaryDirectory(prefix="bili_sub_") as tmp_str:
        tmp = Path(tmp_str)
        opts = ydl_base_opts(has_explicit_p, cookies_browser)
        opts.update(
            {
                "skip_download": True,
                "writesubtitles": True,
                "subtitleslangs": ["all", "-danmaku"],
                "outtmpl": str(tmp / "sub.%(ext)s"),
            }
        )
        try:
            with YoutubeDL(opts) as ydl:
                info = ydl.extract_info(canonical_url, download=True)
                meta = extract_meta(info)
        except Exception:
            return meta, None

        candidates: list[tuple[tuple[int, str], str, Path]] = []
        for file_path in tmp.iterdir():
            if not file_path.is_file():
                continue
            ext = file_path.suffix.lower()
            if ext not in {".srt", ".vtt", ".json"}:
                continue
            if "danmaku" in file_path.name.lower():
                continue
            # Typical pattern: sub.<lang>.<ext>
            stem_parts = file_path.stem.split(".")
            lang = stem_parts[-1] if len(stem_parts) > 1 else "unknown"
            candidates.append((_lang_priority(lang), lang, file_path))

        candidates.sort(key=lambda item: item[0])
        for _, lang, file_path in candidates:
            try:
                raw = file_path.read_text(encoding="utf-8-sig")
                segs = (
                    _parse_bili_json_subs(raw)
                    if file_path.suffix.lower() == ".json"
                    else _parse_srt_or_vtt(raw)
                )
                if segs:
                    return meta, (segs, lang)
            except Exception:
                continue
    return meta, None


def try_fetch_youtube_captions(
    canonical_url: str,
    language: str,
    cookies_browser: str,
) -> tuple[dict[str, Any] | None, tuple[list[dict[str, Any]], str] | None]:
    meta: dict[str, Any] | None = None
    opts = ydl_base_opts(False, cookies_browser)
    opts["ignore_no_formats_error"] = True  # captions can exist even when no stream is playable
    try:
        with YoutubeDL(opts) as ydl:
            meta = ydl.extract_info(canonical_url, download=False)
            picked = _pick_youtube_captions(meta, language)
            if picked is None:
                return meta, None
            label, url = picked
            with ydl.urlopen(url) as resp:
                segments = _parse_youtube_json3(resp.read().decode("utf-8"))
            return meta, ((segments, label) if segments else None)
    except Exception:
        return meta, None
