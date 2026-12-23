// Quiz questions, answers and grading.

import { api } from "../api.js";
import { escapeHtml } from "../dom.js";
import { emit } from "../events.js";
import { aiModel } from "../settings.js";
import { state } from "../state.js";
import { shownTranslation } from "./translation.js";

export const VERDICTS = { correct: "Correct", partial: "Partly correct", incorrect: "Incorrect" };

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
    .join("")}</ol>
    <div class="quiz-submit">
      <div class="quiz-result" aria-live="polite"></div>
      <button type="button" class="primary">Submit all</button>
    </div>`;

  container.querySelector(".quiz-submit button").addEventListener("click", () => {
    submitAll(key, state.selectedData.ai.quiz, translation?.language);
  });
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
  updateSubmitAll();
}

export const answerOf = (question) => (state.quizDrafts[question.id] ?? question.result?.user_answer ?? "").trim();

// What Submit all sends: every written answer that isn't graded or being checked already.
const answersToSubmit = (quiz) =>
  quiz.questions.filter((q) => {
    const answer = answerOf(q);
    return answer && q.result?.user_answer !== answer && !state.quizStatus[q.id]?.busy;
  });

function updateSubmitAll() {
  const node = document.querySelector(".quiz-submit");
  if (!node) return; // another transcript is open
  const { quiz } = state.selectedData.ai;
  const status = state.quizStatus[quiz.created_at] || {};
  const btn = node.querySelector("button");
  btn.disabled = Boolean(status.busy) || !answersToSubmit(quiz).length;
  btn.textContent = status.busy ? "Checking…" : "Submit all";
  node.querySelector(".quiz-result").innerHTML = status.error
    ? `<div class="quiz-feedback error">${escapeHtml(status.error)}</div>`
    : "";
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

// One request for all answers, so the transcript is sent and paid for once.
async function submitAll(key, quiz, language) {
  const questions = answersToSubmit(quiz);
  if (!questions.length || state.quizStatus[quiz.created_at]?.busy) return;
  const answers = Object.fromEntries(questions.map((q) => [q.id, answerOf(q)]));
  state.quizStatus[quiz.created_at] = { busy: true };
  questions.forEach((q) => {
    state.quizStatus[q.id] = { busy: true };
  });
  questions.forEach(updateQuizItem);
  try {
    const { results } = await api(
      `/api/transcripts/${encodeURIComponent(key)}/ai/quiz/validate`,
      "POST",
      { answers, model: aiModel().trim(), language }
    );
    delete state.quizStatus[quiz.created_at];
    questions.forEach((q) => {
      if (results[q.id]) {
        q.result = results[q.id];
        delete state.quizStatus[q.id];
      } else {
        state.quizStatus[q.id] = { error: "The AI model left this answer out. Submit it again." };
      }
    });
  } catch (err) {
    state.quizStatus[quiz.created_at] = { error: err.message };
    questions.forEach((q) => delete state.quizStatus[q.id]);
  }
  emit("spent");
  // Reopening the transcript meanwhile loads new copies of the questions.
  questions.forEach((q) => {
    const shown = state.selectedData?.ai?.quiz?.questions.find((other) => other.id === q.id);
    if (!shown) return;
    shown.result = q.result;
    updateQuizItem(shown);
  });
}
