// Mind map layout, drawing, zoom, drag and export.

import { downloadBlob, escapeHtml } from "../dom.js";

const MINDMAP_COLORS = ["#0073e6", "#1b7f4b", "#b35900", "#8e3fc4", "#c2385f", "#0b7f8c"];
const measureCtx = document.createElement("canvas").getContext("2d");

function wrapText(text, maxWidth, font) {
  measureCtx.font = font;
  const width = (t) => measureCtx.measureText(t).width;
  const lines = [];
  let line = "";
  const add = (piece) => {
    if (line && width(line + piece) > maxWidth) {
      lines.push(line.trimEnd());
      line = "";
    }
    line = line ? line + piece : piece.trimStart();
  };
  // Break between Chinese characters and between Latin words; split a word only if it can't fit a line.
  // Closing punctuation stays with the character before it.
  for (const token of text.match(/[\x21-\x7e\u00a1-\u024f]+|\s+|.[、，。：；！？）》」』”’]*/gu) || []) {
    if (width(token) > maxWidth) [...token].forEach(add);
    else add(token);
  }
  if (line.trim()) lines.push(line.trimEnd());
  return { lines, width: Math.max(...lines.map(width)) };
}

// Narrows the box while the line count stays the same, so no line is left with a single character.
function wrapBalanced(text, maxWidth, font) {
  let best = wrapText(text, maxWidth, font);
  for (let w = best.width - 6; best.lines.length > 1 && w > 40; w -= 6) {
    const next = wrapText(text, w, font);
    if (next.lines.length > best.lines.length) break;
    if (next.width < best.width) best = next;
  }
  return best;
}

// Branches sit on both sides of the root. Returns boxes and links with the origin at the top-left.
function layoutMindmap(root) {
  const GAP_X = 30;
  const GAP_Y = 10;
  const build = (raw, depth, color) => {
    const size = depth === 0 ? 16 : 13;
    const weight = depth <= 1 ? 700 : 400;
    const text = wrapBalanced(raw.title, depth === 0 ? 150 : 126, `${weight} ${size}px ${getComputedStyle(document.body).fontFamily}`);
    const node = { depth, color, size, lines: text.lines, w: text.width + 22, h: text.lines.length * size * 1.35 + 12 };
    node.children = raw.children.map((child, i) =>
      build(child, depth + 1, depth === 0 ? MINDMAP_COLORS[i % MINDMAP_COLORS.length] : color)
    );
    node.total = Math.max(node.h, stackHeight(node.children));
    return node;
  };
  const stackHeight = (nodes) => nodes.reduce((sum, n) => sum + n.total, 0) + GAP_Y * Math.max(0, nodes.length - 1);

  const tree = build(root, 0, MINDMAP_COLORS[0]);
  const right = [];
  const left = [];
  const half = stackHeight(tree.children) / 2;
  let used = 0;
  tree.children.forEach((branch) => {
    (used + branch.total / 2 <= half || !right.length ? right : left).push(branch);
    used += branch.total;
  });

  const nodes = [tree];
  const links = [];
  tree.x = -tree.w / 2;
  tree.y = -tree.h / 2;
  const place = (parent, children, dir, edge, centerY) => {
    let y = centerY - stackHeight(children) / 2;
    children.forEach((child) => {
      const cy = y + child.total / 2;
      child.x = dir > 0 ? edge + GAP_X : edge - GAP_X - child.w;
      child.y = cy - child.h / 2;
      y += child.total + GAP_Y;
      nodes.push(child);
      links.push({ color: child.color, x1: edge, parent, x2: dir > 0 ? child.x : child.x + child.w, y2: cy, dir });
      place(child, child.children, dir, dir > 0 ? child.x + child.w : child.x, cy);
    });
  };
  place(tree, right, 1, tree.w / 2, 0);
  place(tree, left, -1, -tree.w / 2, 0);

  const pad = 16;
  const minX = Math.min(...nodes.map((n) => n.x)) - pad;
  const minY = Math.min(...nodes.map((n) => n.y)) - pad;
  nodes.forEach((n) => { n.x -= minX; n.y -= minY; });
  links.forEach((l) => { l.x1 -= minX; l.x2 -= minX; l.y2 -= minY; l.y1 = l.parent.y + l.parent.h / 2; });
  return {
    nodes,
    links,
    width: Math.max(...nodes.map((n) => n.x + n.w)) + pad,
    height: Math.max(...nodes.map((n) => n.y + n.h)) + pad,
  };
}

// Links and nodes, styled with attributes only, so the same markup also works as a file of its own.
function mapMarkup(map) {
  const linksSvg = map.links
    .map((l) => {
      const mid = (l.x1 + l.x2) / 2;
      return `<path d="M${l.x1} ${l.y1}C${mid} ${l.y1} ${mid} ${l.y2} ${l.x2} ${l.y2}" fill="none" stroke="${l.color}" stroke-opacity="0.55" stroke-width="1.6" />`;
    })
    .join("");
  const nodesSvg = map.nodes
    .map((n) => {
      const lines = n.lines
        .map((line, i) => `<tspan x="${n.x + n.w / 2}" y="${n.y + 6 + n.size * (1.35 * i + 1.02)}">${escapeHtml(line)}</tspan>`)
        .join("");
      return `
        <g class="${["root", "branch"][n.depth] || ""}">
          <rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="8" fill="${n.depth === 0 ? n.color : "#fff"}" stroke="${n.color}" stroke-width="${n.depth === 1 ? 2 : 1}" />
          <text text-anchor="middle" font-size="${n.size}" font-weight="${n.depth <= 1 ? 700 : 400}" fill="${n.depth === 0 ? "#fff" : "#172033"}">${lines}</text>
        </g>
      `;
    })
    .join("");
  return linksSvg + nodesSvg;
}

