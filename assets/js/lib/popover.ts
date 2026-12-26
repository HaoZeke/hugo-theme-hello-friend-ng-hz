// Popovers that the browser closes, such as a footnote or a menu. It gives the focus back to what had it before one
// opened, but only while the focus is inside.

/** One of the kind "manual" is closed by its own script. */
const POPOVER = '[popover]:not([popover="manual"])';

/**
 * Lets Escape give the focus back also when nothing has it. Chrome takes it away when a screen reader comes to plain
 * words in a popover. Escape first puts it into the popover, and the browser does the rest.
 */
export function mountPopovers(): void {
  /** The popover that is open. None when nothing had the focus before. */
  let open: HTMLElement | undefined;
  window.addEventListener(
    "beforetoggle",
    ({ target, newState }) => {
      const popover = target as HTMLElement;
      const { activeElement, body } = document;
      if (newState === "open" && popover.matches(POPOVER) && activeElement !== body) open = popover;
      else if (popover === open) open = undefined;
    },
    true,
  );
  window.addEventListener(
    "keydown",
    ({ key }) => {
      if (key === "Escape" && document.activeElement === document.body) open?.focus({ preventScroll: true });
    },
    true,
  );
}
