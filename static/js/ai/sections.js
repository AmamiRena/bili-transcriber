// The AI bar and the summary, mind map and quiz sections.

import { api } from "../api.js";
import { confirmAction } from "../dialog.js";
import { el, escapeHtml, setMessage } from "../dom.js";
import { on } from "../events.js";
import { fmtCost } from "../format.js";
import { AI_MODEL_STORAGE_KEY, aiModel, validateModelClient } from "../settings.js";
import { state } from "../state.js";
import { renderMarkdown } from "./markdown.js";
import { renderMindmap } from "./mindmap.js";
import { renderQuiz } from "./quiz.js";
import {
  bindTranslationBar,
  bindTranslationControls,
  shownTranslation,
  translationBarHtml,
  translationControlsHtml,
} from "./translation.js";

const AI_KINDS = {
  summary: { title: "Summary", button: "Summarize" },
  mindmap: { title: "Mind Map", button: "Mind Map" },
  quiz: { title: "Quiz", button: "Quiz" },
};

export function aiBarHtml() {
  return `
    <div class="ai-bar">
      ${Object.entries(AI_KINDS)
        .map(([kind, { button }]) => `<button type="button" class="primary sm" data-ai="${kind}">${button}</button>`)
        .join("")}
      <label>
        AI Model
        <input id="aiModelInput" type="text" value="${escapeHtml(aiModel())}" placeholder="${escapeHtml(state.defaultAiModel)}" autocomplete="off" autocapitalize="off" spellcheck="false" title="Any OpenRouter chat model ID, used for the summary, mind map and quiz; leave blank for the default" />
      </label>
    </div>
    ${translationBarHtml()}
  `;
}

export function bindAiBar() {
  bindTranslationBar();
  el("aiModelInput").addEventListener("input", (ev) => {
    localStorage.setItem(AI_MODEL_STORAGE_KEY, ev.target.value.trim());
  });
  document.querySelectorAll("button[data-ai]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const kind = btn.dataset.ai;
      if (!state.selectedData.ai?.[kind]) {
        generateAi(kind);
        return;
      }
      const section = document.querySelector(`[data-section="${kind}"]`);
      section.open = true;
      section.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });
}

export function renderAllAiSections() {
  Object.keys(AI_KINDS).forEach(renderAiSection);
}

function updateAiButtons() {
  const d = state.selectedData;
  document.querySelectorAll("button[data-ai]").forEach((btn) => {
    const kind = btn.dataset.ai;
    const locked = kind === "quiz" && !(d.ai?.summary && d.ai?.mindmap);
    btn.disabled = locked || Boolean(state.aiStatus[`${d.key}:${kind}`]?.busy);
    btn.title = locked ? "Create the summary and mind map first" : "";
  });
}

// Sections update one at a time, and a section's content is only redrawn when it changes, so audio playback
// and half-typed answers are never interrupted.
function renderAiSection(kind) {
  const d = state.selectedData;
  const container = el("aiSections");
  if (!d || !container) return;
  updateAiButtons();

  const section = d.ai?.[kind];
  const status = state.aiStatus[`${d.key}:${kind}`] || {};
  let node = container.querySelector(`[data-section="${kind}"]`);
  if (!section && !status.busy && !status.error) {
    node?.remove();
    return;
  }
  if (!node) {
    node = document.createElement("details");
    node.className = "ai-section";
    node.dataset.section = kind;
    node.innerHTML = `<summary></summary><div class="ai-body"><div class="ai-notice"></div><div class="ai-content"></div></div>`;
    node.open = !state.aiClosed.has(kind);
    node.addEventListener("toggle", () => {
      if (node.open) state.aiClosed.delete(kind);
      else state.aiClosed.add(kind);
    });
    const kinds = Object.keys(AI_KINDS);
    const next = [...container.children].find((c) => kinds.indexOf(c.dataset.section) > kinds.indexOf(kind));
    container.insertBefore(node, next || null);
  }

  const translation = section && shownTranslation(kind);
  const shown = translation || section;
  const header = node.querySelector("summary");
  header.innerHTML = `
    ${AI_KINDS[kind].title}
    ${shown ? `<span class="badge">${escapeHtml(shown.model)}</span><span class="badge">${fmtCost(shown.cost)}</span>` : ""}
    <span class="ai-actions">
      ${section ? translationControlsHtml(kind) : ""}
      <button type="button" class="sm" data-generate ${status.busy ? "disabled" : ""}>${status.busy ? "Working…" : section ? "Regenerate" : "Retry"}</button>
    </span>
  `;
  header.querySelector("[data-generate]").addEventListener("click", (ev) => {
    ev.preventDefault(); // don't collapse the section
    if (section) regenerateAi(kind);
    else generateAi(kind);
  });
  if (section) bindTranslationControls(header, kind, AI_KINDS[kind].title);

  node.querySelector(".ai-notice").innerHTML = status.busy
    ? `<div class="ai-status" role="status">${escapeHtml(status.busy)}… this can take up to a minute.</div>`
    : status.error
      ? `<div class="ai-status error" role="alert">${escapeHtml(status.error)}</div>`
      : "";

  if (!section || node.shown === shown) return;
  node.shown = shown;
  const content = node.querySelector(".ai-content");
  if (kind === "summary") {
    content.innerHTML = `<div class="markdown">${renderMarkdown(shown.markdown)}</div>`;
  } else if (kind === "mindmap") {
    renderMindmap(content, shown.root);
  } else {
    renderQuiz(content, d.key, section.questions, translation);
  }
}

async function regenerateAi(kind) {
  const { title } = AI_KINDS[kind];
  const { key } = state.selectedData;
  const confirmed = await confirmAction({
    title: `Regenerate the ${title}?`,
    details: [
      `AI model: ${aiModel().trim() || state.defaultAiModel}`,
      kind === "quiz"
        ? "The current questions, your answers and all translations of the Quiz will be replaced by new questions."
        : `The current ${title} and all its translations will be replaced.`,
      "This uses your OpenRouter credit.",
    ],
    confirmLabel: "Regenerate",
  });
  // A transcription finishing behind the pop-up opens another transcript.
  if (confirmed && state.selectedData?.key === key) generateAi(kind);
}

async function generateAi(kind) {
  const { key, created_at: version } = state.selectedData;
  const id = `${key}:${kind}`;
  if (state.aiStatus[id]?.busy) return;
  const model = aiModel().trim();
  const modelErr = validateModelClient(model, state.defaultAiModel);
  if (modelErr) {
    setMessage(modelErr, "error");
    return;
  }
  // The user may open another transcript, or redo this one, before the reply arrives.
  const isCurrent = () => state.selectedData?.key === key && state.selectedData.created_at === version;

  state.aiStatus[id] = { busy: state.selectedData.ai?.[kind] ? "Regenerating" : "Generating" };
  state.aiClosed.delete(kind);
  const open = document.querySelector(`[data-section="${kind}"]`);
  if (open) open.open = true;
  renderAiSection(kind);
  try {
    const section = await api(`/api/transcripts/${encodeURIComponent(key)}/ai/${kind}`, "POST", { model });
    delete state.aiStatus[id];
    state.aiTranslated.delete(id); // the new section has no translations yet
    if (isCurrent()) state.selectedData.ai = { ...state.selectedData.ai, [kind]: section };
  } catch (err) {
    state.aiStatus[id] = { error: err.message };
  }
  if (state.selectedData?.key === key) renderAiSection(kind);
}

// Redraws one section, or all of them after a change of language.
on("ai-sections", (kind) => (kind ? renderAiSection(kind) : renderAllAiSections()));
