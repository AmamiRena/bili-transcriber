"""HTTP calls to OpenRouter: speech-to-text and chat."""

from __future__ import annotations

import os
import re
from collections.abc import Callable
from pathlib import Path
from typing import Any

import requests
from fastapi import HTTPException

from transcriber.config import LLM_MAX_TOKENS, OPENROUTER_CHAT_URL, OPENROUTER_STT_URL

MODEL_SLUG_RE = re.compile(r"^[a-zA-Z0-9._-]+/[a-zA-Z0-9._:-]+$")


def get_api_key() -> str:
    return os.getenv("OPENROUTER_API_KEY", "").strip()


def call_openrouter_stt(
    chunk_path: Path,
    model: str,
    language: str,
    api_key: str,
) -> tuple[dict[str, Any], str]:
    headers = {
        "Authorization": f"Bearer {api_key}",
        "X-Title": "Bilibili & YouTube Transcriber",
    }

    def _post(response_format: str, with_granularities: bool) -> requests.Response:
        form: list[tuple[str, str]] = [
            ("model", model),
            ("response_format", response_format),
        ]
        if with_granularities:
            form.append(("timestamp_granularities[]", "segment"))
        if language:
            form.append(("language", language))
        with chunk_path.open("rb") as audio_file:
            return requests.post(
                OPENROUTER_STT_URL,
                headers=headers,
                data=form,
                files={"file": (chunk_path.name, audio_file, "audio/mpeg")},
                timeout=(15, 90),
            )

    try:
        resp = _post("verbose_json", with_granularities=True)
        used_format = "verbose_json"
        if resp.status_code == 400:
            err_low = resp.text.lower()
            if "timestamp_granularit" in err_low:
                resp = _post("verbose_json", with_granularities=False)
            if resp.status_code == 400 and (
                "verbose_json" in resp.text.lower() or "response_format" in resp.text.lower()
            ):
                resp = _post("json", with_granularities=False)
                used_format = "json"
    except requests.exceptions.Timeout as exc:
        raise RuntimeError(
            "OpenRouter transcription timed out. Try a faster model such as openai/whisper-large-v3-turbo or qwen/qwen3-asr-0.6b."
        ) from exc
    except requests.RequestException as exc:
        raise RuntimeError(f"OpenRouter network error: {exc}") from exc

    if resp.status_code != 200:
        raise RuntimeError(f"OpenRouter HTTP {resp.status_code}: {resp.text[:500]}")

    return resp.json(), used_format


def call_openrouter_chat(
    system_prompt: str,
    user_content: str,
    model: str,
    json_output: bool,
    charge: Callable[[float], None] | None = None,
) -> tuple[str, float]:
    """Return (reply text, cost in USD). charge gets the cost as soon as it is known, also for a reply that
    turns out to be unusable, since OpenRouter bills it anyway."""
    api_key = get_api_key()
    if not api_key:
        raise HTTPException(status_code=400, detail="OPENROUTER_API_KEY is not set in .env.")

    body: dict[str, Any] = {
        "model": model,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_content},
        ],
        "max_tokens": LLM_MAX_TOKENS,
    }
    if json_output:
        body["response_format"] = {"type": "json_object"}

    def _post() -> requests.Response:
        return requests.post(
            OPENROUTER_CHAT_URL,
            headers={"Authorization": f"Bearer {api_key}", "X-Title": "Bilibili & YouTube Transcriber"},
            json=body,
            timeout=(15, 240),
        )

    try:
        resp = _post()
        if resp.status_code == 400 and json_output and "response_format" in resp.text.lower():
            del body["response_format"]  # not every model supports it; the prompt asks for JSON anyway
            resp = _post()
    except requests.exceptions.Timeout as exc:
        raise RuntimeError("OpenRouter timed out. Try again or use a faster AI model.") from exc
    except requests.RequestException as exc:
        raise RuntimeError(f"OpenRouter network error: {exc}") from exc

    try:
        payload = resp.json()
    except ValueError:
        payload = {}
    cost = float((payload.get("usage") or {}).get("cost") or 0.0)
    if charge and cost:
        charge(cost)
    choice = (payload.get("choices") or [{}])[0]
    # A provider failure can arrive as HTTP 200 with an error in the body.
    error = payload.get("error") or choice.get("error")
    if resp.status_code != 200 or error:
        message = error.get("message") if isinstance(error, dict) else error
        raise RuntimeError(f"OpenRouter error ({resp.status_code}): {message or resp.text[:300]}")
    if choice.get("finish_reason") == "length":
        raise RuntimeError("The AI model's reply was cut off. Try again or use another AI model.")

    content = str((choice.get("message") or {}).get("content") or "").strip()
    if not content:
        raise RuntimeError("The AI model returned an empty reply. Try again or use another AI model.")
    return content, cost
