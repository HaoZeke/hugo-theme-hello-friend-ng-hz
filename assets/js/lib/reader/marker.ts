// The buttons beside words that the reader has selected, or that he has highlighted before.

import { isPlainClick, updateAttribute } from "../dom.ts";
import { t } from "../i18n.ts";
import { type Colors, displayColor, HIGHLIGHT_COLORS, type HighlightColor } from "./colors.ts";
import { isEscape } from "./keys.ts";
import { wiktionaryUrl } from "./lookup.ts";
import type { PlacedMark } from "./marks.ts";
import { partOf } from "./parts.ts";
import { type ChapterText, type Part, partIn, rangeOf } from "./text.ts";
import { CONTROLS } from "./turning.ts";

/** The buttons come when a selection has not changed for so long, in milliseconds. */
const PAUSE = 250;
/** What stays free around them, in pixels. */
const GAP = 8;
/** Room kept below touch-selected words for the native selection handles, in pixels. */
const TOUCH_CLEARANCE = 40;

export interface MarkedChapter {
  /** The text of the chapter on the page, and what is highlighted in it. */
  text(): ChapterText;
  highlights(): readonly PlacedMark[];
  colors: Colors;
  /** BCP-47 language tag of the book or open chapter, used for Wiktionary links. */
  language?(): string;
}

export interface MarkerActions {
  /** Highlights the words in this color (or the chosen color), or recolors an existing highlight. */
  highlight(color?: HighlightColor): void;
  /** Removes the highlight that the words lie in. */
  remove(): void;
  /** Writes a note for the words. */
  write(): void;
  /** Opens the flashcard editor prefilled from the selected or highlighted words. */
  makeCard(button: HTMLElement): void;
  /** Copies a direct link to the selected or highlighted words. */
  copyLink(button: HTMLElement): void;
  /** Copies the selected or highlighted words with their author, title, date, and direct link. */
  copySource(button: HTMLElement): void;
  /** The buttons go while one of them has the focus. They were for these words. */
  leave(words: Part): void;
}

export interface Marker {
  /** The selected words, or else the ones that the buttons are for. Undefined when none are in view. */
  part(): Part | undefined;
  /** The text has moved, or its highlights have changed. */
  follow(): void;
  hide(): void;
}

/** The highlight that a part of a chapter lies in. */
export function highlightAround(highlights: readonly PlacedMark[], { from, to }: Part): PlacedMark | undefined {
  return highlights.find((each) => each.from <= from && each.to >= to);
}

