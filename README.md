# Bilibili & YouTube Transcriber (OpenRouter · Audio-Only)

A lightweight local web tool to transcribe Bilibili and YouTube videos using **OpenRouter** speech-to-text APIs (default: `qwen/qwen3-asr-1.7b`), with a FastAPI backend and single-page frontend running on **`http://127.0.0.1:8765`**. It can also summarize a transcript, draw it as a mind map, quiz you on it, and organize your transcripts into folders.

## Features

- **Transcribe from a link or share text:** paste a Bilibili, `b23.tv` or YouTube link, or the whole text copied from the Bilibili app.
- **Summarize:** a summary of the transcript, restructured by topic, with key takeaways.
- **Mind Map:** the same content as a zoomable map that always stays inside its window.
- **Quiz:** questions to answer in your own words, each checked against the transcript, with a notice when the transcript itself looks wrong.
- **Translate:** read the transcript, summary, mind map and quiz in a second language, and switch back to the original at any time.
- **Copy & export:** copy the transcript, summary or quiz to the clipboard or save them as Markdown, and save the mind map as PNG or SVG.
- **Cost tracking:** each transcript shows everything spent on it, from transcription to translations and answer checks.
- **Folders:** group transcripts, together with their audio, in the column left of the list.

## Visual

![img](./img/27af3fc29fda4d90c21610411d77f2858c9f4e16.png)  ![img](./img/171a7c3588cf3cd69fb174a0f909b7f9efb2df76.png)


## Project Layout

```text
bili-transcriber/
├── requirements.txt
├── .env.example        # copy to .env and add OPENROUTER_API_KEY
├── app.py              # starts the app
├── README.md
├── transcriber/        # backend
│   ├── config.py       # paths, server settings, default models
│   ├── storage.py      # transcripts, audio files and folders under data/
│   ├── links.py        # Bilibili and YouTube links
│   ├── subtitles.py    # existing captions, SRT
│   ├── audio.py        # audio download, conversion and splitting
│   ├── ytdlp.py        # yt-dlp options shared by the two above
│   ├── openrouter.py   # speech-to-text and chat requests
│   ├── idempotency.py  # runs each paid AI request once
│   ├── ai/             # summary.py, mindmap.py, quiz.py, translation.py; common.py is shared
│   └── routes/         # web endpoints, one file per function
└── static/             # frontend (no build step)
    ├── index.html      # page structure
    ├── css/            # one file per part of the page
    └── js/             # one file per part of the page; js/ai/ has the AI sections
```

Each file covers one function, so a change usually stays in one place. For example, the quiz prompt is in `transcriber/ai/quiz.py`, the quiz on the page in `static/js/ai/quiz.js`, and the default models in `transcriber/config.py`. In the frontend, parts of the page tell each other about changes through `static/js/events.js`.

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

## Summary, Mind Map & Quiz

Open a transcript and use the buttons above it. All three use your `OPENROUTER_API_KEY`, send the transcript text to the model you choose, and show what each generation cost.

- **AI model:** Paste any OpenRouter **chat** model ID into **AI Model** (default: `anthropic/claude-haiku-5.5`). This is separate from the speech-to-text model. Your browser remembers it; leave the field blank for the default.
- **Regenerate:** Each section has a **Regenerate** button that replaces it. Regenerating the quiz gives new questions and clears your answers. A pop-up asks you to confirm first.
- **Mind map:** Zoom with **+** / **−**, a trackpad pinch or Ctrl/Cmd + scroll, and drag to look around once zoomed in. Dragging stops at the edge of the map, and **Fit** shows all of it again.
- **Quiz:** Unlocked once both the summary and the mind map exist. It asks 5 questions, plus one for every full 5 minutes of audio (6 for 6 minutes, 12 for 36). Write your answer and click **Validate** (or press Ctrl/Cmd + Enter) to have the AI model judge its key points by meaning, so your own wording and small typos are fine. A partly correct answer is told what is missing. **Submit all** at the bottom checks every answer that isn't graded yet, in one request.
- **Transcript notices:** If the part of the transcript behind a question looks misheard or factually wrong, a yellow notice explains the problem. These notices and the grading come from an AI model, so they can be wrong too.
- **Copy & export:** **Copy** in the summary and quiz headers puts the version shown on the clipboard: the summary as Markdown, the quiz as numbered questions with reference answers. The mind map has **Export PNG** and **Export SVG**, which save the whole map whatever the zoom. **Export .MD** in the summary, quiz and transcript headers saves a Markdown file: the transcript with timestamps, the quiz with reference answers, your answers and the AI's feedback. If there is a translation, the file shows two languages side by side, and a pop-up asks which goes on the left and which on the right.
- **No double charges:** a section is generated once; clicking again, a double click or a second open page gets the saved one. **Regenerate** makes exactly one new version per confirmation, even if the request is sent twice. Validating an answer that was already graded shows the saved grade.
- **Storage:** Results and quiz answers are saved inside the transcript's JSON file, and so are part of the `.json` export. Redoing a video with **Overwrite existing transcript** removes them, because they describe the old text.

