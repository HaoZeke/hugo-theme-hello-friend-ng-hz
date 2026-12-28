// Where the focus stands in an open book. It goes along with the reader from block to block, so that the Tab key and a
// screen reader go on from what is in view.

import type { Flow } from "./flow.ts";
import type { OpenChapter } from "./stage.ts";
import { blockOf, type ChapterText, isOnPage, offsetOf } from "./text.ts";

/** Marks the block that has the focus only because the reader is there. The styles show no ring around it. */
export const HERE = "data-reader-here";

/** Cleanups registered by onceLeft for each element, so leaveHere can drop them before another element gets focus. */
const leaves = new WeakMap<HTMLElement, Set<() => void>>();

/** Gives the focus to something that the reader has asked for. The styles show it there. */
export function focusOn(element: HTMLElement): void {
  element.removeAttribute(HERE);
  if (!element.hasAttribute("tabindex")) {
    element.tabIndex = -1;
    onceLeft(element, () => element.removeAttribute("tabindex")); // A click would give it the focus again.
  }
  keepSelection(() => element.focus({ preventScroll: true }));
}

/** Lets the focus go along to a block of the text, or to the text as a whole. */
export function standAt(block: HTMLElement): void {
  if (block === document.activeElement) return;
  focusOn(block);
  block.setAttribute(HERE, "");
  onceLeft(block, () => block.removeAttribute(HERE));
}

/**
 * Releases the block that has the focus only because the reader is there. On iOS Safari, long-pressing words inside a
 * focused non-editable block with tabindex="-1" suppresses the native selection highlight and handles.
 */
export function leaveHere(root: ParentNode = document): void {
  const current = root.querySelector<HTMLElement>(`[${HERE}]`);
  if (!current) return;
  for (const drop of [...(leaves.get(current) ?? [])]) drop();
  current.removeAttribute(HERE);
  if (document.activeElement === current) current.blur();
}

/** Runs once something else has the focus. It comes back from a panel and from a dialog when they close. */
function onceLeft(element: HTMLElement, run: () => void): void {
  const drop = (): void => {
    document.removeEventListener("focusin", leave);
    leaves.get(element)?.delete(drop);
    run();
  };
  const leave = ({ target }: FocusEvent): void => {
    if (target === element || (target as Element).closest("aside, dialog, [popover]")) return;
    drop();
  };
  let set = leaves.get(element);
  if (!set) {
    set = new Set();
    leaves.set(element, set);
  }
  set.add(drop);
  document.addEventListener("focusin", leave);
}

/**
 * Safari forgets which words are selected, and where the reader has clicked, when a script moves the focus. A click
 * with the Shift key selects from there on, also up to a place on another page.
 */
function keepSelection(moveFocus: () => void): void {
  const { anchorNode = null, anchorOffset = 0, focusNode = null, focusOffset = 0 } = getSelection() ?? {};
  moveFocus();
  if (!anchorNode || !focusNode || getSelection()?.rangeCount) return;
  getSelection()?.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset);
}

/** The block that a part of the text stands in. The title of a fold opens and closes it with the space bar. */
function blockAround(node: Node | undefined): HTMLElement | undefined {
  const block = node && blockOf(node);
  const around = block?.localName === "summary" ? block.parentElement : block;
  return around instanceof HTMLElement ? around : undefined;
}

/** The block with the text at a place. */
export function blockAt({ pieces }: ChapterText, place: number): HTMLElement | undefined {
  return blockAround(pieces.find(({ end }) => end > place)?.node);
}

/**
 * The first block from the place of the reader on that begins in view, or else the one that goes on there. The last
 * page can have nothing but the line below the chapter.
 */
export function blockHere(
  { text, end }: Pick<OpenChapter, "text" | "end">,
  { place, shows, isAtEnd }: Pick<Flow, "place" | "shows" | "isAtEnd">,
): HTMLElement | undefined {
  const from = place();
  let goesOn: HTMLElement | undefined;
  let last: HTMLElement | undefined;
  for (const { node, start } of text.pieces.filter(({ end }) => end > from)) {
    const block = blockAround(node);
    if (!block || block === last || !isOnPage(text, start)) continue;
    last = block;
    const begin = offsetOf(text, block);
    if (shows(begin)) return block;
    if (begin > from) break;
    goesOn ??= block;
  }
  if (goesOn && shows(from)) return goesOn;
  return isAtEnd() ? end : undefined;
}
