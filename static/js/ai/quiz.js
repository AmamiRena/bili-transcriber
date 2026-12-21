// Quiz questions, answers and grading.

import { api } from "../api.js";
import { escapeHtml } from "../dom.js";
import { emit } from "../events.js";
import { aiModel } from "../settings.js";
import { state } from "../state.js";
import { shownTranslation } from "./translation.js";

const VERDICTS = { correct: "Correct", partial: "Partly correct", incorrect: "Incorrect" };

// Answers and results belong to the original questions; a translation only replaces the texts.
const textsOf = (question, translation) => translation?.questions.find((q) => q.id === question.id) || question;

// The questions and reference answers as plain text, for the clipboard.
export function quizText(questions, translation) {
  return questions
    .map((q, i) => {
      const { question, answer } = textsOf(q, translation);
      return `${i + 1}. ${question}\n   Reference answer: ${answer}`;
    })
    .join("\n\n");
}

export function renderQuiz(container, key, questions, translation) {
  container.innerHTML = `<ol class="quiz-list">${questions
    .map(
      (q) => `
        <li class="quiz-item" data-question="${escapeHtml(q.id)}">
          <div class="quiz-question">${escapeHtml(textsOf(q, translation).question)}</div>
          <form class="quiz-answer">
            <textarea rows="2" maxlength="2000" aria-label="Your answer" placeholder="Answer in your own words" title="Ctrl/Cmd + Enter to validate">${escapeHtml(state.quizDrafts[q.id] ?? q.result?.user_answer ?? "")}</textarea>
            <button type="submit">Validate</button>
          </form>
          <div class="quiz-result" aria-live="polite"></div>
        </li>
      `
    )
    .join("")}</ol>`;

  container.querySelectorAll(".quiz-item").forEach((node) => {
    const question = questions.find((q) => q.id === node.dataset.question);
    const form = node.querySelector("form");
    const input = node.querySelector("textarea");
    input.addEventListener("input", () => {
      state.quizDrafts[question.id] = input.value;
      updateQuizItem(question);
    });
    input.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey) && !ev.isComposing) form.requestSubmit();
    });
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      validateAnswer(key, question, input.value.trim(), translation?.language);
    });
    updateQuizItem(question);
  });
}

function updateQuizItem(question) {
  const node = document.querySelector(`[data-question="${question.id}"]`);
  if (!node) return; // another transcript is open
  const status = state.quizStatus[question.id] || {};
  const input = node.querySelector("textarea");
  const btn = node.querySelector("button");
  input.readOnly = Boolean(status.busy);
  btn.disabled = Boolean(status.busy) || !input.value.trim();
  btn.textContent = status.busy ? "Checking…" : "Validate";

  const r = question.result;
  let html = "";
  if (status.error) {
    html = `<div class="quiz-feedback error">${escapeHtml(status.error)}</div>`;
  } else if (r && !status.busy && r.user_answer === input.value.trim()) {
    html = `
      <div class="quiz-feedback ${r.verdict}">
        <strong>${VERDICTS[r.verdict]}.</strong> ${escapeHtml(r.explanation)}
        ${r.verdict === "correct" ? "" : `<div>Reference answer: ${escapeHtml(textsOf(question, shownTranslation("quiz")).answer)}</div>`}
      </div>
      ${r.transcript_issue ? `<div class="quiz-feedback notice"><strong>The transcript may be inaccurate here.</strong> ${escapeHtml(r.transcript_issue)}</div>` : ""}
    `;
  }
  node.querySelector(".quiz-result").innerHTML = html;
}

async function validateAnswer(key, question, answer, language) {
  if (!answer || state.quizStatus[question.id]?.busy) return;
  state.quizStatus[question.id] = { busy: true };
  updateQuizItem(question);
  try {
    question.result = await api(
      `/api/transcripts/${encodeURIComponent(key)}/ai/quiz/${question.id}/validate`,
      "POST",
      { answer, model: aiModel().trim(), language }
    );
    delete state.quizStatus[question.id];
  } catch (err) {
    state.quizStatus[question.id] = { error: err.message };
  }
  emit("spent");
  // Reopening the transcript meanwhile loads a new copy of the question.
  const shown = state.selectedData?.ai?.quiz?.questions.find((q) => q.id === question.id);
  if (shown) {
    shown.result = question.result;
    updateQuizItem(shown);
  }
}
