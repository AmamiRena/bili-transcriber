// The form that transcribes a new link.

import { el, setMessage } from "./dom.js";
import { emit } from "./events.js";
import { fmtCost } from "./format.js";
import { inFolder, moveTranscript, refreshList } from "./library.js";
import { extractVideoUrl, isYouTubeUrl, validateUrlClient } from "./links.js";
import { MODEL_STORAGE_KEY, validateModelClient } from "./settings.js";
import { state } from "./state.js";

// Default to auto-detect for YouTube and zh for Bilibili, unless the user typed a language.
let languageEdited = false;

el("langInput").addEventListener("input", () => { languageEdited = true; });

el("urlInput").addEventListener("input", (ev) => {
  if (!languageEdited) el("langInput").value = isYouTubeUrl(ev.target.value) ? "" : "zh";
});

el("transcribeForm").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const url = extractVideoUrl(el("urlInput").value);
  const urlErr = validateUrlClient(url);
  if (urlErr) {
    setMessage(urlErr, "error");
    return;
  }

  const model = el("modelInput").value.trim();
  const modelErr = validateModelClient(model);
  if (modelErr) {
    setMessage(modelErr, "error");
    return;
  }
  localStorage.setItem(MODEL_STORAGE_KEY, model);

  const btn = el("submitBtn");
  btn.disabled = true;
  btn.textContent = "Working…";
  setMessage("Fetching video and transcribing…", "info");

  try {
    const resp = await fetch("/api/transcribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url,
        model,
        language: el("langInput").value.trim(),
        use_cc_first: el("useCcCheck").checked,
        overwrite: el("overwriteCheck").checked,
        cookies_browser: el("cookiesSelect").value,
      }),
    });
    const payload = await resp.json();
    if (!resp.ok) {
      throw new Error(payload.detail || "Transcription failed.");
    }
    const t = payload.transcript;
    state.selectedKey = t.key;
    state.selectedData = t;
    state.activeSegIdx = -1;
    await refreshList();
    const saved = state.items.find((item) => item.key === t.key);
    if (saved && !inFolder(saved, state.folderFilter)) {
      if (payload.cached || saved.folder_id) {
        state.folderFilter = "all"; // already filed elsewhere: show it rather than move it
        emit("list");
      } else {
        await moveTranscript(t.key, state.folderFilter);
      }
    }
    emit("transcript");
    setMessage(
      payload.cached
        ? `Loaded cached transcript (${t.key}).`
        : `Done (${t.source === "cc" ? "CC subtitles" : fmtCost(t.total_cost)}).`,
      "ok"
    );
  } catch (err) {
    setMessage(err.message || "Error running transcription.", "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "Transcribe";
  }
});