## Translation

The transcript and each section have their own **Translate to …** button. After you confirm, the translation appears and the button becomes an **Original / [language]** toggle, such as **Original / Japanese**. Switching is instant and free.

- **Translate to:** English by default. Pick another language at any time, or choose **Other…** to type one. Sections not yet translated into it show the original until you click **Translate**.
- **Translation Model:** Any OpenRouter chat model ID (default: `deepseek/deepseek-v4.1-flash-1214`). It is separate from **AI Model**, which still writes the sections and grades the quiz. Your browser remembers both settings.
- **Quiz:** Questions and reference answers are translated, and your answers stay when you switch. You can answer in any language. Feedback is written in the language shown when you click **Validate**, and stays in it.
- **Transcript:** Translated line by line, so timestamps, search and **Copy** work on the translation too: **Copy** gives timestamped lines in **Segments** and plain text in **Full Text**. A long transcript is sent in parts, which can take a few minutes.
- **Storage:** Translations are saved with the transcript or section, one per language, so going back to an earlier language costs nothing. They are part of the `.json` export. Regenerating a section removes its translations. The `.txt` and `.srt` exports stay in the original language.

## Costs

The cost on a transcript's card and in its header is everything spent on it: transcription, summary, mind map, quiz, translations and answer checks. Hover over it for the breakdown. Regenerating adds the new cost rather than replacing the old one, and so does redoing a video with **Overwrite existing transcript**. A reply OpenRouter charged for but that couldn't be used (cut off or malformed) still counts. For transcripts saved before this was tracked, the total starts from the results still saved.

## Folders

- Click **+ New**, type a name and press Enter. Hover over a folder to rename (✎) or delete (✕) it.
- Move a transcript by dragging its card onto a folder, or with the folder menu on the card. Its audio belongs to the same folder.
- New transcriptions go into the folder you have open.
- Deleting a folder keeps its transcripts and audio; they move to **Unfiled**.
- Folders are one level deep and saved in `data/folders.json`. Files on disk are not moved.

## Notes

- **Transcription model:** Paste any OpenRouter **speech-to-text** model ID in `provider/model` form, such as `qwen/qwen3-asr-1.7b` (the default), `qwen/qwen3-asr-0.6b` or `openai/whisper-large-v3-turbo`. Your browser remembers the last one used; leave the field blank for the default. To redo a saved video with another model, tick **Overwrite existing transcript** and untick **Use existing CC subtitles first**.
- **Bilibili links:** `www.bilibili.com/video/BV...` (or `av...`); `?p=N` is preserved for multi-part uploads. `m.bilibili.com` links work too.
- **Short links and share text:** `b23.tv/...` links are opened to find the video, and you can paste share text as is, such as `[6分钟解析RAG、LLM Wiki、Ontology三者关系-bilibili] https://b23.tv/0SMw9X3`. The first supported link in the text is used.
- **YouTube links:** `youtube.com/watch?v=...`, `youtu.be/...`, `/shorts/...`, `/live/...` and `/embed/...`. Only the single video is transcribed, even if the link includes a playlist. Live streams work once they have ended.
- **YouTube captions:** With **Use existing CC subtitles first** on, the uploader's captions in the spoken language are used, then YouTube's auto-generated ones (marked `(auto)`). YouTube's machine translations are never used; to get an uploader's translated captions, enter that language in **Language**. If no match is found, or the spoken language is unknown, the audio is transcribed instead. Untick the option to always transcribe the audio.
- **Language:** Defaults to `zh` for Bilibili and auto-detect for YouTube. Enter a code such as `en` to override.
- **Audio & transcripts:** Downloaded mono 16 kHz 64 kbps `.mp3` files are saved under `data/media/` until removed via **Remove Audio**, **Clear All Audio**, or **Delete**. Transcript JSON files stay in `data/transcripts/` with on-the-fly `.txt`, `.srt`, and `.json` exports.
- **403 / restricted videos:** Run `python -m pip install -U "yt-dlp[default]"` in the activated environment and choose a logged-in browser in **Cookies (optional)** (or set `YTDLP_COOKIES_FROM_BROWSER` in `.env`).
