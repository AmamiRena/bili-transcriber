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
