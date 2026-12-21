"""Translate the transcript, or the summary, mind map or quiz.

Idempotent (see transcriber/idempotency.py): a translation that exists is returned without calling the model.
"""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from transcriber.ai import AI_SECTIONS
from transcriber.ai.translation import language_key, translate_section, translate_transcript
from transcriber.config import DEFAULT_TARGET_LANGUAGE, DEFAULT_TRANSLATION_MODEL, MAX_LANGUAGE_NAME
from transcriber.idempotency import run_once
from transcriber.storage import add_cost, load_record, update_ai

router = APIRouter()


class TranslateRequest(BaseModel):
    language: str = DEFAULT_TARGET_LANGUAGE
    model: str = DEFAULT_TRANSLATION_MODEL


def clean_language(raw: str) -> str:
    language = " ".join(raw.split()) or DEFAULT_TARGET_LANGUAGE
    if len(language) > MAX_LANGUAGE_NAME:
        raise HTTPException(status_code=400, detail=f"Language must be {MAX_LANGUAGE_NAME} characters or fewer.")
    return language


@router.post("/api/transcripts/{key}/translate")
def translate_transcript_text(key: str, req: TranslateRequest) -> dict[str, Any]:
    language = clean_language(req.language)

    def work() -> dict[str, Any]:
        record = load_record(key)
        # Stored like a section's translations. Replacing the transcript drops them along with its "ai" data.
        saved = record.get("ai", {}).get("transcript", {}).get("translations", {}).get(language_key(language))
        if saved:
            return saved
        translation = translate_transcript(
            record, language, req.model, charge=lambda cost: add_cost(key, "translation", cost)
        )
        update_ai(
            record,
            lambda ai: ai.setdefault("transcript", {}).setdefault("translations", {}).update(
                {language_key(language): translation}
            ),
        )
        return translation

    return run_once(("translate", key, "transcript", language_key(language)), work)


@router.post("/api/transcripts/{key}/ai/{kind}/translate")
def translate_ai_section(
    key: str, kind: Literal["summary", "mindmap", "quiz"], req: TranslateRequest
) -> dict[str, Any]:
    language = clean_language(req.language)

    def work() -> dict[str, Any]:
        record = load_record(key)
        section = record.get("ai", {}).get(kind)
        if not section:
            raise HTTPException(status_code=409, detail="Create this section before translating it.")
        saved = section.get("translations", {}).get(language_key(language))
        if saved:
            return saved

        translation = translate_section(
            section,
            AI_SECTIONS[kind].map_texts,
            record.get("title", ""),
            language,
            req.model,
            charge=lambda cost: add_cost(key, "translation", cost),
        )

        def save(ai: dict[str, Any]) -> None:
            current = ai.get(kind, {})
            if current.get("created_at") != section["created_at"]:
                raise HTTPException(
                    status_code=409, detail="This section was regenerated in the meantime. Translate it again."
                )
            # Kept inside the section, so regenerating the section drops its translations.
            current.setdefault("translations", {})[language_key(language)] = translation

        update_ai(record, save)
        return translation

    return run_once(("translate", key, kind, language_key(language)), work)
