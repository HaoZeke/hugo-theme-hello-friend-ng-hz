// The contents and the search of a book stand beside its text, one of them at a time. In a narrow
// window they lie over the text.

import { isDialogOpen } from "../dialog.ts";
import { byId, isPlainKey } from "../dom.ts";

/** The styles have the same width. */
const NARROW = "(max-width: 60em)";

export interface Panels {
  open(id: string): void;
  toggle(id: string): void;
  /** Closes a panel that lies over the text, and says whether there was one. */
  uncover(): boolean;
}

/**
 * Lets every button with aria-controls open and close its panel. While a panel covers the text, only
 * the panel can be used. The function runs when the reader has opened one, or closed it with "".
 */
export function mountPanels(frame: HTMLElement, covered: HTMLElement[], onChange: (id: string) => void): Panels {
  const buttons = [...frame.querySelectorAll<HTMLButtonElement>("button[aria-controls]")];
  const narrow = matchMedia(NARROW);
  let shown = "";

  const show = (id: string): void => {
    shown = id;
    for (const button of buttons) {
      const name = button.getAttribute("aria-controls") ?? "";
      button.setAttribute("aria-expanded", String(name === id));
      const panel = byId(name);
      if (panel) panel.hidden = name !== id;
    }
    cover();
  };
  const cover = (): void => {
    for (const part of covered) part.inert = Boolean(shown) && narrow.matches;
  };

  const open = (id: string): void => {
    show(id);
    onChange(id);
    const panel = byId(id);
    const field = panel?.querySelector("input");
    (field ?? panel?.querySelector<HTMLElement>("[aria-current]") ?? panel)?.focus();
    field?.select(); // The next letter takes the place of the last search.
  };
  const close = (): void => {
    const button = buttons.find((each) => each.getAttribute("aria-controls") === shown);
    show("");
    onChange("");
    button?.focus({ preventScroll: true });
  };
  const toggle = (id: string): void => (id === shown ? close() : open(id));

  for (const button of buttons) {
    button.addEventListener("click", () => toggle(button.getAttribute("aria-controls") ?? ""));
  }
  for (const button of frame.querySelectorAll("[data-reader-close]")) button.addEventListener("click", close);
  // What a panel covers hears no click. The part of the page around it does.
  frame.addEventListener("click", ({ target }) => {
    if (covered.some((part) => part.inert && part.parentElement === target)) close();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !shown || !isPlainKey(event)) return;
    // The browser closes what lies above the panel.
    if (!isDialogOpen() && !document.querySelector(":popover-open")) close();
  });
  narrow.addEventListener("change", cover);

  return {
    open,
    toggle,
    uncover() {
      const isCovered = Boolean(shown) && narrow.matches;
      if (isCovered) show("");
      return isCovered;
    },
  };
}
