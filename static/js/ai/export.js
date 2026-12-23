// Saves the summary, transcript or quiz as a Markdown file. Once it has a translation, the file is laid out
// like an open book: one language on the left page, the other on the right.

import { choosePages } from "../dialog.js";
import { downloadBlob, escapeHtml } from "../dom.js";
import { fmtTime } from "../format.js";
import { EXPORT_PAGES_STORAGE_KEY, targetLanguage } from "../settings.js";
import { state } from "../state.js";
import { renderMarkdown } from "./markdown.js";
import { VERDICTS, answerOf } from "./quiz.js";

const ORIGINAL = ""; // stands for the original among the lowercase names translations are saved under

// Markdown has no columns, and a table brings the borders and stripes of whatever shows the file. So the pages
// are a borderless grid, with its styles inline because Markdown viewers ignore style sheets.
const PAGES = "display:grid;line-height:1.7;overflow-wrap:anywhere;grid-template-columns:";
const LEFT = "padding:0 1.8em .8em 0;border-right:1px solid rgba(128,128,128,.3)";
const RIGHT = "padding:0 0 .8em 1.8em";
const TIME = "padding-right:1.4em;font-size:.8em;line-height:2.125;opacity:.55";
const ACROSS = "grid-column:1/-1;margin:.2em 0 1.8em;padding:.7em 1em;border-radius:8px;background:rgba(128,128,128,.1)";
const TAG_STYLES = {
  h3: "margin:.8em 0 0",
  h4: "margin:.6em 0 0",
  p: "margin:0",
  ul: "margin:0;padding-left:1.3em",
  ol: "margin:0;padding-left:1.3em",
};

const cell = (style, html) => `<div style="${style}">${html}</div>`;
const pages = (columns, cells) => `${[`<div style="${PAGES}${columns}">`, ...cells, "</div>"].join("\n")}\n`;
const TWO_PAGES = "minmax(0,1fr) minmax(0,1fr)";

// Plain text for the pages, and for a file in one language. A line break would end the block it is in.
const toHtml = (text) => escapeHtml(text.trim()).replace(/\s*\n\s*/g, "<br>");
const toMarkdown = (text) =>
  text.trim().replace(/[\\`*_[\]<~$]|&(?=#?\w+;)/g, "\\$&").replace(/\s*\n\s*/g, "<br>");

// A summary's headings, paragraphs and top-level bullets, each with what is indented below it. A translation
// keeps the line structure, so both languages come apart at the same places.
function summaryBlocks(markdown) {
  const blocks = [];
  for (const line of markdown.split(/\r?\n/)) {
    if (/^\s/.test(line) && blocks.length) blocks[blocks.length - 1] += `\n${line}`;
    else if (line.trim()) blocks.push(line);
  }
  return blocks;
}

function summaryPages(left, right) {
  const html = (block = "") =>
    renderMarkdown(block).replace(/<(h3|h4|p|ul|ol)\b/g, (tag, name) => `${tag} style="${TAG_STYLES[name]}"`);
  const [leftBlocks, rightBlocks] = [left, right].map((version) => summaryBlocks(version.markdown));
  const cells = [];
  for (let i = 0; i < Math.max(leftBlocks.length, rightBlocks.length); i += 1) {
    cells.push(cell(LEFT, html(leftBlocks[i])), cell(RIGHT, html(rightBlocks[i])));
  }
  return pages(TWO_PAGES, cells);
}

function transcriptPages(left, right, segments) {
  const cells = segments.flatMap((seg, i) => [
    cell(TIME, fmtTime(seg.start)),
    cell(LEFT, toHtml(left.texts[i])),
    cell(RIGHT, toHtml(right.texts[i])),
  ]);
  return pages(`auto ${TWO_PAGES}`, cells);
}

// Your answer and the AI's feedback, as [label, text]. As on the page, feedback on an answer you have changed
// since is left out.
function answerParts(question) {
  const answer = answerOf(question);
  if (!answer) return [];
  const result = question.result;
  const parts = [["Your answer:", answer]];
  if (result?.user_answer === answer) {
    parts.push([`${VERDICTS[result.verdict]}.`, result.explanation]);
    if (result.transcript_issue) parts.push(["The transcript may be inaccurate here.", result.transcript_issue]);
  }
  return parts;
}

function quizPages(left, right, questions) {
  const cells = questions.flatMap((q, i) => {
    const [l, r] = [left, right].map((version) => version.questions.find((other) => other.id === q.id));
    const question = (texts) => `<strong>${i + 1}. ${toHtml(texts.question)}</strong>`;
    const reference = (texts) => `Reference answer: ${toHtml(texts.answer)}`;
    const parts = answerParts(q).map(([label, text]) => `<strong>${label}</strong> ${toHtml(text)}`);
    return [
      cell(LEFT, question(l)),
      cell(RIGHT, question(r)),
      cell(LEFT, reference(l)),
      cell(RIGHT, reference(r)),
      ...(parts.length ? [cell(ACROSS, parts.join("<br>"))] : []),
    ];
  });
  return pages(TWO_PAGES, cells);
}

function quizMarkdown(questions) {
  return questions
    .map((q, i) =>
      [
        `## ${i + 1}. ${toMarkdown(q.question)}`,
        ...[["Reference answer:", q.answer], ...answerParts(q)].map(
          ([label, text]) => `**${label}** ${toMarkdown(text)}`
        ),
      ].join("\n\n")
    )
    .join("\n\n");
}

const EXPORTS = {
  summary: {
    one: (d) => d.ai.summary.markdown,
    two: (d, left, right) => summaryPages(left, right),
  },
  transcript: {
    one: (d) => d.segments.map((seg) => `[${fmtTime(seg.start)}] ${toMarkdown(seg.text)}`).join("\n\n"),
    two: (d, left, right) => transcriptPages(left, right, d.segments),
  },
  quiz: {
    one: (d) => quizMarkdown(d.ai.quiz.questions),
    two: (d, left, right) => quizPages(left, right, d.ai.quiz.questions),
  },
};

// The choice made last time, as far as there are such translations here; at first, the original on the left.
function startingPages(ids) {
  const last = JSON.parse(localStorage.getItem(EXPORT_PAGES_STORAGE_KEY) || "{}");
  let left = ids.find((id) => id === last.left);
  let right = ids.find((id) => id === last.right);
  left ??= ids.find((id) => id !== right);
  right ??= ids.find((id) => id !== left);
  return { left, right };
}

export async function exportMarkdown(kind, title) {
  const d = state.selectedData;
  const translations = d.ai?.[kind]?.translations ?? {};
  const target = targetLanguage().toLowerCase();
  const ids = [ORIGINAL, ...Object.keys(translations).sort((a, b) => (b === target) - (a === target))];
  let markdown;
  if (ids.length === 1) {
    markdown = `${EXPORTS[kind].one(d)}\n`;
  } else {
    const chosen = await choosePages({
      title: `Export the ${title}`,
      languages: ids.map((id) => ({ id, name: id === ORIGINAL ? "Original" : translations[id].language })),
      ...startingPages(ids),
    });
    if (!chosen) return;
    localStorage.setItem(EXPORT_PAGES_STORAGE_KEY, JSON.stringify(chosen));
    const original = kind === "transcript" ? { texts: d.segments.map((seg) => seg.text) } : d.ai[kind];
    const version = (id) => (id === ORIGINAL ? original : translations[id]);
    markdown = EXPORTS[kind].two(d, version(chosen.left), version(chosen.right));
  }
  downloadBlob(new Blob([markdown], { type: "text/markdown;charset=utf-8" }), `${d.key}_${kind}.md`);
}