// Saves the whole map, whatever the zoom, as an SVG or a PNG at twice its size.
export async function exportMindmap(root, format, filename) {
  const map = layoutMindmap(root);
  const width = Math.ceil(map.width);
  const height = Math.ceil(map.height);
  const font = escapeHtml(getComputedStyle(document.body).fontFamily);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${font}"><rect width="100%" height="100%" fill="#f9fbfe" />${mapMarkup(map)}</svg>`;
  const svgBlob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  if (format === "svg") {
    downloadBlob(svgBlob, `${filename}.svg`);
    return;
  }
  const url = URL.createObjectURL(svgBlob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = 2;
    const canvas = document.createElement("canvas");
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext("2d");
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, width, height);
    const png = await new Promise((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Could not create the PNG."))), "image/png")
    );
    downloadBlob(png, `${filename}.png`);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function renderMindmap(container, root) {
  const map = layoutMindmap(root);

  container.innerHTML = `
    <div class="mindmap">
      <div class="mindmap-controls">
        <button type="button" class="sm" data-zoom="out" aria-label="Zoom out">−</button>
        <button type="button" class="sm" data-zoom="in" aria-label="Zoom in">+</button>
        <button type="button" class="sm" data-zoom="fit">Fit</button>
      </div>
      <svg role="img" aria-label="Mind map: ${escapeHtml(root.title)}"><g>${mapMarkup(map)}</g></svg>
    </div>
  `;

  const box = container.querySelector(".mindmap");
  const svg = box.querySelector("svg");
  const layer = svg.querySelector("g");
  const view = { scale: 0, x: 0, y: 0, fitted: true };
  const fitScale = () => Math.min(1, svg.clientWidth / map.width, svg.clientHeight / map.height);

  // Keeps the map in the window: an axis that fits is centred, a larger one can't be dragged past its edge.
  const clampAxis = (pos, size, room) => (size <= room ? (room - size) / 2 : Math.min(0, Math.max(room - size, pos)));
  const apply = () => {
    if (!svg.clientWidth) return; // section is collapsed
    const min = fitScale();
    view.scale = view.fitted ? min : Math.min(Math.max(2, min), Math.max(min, view.scale));
    view.fitted = view.scale <= min + 1e-6;
    const w = map.width * view.scale;
    const h = map.height * view.scale;
    view.x = clampAxis(view.x, w, svg.clientWidth);
    view.y = clampAxis(view.y, h, svg.clientHeight);
    layer.setAttribute("transform", `translate(${view.x} ${view.y}) scale(${view.scale})`);
    box.classList.toggle("pannable", w > svg.clientWidth + 0.5 || h > svg.clientHeight + 0.5);
    box.querySelector('[data-zoom="out"]').disabled = view.fitted;
    box.querySelector('[data-zoom="fit"]').disabled = view.fitted;
    box.querySelector('[data-zoom="in"]').disabled = view.scale >= 2;
  };
  const zoomAt = (factor, px, py) => {
    const next = Math.min(2, Math.max(fitScale(), view.scale * factor));
    view.x = px - ((px - view.x) * next) / view.scale;
    view.y = py - ((py - view.y) * next) / view.scale;
    view.scale = next;
    view.fitted = false;
    apply();
  };

  box.querySelectorAll("[data-zoom]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.dataset.zoom === "fit") {
        view.fitted = true;
        apply();
      } else {
        zoomAt(btn.dataset.zoom === "in" ? 1.3 : 1 / 1.3, svg.clientWidth / 2, svg.clientHeight / 2);
      }
    });
  });
  // Trackpad pinch arrives as ctrl+wheel; a plain wheel keeps scrolling the page.
  svg.addEventListener("wheel", (ev) => {
    if (!ev.ctrlKey && !ev.metaKey) return;
    ev.preventDefault();
    const rect = svg.getBoundingClientRect();
    zoomAt(Math.exp(-ev.deltaY * 0.01), ev.clientX - rect.left, ev.clientY - rect.top);
  }, { passive: false });

  let drag = null;
  svg.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0 || !box.classList.contains("pannable")) return;
    drag = { px: ev.clientX, py: ev.clientY, x: view.x, y: view.y };
    svg.setPointerCapture(ev.pointerId);
    box.classList.add("dragging");
  });
  svg.addEventListener("pointermove", (ev) => {
    if (!drag) return;
    view.x = drag.x + ev.clientX - drag.px;
    view.y = drag.y + ev.clientY - drag.py;
    apply();
  });
  const endDrag = () => {
    drag = null;
    box.classList.remove("dragging");
  };
  svg.addEventListener("pointerup", endDrag);
  svg.addEventListener("pointercancel", endDrag);

  new ResizeObserver(apply).observe(svg); // also runs the first layout, and again when the section opens
}
