"""Recognise Bilibili and YouTube links and turn them into canonical URLs and transcript keys."""

from __future__ import annotations

import re
from typing import Any
from urllib.parse import parse_qs, urljoin, urlparse

import requests

VIDEO_PATH_RE = re.compile(r"^/video/(BV[0-9A-Za-z]+|av\d+)/?$")
BILIBILI_HOSTS = {"www.bilibili.com", "m.bilibili.com", "bilibili.com"}
BILIBILI_SHORT_HOST = "b23.tv"
# ASCII only, so a link ends where surrounding Chinese share text begins.
URL_IN_TEXT_RE = re.compile(r"https?://[A-Za-z0-9\-._~:/?#\[\]@!$&'()*+,;=%]+", re.IGNORECASE)
YOUTUBE_HOSTS = {"youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"}
YOUTUBE_ID_RE = re.compile(r"[0-9A-Za-z_-]{11}")
YOUTUBE_PATH_RE = re.compile(r"^/(?:shorts|live|embed)/([^/]+)/?$")


def parse_bilibili_url(raw_url: str) -> dict[str, Any]:
    cleaned = raw_url.strip()
    parsed = urlparse(cleaned)

    if parsed.scheme not in ("http", "https"):
        raise ValueError("URL must start with https://")
    if parsed.username is not None or parsed.password is not None or parsed.port is not None:
        raise ValueError("URL must be a standard Bilibili link without credentials or custom ports.")
    if (parsed.hostname or "").lower() not in BILIBILI_HOSTS:
        raise ValueError("Only Bilibili URLs are allowed.")

    match = VIDEO_PATH_RE.match(parsed.path)
    if not match:
        raise ValueError("URL path must match /video/BV... or /video/av...")

    video_id = match.group(1)
    p_values = parse_qs(parsed.query).get("p")
    has_explicit_p = False
    part = 1
    if p_values and p_values[0].strip():
        raw_p = p_values[0].strip()
        if not raw_p.isdigit() or int(raw_p) < 1:
            raise ValueError("Query parameter 'p' must be a positive integer.")
        part = int(raw_p)
        has_explicit_p = True

    canonical_url = (
        f"https://www.bilibili.com/video/{video_id}?p={part}"
        if has_explicit_p
        else f"https://www.bilibili.com/video/{video_id}"
    )
    return {
        "site": "bilibili",
        "video_id": video_id,
        "part": part,
        "has_explicit_p": has_explicit_p,
        "canonical_url": canonical_url,
        "key": f"{video_id}_p{part}",
    }


def parse_youtube_url(raw_url: str) -> dict[str, Any]:
    parsed = urlparse(raw_url.strip())
    if parsed.scheme not in ("http", "https"):
        raise ValueError("URL must start with https://")
    if parsed.username is not None or parsed.password is not None or parsed.port is not None:
        raise ValueError("URL must be a standard YouTube link without credentials or custom ports.")

    host = (parsed.hostname or "").lower()
    if host == "youtu.be":
        video_id = parsed.path.strip("/")
    elif host in YOUTUBE_HOSTS:
        if parsed.path.rstrip("/") == "/watch":
            video_id = parse_qs(parsed.query).get("v", [""])[0]
        else:
            match = YOUTUBE_PATH_RE.match(parsed.path)
            video_id = match.group(1) if match else ""
    else:
        raise ValueError("Only YouTube URLs are allowed.")

    if not YOUTUBE_ID_RE.fullmatch(video_id):
        raise ValueError("YouTube URL must link to a single video (watch?v=..., youtu.be/..., /shorts/... or /live/...).")

    # Rebuilding the URL drops playlist, timestamp and tracking parameters.
    return {
        "site": "youtube",
        "video_id": video_id,
        "part": 1,
        "has_explicit_p": False,
        "canonical_url": f"https://www.youtube.com/watch?v={video_id}",
        "key": f"yt_{video_id}",
    }


def extract_video_url(raw: str) -> str:
    """Pick the video link out of pasted share text such as "[Title-bilibili] https://b23.tv/xxxx"."""
    urls = [u.rstrip(".,;:!?'()[]") for u in URL_IN_TEXT_RE.findall(raw)]
    supported = BILIBILI_HOSTS | YOUTUBE_HOSTS | {BILIBILI_SHORT_HOST, "youtu.be"}
    for url in urls:
        if _hostname(url) in supported:
            return url
    return urls[0] if urls else raw.strip()


def _hostname(url: str) -> str:
    try:
        return (urlparse(url).hostname or "").lower()
    except ValueError:  # e.g. unbalanced brackets in the host
        return ""


def resolve_bilibili_short_url(url: str) -> str:
    """Follow a b23.tv link to the Bilibili page it points to, never requesting any other host."""
    parsed = urlparse(url)
    if parsed.username is not None or parsed.password is not None or parsed.port is not None:
        raise ValueError("URL must be a standard b23.tv link without credentials or custom ports.")
    for _ in range(3):
        try:
            resp = requests.get(url, allow_redirects=False, timeout=(10, 15))
        except requests.RequestException as exc:
            raise ValueError("Could not reach b23.tv to open the short link. Try again or paste the full URL.") from exc
        location = resp.headers.get("Location")
        if not location:
            break
        url = urljoin(url, location)
        host = _hostname(url)
        if host in BILIBILI_HOSTS:
            if not VIDEO_PATH_RE.match(urlparse(url).path):
                raise ValueError("This b23.tv link does not point to a Bilibili video.")
            return url
        if host != BILIBILI_SHORT_HOST:
            raise ValueError("This b23.tv link does not point to a Bilibili video.")
    raise ValueError("This b23.tv short link is invalid or has expired.")


def parse_video_url(raw_url: str) -> dict[str, Any]:
    url = extract_video_url(raw_url)
    host = _hostname(url)
    if host == BILIBILI_SHORT_HOST:
        url = resolve_bilibili_short_url(url)
        host = _hostname(url)
    if host == "youtu.be" or host in YOUTUBE_HOSTS:
        return parse_youtube_url(url)
    if host in BILIBILI_HOSTS:
        return parse_bilibili_url(url)
    raise ValueError("Only Bilibili (including b23.tv) and YouTube video URLs are supported.")
