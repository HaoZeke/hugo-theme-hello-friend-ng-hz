// The text field that has the focus when the reader leaves the page.

import { isEditable, onReturn } from "./dom.ts";

/**
 * Takes the focus out of the field, and gives it back when the reader returns. Chrome sends the state of a field
 * with the focus also when it has already put the page away. That makes it throw the page away, and the Back button
 * has to load it again.
 */
export function mountFieldFocus(): void {
  let field: HTMLElement | undefined;
  let leaving: HTMLElement | undefined;
  let timer: number | undefined;

  function forget(): void {
    window.clearTimeout(timer);
    leaving = undefined;
  }

  // Chrome can move focus to the body before pagehide. Keep the field for this turn only.
  // A click away from the field or a Tab to another control ends the edit.
  document.addEventListener("focusin", forget);
  document.addEventListener("focusout", ({ target, relatedTarget }) => {
    forget();
    if (relatedTarget === null && target instanceof HTMLElement && isEditable(target)) {
      leaving = target;
      timer = window.setTimeout(forget, 0);
    }
  });
  window.addEventListener("pagehide", () => {
    const { activeElement } = document;
    const focused = activeElement === document.body ? leaving : activeElement;
    field = focused instanceof HTMLElement && isEditable(focused) ? focused : undefined;
    field?.blur();
    forget();
  });
  onReturn(() => {
    // On a phone, the focus would open the keyboard over the page.
    if (!matchMedia("(pointer: coarse)").matches) field?.focus({ preventScroll: true });
  });
}
