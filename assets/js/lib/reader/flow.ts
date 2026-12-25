// How the reader moves through a chapter: it scrolls as one long text, or it stands in pages. Both
// know the first place in view and keep it there when the text gets another size.

import { append } from "../dom.ts";
import { fontWaiter } from "../fonts.ts";
import { updateFormulas } from "../scroll-regions.ts";
import { freeBoxes, measureBoxes, movePartedBoxes } from "./boxes.ts";
import { freeHeadings, keepHeadings } from "./headings.ts";
import { boxAt, type ChapterText, firstInView, reveal } from "./text.ts";

/** A place in the text of a chapter, or one of its ends. */
export type Target = number | "start" | "end";

export interface Flow {
  /** Shows a chapter that has just been put into the page. */
  open(text: ChapterText, target: Target): void;
  goTo(target: Target): void;
  /** Turns a page. False when the chapter has no more in this direction. */
  turn(by: 1 | -1): boolean;
  /** The first place in view. */
  place(): number;
  /** Whether the line at a place is in view. */
  shows(place: number): boolean;
  /** Keeps a place that is in view there when the text gets another size. */
  hold(place: number): void;
  /** The page in view, when there are pages. */
  page(): { at: number; count: number } | null;
  /** Whether nothing of the chapter comes after what is in view. */
  isAtEnd(): boolean;
  /** Lays the text out for another size of the letters or of the window. */
  refresh(): void;
  stop(): void;
}

export interface Frame {
  /** Stays at the top while the text scrolls under it. */
  bar: HTMLElement;
  /** The part of the page that shows the text. */
  view: HTMLElement;
  text: HTMLElement;
  /** Stays at the bottom. */
  foot: HTMLElement;
}

const NOTHING: ChapterText = { text: "", pieces: [] };
/** What stays free above a line that the reader has jumped to. */
const MARGIN = 24;
/** The browser scrolls by whole pixels of the screen. */
const TOLERANCE = 1;

/** The whole page scrolls, as every other page of the site does. */
export function scrollingFlow({ bar, text: box, foot }: Frame, onMove: () => void): Flow {
  const stop = new AbortController();
  const root = document.documentElement;
  let text = NOTHING;
  let place = 0;
  /** How far the line of this place is below the bar, when the page was so high and scrolled by so much. */
  let distance: number | undefined;
  let height = 0;
  let scrolled = 0;

  const isAtEnd = (): boolean => window.scrollY + window.innerHeight >= root.scrollHeight - TOLERANCE;
  const edge = (): number => bar.getBoundingClientRect().bottom;
  const middleOf = ({ top, bottom }: DOMRect): number => (top + bottom) / 2;
  const measure = (): number | undefined => {
    const line = boxAt(text, place);
    return line && line.top - edge();
  };
  const remember = (): void => {
    distance = measure();
    height = root.scrollHeight;
    scrolled = window.scrollY;
  };
  const findPlace = (): number => {
    const top = edge();
    return firstInView(text, (line) => middleOf(line) < top);
  };

  // A text also moves when something above it gets another size. That is undone here, so that
  // only the reader moves it. The scroll position says how far he has. The browser changes that as
  // well, when the page has got too short for it.
  const follow = (): void => {
    const moved = window.scrollY - scrolled;
    const isTooShort = root.scrollHeight < height && scrolled > root.scrollHeight - window.innerHeight;
    const isPulled = moved < 0 && isTooShort;
    const movedByReader = isPulled ? 0 : moved;
    const now = measure();
    const drift = now === undefined || distance === undefined ? 0 : now - distance + movedByReader;
    if (Math.abs(drift) > TOLERANCE) window.scrollBy({ top: drift, behavior: "instant" });
    if (movedByReader) place = findPlace();
    remember();
    if (moved) onMove();
  };
  window.addEventListener("scroll", follow, { passive: true, signal: stop.signal });
  const sizes = new ResizeObserver(follow);
  sizes.observe(box);

  const goTo = (target: Target): void => {
    const isStart = target === "start" || (typeof target === "number" && target <= (text.pieces[0]?.start ?? 0));
    if (typeof target === "number") reveal(text, target);
    const line = typeof target === "number" ? boxAt(text, target) : undefined;
    let top = isStart ? 0 : root.scrollHeight;
    if (line && !isStart) top = window.scrollY + line.top - edge() - MARGIN;
    window.scrollTo({ top, behavior: "instant" });
    place = typeof target === "number" ? target : isStart ? 0 : findPlace();
    remember();
    onMove();
  };

  return {
    open(next, target) {
      text = next;
      goTo(target);
    },
    goTo,
    turn: () => false,
    place: () => place,
    shows(wanted) {
      const line = boxAt(text, wanted);
      return line !== undefined && middleOf(line) >= edge() && middleOf(line) < foot.getBoundingClientRect().top;
    },
    hold(wanted) {
      place = wanted;
      remember();
    },
    page: () => null,
    isAtEnd,
    refresh: follow,
    stop() {
      stop.abort();
      sizes.disconnect();
    },
  };
}

