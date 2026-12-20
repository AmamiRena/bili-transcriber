"""Translate the summary, mind map or quiz."""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from transcriber.ai import AI_SECTIONS
from transcriber.ai.translation import language_key, translate_section
from transcriber.config import DEFAULT_TARGET_LANGUAGE, DEFAULT_TRANSLATION_MODEL, MAX_LANGUAGE_NAME
from transcriber.storage import load_record, update_ai

router = APIRouter()


class TranslateRequest(BaseModel):
    language: str = DEFAULT_TARGET_LANGUAGE
    model: str = DEFAULT_TRANSLATION_MODEL


@router.post("/api/transcripts/{key}/ai/{kind}/translate")
def translate_ai_section(
    key: str, kind: Literal["summary", "mindmap", "quiz"], req: TranslateRequest
) -> dict[str, Any]:
    language = " ".join(req.language.split()) or DEFAULT_TARGET_LANGUAGE
    if len(language) > MAX_LANGUAGE_NAME:
        raise HTTPException(status_code=400, detail=f"Language must be {MAX_LANGUAGE_NAME} characters or fewer.")
    record = load_record(key)
    section = record.get("ai", {}).get(kind)
    if not section:
        raise HTTPException(status_code=409, detail="Create this section before translating it.")

    translation = translate_section(
        section, AI_SECTIONS[kind].map_texts, record.get("title", ""), language, req.model
    )

    def save(ai: dict[str, Any]) -> None:
        current = ai.get(kind, {})
        if current.get("created_at") != section["created_at"]:
            raise HTTPException(status_code=409, detail="This section was regenerated in the meantime. Translate it again.")
        # Kept inside the section, so regenerating the section drops its translations.
        current.setdefault("translations", {})[language_key(language)] = translation

    update_ai(record, save)
    return translation
