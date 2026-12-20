"""Download a video's audio, convert it to MP3 and split it into chunks."""

from __future__ import annotations

import os
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Any

from fastapi import HTTPException
from yt_dlp import YoutubeDL

from transcriber.config import CHUNK_SECONDS
from transcriber.ytdlp import extract_meta, ydl_base_opts

AUDIO_EXTS = {".m4a", ".mp3", ".aac", ".opus", ".webm", ".ogg", ".flac", ".wav", ".mp4"}


def require_ffmpeg() -> None:
    if not shutil.which("ffmpeg") or not shutil.which("ffprobe"):
        raise HTTPException(
            status_code=500,
            detail="FFmpeg and ffprobe must be installed and available on PATH.",
        )


def _ffprobe_duration(path: Path) -> float:
    proc = subprocess.run(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(path),
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    return max(0.0, float(proc.stdout.strip() or 0.0))


def download_and_normalize_audio(
    canonical_url: str,
    has_explicit_p: bool,
    target_mp3: Path,
    cookies_browser: str,
) -> tuple[dict[str, Any], float]:
    with tempfile.TemporaryDirectory(prefix="bili_dl_") as tmp_str:
        tmp = Path(tmp_str)
        opts = ydl_base_opts(has_explicit_p, cookies_browser)
        opts.update(
            {
                "format": "bestaudio/best",
                "outtmpl": str(tmp / "source.%(ext)s"),
                # A running live stream would keep downloading until it ends.
                "match_filter": lambda info, **_: "live" if info.get("is_live") else None,
            }
        )
        with YoutubeDL(opts) as ydl:
            info = ydl.extract_info(canonical_url, download=True)
            meta = extract_meta(info)
        if meta.get("is_live"):
            raise RuntimeError("This is a live stream. Try again after it has ended.")

        candidates = [
            p
            for p in tmp.iterdir()
            if p.is_file() and p.suffix.lower() in AUDIO_EXTS
        ]
        if not candidates:
            raise RuntimeError(
                "No downloadable audio stream found. Try updating yt-dlp or setting browser cookies."
            )
        src_path = max(candidates, key=lambda p: p.stat().st_size)

        tmp_mp3 = tmp / "normalized.mp3"
        proc = subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-i",
                str(src_path),
                "-vn",
                "-ac",
                "1",
                "-ar",
                "16000",
                "-b:a",
                "64k",
                str(tmp_mp3),
            ],
            capture_output=True,
            text=True,
        )
        if proc.returncode != 0 or not tmp_mp3.exists():
            raise RuntimeError(f"FFmpeg audio conversion failed: {proc.stderr[-400:]}")

        # Copy into target directory first so os.replace is atomic even across filesystems
        staged_mp3 = target_mp3.with_suffix(".mp3.tmp")
        try:
            shutil.copy2(tmp_mp3, staged_mp3)
            os.replace(staged_mp3, target_mp3)
        except Exception:
            staged_mp3.unlink(missing_ok=True)
            raise

        duration = _ffprobe_duration(target_mp3)
        return meta, duration


def split_audio_chunks(mp3_path: Path, duration: float, chunk_dir: Path) -> list[tuple[Path, float, float]]:
    file_size = mp3_path.stat().st_size
    if duration <= CHUNK_SECONDS + 5 and file_size <= 20 * 1024 * 1024:
        return [(mp3_path, 0.0, duration)]

    pattern = chunk_dir / "chunk_%03d.mp3"
    proc = subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-i",
            str(mp3_path),
            "-f",
            "segment",
            "-segment_time",
            str(CHUNK_SECONDS),
            "-c",
            "copy",
            str(pattern),
        ],
        capture_output=True,
        text=True,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"FFmpeg chunking failed: {proc.stderr[-400:]}")

    chunk_files = sorted(chunk_dir.glob("chunk_*.mp3"))
    if not chunk_files:
        raise RuntimeError("FFmpeg produced no audio chunks.")

    result: list[tuple[Path, float, float]] = []
    offset = 0.0
    for chunk_file in chunk_files:
        c_dur = _ffprobe_duration(chunk_file)
        result.append((chunk_file, offset, c_dur))
        offset += c_dur
    return result
