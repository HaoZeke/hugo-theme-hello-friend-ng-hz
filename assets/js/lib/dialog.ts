// Dialogs. The browser keeps the focus inside an open one, and gives it back afterwards.

import { isCommandK, isCommandShiftP, isEditable, isGreaterThan, isShown, isSlash } from "./dom.ts";
import { leavePopover } from "./popover.ts";

/** Lets its close buttons and a press on the backdrop close a dialog. No search opens around it. */
export function mountDialog(dialog: HTMLDialogElement): void {
  for (const button of dialog.querySelectorAll("[data-dialog-close]")) {
    button.addEventListener("click", () => dialog.close());
  }
  // A click on the backdrop has the dialog itself as its target. A press that started
  // inside, for example to select text, does not count.
  let pressedBackdrop = false;
  dialog.addEventListener("pointerdown", (event) => {
    pressedBackdrop = event.target === dialog;
  });
  dialog.addEventListener("click", (event) => {
    if (pressedBackdrop && event.target === dialog) dialog.close();
    pressedBackdrop = false;
  });
  // While the dialog is open, the keys for a search reach no script: neither the theme's, nor
  // that of a search which the site has added. The browser has uses of its own for them.
  window.addEventListener(
    "keydown",
    (event) => {
      const isChord = isCommandK(event) || isCommandShiftP(event);
      const isSingle = isSlash(event) || isGreaterThan(event);
      if (!dialog.open || !(isChord || isSingle)) return;
      event.stopPropagation();
      if (isChord || !isEditable(event.target)) event.preventDefault();
    },
    true,
  );
}

/** Opens a dialog. When it closes, the focus goes back to its opener, or else to what has it now. */
export function openDialog(dialog: HTMLDialogElement, opener?: HTMLElement): void {
  if (dialog.open) return;
  opener?.focus({ preventScroll: true }); // Safari does not do this for a button that is clicked.
  leavePopover();
  dialog.showModal();
}

/** Whether a dialog covers the page. Nothing else should open over it. */
export function isDialogOpen(): boolean {
  return isDocSearchOpen() || [...document.querySelectorAll('dialog[open], [aria-modal="true"]')].some(coversPage);
}

/** DocSearch covers the page too, but does not say so in its markup. */
export function isDocSearchOpen(): boolean {
  return document.body.classList.contains("DocSearch--active");
}

/** Services such as a consent manager have theirs in every page, and hide it in one of many ways. */
function coversPage(dialog: Element): boolean {
  if (!isShown(dialog) || dialog.closest('[aria-hidden="true"]')) return false;
  const { visibility, opacity } = getComputedStyle(dialog);
  return visibility !== "hidden" && opacity !== "0";
}
