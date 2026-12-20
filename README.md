# Bilibili & YouTube Transcriber (OpenRouter · Audio-Only)

A lightweight local web tool to transcribe Bilibili and YouTube videos using **OpenRouter** speech-to-text APIs (default: `qwen/qwen3-asr-1.7b`), with a FastAPI backend and single-page frontend running on **`http://127.0.0.1:8765`**.

## Project Layout

```text
bili-transcriber/
├── requirements.txt
├── .env.example        # copy to .env and add OPENROUTER_API_KEY
├── app.py              # FastAPI backend + OpenRouter + yt-dlp + FFmpeg
├── README.md
└── static/
    └── index.html      # single-page frontend (no build step)
```

## Prerequisites

Install **FFmpeg** (must provide both `ffmpeg` and `ffprobe` on `PATH`):

```bash
# macOS
brew install ffmpeg

# Ubuntu / Debian
sudo apt install ffmpeg

# Windows
winget install Gyan.FFmpeg
```

For YouTube, also install a JavaScript runtime, which yt-dlp needs to read YouTube streams: **[Deno](https://deno.com/)** or **[Node.js](https://nodejs.org/)** 22+.

Python 3.11+ is required for current yt-dlp releases. Check with `python3 --version`.

## Setup & Run

```bash
python3 -m venv .venv           # Windows: python -m venv .venv
source .venv/bin/activate      # Windows: .venv\Scripts\activate
python -m pip install -r requirements.txt
cp .env.example .env           # set your OPENROUTER_API_KEY
python app.py
```

Open **`http://127.0.0.1:8765`** in your browser.

Because YouTube changes often, so always update yt-dlp first, then start the app.

```bash
.venv/bin/python -m pip install -U "yt-dlp[default]"
```

Run:

```bash
.venv/bin/python app.py
```

## Notes

- **Model:** Paste any OpenRouter **speech-to-text** model ID in `provider/model` form, such as `qwen/qwen3-asr-1.7b` (the default), `qwen/qwen3-asr-0.6b` or `openai/whisper-large-v3-turbo`. Your browser remembers the last one used; leave the field blank for the default. To redo a saved video with another model, tick **Overwrite existing transcript** and untick **Use existing CC subtitles first**.
- **Bilibili links:** `www.bilibili.com/video/BV...` (or `av...`); `?p=N` is preserved for multi-part uploads.
- **YouTube links:** `youtube.com/watch?v=...`, `youtu.be/...`, `/shorts/...`, `/live/...` and `/embed/...`. Only the single video is transcribed, even if the link includes a playlist. Live streams work once they have ended.
- **YouTube captions:** With **Use existing CC subtitles first** on, the uploader's captions in the spoken language are used, then YouTube's auto-generated ones (marked `(auto)`). YouTube's machine translations are never used; to get an uploader's translated captions, enter that language in **Language**. If no match is found, or the spoken language is unknown, the audio is transcribed instead. Untick the option to always transcribe the audio.
- **Language:** Defaults to `zh` for Bilibili and auto-detect for YouTube. Enter a code such as `en` to override.
- **Audio & transcripts:** Downloaded mono 16 kHz 64 kbps `.mp3` files are saved under `data/media/` until removed via **Remove Audio**, **Clear All Audio**, or **Delete**. Transcript JSON files stay in `data/transcripts/` with on-the-fly `.txt`, `.srt`, and `.json` exports.
- **403 / restricted videos:** Run `python -m pip install -U "yt-dlp[default]"` in the activated environment and choose a logged-in browser in **Cookies (optional)** (or set `YTDLP_COOKIES_FROM_BROWSER` in `.env`).
