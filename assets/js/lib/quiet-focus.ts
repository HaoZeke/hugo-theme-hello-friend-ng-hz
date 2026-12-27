// The ring of the focus shows a reader with the keyboard where he is. When something else gets the focus after a click
// or a tap, such as the first entry of a menu, only Safari shows the ring as well. It looks as if that was chosen.

import { takesLetters } from "./dom.ts";

/** Hides the ring of what gets the focus after a click, until the next key. The styles have a rule for "data-quiet". */
export function mountQuietFocus(): void {
  let isPointed = false;
  let quiet: HTMLElement | undefined;
  const showRing = (): void => {
    delete quiet?.dataset.quiet;
    quiet = undefined;
  };
  // The keyboard clicks too, but counts no clicks. Firefox counts one for a link, and names no pointer then.
  window.addEventListener(
    "click",
    ({ detail, pointerType }) => (isPointed = detail > 0 && pointerType !== ""),
    true,
  );
  window.addEventListener("focusin", ({ target }) => {
    showRing();
    if (!isPointed || takesLetters(target)) return; // A field shows where the next letter goes.
    quiet = target as HTMLElement;
    quiet.dataset.quiet = "";
  });
  window.addEventListener(
    "keydown",
    () => {
      isPointed = false;
      showRing();
    },
    true,
  );
}
