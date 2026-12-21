// Turns sizes, times and costs into text.

import { escapeHtml } from "./dom.js";

export function fmtBytes(bytes) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function fmtTime(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
  return `${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

export function fmtCost(cost) {
  const n = Number(cost) || 0;
  return n === 0 ? "Free" : `$${n.toFixed(n < 0.01 ? 5 : 4)}`;
}

const COST_PARTS = {
  transcribe: "Transcription",
  summary: "Summary",
  mindmap: "Mind map",
  quiz: "Quiz",
  translation: "Translation",
  validation: "Answer checks",
};

// Tooltip for a transcript's total cost: what it was spent on.
export function costBreakdown(costs) {
  const lines = Object.entries(COST_PARTS)
    .filter(([part]) => Number(costs?.[part]) > 0)
    .map(([part, label]) => `${label}: ${fmtCost(costs[part])}`);
  return ["Total spent on this transcript, regenerations included", ...lines].join("\n");
}

// YouTube videos have no parts; transcripts saved before YouTube support have no site.
export function videoLabel(item) {
  return item.site === "youtube"
    ? `YouTube · ${escapeHtml(item.video_id)}`
    : `${escapeHtml(item.video_id)} · P${item.part}`;
}
