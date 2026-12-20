"""Paths, server settings and default models."""

from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

load_dotenv()

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
MEDIA_DIR = DATA_DIR / "media"
TRANSCRIPTS_DIR = DATA_DIR / "transcripts"
FOLDERS_PATH = DATA_DIR / "folders.json"
STATIC_DIR = BASE_DIR / "static"

for directory in (MEDIA_DIR, TRANSCRIPTS_DIR, STATIC_DIR):
    directory.mkdir(parents=True, exist_ok=True)

HOST = os.getenv("HOST", "127.0.0.1")
PORT = int(os.getenv("PORT", "8765"))
OPENROUTER_STT_URL = "https://openrouter.ai/api/v1/audio/transcriptions"
OPENROUTER_CHAT_URL = "https://openrouter.ai/api/v1/chat/completions"
CHUNK_SECONDS = 300  # 5 min mono 16 kHz 64 kbps MP3 ≈ 2.4 MB (under 25 MB & 60s upstream timeout)

DEFAULT_MODEL = "qwen/qwen3-asr-1.7b"
DEFAULT_LLM_MODEL = "anthropic/claude-haiku-5.5"  # summary, mind map and quiz
DEFAULT_TRANSLATION_MODEL = "deepseek/deepseek-v4.1-flash-1214"
DEFAULT_TARGET_LANGUAGE = "English"
LLM_MAX_TOKENS = 16_000  # leaves room for reasoning models, which spend output tokens on thinking
MAX_FOLDER_NAME = 60
MAX_LANGUAGE_NAME = 40
