// Translating the transcript and the AI sections: the language and model settings, the Translate button or
// Original/translation toggle, and which version is shown. A translation is stored in its section under the
// lowercase language name; the transcript's are in the "transcript" entry of the AI data, so `kind` below
// is "transcript", "summary", "mindmap" or "quiz".

import { api } from "../api.js";
import { confirmAction } from "../dialog.js";
import { el, escapeHtml, setMessage } from "../dom.js";
import { emit } from "../events.js";
import {
  TARGET_LANGUAGE_STORAGE_KEY,
  TRANSLATION_MODEL_STORAGE_KEY,
  targetLanguage,
  translationModel,
  validateModelClient,
} from "../settings.js";
import { state } from "../state.js";

const LANGUAGES = [
  "English", "Simplified Chinese", "Traditional Chinese", "Japanese", "Korean", "Spanish", "French", "German",
  "Portuguese", "Italian", "Russian", "Arabic", "Hindi", "Indonesian", "Thai", "Vietnamese",
];
const OTHER = "other";

function savedTranslation(section) {
  return section?.translations?.[targetLanguage().toLowerCase()];
}

// The translation on screen, or undefined while the original is shown.
export function shownTranslation(kind) {
  const d = state.selectedData;
  return state.aiTranslated.has(`${d.key}:${kind}`) ? savedTranslation(d.ai?.[kind]) : undefined;
}

// What a translation was made from; it belongs to that version only.
const versionOf = (d, kind) => (kind === "transcript" ? d?.created_at : d?.ai?.[kind]?.created_at);

export function translationBarHtml() {
  return `
    <div class="ai-bar translation-bar">
      <label class="translation-language">
        Translate to
        <span id="languagePicker"></span>
      </label>
      <label>
        Translation Model
        <input id="translationModelInput" type="text" value="${escapeHtml(translationModel())}" placeholder="${escapeHtml(state.defaultTranslationModel)}" autocomplete="off" autocapitalize="off" spellcheck="false" title="Any OpenRouter chat model ID, used only for translating; leave blank for the default" />
      </label>
    </div>
  `;
}

export function bindTranslationBar() {
  renderLanguagePicker();
  el("translationModelInput").addEventListener("input", (ev) => {
    localStorage.setItem(TRANSLATION_MODEL_STORAGE_KEY, ev.target.value.trim());
  });
}

function setLanguage(raw) {
  const typed = raw.trim().replace(/\s+/g, " ");
  if (typed) {
    const known = LANGUAGES.find((name) => name.toLowerCase() === typed.toLowerCase());
    localStorage.setItem(TARGET_LANGUAGE_STORAGE_KEY, known || typed);
  }
  renderLanguagePicker();
  emit("ai-sections");
}

function renderLanguagePicker() {
  const current = targetLanguage();
  const names = LANGUAGES.includes(current) ? LANGUAGES : [current, ...LANGUAGES];
  const picker = el("languagePicker");
  picker.innerHTML = `
    <select aria-label="Translate to">
      ${names.map((name) => `<option ${name === current ? "selected" : ""}>${escapeHtml(name)}</option>`).join("")}
      <option value="${OTHER}">Other…</option>
    </select>
  `;
  picker.querySelector("select").addEventListener("change", (ev) => {
    if (ev.target.value === OTHER) renderLanguageInput();
    else setLanguage(ev.target.value);
  });
}

function renderLanguageInput() {
  const picker = el("languagePicker");
  picker.innerHTML = `<input type="text" maxlength="${state.maxLanguageName}" placeholder="Language, then Enter" aria-label="Translate to" />`;
  const input = picker.querySelector("input");
  let done = false; // replacing the input also blurs it
  const finish = (value) => {
    if (done) return;
    done = true;
    setLanguage(value);
  };
  input.addEventListener("blur", () => finish(input.value));
  input.addEventListener("keydown", (ev) => {
    if (ev.isComposing) return; // Enter/Escape belong to the Chinese input method here
    if (ev.key === "Enter") finish(input.value);
    else if (ev.key === "Escape") finish("");
  });
  input.focus();
}

// The toggle once the section is translated into the chosen language, otherwise the Translate button.
export function translationControlsHtml(kind) {
  const section = state.selectedData.ai?.[kind];
  const language = escapeHtml(targetLanguage());
  if (!savedTranslation(section)) {
    const busy = state.aiStatus[`${state.selectedData.key}:${kind}`]?.busy;
    return `<button type="button" class="sm" data-translate ${busy ? "disabled" : ""}>Translate to ${language}</button>`;
  }
  const translated = Boolean(shownTranslation(kind));
  const option = (value, label, active) =>
    `<button type="button" data-show="${value}" class="${active ? "active" : ""}" aria-pressed="${active}">${label}</button>`;
  return `
    <span class="toggle-group" role="group" aria-label="Language shown">
      ${option("original", "Original", !translated)}${option("translation", language, translated)}
    </span>
  `;
}

export function bindTranslationControls(node, kind, title) {
  node.querySelector("[data-translate]")?.addEventListener("click", (ev) => {
    ev.preventDefault(); // don't collapse the section
    translate(kind, title);
  });
  node.querySelectorAll("[data-show]").forEach((btn) => {
    btn.addEventListener("click", (ev) => {
      ev.preventDefault();
      const id = `${state.selectedData.key}:${kind}`;
      if (btn.dataset.show === "translation") state.aiTranslated.add(id);
      else state.aiTranslated.delete(id);
      emit("ai-sections", kind);
    });
  });
}

async function translate(kind, title) {
  const { key } = state.selectedData;
  const version = versionOf(state.selectedData, kind);
  const id = `${key}:${kind}`;
  const language = targetLanguage();
  const model = translationModel().trim();
  const modelErr = validateModelClient(model, state.defaultTranslationModel);
  if (modelErr) {
    setMessage(modelErr, "error");
    return;
  }
  const confirmed = await confirmAction({
    title: `Translate the ${title} to ${language}?`,
    details: [
      `Translation model: ${model || state.defaultTranslationModel}`,
      ...(kind === "transcript" ? ["A long transcript is translated in parts and can take a few minutes."] : []),
      "This uses your OpenRouter credit. The original is kept.",
    ],
    confirmLabel: "Translate",
  });
  if (!confirmed || state.aiStatus[id]?.busy) return;

  state.aiStatus[id] = { busy: `Translating to ${language}` };
  state.aiClosed.delete(kind);
  emit("ai-sections", kind);
  const path = kind === "transcript" ? "translate" : `ai/${kind}/translate`;
  try {
    const translation = await api(`/api/transcripts/${encodeURIComponent(key)}/${path}`, "POST", { language, model });
    delete state.aiStatus[id];
    // Reopening the transcript meanwhile loads a new copy of it; regenerating a section drops its translations.
    const d = state.selectedData;
    if (d?.key === key && versionOf(d, kind) === version) {
      d.ai ??= {};
      d.ai[kind] ??= {};
      d.ai[kind].translations = { ...d.ai[kind].translations, [language.toLowerCase()]: translation };
    }
    if (language === targetLanguage()) state.aiTranslated.add(id);
  } catch (err) {
    state.aiStatus[id] = { error: err.message };
  }
  emit("spent");
  if (state.selectedData?.key === key) emit("ai-sections", kind);
}
