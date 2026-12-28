// The ways to turn a page: keys, the wheel and a finger.

import { isDialogOpen } from "../dialog.ts";
import { isEditable, isPlainKey } from "../dom.ts";
import { HERE } from "./standing.ts";

/** How far a swipe goes at least, and a tap at most, in pixels. A finger never stays quite still. */
const SWIPE = 40;
const TAP = 10;
/** A finger that stays for so long selects a word, in milliseconds. */
const LONG = 400;
/** A tap on this part of the stage turns the page: on the right the next one, on the left the last one. */
const SIDE = 0.22;
/** A wheel or a trackpad that has rested for so long starts another turn, in milliseconds. */
const REST = 150;
/** Parts of the text that do something of their own, or that lie over it. */
export const CONTROLS = 'a, button, summary, label, input, [role="button"], [tabindex="0"], [popover]';
/** Parts of the page that scroll with the same keys. */
const PANELS = "aside, [popover]";
/** Parts of the page that a tap beside them closes. */
const OPEN = ":popover-open, [data-reader-marker]:not([hidden])";

const STEPS: Record<string, 1 | -1> = {
  ArrowRight: 1,
  ArrowDown: 1,
  PageDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
  PageUp: -1,
};

export interface Pages {
  /** The part of the page where a wheel and a finger turn the pages. */
  stage: HTMLElement;
  /** The part of it that shows one page after the other. */
  view: HTMLElement;
}

export interface Turns {
  turn(by: 1 | -1): void;
  goTo(end: "start" | "end"): void;
  /** Called when a non-control touch tap lands in the middle band of the stage. */
  onCenterTap?: () => void;
}

/** Turns the pages until the signal comes. */
export function mountTurning({ stage, view }: Pages, { turn, goTo, onCenterTap }: Turns, signal: AbortSignal): void {
  document.addEventListener(
    "keydown",
    (event) => {
      const { key, shiftKey, target } = event;
      if (!isPlainKey(event) || isDialogOpen() || !(target instanceof Element) || isEditable(target)) return;
      const isSideways = key === "ArrowLeft" || key === "ArrowRight";
      // The reader has not gone to the block himself, so the keys do not scroll it when it is a wide table.
      const from = target.hasAttribute(HERE) ? view : target;
      if (target.closest(PANELS) || isInScrollBox(from, view, isSideways)) return;
      if (key === " " && !from.closest(CONTROLS)) turn(shiftKey ? -1 : 1);
      else if (shiftKey) return; // Selects text.
      else if (key === "Home") goTo("start");
      else if (key === "End") goTo("end");
      else if (STEPS[key]) turn(STEPS[key]);
      else return;
      event.preventDefault();
    },
    { signal },
  );

  let isTurned = false;
  let rest: ReturnType<typeof setTimeout> | undefined;
  stage.addEventListener(
    "wheel",
    (event) => {
      const { deltaX, deltaY } = event;
      const isSideways = Math.abs(deltaX) > Math.abs(deltaY);
      const delta = isSideways ? deltaX : deltaY;
      if (event.ctrlKey || isInScrollBox(event.target as Element, view, isSideways)) return; // Zooms, or scrolls a table.
      event.preventDefault();
      clearTimeout(rest);
      rest = setTimeout(() => {
        isTurned = false;
      }, REST);
      if (isTurned || Math.abs(delta) < 2) return;
      isTurned = true; // One gesture sends many events.
      turn(delta > 0 ? 1 : -1);
    },
    { passive: false, signal },
  );

  let start: PointerEvent | undefined;
  /** Whether a tap closes a footnote, a menu or the buttons beside a highlight. It does nothing else then. */
  let isClosing = false;
  /** Whether the finger has turned a page. */
  let isUsed = false;
  const isSwipe = (x: number, y: number): boolean => Math.abs(x) > SWIPE && Math.abs(x) > 2 * Math.abs(y);
  /** Where a finger leads that was put down and is lifted now. */
  const gestureOf = (
    from: PointerEvent,
    { clientX, clientY, timeStamp }: PointerEvent,
  ): 1 | -1 | "center" | undefined => {
    const x = clientX - from.clientX;
    const y = clientY - from.clientY;
    if (getSelection()?.isCollapsed === false) return undefined;
    if (isSwipe(x, y)) return x < 0 ? 1 : -1;
    const isTap = Math.hypot(x, y) < TAP && timeStamp - from.timeStamp < LONG;
    if (!isTap || isClosing || (from.target as Element).closest(CONTROLS)) return undefined;
    const { left, width } = stage.getBoundingClientRect();
    const share = (clientX - left) / width;
    if (share > 1 - SIDE) return 1;
    if (share < SIDE) return -1;
    return "center";
  };
  stage.addEventListener(
    "pointerdown",
    (event) => {
      // A finger put down while words are selected is adjusting handles or dismissing the selection, never turning.
      start =
        event.pointerType === "touch" && event.isPrimary && getSelection()?.isCollapsed !== false ? event : undefined;
      isClosing = document.querySelector(OPEN) !== null;
    },
    { signal },
  );
  // The browser takes over, to scroll a table or to select text.
  stage.addEventListener("pointercancel", () => (start = undefined), { signal });
  // Chrome can consume the next tap to stop a fling. Claim the sideways movement once it is
  // a page turn. Leave a pinch, a selection and scrolling inside the text to the browser.
  stage.addEventListener(
    "touchmove",
    (event) => {
      if (!start || !event.cancelable || event.touches.length !== 1) return;
      const finger = event.touches[0];
      if (!finger || !isSwipe(finger.clientX - start.clientX, finger.clientY - start.clientY)) return;
      if (getSelection()?.isCollapsed === false || isInScrollBox(start.target as Element, view, true)) return;
      event.preventDefault();
    },
    { passive: false, signal },
  );
  stage.addEventListener(
    "pointerup",
    (event) => {
      const gesture = start?.pointerId === event.pointerId ? gestureOf(start, event) : undefined;
      start = undefined;
      isUsed = gesture === 1 || gesture === -1;
      if (gesture === 1 || gesture === -1) turn(gesture);
      else if (gesture === "center") onCenterTap?.();
    },
    { signal },
  );
  // A click would follow, on what stands at this point of the new page. The tap does not wait for it,
  // since Chrome sends none right after a swipe.
  stage.addEventListener("touchend", (event) => isUsed && event.preventDefault(), { signal });
}

/** Whether an element is in a box within the view that scrolls in this direction, such as a wide table. */
function isInScrollBox(target: Element, view: Element, isSideways: boolean): boolean {
  for (let box: Element | null = target; box && box !== view; box = box.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(box);
    const isTooLarge = isSideways ? box.scrollWidth > box.clientWidth + 1 : box.scrollHeight > box.clientHeight + 1;
    if (isTooLarge && /auto|scroll/.test(isSideways ? overflowX : overflowY)) return true;
  }
  return false;
}
