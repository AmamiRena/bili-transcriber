// Loads and changes saved transcripts. The folder list, sidebar and viewer redraw on its events.

import { api } from "./api.js";
import { el, setMessage } from "./dom.js";
import { emit, on } from "./events.js";
import { fmtBytes } from "./format.js";
import { state } from "./state.js";

export async function refreshList() {
  const resp = await fetch("/api/transcripts");
  const data = await resp.json();
  state.items = data.items || [];
  state.folders = data.folders || [];
  if (!["all", "unfiled"].includes(state.folderFilter) && !state.folders.some((f) => f.id === state.folderFilter)) {
    state.folderFilter = "all";
  }
  state.totalMediaBytes = data.total_media_bytes || 0;
  emit("list");
}

export function inFolder(item, filter) {
  if (filter === "all") return true;
  return filter === "unfiled" ? !item.folder_id : item.folder_id === filter;
}

export async function moveTranscript(key, folderId) {
  try {
    await api(`/api/transcripts/${encodeURIComponent(key)}/folder`, "PUT", { folder_id: folderId });
  } catch (err) {
    setMessage(err.message, "error");
  }
  await refreshList();
}

export async function selectTranscript(key) {
  const resp = await fetch(`/api/transcripts/${encodeURIComponent(key)}`);
  if (!resp.ok) {
    setMessage("Could not load transcript.", "error");
    return;
  }
  state.selectedKey = key;
  state.selectedData = await resp.json();
  state.activeSegIdx = -1;
  emit("list");
  emit("transcript");
}

function releaseAudioHandle() {
  const audio = el("audioPlayer");
  if (audio) {
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
  }
}

export async function removeAudio(key) {
  if (!confirm(`Remove the downloaded MP3 for ${key}? The transcript will be kept.`)) return;
  if (state.selectedKey === key) releaseAudioHandle();

  const resp = await fetch(`/api/transcripts/${encodeURIComponent(key)}/media`, { method: "DELETE" });
  if (!resp.ok) {
    setMessage("Failed to remove audio file.", "error");
    return;
  }
  const res = await resp.json();
  setMessage(`Removed audio (${fmtBytes(res.freed_bytes)} freed). Transcript kept.`, "ok");
  await refreshList();
  if (state.selectedKey === key) await selectTranscript(key);
}

export async function deleteTranscript(key) {
  if (!confirm(`Delete transcript ${key} AND its downloaded MP3 file (if present)?`)) return;
  if (state.selectedKey === key) releaseAudioHandle();

  const resp = await fetch(`/api/transcripts/${encodeURIComponent(key)}?delete_media=true`, { method: "DELETE" });
  if (!resp.ok) {
    setMessage("Failed to delete transcript.", "error");
    return;
  }
  if (state.selectedKey === key) {
    state.selectedKey = null;
    state.selectedData = null;
    emit("transcript");
  }
  setMessage(`Deleted ${key}.`, "ok");
  await refreshList();
}

export async function clearAllAudio() {
  if (!confirm("Remove ALL downloaded MP3 files from disk? All transcripts will be kept.")) return;
  releaseAudioHandle();
  const resp = await fetch("/api/media", { method: "DELETE" });
  if (!resp.ok) {
    setMessage("Failed to clear downloaded audio.", "error");
    return;
  }
  const res = await resp.json();
  setMessage(`Removed ${res.removed_count} file(s), freed ${fmtBytes(res.freed_bytes)}.`, "ok");
  await refreshList();
  if (state.selectedKey) await selectTranscript(state.selectedKey);
}

// Something was paid for (or may have been): the totals in the list and the viewer change.
on("spent", () => refreshList().catch(() => {}));
