"""Generate the summary, mind map and quiz, and grade quiz answers."""

from __future__ import annotations

import json
from typing import Any, Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from transcriber.ai import AI_SECTIONS
from transcriber.ai.common import run_llm, transcript_prompt
from transcriber.ai.quiz import evaluate_prompt, find_question, parse_evaluation
from transcriber.ai.translation import language_key
from transcriber.config import DEFAULT_LLM_MODEL
from transcriber.storage import load_record, update_ai

router = APIRouter()


class AiRequest(BaseModel):
    model: str = DEFAULT_LLM_MODEL


class ValidateAnswerRequest(AiRequest):
    answer: str
    language: str | None = None  # the translation the learner is looking at; None: the original


@router.post("/api/transcripts/{key}/ai/{kind}")
def generate_ai_section(key: str, kind: Literal["summary", "mindmap", "quiz"], req: AiRequest) -> dict[str, Any]:
    record = load_record(key)
    if kind == "quiz" and not {"summary", "mindmap"} <= record.get("ai", {}).keys():
        raise HTTPException(status_code=409, detail="Create the summary and mind map before the quiz.")

    spec = AI_SECTIONS[kind]
    section = run_llm(spec.prompt, transcript_prompt(record), req.model, spec.json_output, spec.parse)
    update_ai(record, lambda ai: ai.update({kind: section}))
    return section


@router.post("/api/transcripts/{key}/ai/quiz/{question_id}/validate")
def validate_answer(key: str, question_id: str, req: ValidateAnswerRequest) -> dict[str, Any]:
    record = load_record(key)
    ai = record.get("ai", {})
    question = find_question(ai, question_id)
    language = None
    if req.language:
        # Grade the version on screen, and write the feedback in its language.
        translation = ai["quiz"].get("translations", {}).get(language_key(req.language))
        if not translation:
            raise HTTPException(status_code=409, detail=f"The quiz has no {req.language} translation.")
        question = find_question({"quiz": translation}, question_id)
        language = translation["language"]
    answer = req.answer.strip()
    if not answer:
        raise HTTPException(status_code=400, detail="Write an answer first.")

    quiz_data = json.dumps(
        {"question": question["question"], "reference_answer": question["answer"], "learner_answer": answer},
        ensure_ascii=False,
    )
    result = run_llm(
        evaluate_prompt(language), f"{transcript_prompt(record)}\n\n{quiz_data}", req.model, True, parse_evaluation
    )
    result["user_answer"] = answer
    update_ai(record, lambda ai: find_question(ai, question_id).update(result=result))
    return result
