"""Summary: prompt and reply parsing."""

from __future__ import annotations

import re
from collections.abc import Callable
from typing import Any

from transcriber.ai.common import TRANSCRIPT_RULES


# A Markdown line: its indent and heading or list marker, then its text.
MARKDOWN_LINE_RE = re.compile(r"(\s*(?:(?:#{1,6}|[-*+]|\d+[.)])\s+)?)(.*)")

SUMMARY_PROMPT = TRANSCRIPT_RULES + """Summarize the transcript and restructure it: group related ideas \
by topic instead of following the order they were spoken, and drop filler, repetition and promotion.

Write entirely in the transcript's main language, keeping foreign words only for names and terms. \
Return only Markdown, in this shape:
- a 2-3 sentence overview paragraph with no heading
- 3 to 6 "## " topic sections, each with concise bullet points (nest bullets where it helps)
- a final "## " section with the key takeaways

Use only headings, paragraphs, bullet or numbered lists, and **bold** for key terms. Keep names, numbers \
and examples exact, and add nothing the transcript does not say."""


def parse_summary(content: str) -> dict[str, Any]:
    fenced = re.fullmatch(r"```(?:markdown|md)?\s*\n(.*?)\n?```", content, re.DOTALL)
    return {"markdown": fenced.group(1).strip() if fenced else content}


def map_summary_texts(section: dict[str, Any], change: Callable[[str], str]) -> dict[str, Any]:
    lines: list[str] = []
    for line in section["markdown"].splitlines():
        marker, text = MARKDOWN_LINE_RE.fullmatch(line).groups()
        lines.append(marker + " ".join(change(text).split()) if text else line)
    return {"markdown": "\n".join(lines)}
