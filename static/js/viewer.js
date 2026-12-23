// The open transcript: details, audio player, search and text.

import { exportMarkdown } from "./ai/export.js";
import { aiBarHtml, bindAiBar, renderAllAiSections } from "./ai/sections.js";
import { bindTranslationControls, shownTranslation, translationControlsHtml } from "./ai/translation.js";
import { copyText, el, escapeHtml, escapeRegex, highlightText } from "./dom.js";
import { on } from "./events.js";
import { costBreakdown, fmtBytes, fmtCost, fmtTime, videoLabel } from "./format.js";
import { deleteTranscript, removeAudio } from "./library.js";
import { state } from "./state.js";

function renderViewer() {
  const pane = el("viewerPane");
  const d = state.selectedData;
  if (!d) {
    pane.innerHTML = `<div class="empty-state">Select a transcript from the sidebar or submit a <strong>Bilibili</strong> or <strong>YouTube</strong> URL above.</div>`;
    return;
  }

  const audioHtml = d.media_exists
    ? `<audio id="audioPlayer" controls preload="metadata" src="/api/media/${encodeURIComponent(d.key)}"></audio>`
    : `<div class="audio-removed">Local audio file is not on disk (removed to save space or skipped via CC subtitles). Timestamps remain saved in the transcript.</div>`;

  const segs = d.segments || [];
  const q = state.searchQuery.trim();
  const bodyHtml = renderTranscriptBody(d, q);

  pane.innerHTML = `
    <div class="viewer-card">
      <div class="viewer-header">
        <h2>${escapeHtml(d.title)}</h2>
        <div class="viewer-meta">
          <a href="${escapeHtml(d.source_url)}" target="_blank" rel="noopener">${videoLabel(d)}</a>
          <span class="badge">${escapeHtml(d.model)}</span>
          <span class="badge">lang: ${escapeHtml(d.language || "auto")}</span>
          <span class="badge">${fmtTime(d.duration)}</span>
          <span id="viewerCost" class="badge" title="${escapeHtml(costBreakdown(d.costs))}">${fmtCost(d.aggregate_cost)}</span>
          <span class="badge">${segs.length} segments</span>
          ${d.media_exists ? `<span class="badge audio-on">MP3 · ${fmtBytes(d.media_bytes)}</span>` : `<span class="badge audio-off">No audio on disk</span>`}
        </div>
      </div>

      <div class="toolbar">
        <a href="/api/transcripts/${encodeURIComponent(d.key)}/export?fmt=txt"><button type="button" class="sm">Export .TXT</button></a>
        <a href="/api/transcripts/${encodeURIComponent(d.key)}/export?fmt=srt"><button type="button" class="sm">Export .SRT</button></a>
        <a href="/api/transcripts/${encodeURIComponent(d.key)}/export?fmt=json"><button type="button" class="sm">Export .JSON</button></a>
        <button id="viewerRemoveAudioBtn" type="button" class="sm danger" ${d.media_exists ? "" : "disabled"}>
          ${d.media_exists ? `Remove Downloaded Audio (${fmtBytes(d.media_bytes)})` : "Audio Removed"}
        </button>
        <button id="viewerDeleteBtn" type="button" class="sm danger">Delete Transcript</button>
      </div>

      <div class="audio-box">${audioHtml}</div>

      ${aiBarHtml()}
      <div id="aiSections"></div>

      <details id="transcriptSection" ${state.aiClosed.has("transcript") ? "" : "open"}>
        <summary class="transcript-head">
          <span class="transcript-title">Transcript</span>
          <span id="transcriptBadges"></span>
          <span id="transcriptActions" class="ai-actions"></span>
        </summary>
        <div class="transcript-content">
          <div id="transcriptNotice"></div>

          <div class="search-row">
            <div class="search-wrap">
              <input id="transcriptSearch" type="search" value="${escapeHtml(q)}" placeholder="Search within transcript…" />
              <span id="matchCount" style="font-size:12px;color:var(--muted);white-space:nowrap;"></span>
            </div>
            <div class="toggle-group">
              <button id="modeSegments" type="button" class="${state.viewMode === "segments" ? "active" : ""}">Segments</button>
              <button id="modeText" type="button" class="${state.viewMode === "text" ? "active" : ""}">Full Text</button>
            </div>
          </div>

          <div id="transcriptBody">${bodyHtml}</div>
        </div>
      </details>
    </div>
  `;

  updateMatchCount();
  bindViewerEvents();
  renderTranscriptHead();
  renderAllAiSections();
}

// The texts on screen: the original, or the translation chosen with the toggle.
function shownSegments(d) {
  const texts = shownTranslation("transcript")?.texts;
  return (d.segments || []).map((seg, i) => (texts ? { ...seg, text: texts[i] ?? seg.text } : seg));
}

function shownFullText(d) {
  const translation = shownTranslation("transcript");
  if (translation) return translation.texts.join("\n");
  return d.text || (d.segments || []).map((s) => s.text).join("\n");
}

