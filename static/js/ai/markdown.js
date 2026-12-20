// Summary text.

import { escapeHtml } from "../dom.js";

// Covers the Markdown the summary prompt allows. Text is escaped first, so model output can't inject HTML.
export function renderMarkdown(source) {
  const inline = (text) =>
    escapeHtml(text)
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>")
      .replace(/`([^`]+)`/g, "<code>$1</code>");

  const html = [];
  const lists = []; // open lists, outermost first: { tag, indent }
  const closeLists = (indent) => {
    while (lists.length && lists[lists.length - 1].indent > indent) html.push(`</li></${lists.pop().tag}>`);
  };
  for (const line of source.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const item = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
    if (item) {
      const indent = item[1].replace(/\t/g, "    ").length;
      const tag = /\d/.test(item[2]) ? "ol" : "ul";
      closeLists(indent);
      const current = lists[lists.length - 1];
      if (current && current.indent === indent && current.tag === tag) {
        html.push("</li>");
      } else {
        if (current && current.indent === indent) html.push(`</li></${lists.pop().tag}>`);
        lists.push({ tag, indent });
        // Sub-bullets can split a numbered list, so keep the number the model wrote.
        html.push(tag === "ol" ? `<ol start="${parseInt(item[2], 10)}">` : "<ul>");
      }
      html.push(`<li>${inline(item[3])}`);
      continue;
    }
    if (lists.length && /^\s/.test(line)) {
      html.push(` ${inline(line.trim())}`); // continuation of the list item
      continue;
    }
    closeLists(-1);
    const heading = line.match(/^(#{1,6})\s+(.*?)\s*#*$/);
    if (heading) {
      const tag = heading[1].length <= 2 ? "h3" : "h4";
      html.push(`<${tag}>${inline(heading[2])}</${tag}>`);
    } else if (!/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      html.push(`<p>${inline(line.trim())}</p>`);
    }
  }
  closeLists(-1);
  return html.join("");
}
