// Server defaults, and the model choices this browser remembers.

import { el } from "./dom.js";
import { state } from "./state.js";

export const MODEL_STORAGE_KEY = "transcriber.model";
export const AI_MODEL_STORAGE_KEY = "transcriber.aiModel";
export const TRANSLATION_MODEL_STORAGE_KEY = "transcriber.translationModel";
export const TARGET_LANGUAGE_STORAGE_KEY = "transcriber.targetLanguage";
export const EXPORT_PAGES_STORAGE_KEY = "transcriber.exportPages";

// Blank is allowed: the server falls back to its default model.
export function validateModelClient(model, example = "qwen/qwen3-asr-1.7b") {
  return !model || /^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._:-]+$/.test(model)
    ? null
    : `Model must be an OpenRouter ID in the form provider/model, e.g. ${example}.`;
}

export function aiModel() {
  return localStorage.getItem(AI_MODEL_STORAGE_KEY) ?? state.defaultAiModel;
}

export function translationModel() {
  return localStorage.getItem(TRANSLATION_MODEL_STORAGE_KEY) ?? state.defaultTranslationModel;
}

export function targetLanguage() {
  return localStorage.getItem(TARGET_LANGUAGE_STORAGE_KEY) || state.defaultTargetLanguage;
}

export async function loadConfig() {
  const resp = await fetch("/api/config");
  const cfg = await resp.json();
  el("modelInput").placeholder = cfg.default_model;
  el("modelInput").value = localStorage.getItem(MODEL_STORAGE_KEY) || cfg.default_model;

  state.defaultAiModel = cfg.default_llm_model;
  state.defaultTranslationModel = cfg.default_translation_model;
  state.defaultTargetLanguage = cfg.default_target_language;
  state.maxLanguageName = cfg.max_language_name;

  if (cfg.default_cookies_browser) {
    el("cookiesSelect").value = cfg.default_cookies_browser;
  }

  const pill = el("keyStatus");
  if (cfg.api_key_configured) {
    pill.textContent = "OpenRouter key ready";
    pill.className = "status-pill ok";
  } else {
    pill.textContent = "OPENROUTER_API_KEY missing";
    pill.className = "status-pill warn";
  }
}
