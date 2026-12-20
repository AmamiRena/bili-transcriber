"""AI sections made from a transcript. To add one, write its module and register it here."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any, NamedTuple

from transcriber.ai.mindmap import MINDMAP_PROMPT, map_mindmap_texts, parse_mindmap
from transcriber.ai.quiz import QUIZ_PROMPT, map_quiz_texts, parse_quiz
from transcriber.ai.summary import SUMMARY_PROMPT, map_summary_texts, parse_summary
from transcriber.ai.translation import MapTexts


class AiSection(NamedTuple):
    prompt: str
    json_output: bool
    parse: Callable[[str], dict[str, Any]]
    map_texts: MapTexts  # used to translate the section


AI_SECTIONS = {
    "summary": AiSection(SUMMARY_PROMPT, False, parse_summary, map_summary_texts),
    "mindmap": AiSection(MINDMAP_PROMPT, True, parse_mindmap, map_mindmap_texts),
    "quiz": AiSection(QUIZ_PROMPT, True, parse_quiz, map_quiz_texts),
}
