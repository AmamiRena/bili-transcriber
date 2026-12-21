// The transcript list.

import { el, escapeHtml } from "./dom.js";
import { on } from "./events.js";
import { costBreakdown, fmtBytes, fmtCost, fmtTime, videoLabel } from "./format.js";
import { clearAllAudio, deleteTranscript, inFolder, moveTranscript, removeAudio, selectTranscript } from "./library.js";
import { state } from "./state.js";

function renderSidebar() {
  el("storageSummary").textContent = `Audio on disk: ${fmtBytes(state.totalMediaBytes)}`;
  el("clearAllAudioBtn").disabled = state.totalMediaBytes === 0;

  const q = state.listQuery.trim().toLowerCase();
  const visible = state.items.filter((item) => inFolder(item, state.folderFilter));
  const filtered = q
    ? visible.filter(
        (item) =>
          item.title.toLowerCase().includes(q) ||
          item.video_id.toLowerCase().includes(q) ||
          item.key.toLowerCase().includes(q)
      )
    : visible;

  const container = el("transcriptList");
  if (!filtered.length) {
    const emptyText = !state.items.length
      ? "No saved transcripts yet."
      : q
        ? "No transcripts match this filter."
        : "Nothing here yet. Drag a transcript onto this folder, or use its folder menu.";
    container.innerHTML = `<div style="padding:18px;text-align:center;color:var(--muted);font-size:13px;">${emptyText}</div>`;
    return;
  }

  container.innerHTML = filtered
    .map((item) => {
      const active = item.key === state.selectedKey ? "active" : "";
      const audioBadge = item.media_exists
        ? `<span class="badge audio-on">MP3 · ${fmtBytes(item.media_bytes)}</span>`
        : `<span class="badge audio-off">Audio removed</span>`;
      return `
        <div class="card ${active}" draggable="true" data-key="${escapeHtml(item.key)}">
          <div class="card-title">${escapeHtml(item.title)}</div>
          <div class="card-meta">
            <span class="badge">${videoLabel(item)}</span>
            <span class="badge">${fmtTime(item.duration)}</span>
            <span class="badge" title="${escapeHtml(costBreakdown(item.costs))}">${fmtCost(item.aggregate_cost)}</span>
            ${audioBadge}
          </div>
          <div class="card-actions">
            <button class="sm danger" data-action="remove-audio" data-key="${escapeHtml(item.key)}" ${item.media_exists ? "" : "disabled"}>
              Remove Audio
            </button>
            <button class="sm danger" data-action="delete" data-key="${escapeHtml(item.key)}">
              Delete
            </button>
            <select data-key="${escapeHtml(item.key)}" aria-label="Move to folder" title="Move to folder">
              <option value="">Unfiled</option>
              ${state.folders
                .map((f) => `<option value="${escapeHtml(f.id)}" ${f.id === item.folder_id ? "selected" : ""}>${escapeHtml(f.name)}</option>`)
                .join("")}
            </select>
          </div>
        </div>
      `;
    })
    .join("");

  container.querySelectorAll(".card").forEach((card) => {
    card.addEventListener("click", (ev) => {
      if (ev.target.closest("button, select")) return;
      selectTranscript(card.dataset.key);
    });
    card.addEventListener("dragstart", (ev) => {
      ev.dataTransfer.setData("application/x-transcript", card.dataset.key);
      ev.dataTransfer.effectAllowed = "move";
    });
    card.querySelector("select").addEventListener("change", (ev) => {
      moveTranscript(card.dataset.key, ev.target.value || null);
    });
  });

  container.querySelectorAll("button[data-action]").forEach((btn) => {
    btn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const key = btn.dataset.key;
      if (btn.dataset.action === "remove-audio") {
        await removeAudio(key);
      } else if (btn.dataset.action === "delete") {
        await deleteTranscript(key);
      }
    });
  });
}

el("clearAllAudioBtn").addEventListener("click", clearAllAudio);

el("listFilter").addEventListener("input", (ev) => {
  state.listQuery = ev.target.value;
  renderSidebar();
});

on("list", renderSidebar);
