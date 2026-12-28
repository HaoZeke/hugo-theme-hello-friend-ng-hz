const EDITABLE =
  "input, textarea, select, [contenteditable], [role=textbox], [role=searchbox], [role=combobox]";
const MAX_MARKED_WORDS = 16;

export function byId<Kind extends HTMLElement>(id: string): Kind | null {
  return document.getElementById(id) as Kind | null;
}

/** The element of a page that a fragment such as "#results" names, found the way a browser finds it. */
export function fragmentTarget(hash: string, page: Document = document): HTMLElement | null {
  const id = hash.slice(1);
  try {
    return page.getElementById(id) ?? page.getElementById(decodeURIComponent(id));
  } catch {
    return null; // A "%" that does not start a code.
  }
}

/** Runs when the reader comes back to the page and the browser had kept it as it was. */
export function onReturn(run: () => void): void {
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) run();
  });
}

export function isText(node: Node): node is Text {
  return node.nodeType === Node.TEXT_NODE;
}

/** The number of a footnote in a text. */
export const FOOTNOTE_NUMBER = 'sup[id*="fnref"]';

/** Takes the numbers of footnotes out of a copy of a text, with the spaces that stand before them. */
export function removeFootnoteNumbers(copy: Element): void {
  for (const number of copy.querySelectorAll(FOOTNOTE_NUMBER)) {
    const before = (number.closest(".footnote-tie") ?? number).previousSibling;
    if (before && isText(before)) before.data = before.data.trimEnd();
    number.remove();
  }
}

/** Whether an element has a place on the page. It has none in a closed <details>, for example. */
export function isShown(element: Element): boolean {
  return element.checkVisibility?.() ?? element.getClientRects().length > 0;
}

/** How to scroll to a part of the page: at once for a reader who has asked for less motion. */
export function scrollBehavior(): ScrollBehavior {
  return matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}

/** What stays free above and below an element that a box scrolls to, unless the styles of the box say it. */
const SPACE = 16;

/** Scrolls the boxes around an element, up to this one, until it is well inside them. The page stays where it is. */
export function revealIn(outer: Element, element: Element): void {
  let { top, bottom } = element.getBoundingClientRect();
  for (let box = element.parentElement; box && outer.contains(box); box = box.parentElement) {
    const { overflowY, scrollPaddingTop, scrollPaddingBottom } = getComputedStyle(box);
    if (overflowY === "visible") continue;
    const { top: start, bottom: end } = box.getBoundingClientRect();
    const above = top - (Number.parseFloat(scrollPaddingTop) || SPACE) - start;
    const below = bottom + (Number.parseFloat(scrollPaddingBottom) || SPACE) - end;
    const wanted = above < 0 ? above : Math.max(below, 0);
    // A box stops at its ends. The one around it goes the rest of the way.
    const { scrollTop, scrollHeight, clientHeight } = box;
    const distance = Math.max(-scrollTop, Math.min(wanted, scrollHeight - clientHeight - scrollTop));
    if (!distance) continue;
    box.scrollBy({ top: distance, behavior: scrollBehavior() });
    top -= distance;
    bottom -= distance;
  }
}

/** Adds a child element. The text is set as text, never as markup. */
export function append<Tag extends keyof HTMLElementTagNameMap>(
  parent: ParentNode,
  tag: Tag,
  className = "",
  text = "",
): HTMLElementTagNameMap[Tag] {
  const child = document.createElement(tag);
  if (className) child.className = className;
  if (text) child.textContent = text;
  parent.append(child);
  return child;
}

/** Writes a text when it is another one. The browser tells a screen reader of everything that is written. */
export function updateText(element: Element, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}

/** Gives an attribute a value when it has another one. */
export function updateAttribute(element: Element, name: string, value: string): void {
  if (element.getAttribute(name) !== value) element.setAttribute(name, value);
}

/** Writes text into an empty element, with every word of the query marked. */
export function highlight(node: ParentNode, text: string, query: string): void {
  const words = [...new Set(query.split(/\s+/).filter(Boolean))]
    .slice(0, MAX_MARKED_WORDS)
    .sort((a, b) => b.length - a.length)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  let done = 0;
  if (words.length) {
    for (const match of text.matchAll(new RegExp(words.join("|"), "gi"))) {
      if (match.index > done) node.append(text.slice(done, match.index));
      append(node, "mark", "", match[0]);
      done = match.index + match[0].length;
    }
  }
  if (done < text.length) node.append(text.slice(done));
}

/** A click that would follow a link in this tab. */
export function isPlainClick(event: MouseEvent): boolean {
  return (
    !event.defaultPrevented &&
    event.button === 0 &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

/** A key pressed on its own, and not to compose text. */
export function isPlainKey(event: KeyboardEvent): boolean {
  return !(event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey);
}

/**
 * Where an arrow key, Home or End leads in a row of links or buttons, from one place to another.
 * The ends are joined. Undefined for every other key.
 */
export function placeAfterKey(
  key: string,
  from: number,
  length: number,
  [next, previous] = ["ArrowDown", "ArrowUp"],
): number | undefined {
  if (key === next) return (from + 1) % length;
  if (key === previous) return (from <= 0 ? length : from) - 1;
  if (key === "Home") return 0;
  return key === "End" ? length - 1 : undefined;
}

export function isEditable(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(EDITABLE) !== null;
}

/** Whether letters go into a field. A slider and a switch have the focus as well, but take none. */
export function takesLetters(target: EventTarget | null): boolean {
  return isEditable(target) && !(target as Element).matches('[type="range"], [type="radio"], [type="checkbox"]');
}

/** Not with Shift, which is a shortcut of the browser: Firefox opens its console. */
export function isCommandK(event: KeyboardEvent): boolean {
  // Filling a form from saved data sends key events that have no key.
  const isK = event.key?.toLowerCase() === "k";
  return isK && (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey;
}

export function isCommandShiftP(event: KeyboardEvent): boolean {
  const isP = event.key?.toLowerCase() === "p";
  return isP && (event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey;
}

export function isSlash(event: KeyboardEvent): boolean {
  return event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey;
}

export function isGreaterThan(event: KeyboardEvent): boolean {
  return event.key === ">" && !event.ctrlKey && !event.metaKey && !event.altKey;
}
