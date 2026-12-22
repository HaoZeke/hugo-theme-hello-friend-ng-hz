const EDITABLE =
  "input, textarea, select, [contenteditable], [role=textbox], [role=searchbox], [role=combobox]";
const MAX_MARKED_WORDS = 16;

export function byId<Kind extends HTMLElement>(id: string): Kind | null {
  return document.getElementById(id) as Kind | null;
}

/** The element that a fragment such as "#results" names, found the way a browser finds it. */
export function fragmentTarget(hash: string): HTMLElement | null {
  const id = hash.slice(1);
  try {
    return byId(id) ?? byId(decodeURIComponent(id));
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

/** Whether an element has a place on the page. It has none in a closed <details>, for example. */
export function isShown(element: Element): boolean {
  return element.checkVisibility?.() ?? element.getClientRects().length > 0;
}

/** How to scroll to a part of the page: at once for a reader who has asked for less motion. */
export function scrollBehavior(): ScrollBehavior {
  return matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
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

/** Not with Shift, which is a shortcut of the browser: Firefox opens its console. */
export function isCommandK(event: KeyboardEvent): boolean {
  // Filling a form from saved data sends key events that have no key.
  const isK = event.key?.toLowerCase() === "k";
  return isK && (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey;
}

export function isSlash(event: KeyboardEvent): boolean {
  return event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey;
}

/** Whether the reader has kept the shortcuts that are a single letter or sign. */
export function singleKeyShortcutsEnabled(): boolean {
  try {
    return localStorage.getItem("hf-shortcuts") !== "off";
  } catch {
    return true; // Storage can be blocked.
  }
}