/**
 * The text stands in columns, one beside the other, and the view shows as many as the styles say.
 * It is moved by scrolling it sideways, so that the search of the browser and a screen reader can
 * move it as well.
 */
export function pagedFlow({ view, text: box }: Frame, onMove: () => void): Flow {
  const stop = new AbortController();
  /** Reaches to the end of the last page, which can have an empty column. */
  const end = append(view, "div", "reader__end");
  let text = NOTHING;
  let place = 0;
  /** The selected words, while some of them are in view. The search of the browser selects what it finds. */
  let selected: Range | undefined;
  let at = 0;
  let count = 1;
  let step = 1;
  /** The size of the view, and of the letters, when the pages were counted. */
  let size = "";
  let letters = "";
  /** How far the view is scrolled to show this page. */
  let position = 0;

  const sizeOfView = (): string => `${view.clientWidth} x ${view.clientHeight}`;
  const sizeOfLetters = (): string => getComputedStyle(box).fontSize;
  const measure = (): void => {
    size = sizeOfView();
    letters = sizeOfLetters();
    const { columnCount, columnGap } = getComputedStyle(box);
    const perPage = Number.parseInt(columnCount, 10) || 1;
    const gap = Number.parseFloat(columnGap) || 0;
    step = view.getBoundingClientRect().width + gap;
    // The browser rounds the width of a column, which adds up over many pages. The chapter has a box
    // in each column, and these tell how far the columns really are from each other.
    const boxes = [...(box.firstElementChild?.getClientRects() ?? [])];
    const [first] = boxes;
    const last = boxes.at(-1);
    if (first && last && boxes.length > 1) step = ((last.left - first.left) / (boxes.length - 1)) * perPage;
    end.hidden = true;
    // Rounded, since something in the last column can be wider than the column.
    const columns = Math.round((view.scrollWidth + gap) / (step / perPage));
    end.hidden = false;
    count = Math.max(1, Math.ceil(columns / perPage));
    end.style.insetInlineStart = `${count * step - gap - 1}px`;
    awaitFonts();
  };
  const start = (): number => view.getBoundingClientRect().left;
  const pageOf = (line: DOMRect): number => Math.floor((line.left - start() + view.scrollLeft + TOLERANCE) / step);
  const findSelected = (): void => {
    const selection = getSelection();
    const range = selection?.isCollapsed === false ? selection.getRangeAt(0) : undefined;
    const left = start();
    const isInView = (line: DOMRect): boolean => line.right > left && line.left < left + step;
    selected = range && [...range.getClientRects()].some(isInView) ? range : undefined;
  };
  /** The nearest page with selected words, or the nearest one of all when no words are selected. */
  const nearSelected = (page: number): number => {
    const pages = [...(selected?.getClientRects() ?? [])].map(pageOf);
    const isNearer = (one: number, other: number): boolean => Math.abs(one - page) < Math.abs(other - page);
    return pages.reduce((best, next) => (isNearer(next, best) ? next : best), pages[0] ?? Math.round(page));
  };
  const show = (page: number): void => {
    at = Math.min(Math.max(page, 0), count - 1);
    position = at * step;
    view.scrollTo({ left: position, top: 0, behavior: "instant" });
    // An image on the next page comes before that is turned. The browser waits until it is in view.
    for (const image of box.querySelectorAll<HTMLImageElement>('img[loading="lazy"]')) {
      if (pageOf(image.getBoundingClientRect()) <= at + 1) image.loading = "eager";
    }
    findSelected();
  };
  const findPlace = (): number => {
    const left = start();
    return firstInView(text, (line) => line.left < left - TOLERANCE);
  };
  const turnTo = (page: number): void => {
    show(page);
    place = findPlace();
    onMove();
  };
  /** Turns to an element, unless some of it is in view. */
  const turnToElement = (element: Element): void => {
    const pages = [...element.getClientRects()].map(pageOf);
    if (!pages.includes(at)) turnTo(pages[0] ?? at);
  };

  /** Counts the pages, and shows the one with the place that the reader is at, or with the selected words. */
  const layOut = (): void => {
    measure();
    const line = boxAt(text, place);
    const page = line ? pageOf(line) : count - 1;
    show(nearSelected(page));
    if (at !== page) place = findPlace();
    onMove(); // The page can have another number now.
  };

  // The browser moves the text as well, for example to a word that it has found. That can take a
  // while, and end between two pages.
  const isMoved = (): boolean => {
    // This is as far as the view goes. It is less when the window has become wider.
    const farthest = view.scrollWidth - view.clientWidth;
    return view.scrollTop > 0 || Math.abs(view.scrollLeft - Math.min(position, farthest)) > 2 * TOLERANCE;
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const alignSoon = (): void => {
    clearTimeout(timer);
    timer = setTimeout(align, 100);
  };
  const align = (): void => turnTo(nearSelected(view.scrollLeft / step));
  const followScroll = (): void => {
    findSelected();
    if (isMoved()) alignSoon();
    else clearTimeout(timer);
  };

  /**
   * Lets the browser lay the chapter out as if it had just come. Firefox and Safari keep some of the styles that
   * ask how many lines a page has room for, and Safari goes by the place and the height that something had before.
   */
  const startAfresh = (): void => {
    const isScrolled = ({ scrollLeft }: Element): boolean => scrollLeft !== 0;
    const scrolled = [...box.querySelectorAll(".table-scroll, mjx-container")].filter(isScrolled);
    const lefts = scrolled.map(({ scrollLeft }) => scrollLeft);
    freeBoxes(box);
    freeHeadings(box);
    box.style.display = "none";
    void box.offsetHeight; // The browser forgets the text.
    box.style.removeProperty("display");
    for (const [index, part] of scrolled.entries()) part.scrollLeft = lefts[index] ?? 0;
  };
  /** Says what is whole on a page, and then how much a heading needs below it. That can move what follows. */
  const keepTogether = (): void => {
    measureBoxes(box);
    keepHeadings(box);
    movePartedBoxes(box);
  };
  const refresh = (): void => {
    const wasMoved = isMoved();
    if (letters !== sizeOfLetters() || size !== sizeOfView()) startAfresh();
    keepTogether();
    if (!wasMoved) return layOut();
    measure();
    alignSoon();
  };
  /** The title of the fold that the reader opens or closes. It can go to another page, which is shown then. */
  let title: Element | null = null;
  const findTitle = ({ target }: Event): void => {
    title = (target as Element).closest("summary");
  };
  const followFold = ({ target }: Event): void => {
    refresh();
    if (!title || title.parentElement !== target) return;
    turnToElement(title);
    title = null;
  };
  const { signal } = stop;
  const sizes = new ResizeObserver(refresh);
  sizes.observe(view);
  box.addEventListener("click", findTitle, { capture: true, signal });
  box.addEventListener("toggle", followFold, { capture: true, signal });
  // The box of the text has the size of a page, whatever is in it. Words stand in the place of an
  // image that has not come.
  for (const type of ["load", "error"]) box.addEventListener(type, refresh, { capture: true, signal });
  document.addEventListener("mathjax:typeset", refresh, { signal });
  const awaitFonts = fontWaiter(() => {
    letters = ""; // These are others.
    updateFormulas(); // A formula can fit into its line now, or need a box to scroll in.
    refresh();
  }, signal);
  // The words that the browser has found stay in view while its search bar takes room from the page.
  document.addEventListener("selectionchange", findSelected, { signal });
  view.addEventListener("scroll", followScroll, { passive: true, signal });
  view.addEventListener(
    "focusin",
    ({ target }) => {
      if (target !== box) turnToElement(target as Element);
    },
    { signal },
  );

  const goTo = (target: Target): void => {
    clearTimeout(timer);
    if (target === "end") return turnTo(count - 1);
    place = target === "start" ? 0 : target;
    selected = undefined;
    reveal(text, place);
    layOut();
  };

  return {
    open(next, target) {
      text = next;
      keepTogether();
      measure();
      goTo(target);
    },
    goTo,
    turn(by) {
      // A panel beside the text can have closed. The observer hears of that when the browser draws the page.
      if (size !== sizeOfView()) refresh();
      const page = at + by;
      if (page < 0 || page >= count) return false;
      turnTo(page);
      return true;
    },
    place: () => place,
    shows(wanted) {
      const line = boxAt(text, wanted);
      return line !== undefined && pageOf(line) === at;
    },
    hold(wanted) {
      place = wanted;
    },
    page: () => ({ at, count }),
    isAtEnd: () => at === count - 1,
    refresh,
    stop() {
      stop.abort();
      clearTimeout(timer);
      sizes.disconnect();
      end.remove();
      view.scrollTo({ left: 0, top: 0, behavior: "instant" });
    },
  };
}
