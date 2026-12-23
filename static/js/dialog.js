// Asks before an action that costs money or replaces something.

import { escapeHtml } from "./dom.js";

// Resolves to true only when the confirm button is used; Cancel and Esc resolve to false.
export function confirmAction({ title, details, confirmLabel }) {
  const dialog = document.createElement("dialog");
  dialog.className = "confirm-dialog";
  dialog.setAttribute("aria-labelledby", "confirmTitle");
  dialog.innerHTML = `
    <form method="dialog">
      <h2 id="confirmTitle">${escapeHtml(title)}</h2>
      ${details.map((line) => `<p>${escapeHtml(line)}</p>`).join("")}
      <div class="confirm-buttons">
        <button type="submit" value="cancel" autofocus>Cancel</button>
        <button type="submit" value="confirm" class="primary">${escapeHtml(confirmLabel)}</button>
      </div>
    </form>
  `;
  document.body.append(dialog);
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => {
      dialog.remove();
      resolve(dialog.returnValue === "confirm");
    });
    dialog.showModal();
  });
}

// Asks which language goes on which page of an export. Resolves to { left, right }, or to null for Cancel and Esc.
export function choosePages({ title, languages, left, right }) {
  const picker = (side, label, current) => `
    <label>
      ${label}
      <select name="${side}">
        ${languages
          .map(({ id, name }) => `<option value="${escapeHtml(id)}" ${id === current ? "selected" : ""}>${escapeHtml(name)}</option>`)
          .join("")}
      </select>
    </label>
  `;
  const dialog = document.createElement("dialog");
  dialog.className = "confirm-dialog";
  dialog.setAttribute("aria-labelledby", "confirmTitle");
  dialog.innerHTML = `
    <form method="dialog">
      <h2 id="confirmTitle">${escapeHtml(title)}</h2>
      <div class="page-pickers">
        ${picker("left", "Left page", left)}
        ${picker("right", "Right page", right)}
      </div>
      <div class="confirm-buttons">
        <button type="submit" value="cancel">Cancel</button>
        <button type="submit" value="confirm" class="primary">Export</button>
      </div>
    </form>
  `;
  const pickers = dialog.querySelector("form").elements;
  let chosen = { left, right };
  dialog.addEventListener("change", (ev) => {
    // Choosing the language of the other page swaps the two.
    const other = ev.target.name === "left" ? "right" : "left";
    if (pickers.left.value === pickers.right.value) pickers[other].value = chosen[ev.target.name];
    chosen = { left: pickers.left.value, right: pickers.right.value };
  });
  document.body.append(dialog);
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => {
      dialog.remove();
      resolve(dialog.returnValue === "confirm" ? chosen : null);
    });
    dialog.showModal();
  });
}
