"""yt-dlp options shared by the subtitle and audio downloads."""

from __future__ import annotations

from typing import Any


def ydl_base_opts(has_explicit_p: bool, cookies_browser: str) -> dict[str, Any]:
    opts: dict[str, Any] = {
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        # YouTube needs a JavaScript runtime; yt-dlp only looks for Deno by default.
        "js_runtimes": {"deno": {}, "node": {}},
    }
    if not has_explicit_p:
        opts["playlist_items"] = "1"
    if cookies_browser:
        opts["cookiesfrombrowser"] = (cookies_browser,)
    return opts


def extract_meta(info: dict[str, Any]) -> dict[str, Any]:
    if info.get("_type") == "playlist" and info.get("entries"):
        entry = next((e for e in info["entries"] if e), None)
        if entry:
            return entry
    return info
