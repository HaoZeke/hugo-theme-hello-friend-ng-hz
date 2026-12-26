// The contents of a book, its search and the notes stand beside its text, one of them at a time. In a
// narrow window they lie over the text.

import { byId, isShown } from "../dom.ts";
import { leavePopover } from "../popover.ts";
import { isEscape } from "./keys.ts";
import { standAt } from "./standing.ts";

/** The styles have the same width. */
const NARROW = "(max-width: 60em)";

export interface PanelEvents {
  /** The reader has opened this panel, or closed the one that was open: "". */
  onChange(id: string): void;
  /**
   * The block of the text where the reader goes on now that the panel is closed. None when he can go back to what had
   * the focus before.
   */
  goesOnAt(before: HTMLElement | undefined): HTMLElement | undefined;
}

export interface Panels {
  open(id: string): void;
  toggle(id: string): void;
  /** Closes a panel that lies over the text, and says whether there was one. */
  uncover(): boolean;
}

/**
 * Lets every button with aria-controls open and close its panel. While a panel covers the text, only
 * the panel can be used.
 */
export function mountPanels(frame: HTMLElement, covered: HTMLElement[], { onChange, goesOnAt }: PanelEvents): Panels {
  const buttons = [...frame.querySelectorAll<HTMLButtonElement>("button[aria-controls]")];
  const narrow = matchMedia(NARROW);
  let shown = "";
  /** What had the focus before the panels. */
  let before: HTMLElement | undefined;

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

  /** What has the focus, unless that is in the open panel. */
  const findFocus = (): HTMLElement | undefined => {
    const { activeElement, body } = document;
    const isOutside = activeElement !== body && !byId(shown)?.contains(activeElement);
    return isOutside ? (activeElement as HTMLElement) : undefined;
  };

  const open = (id: string): void => {
    leavePopover();
    before = findFocus() ?? (shown ? before : undefined);
    show(id);
    onChange(id);
    const panel = byId(id);
    const field = panel?.querySelector<HTMLInputElement>('input[type="search"]');
    (field ?? panel?.querySelector<HTMLElement>("[aria-current]") ?? panel)?.focus();
    field?.select(); // The next letter takes the place of the last search.
  };
  const close = (): void => {
    const button = buttons.find((each) => each.getAttribute("aria-controls") === shown);
    const isOutside = findFocus() !== undefined; // The reader is in the text again, for example.
    show("");
    onChange("");
    if (isOutside) return;
    const block = goesOnAt(before);
    if (block) standAt(block);
    else (before && isShown(before) ? before : button)?.focus({ preventScroll: true });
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
    if (shown && isEscape(event)) close();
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
