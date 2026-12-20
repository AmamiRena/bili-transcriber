// Small helpers for reading and writing the page.

export const el = (id) => document.getElementById(id);

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function highlightText(raw, query) {
  const safe = escapeHtml(raw);
  if (!query) return safe;
  const re = new RegExp(`(${escapeRegex(escapeHtml(query))})`, "gi");
  return safe.replace(re, "<mark>$1</mark>");
}

export function setMessage(text, kind = "info") {
  const msg = el("formMessage");
  msg.textContent = text;
  msg.className = kind;
}
