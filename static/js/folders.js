// The folder column.

import { api } from "./api.js";
import { el, escapeHtml, setMessage } from "./dom.js";
import { emit, on } from "./events.js";
import { inFolder, moveTranscript, refreshList } from "./library.js";
import { state } from "./state.js";

function renderFolders() {
  const row = (id, name, editable) => {
    if (editable && state.folderEditing === id) {
      return `<input class="folder-input" type="text" maxlength="60" value="${escapeHtml(name)}" aria-label="Folder name" />`;
    }
    const count = state.items.filter((item) => inFolder(item, id)).length;
    const tools = editable
      ? `<button class="folder-tool" type="button" data-folder-action="rename" title="Rename folder" aria-label="Rename ${escapeHtml(name)}">✎</button>
         <button class="folder-tool" type="button" data-folder-action="delete" title="Delete folder" aria-label="Delete ${escapeHtml(name)}">✕</button>`
      : "";
    const active = state.folderFilter === id;
    return `
      <div class="folder-row ${active ? "active" : ""}" data-folder="${escapeHtml(id)}">
        <button class="folder-select" type="button" title="${escapeHtml(name)}" ${active ? 'aria-current="true"' : ""}>
          <span class="folder-name">${escapeHtml(name)}</span>
          <span class="folder-count">${count}</span>
        </button>
        ${tools}
      </div>
    `;
  };

  const container = el("folderList");
  const typed = container.querySelector(".folder-input")?.value; // survives a list refresh
  container.innerHTML =
    row("all", "All transcripts") +
    row("unfiled", "Unfiled") +
    state.folders.map((f) => row(f.id, f.name, true)).join("") +
    (state.folderEditing === "new"
      ? `<input class="folder-input" type="text" maxlength="60" placeholder="Name, then Enter" aria-label="New folder name" />`
      : "");

  container.querySelectorAll(".folder-row").forEach((node) => {
    const id = node.dataset.folder;
    node.querySelector(".folder-select").addEventListener("click", () => {
      state.folderFilter = id;
      emit("list");
    });
    node.querySelector('[data-folder-action="rename"]')?.addEventListener("click", () => editFolderName(id));
    node.querySelector('[data-folder-action="delete"]')?.addEventListener("click", () => deleteFolder(id));

    if (id === "all") return;
    node.addEventListener("dragover", (ev) => {
      if (!ev.dataTransfer.types.includes("application/x-transcript")) return;
      ev.preventDefault();
      node.classList.add("drop-target");
    });
    node.addEventListener("dragleave", (ev) => {
      if (!node.contains(ev.relatedTarget)) node.classList.remove("drop-target");
    });
    node.addEventListener("drop", (ev) => {
      ev.preventDefault();
      node.classList.remove("drop-target");
      const key = ev.dataTransfer.getData("application/x-transcript");
      if (key) moveTranscript(key, id === "unfiled" ? null : id);
    });
  });

  const input = container.querySelector(".folder-input");
  if (input) {
    input.addEventListener("keydown", (ev) => {
      if (ev.isComposing) return; // Enter/Escape belong to the Chinese input method here
      if (ev.key === "Enter") {
        saveFolderName(input.value);
      } else if (ev.key === "Escape") {
        state.folderEditing = null;
        renderFolders();
      }
    });
    if (typed !== undefined) input.value = typed;
  }
}

function editFolderName(id) {
  state.folderEditing = null;
  renderFolders(); // drops any other name being typed
  state.folderEditing = id;
  renderFolders();
  const input = document.querySelector(".folder-input");
  input.focus();
  input.select();
}

async function saveFolderName(name) {
  const id = state.folderEditing;
  try {
    if (id === "new") {
      state.folderFilter = (await api("/api/folders", "POST", { name })).id;
    } else {
      await api(`/api/folders/${id}`, "PATCH", { name });
    }
  } catch (err) {
    setMessage(err.message, "error");
    return;
  }
  state.folderEditing = null;
  setMessage("");
  await refreshList();
}

async function deleteFolder(id) {
  const folder = state.folders.find((f) => f.id === id);
  if (!confirm(`Delete folder "${folder.name}"? Its transcripts and audio are kept and become unfiled.`)) return;
  try {
    await api(`/api/folders/${id}`, "DELETE");
  } catch (err) {
    setMessage(err.message, "error");
  }
  await refreshList();
}

el("newFolderBtn").addEventListener("click", () => editFolderName("new"));

on("list", renderFolders);
