// A footnote opens next to its number, in a popover of the browser. Its number stays inside the
// <sup> that the link back from the list of footnotes leads to.

import { append, fragmentTarget } from "./dom.ts";
import { t } from "./i18n.ts";

const SHOW_AFTER = 220;
const HIDE_AFTER = 280;
/** What stays free between a popover and the edges of the window, and between it and its number. */
const EDGE = 12;
const GAP = 10;

interface Note {
  number: HTMLButtonElement;
  popover: HTMLElement;
}

/**
 * Lets the numbers in a text open their footnotes. The popovers go into a box, from which they can be
 * removed together with the text. Without popovers, the numbers stay links to the list.
 */
export function mountFootnotes(text: ParentNode, box: ParentNode, signal?: AbortSignal): void {
  if (!("showPopover" in HTMLElement.prototype)) return;

  /** The footnote that is open. Another one takes its place, because the browser shows one at a time. */
  let shown: Note | undefined;
  /** The same one after a click on its number. Otherwise it closes when the mouse has left it. */
  let pinned: Note | undefined;
  /** A footnote waiting on the hover delay before opening. */
  let opening: Note | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const clearTimer = (): void => {
    clearTimeout(timer);
    opening = undefined;
  };

  for (const link of text.querySelectorAll<HTMLAnchorElement>('a.footnote-ref[href^="#"]')) {
    const footnote = fragmentTarget(link.hash);
    if (footnote) mountNote(link, footnote);
  }
  const follow = (): void => {
    if (opening) clearTimer();
    if (shown) place(shown);
  };
  // A text can scroll in a box of its own, and the event for that does not come up to the window.
  window.addEventListener("scroll", follow, { capture: true, passive: true, signal });
  window.addEventListener("resize", follow, { signal });
  window.visualViewport?.addEventListener("resize", follow, { signal });
  window.visualViewport?.addEventListener("scroll", follow, { signal });
  // Keyboard focus elsewhere clears accidental hover timers and dismisses unpinned hover popovers.
  document.addEventListener(
    "focusin",
    ({ target }) => {
      if (target instanceof Node && (shown?.popover.contains(target) || target === shown?.number)) return;
      clearTimer();
      if (shown && shown !== pinned) shown.popover.hidePopover();
    },
    { signal },
  );
  signal?.addEventListener("abort", clearTimer);

  function mountNote(link: HTMLAnchorElement, footnote: HTMLElement): void {
    const label = link.textContent?.trim() ?? "";
    const popover = buildPopover(box, label, footnote);
    const number = document.createElement("button");
    number.type = "button";
    // It is still a link for a screen reader. At a button that opens something, Orca gives the letters and the arrow
    // keys to the page instead of reading on with them.
    number.setAttribute("role", "link");
    number.className = "footnote-popover__btn";
    number.textContent = label;
    number.setAttribute("aria-label", numbered("footnote", "Footnote", label));
    number.setAttribute("aria-expanded", "false");
    number.popoverTargetElement = popover;
    link.replaceWith(number);
    const note: Note = { number, popover };

    // The browser opens or closes the popover after this listener.
    number.addEventListener("click", () => {
      clearTimer();
      number.focus({ preventScroll: true }); // Safari does not do this, and the focus has to come back here.
      // When the mouse has opened it already, it is closed first, so that the click opens it again.
      if (shown === note && pinned !== note) popover.hidePopover();
      pinned = note;
    });

    popover.addEventListener("beforetoggle", ({ newState }) => {
      if (newState === "open") {
        shown = note;
        // Compute coordinates before the first paint so reopening after a resize or rotation never flashes stale values.
        queueMicrotask(() => {
          if (shown === note && popover.matches(":popover-open")) place(note);
        });
        return;
      }
      clearTimer(); // The mouse can be on a number, whose footnote would open in a moment.
      if (shown === note) shown = undefined;
      if (pinned === note) pinned = undefined;
    });
    popover.addEventListener("toggle", () => {
      number.setAttribute("aria-expanded", String(shown === note));
      if (shown === note) place(note);
      if (pinned === note) popover.focus({ preventScroll: true });
    });

    onMouse("pointerenter", number, () => {
      opening = note;
      timer = setTimeout(() => {
        opening = undefined;
        if (shown !== note) popover.showPopover();
      }, SHOW_AFTER);
    });
    onMouse("pointerenter", popover, () => {}); // It stays open.
    for (const element of [number, popover]) {
      onMouse("pointerleave", element, () => {
        timer = setTimeout(() => {
          if (shown !== pinned) shown?.popover.hidePopover();
        }, HIDE_AFTER);
      });
    }
  }

  /** Runs when the mouse comes or goes, which also ends what was planned until then. */
  function onMouse(type: "pointerenter" | "pointerleave", element: HTMLElement, run: () => void): void {
    element.addEventListener(type, ({ pointerType }) => {
      if (pointerType !== "mouse") return;
      clearTimer();
      run();
    });
  }
}

