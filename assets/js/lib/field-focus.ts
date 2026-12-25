// The text field that has the focus when the reader leaves the page.

import { isEditable, onReturn } from "./dom.ts";

/**
 * Takes the focus out of the field, and gives it back when the reader returns. Chrome sends the state of a field
 * with the focus also when it has already put the page away. That makes it throw the page away, and the Back button
 * has to load it again.
 */
export function mountFieldFocus(): void {
  let field: HTMLElement | undefined;
  window.addEventListener("pagehide", () => {
    const { activeElement: focused } = document;
    field = focused instanceof HTMLElement && isEditable(focused) ? focused : undefined;
    field?.blur();
  });
  onReturn(() => {
    // On a phone, the focus would open the keyboard over the page.
    if (!matchMedia("(pointer: coarse)").matches) field?.focus({ preventScroll: true });
  });
}
