// The field above a list that narrows the list down while the reader types.

import { isPlainKey } from "./dom.ts";

export interface FilterField {
  input: HTMLInputElement;
  /** The button that is offered when nothing matches. */
  clearButton?: HTMLElement | null;
  /** Shows what matches. Runs after every change of the text. */
  update: () => void;
  /** Where the down arrow leads: the first link that is shown. */
  firstResult: () => HTMLElement | null;
}

/** Escape and the button empty the field, and the down arrow leads from it into the list. */
export function mountFilterField({ input, clearButton, update, firstResult }: FilterField): void {
  const clear = (): void => {
    input.value = "";
    update();
  };

  input.addEventListener("input", update);
  input.addEventListener("keydown", (event) => {
    if (!isPlainKey(event)) return;
    if (event.key === "Escape" && input.value) {
      event.preventDefault();
      clear();
    } else if (event.key === "ArrowDown") {
      const result = firstResult();
      if (!result) return;
      event.preventDefault();
      result.focus();
    }
  });
  clearButton?.addEventListener("click", () => {
    clear();
    input.focus({ preventScroll: true });
  });
}