function renderTranscriptHead() {
  const d = state.selectedData;
  const actions = el("transcriptActions");
  if (!d || !actions) return;
  const translation = shownTranslation("transcript");
  el("transcriptBadges").innerHTML = translation
    ? `<span class="badge">${escapeHtml(translation.model)}</span><span class="badge">${fmtCost(translation.cost)}</span>`
    : "";
  actions.innerHTML = `
    ${translationControlsHtml("transcript")}
    <button type="button" class="sm" data-copy title="Copy the transcript as shown: with timestamps in Segments, plain in Full Text">Copy</button>
    <button type="button" class="sm" data-markdown title="Save as a Markdown file">Export .MD</button>
  `;
  bindTranslationControls(actions, "transcript", "Transcript");
  actions.querySelector("[data-copy]").addEventListener("click", (ev) => {
    ev.preventDefault(); // don't collapse the section
    const text = state.viewMode === "text"
      ? shownFullText(d)
      : shownSegments(d).map((seg) => `[${fmtTime(seg.start)}] ${seg.text}`).join("\n");
    copyText(text, ev.currentTarget);
  });
  actions.querySelector("[data-markdown]").addEventListener("click", (ev) => {
    ev.preventDefault();
    exportMarkdown("transcript", "Transcript");
  });

  const status = state.aiStatus[`${d.key}:transcript`] || {};
  el("transcriptNotice").innerHTML = status.busy
    ? `<div class="ai-status" role="status">${escapeHtml(status.busy)}… a long transcript can take a few minutes.</div>`
    : status.error
      ? `<div class="ai-status error" role="alert">${escapeHtml(status.error)}</div>`
      : "";
}

// After translating or switching language: redraws the transcript without touching the audio or search box.
function refreshTranscript() {
  const d = state.selectedData;
  if (!d || !el("transcriptBody")) return;
  renderTranscriptHead();
  el("transcriptBody").innerHTML = renderTranscriptBody(d, state.searchQuery.trim());
  updateMatchCount();
  bindSegmentSeekEvents();
}

function renderTranscriptBody(d, query) {
  const segs = shownSegments(d);
  if (state.viewMode === "text") {
    return `<div class="full-text">${highlightText(shownFullText(d), query)}</div>`;
  }
  if (!segs.length) {
    return `<div style="color:var(--muted);font-size:13px;">No segments recorded.</div>`;
  }
  return `<div class="segments">${segs
    .map(
      (seg, idx) => `
        <div class="seg-row ${idx === state.activeSegIdx ? "active" : ""}" data-idx="${idx}">
          <button class="seg-ts" type="button" data-start="${Number(seg.start) || 0}" ${d.media_exists ? "" : "disabled"}>
            ${fmtTime(seg.start)}
          </button>
          <div class="seg-text">${highlightText(seg.text, query)}</div>
        </div>
      `
    )
    .join("")}</div>`;
}

function updateMatchCount() {
  const node = el("matchCount");
  const d = state.selectedData;
  if (!node || !d) return;
  const q = state.searchQuery.trim();
  if (!q) {
    node.textContent = "";
    return;
  }
  const haystack = state.viewMode === "text"
    ? shownFullText(d)
    : shownSegments(d).map((s) => s.text).join("\n");
  const matches = haystack.match(new RegExp(escapeRegex(q), "gi"));
  node.textContent = `${matches ? matches.length : 0} match${matches && matches.length === 1 ? "" : "es"}`;
}

function bindSegmentSeekEvents() {
  document.querySelectorAll(".seg-ts").forEach((btn) => {
    btn.addEventListener("click", () => {
      const audio = el("audioPlayer");
      if (!audio) return;
      audio.currentTime = Number(btn.dataset.start) || 0;
      audio.play().catch(() => {});
    });
  });
}

function bindViewerEvents() {
  const d = state.selectedData;
  if (!d) return;

  el("viewerRemoveAudioBtn").addEventListener("click", () => removeAudio(d.key));
  el("viewerDeleteBtn").addEventListener("click", () => deleteTranscript(d.key));

  bindAiBar();

  el("transcriptSection").addEventListener("toggle", (ev) => {
    if (ev.target.open) state.aiClosed.delete("transcript");
    else state.aiClosed.add("transcript");
  });
  el("modeSegments").addEventListener("click", () => {
    state.viewMode = "segments";
    renderViewer();
  });
  el("modeText").addEventListener("click", () => {
    state.viewMode = "text";
    renderViewer();
  });

  el("transcriptSearch").addEventListener("input", (ev) => {
    state.searchQuery = ev.target.value;
    el("transcriptBody").innerHTML = renderTranscriptBody(d, state.searchQuery.trim());
    updateMatchCount();
    bindSegmentSeekEvents();
  });

  bindSegmentSeekEvents();

  const audio = el("audioPlayer");
  if (audio) {
    audio.addEventListener("timeupdate", () => {
      if (state.viewMode !== "segments") return;
      const t = audio.currentTime;
      const segs = d.segments || [];
      let found = -1;
      for (let i = 0; i < segs.length; i += 1) {
        if (t >= segs[i].start && (t < segs[i].end || i === segs.length - 1)) {
          found = i;
          break;
        }
      }
      if (found !== state.activeSegIdx) {
        const prev = document.querySelector(`.seg-row[data-idx="${state.activeSegIdx}"]`);
        if (prev) prev.classList.remove("active");
        state.activeSegIdx = found;
        if (found >= 0) {
          const next = document.querySelector(`.seg-row[data-idx="${found}"]`);
          if (next) next.classList.add("active");
        }
      }
    });
  }
}

// The list was reloaded, for example after something was paid for: update the total in the header.
function updateCostBadge() {
  const badge = el("viewerCost");
  const item = state.items.find((i) => i.key === state.selectedData?.key);
  if (!badge || !item) return;
  badge.textContent = fmtCost(item.aggregate_cost);
  badge.title = costBreakdown(item.costs);
}

on("transcript", renderViewer);
on("list", updateCostBadge);
on("ai-sections", (kind) => {
  if (!kind || kind === "transcript") refreshTranscript();
});
