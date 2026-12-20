"""Mind map: prompt and reply parsing."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from transcriber.ai.common import TRANSCRIPT_RULES, parse_json_reply

MINDMAP_MAX_DEPTH = 4

MINDMAP_PROMPT = TRANSCRIPT_RULES + """Turn the transcript into a mind map organised by topic.

Return only a JSON object: {"title": "central topic", "children": [{"title": "branch", "children": [...]}]}
- 3 to 6 main branches, each with 2 to 4 children; add a third level only where it carries real detail
- at most 35 nodes in total, so keep the points that matter most
- each title is a short phrase (at most about 18 Chinese characters or 8 words), not a sentence
- write in the transcript's main language, and add nothing the transcript does not say"""


def _clean_mindmap_node(raw: Any, depth: int = 1) -> dict[str, Any] | None:
    if not isinstance(raw, dict):
        return None
    title = " ".join(str(raw.get("title") or "").split())
    if not title:
        return None
    raw_children = raw.get("children")
    children: list[dict[str, Any]] = []
    if depth < MINDMAP_MAX_DEPTH and isinstance(raw_children, list):
        children = [c for c in (_clean_mindmap_node(child, depth + 1) for child in raw_children) if c]
    return {"title": title, "children": children}


def parse_mindmap(content: str) -> dict[str, Any]:
    root = _clean_mindmap_node(parse_json_reply(content))
    if not root or not root["children"]:
        raise RuntimeError("The AI model did not return a usable mind map. Try again or use another AI model.")
    return {"root": root}


def map_mindmap_texts(section: dict[str, Any], change: Callable[[str], str]) -> dict[str, Any]:
    def walk(node: dict[str, Any]) -> dict[str, Any]:
        return {"title": " ".join(change(node["title"]).split()), "children": [walk(c) for c in node["children"]]}

    return {"root": walk(section["root"])}
