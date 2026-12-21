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

// Copies text to the clipboard, and says so on the button for a moment.
export async function copyText(text, button) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Clipboard API refused (e.g. page not focused): fall back to a hidden text field.
    const field = document.createElement("textarea");
    field.value = text;
    field.style.cssText = "position:fixed;opacity:0";
    document.body.append(field);
    field.select();
    const ok = document.execCommand("copy");
    field.remove();
    if (!ok) {
      setMessage("Could not copy to the clipboard.", "error");
      return;
    }
  }
  if (!button) return;
  const label = button.textContent;
  button.textContent = "Copied ✓";
  button.disabled = true;
  setTimeout(() => {
    button.textContent = label;
    button.disabled = false;
  }, 1500);
}

// Saves a Blob as a file in the browser's downloads.
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