function numbered(key: string, fallback: string, label: string): string {
  const template = t(key, fallback);
  if (!label) return template.replace(/\s*\{label\}/g, "");
  return template.includes("{label}") ? template.replace(/\{label\}/g, label) : `${template} ${label}`;
}

function buildPopover(box: ParentNode, label: string, footnote: HTMLElement): HTMLElement {
  const title = numbered("footnote", "Footnote", label);
  const popover = append(box, "aside", "footnote-popover");
  popover.popover = "auto";
  popover.tabIndex = -1;
  popover.setAttribute("role", "note");
  popover.setAttribute("aria-label", title);

  const head = append(popover, "div", "footnote-popover__head");
  append(head, "span", "footnote-popover__title", title);
  const close = append(head, "button", "footnote-popover__close", "×");
  close.type = "button";
  close.setAttribute("aria-label", numbered("closeFootnote", "Close footnote", label));
  close.popoverTargetElement = popover;
  close.popoverTargetAction = "hide";

  // A copy, without the links back to the text and the IDs, which the page has already.
  const copy = footnote.cloneNode(true) as HTMLElement;
  for (const link of copy.querySelectorAll(".footnote-backref, [role=doc-backlink]")) link.remove();
  for (const element of copy.querySelectorAll("[id]")) element.removeAttribute("id");
  append(popover, "div", "footnote-popover__body").append(...copy.childNodes);
  return popover;
}

/** Puts a popover above its number, or below it when there is more space, clamped to the visible viewport. */
function place({ number, popover }: Note): void {
  const vv = window.visualViewport;
  const useVv = vv !== null && vv !== undefined && vv.scale <= 1.05;
  const widthLimit = useVv ? vv.width : window.innerWidth;
  const heightLimit = useVv ? vv.height : window.innerHeight;
  const leftOffset = useVv ? vv.offsetLeft : 0;
  const topOffset = useVv ? vv.offsetTop : 0;
  const { left, top, bottom, width } = number.getBoundingClientRect();
  const size = popover.getBoundingClientRect();
  const minX = leftOffset + EDGE;
  const maxX = Math.max(minX, leftOffset + widthLimit - EDGE - size.width);
  const minY = topOffset + EDGE;
  const maxY = Math.max(minY, topOffset + heightLimit - EDGE - size.height);
  const isAbove = top - minY >= size.height + GAP || top - minY >= topOffset + heightLimit - EDGE - bottom;
  const rawX = left + (width - size.width) / 2;
  const rawY = isAbove ? top - GAP - size.height : bottom + GAP;
  popover.style.setProperty("--fn-left", `${Math.round(Math.min(Math.max(rawX, minX), maxX))}px`);
  popover.style.setProperty("--fn-top", `${Math.round(Math.min(Math.max(rawY, minY), maxY))}px`);
}