export function mountMarker(
  frame: HTMLElement,
  { text, highlights, colors, language }: MarkedChapter,
  { highlight, remove: removeHighlight, write, makeCard, copyLink, copySource, leave }: MarkerActions,
): Marker {
  const buttons = partOf(frame, "marker");
  const add = partOf(buttons, "highlight");
  const remove = partOf(buttons, "remove");
  const note = partOf(buttons, "marked-note");
  const lookup = partOf<HTMLAnchorElement>(buttons, "lookup");
  const swatches = HIGHLIGHT_COLORS.map((color) => {
    const button = buttons.querySelector<HTMLButtonElement>(`[data-reader-color="${color}"]`);
    if (!button) throw new Error(`The page has no data-reader-color="${color}".`);
    return { color, button };
  });
  const bar = partOf(frame, "bar");
  const stage = partOf(frame, "stage");
  const view = partOf(frame, "view");
  const box = partOf(frame, "text");
  const foot = partOf(frame, "foot");

  /** The words that the buttons are for. */
  let shown: Part | undefined;
  /** Whether these are the selected ones. Otherwise the reader has clicked on a highlight. */
  let isSelection = false;
  /** Whether the reader selects. The browser does it too, for example with what its search has found. */
  let isOwn = false;
  let isPressed = false;
  /** Whether he does it with a finger. The browser puts buttons of its own beside the words then. */
  let isTouch = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const selected = (): Part | undefined => {
    const selection = getSelection();
    return selection?.isCollapsed === false ? partIn(text(), selection.getRangeAt(0)) : undefined;
  };
  /** The lines of these words that are in view. */
  const linesOf = ({ from, to }: Part): DOMRect[] => {
    const { left, width } = view.getBoundingClientRect();
    const top = bar.getBoundingClientRect().bottom;
    const bottom = foot.getBoundingClientRect().top;
    const isInView = (line: DOMRect): boolean =>
      line.right > left && line.left < left + width && line.bottom > top && line.top < bottom;
    return [...rangeOf(text(), from, to).getClientRects()].filter(isInView);
  };

  /**
   * Below the words, or above them when there is no room. After a finger, at the bottom of the page unless
   * that would cover the selected words or their handles, in which case at the top of the page.
   */
  const place = (first: DOMRect, last: DOMRect): void => {
    const { width, height } = buttons.getBoundingClientRect();
    const { left, width: room } = view.getBoundingClientRect();
    const highest = bar.getBoundingClientRect().bottom + GAP;
    const lowest = foot.getBoundingClientRect().top - GAP - height;
    let y = last.bottom + GAP;
    if (isTouch) {
      const fitsBottom = lowest >= last.bottom + TOUCH_CLEARANCE;
      const fitsTop = highest + height <= first.top - GAP;
      if (fitsBottom) y = lowest;
      else if (fitsTop) y = highest;
      else y = first.top - highest > lowest - last.bottom ? highest : lowest;
    } else {
      if (y > lowest) y = first.top - GAP - height;
      if (y < highest) y = lowest;
    }
    y = Math.max(GAP, y);
    const middle = isTouch ? left + room / 2 : last.left + last.width / 2;
    const x = Math.max(GAP, Math.min(middle - width / 2, window.innerWidth - GAP - width));
    buttons.style.setProperty("--left", `${Math.round(x)}px`);
    buttons.style.setProperty("--top", `${Math.round(y)}px`);
  };
  const follow = (words = shown): void => {
    if (!shown) {
      if (words && buttons.contains(document.activeElement)) leave(words);
      if (!buttons.hidden) buttons.hidden = true;
      if (!lookup.hidden) lookup.hidden = true;
      if (lookup.hasAttribute("href")) {
        lookup.removeAttribute("href");
        lookup.removeAttribute("hreflang");
        lookup.removeAttribute("aria-label");
      }
      return;
    }
    const lines = !stage.inert ? linesOf(shown) : []; // A panel can lie over the text.
    const [first] = lines;
    const last = lines.at(-1);
    if (!first && words && buttons.contains(document.activeElement)) leave(words);
    buttons.hidden = !first;
    if (!first || !last) return;
    const mark = highlightAround(highlights(), shown)?.mark;
    add.hidden = mark !== undefined;
    remove.hidden = mark === undefined;
    const active = mark ? displayColor(mark.color) : colors.chosen();
    for (const { color, button } of swatches) {
      const label = colors.nameOf(color);
      updateAttribute(button, "aria-pressed", String(color === active));
      button.title = label;
      const name = button.querySelector(".screen-reader-text");
      if (name) name.textContent = label;
    }
    note.textContent = mark?.note.trim() ?? "";
    note.hidden = !note.textContent;
    const entry = wiktionaryUrl(text().text.slice(shown.from, shown.to), language?.() || document.documentElement.lang);
    if (entry) {
      lookup.href = entry.href;
      lookup.hreflang = entry.language;
      lookup.target = "_blank";
      lookup.rel = "noopener noreferrer";
      lookup.setAttribute("aria-label", t("readerLookupWord", 'Look up "{word}" in Wiktionary', { word: entry.word }));
      lookup.hidden = false;
    } else {
      if (document.activeElement === lookup) (add.hidden ? remove : add).focus();
      lookup.hidden = true;
      lookup.removeAttribute("href");
      lookup.removeAttribute("hreflang");
      lookup.removeAttribute("aria-label");
    }
    place(first, last);
  };
  const show = (part: Part | undefined): void => {
    const last = shown;
    shown = part;
    follow(last);
  };

  const settle = (): void => {
    if (isPressed) return;
    const part = isOwn ? selected() : undefined;
    if (!part && !isSelection) return;
    isSelection = part !== undefined;
    show(part);
  };
  const settleSoon = (): void => {
    clearTimeout(timer);
    timer = setTimeout(settle, PAUSE);
  };
  document.addEventListener("selectionchange", settleSoon);
  window.addEventListener("pointerdown", ({ target, pointerType }) => {
    if (buttons.contains(target as Node)) {
      isSelection = false; // This can clear the selection. The buttons stay for its words.
      return;
    }
    isTouch = pointerType === "touch";
    isPressed = !isTouch; // The browser can take a finger over, and says nothing when that is lifted.
    isOwn = stage.contains(target as Node);
    show(undefined);
  });
  for (const type of ["pointerup", "pointercancel"]) {
    window.addEventListener(type, () => {
      isPressed = false;
      settleSoon();
    });
  }
  window.addEventListener(
    "keydown",
    (event) => {
      isOwn = event.shiftKey;
      if (!shown || !isEscape(event)) return;
      event.preventDefault(); // A panel beside the text stays open.
      show(undefined);
    },
    true,
  );
  window.addEventListener("resize", () => follow());
  window.visualViewport?.addEventListener("resize", () => follow());

  // The text hears the click, not a part of the page around it. Chrome tells screen readers of such a part once it
  // hears clicks, and one that is reading what is in it begins again then.
  box.addEventListener("click", (event) => {
    if (!isPlainClick(event) || (event.target as Element).closest(CONTROLS) || selected()) return;
    const { clientX: x, clientY: y } = event;
    const isHere = ({ left, right, top, bottom }: DOMRect): boolean => left <= x && x <= right && top <= y && y <= bottom;
    const found = highlights().find((each) => linesOf(each).some(isHere));
    if (!found) return;
    isSelection = false;
    show(found);
  });

  add.addEventListener("click", () => highlight());
  remove.addEventListener("click", removeHighlight);
  for (const { color, button } of swatches) button.addEventListener("click", () => highlight(color));
  partOf(buttons, "write").addEventListener("click", write);
  const cardButton = partOf(buttons, "make-card");
  cardButton.addEventListener("click", () => makeCard(cardButton));
  const linkButton = partOf(buttons, "copy-link");
  const sourceButton = partOf(buttons, "copy-source");
  linkButton.addEventListener("click", () => copyLink(linkButton));
  sourceButton.addEventListener("click", () => copySource(sourceButton));
  // The words stay selected, and the focus stays where it is.
  buttons.addEventListener("mousedown", (event) => event.preventDefault());

  return {
    part() {
      const part = selected() ?? shown;
      return part && linesOf(part).length ? part : undefined;
    },
    follow: () => follow(),
    hide: () => show(undefined),
  };
}
