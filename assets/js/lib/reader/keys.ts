// The keys of an open book, besides those that turn its pages.

import { isDialogOpen } from "../dialog.ts";
import { isPlainKey, takesLetters } from "../dom.ts";
import { singleKeyShortcutsEnabled } from "../shortcuts.ts";

/** Runs the action of a key, unless the reader is writing or has turned such keys off. */
export function mountKeys(actions: Readonly<Record<string, () => void>>): void {
  // The window hears of a key before the page does. The search of the site has "/" as well, and
  // in a book it stands for the search of the book.
  window.addEventListener(
    "keydown",
    (event) => {
      const action = actions[event.key];
      if (!action || !isPlainKey(event) || takesLetters(event.target)) return;
      if (isDialogOpen() || !singleKeyShortcutsEnabled()) return;
      event.preventDefault();
      event.stopPropagation();
      action();
    },
    true,
  );
}

/** Escape, for a part that the page has opened. The browser closes what lies above that part itself. */
export function isEscape(event: KeyboardEvent): boolean {
  return event.key === "Escape" && isPlainKey(event) && !isDialogOpen() && !document.querySelector(":popover-open");
}
