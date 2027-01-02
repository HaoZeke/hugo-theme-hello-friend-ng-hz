// How the reader moves through a chapter: it scrolls as one long text, or it stands in pages. Both
// know the first place in view and keep it there when the text gets another size.

import { append } from "../dom.ts";
import { fontWaiter } from "../fonts.ts";
import { updateFormulas } from "../scroll-regions.ts";
import { freeBoxes, measureBoxes, movePartedBoxes } from "./boxes.ts";
import { freeHeadings, keepHeadings } from "./headings.ts";
import { boxAt, type ChapterText, firstInView, lineOf, reveal, SCROLLS } from "./text.ts";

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
  /** Whether the line at a place is in view, or the first one of an element. */
  shows(wanted: number | Element): boolean;
  /** Keeps a place that is in view there when the text gets another size. */
  hold(place: number): void;
  /** The page in view, when there are pages. */
  page(): { at: number; count: number } | null;
  /** Whether nothing of the chapter comes after what is in view. */
  isAtEnd(): boolean;
  /** Lays the text out for another size of the letters or of the window. */
  refresh(): void;
  /** Does so at once when the view has got another size. The browser tells of that only when it draws the page. */
  keepUp(): void;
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
/**
 * With this padding on both sides, the browser scrolls what it wants to show to the middle of the view. The nearest
 * page is then the one that has it. A screen reader that goes on by most of a page comes to the next one as well.
 */
const TO_MIDDLE = "calc(50% - 1px)";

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
      const line = lineAt(text, wanted);
      return line !== undefined && middleOf(line) >= edge() && middleOf(line) < foot.getBoundingClientRect().top;
    },
    hold(wanted) {
      place = wanted;
      remember();
    },
    page: () => null,
    isAtEnd,
    refresh: follow,
    keepUp: follow,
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
  /** The selected words, while some of them are in view. */
  let selected: Range | undefined;
  /** The words that were selected last. They stay so while the reader goes on. */
  let known: Range | undefined;
  /** Whether the reader holds the button of the mouse, and whether he uses a finger. */
  let isPressed = false;
  let isTouch = false;
  /** What has just got the focus, or has just been selected. The search of the browser selects what it finds. */
  let wanted: Element | Range | undefined;
  /** Whether this is the page only because a scroll of the browser has ended near it. */
  let isGuessed = false;
  let at = 0;
  let count = 1;
  let step = 1;
  /** The size of the view, and of the letters, when the pages were counted. */
  let size = "";
  let letters = "";
  /** How far the view is scrolled to show this page. */
  let position = 0;
  /**
   * Whether iOS WebKit touch mode places this page with a relative offset and clip-path instead of scrollLeft.
   * WebKit checks selection visibility from the enclosing block's top-left corner, which for a paragraph split
   * across columns stays in an earlier column and gets clipped by overflow: auto, suppressing selection handles.
   */
  let isUnclipped = false;
  /** Runs until the text that the browser has moved stands still. */
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Whether scroll-padding-inline is currently set to TO_MIDDLE on view. */
  let hasScrollPadding = false;
  /** Lazy images in the open chapter still waiting to be switched to eager loading. */
  let lazyImages = new Set<HTMLImageElement>();
  /** Pre-load rendered boxes of pending images, so sized images whose load does not change layout skip refresh(). */
  const imageSizes = new Map<HTMLImageElement, { width: number; height: number }>();
  let refreshFrame: number | undefined;
  let refreshQueued = false;

  const sizeOfView = (): string => `${view.clientWidth} x ${view.clientHeight}`;
  const styleOfText = (style = getComputedStyle(box)): string =>
    [
      style.fontSize,
      style.lineHeight,
      style.letterSpacing,
      style.columnCount,
      style.columnGap,
      style.getPropertyValue("--reader-paragraph-gap"),
    ].join("|");
  const recordImageSizes = (): void => {
    imageSizes.clear();
    for (const image of box.querySelectorAll<HTMLImageElement>("img")) {
      if (image.complete && image.naturalWidth > 0) continue;
      const { width, height } = image.getBoundingClientRect();
      if (width > 0 && height > 0) imageSizes.set(image, { width, height });
    }
  };
  const offset = (): number => (isUnclipped ? position : view.scrollLeft);
  const shouldUnclip = (): boolean => isIosWebKit() && isTouch && position > 0;
  const reclip = (): void => {
    if (!isUnclipped) return;
    isUnclipped = false;
    view.style.removeProperty("overflow");
    view.style.removeProperty("clip-path");
    view.style.removeProperty("contain");
    box.style.removeProperty("position");
    box.style.removeProperty("inset-inline-start");
    end.hidden = false;
  };
  const unclip = (): void => {
    isUnclipped = true;
    end.hidden = true;
    if (view.scrollLeft !== 0 || view.scrollTop !== 0) {
      view.scrollTo({ left: 0, top: 0, behavior: "instant" });
    }
    view.style.overflow = "visible";
    view.style.clipPath = "inset(0)";
    // Layout containment treats the overflowing columns as ink overflow so documentElement.scrollWidth stays viewport-wide.
    view.style.contain = "layout";
    box.style.position = "relative";
    box.style.insetInlineStart = `${-position}px`;
  };
  const measure = (): void => {
    reclip();
    size = sizeOfView();
    const style = getComputedStyle(box);
    letters = styleOfText(style);
    const perPage = Number.parseInt(style.columnCount, 10) || 1;
    const gap = Number.parseFloat(style.columnGap) || 0;
    const viewWidth = view.getBoundingClientRect().width;
    step = box.getBoundingClientRect().width + gap;
    // The browser rounds the width of a column, which adds up over many pages. The chapter has a box
    // in each column, and these tell how far the columns really are from each other.
    const boxes = [...(box.firstElementChild?.getClientRects() ?? [])];
    const [first] = boxes;
    const last = boxes.at(-1);
    if (first && last && boxes.length > 1) step = ((last.left - first.left) / (boxes.length - 1)) * perPage;
    recordImageSizes();
    end.hidden = true;
    // Rounded, since something in the last column can be wider than the column.
    const columns = Math.round((view.scrollWidth + gap) / (step / perPage));
    count = Math.max(1, Math.ceil(columns / perPage));
    const inset = `${(count - 1) * step + viewWidth - 1}px`;
    if (end.style.insetInlineStart !== inset) end.style.insetInlineStart = inset;
    end.hidden = false;
    awaitFonts();
  };
  const start = (): number => view.getBoundingClientRect().left;
  const pageOf = (line: DOMRect): number => Math.floor((line.left - start() + offset() + TOLERANCE) / step);
  /**
   * Whether the browser can be scrolling along with words that the reader selects. It does not tell when a finger has
   * let go of them, so that ends with a key or without the words.
   */
  const isPulled = (): boolean => isPressed || (isTouch && selected !== undefined);
  /** Whether something stands in the columns. A footnote opens over them, wherever it has room. */
  const isInColumns = (part: Node): boolean => {
    const element = part instanceof Element ? part : part.parentElement;
    return box.contains(part) && !element?.closest("[popover]");
  };
  /** The words of the chapter that are selected. */
  const findWords = (): Range | undefined => {
    const selection = getSelection();
    const range = selection?.isCollapsed === false ? selection.getRangeAt(0) : undefined;
    return range && isInColumns(range.commonAncestorContainer) ? range : undefined;
  };
  const findSelected = (): void => {
    const words = findWords();
    const left = start();
    const isInView = (line: DOMRect): boolean => line.right > left && line.left < left + step;
    selected = words && [...words.getClientRects()].some(isInView) ? words : undefined;
    // With the padding, the text would run away below the mouse.
    const wantsPadding = !isPulled();
    if (wantsPadding !== hasScrollPadding) {
      hasScrollPadding = wantsPadding;
      view.style.setProperty("scroll-padding-inline", wantsPadding ? TO_MIDDLE : "");
    }
  };
  /** The nearest page to a place between the pages, of those that have some of an element or of some words. */
  const nearest = (to: number, part: Element | Range | undefined): number => {
    const pages = [...(part?.getClientRects() ?? [])].map(pageOf);
    const isNearer = (one: number, other: number): boolean => Math.abs(one - to) < Math.abs(other - to);
    return pages.reduce((best, next) => (isNearer(next, best) ? next : best), pages[0] ?? Math.round(to));
  };
  const show = (page: number): void => {
    clearTimeout(timer);
    at = Math.min(Math.max(page, 0), count - 1);
    position = at * step;
    if (shouldUnclip()) {
      unclip();
    } else {
      reclip();
      view.scrollTo({ left: position, top: 0, behavior: "instant" });
    }
    // An image on the next page comes before that is turned. The browser waits until it is in view.
    for (const image of lazyImages) {
      if (image.loading !== "lazy" || !image.isConnected) {
        lazyImages.delete(image);
        continue;
      }
      if (pageOf(image.getBoundingClientRect()) <= at + 1) {
        image.loading = "eager";
        lazyImages.delete(image);
      }
    }
    findSelected();
  };
  const findPlace = (): number => {
    const left = start();
    return firstInView(text, (line) => line.left < left - TOLERANCE);
  };
  const shows = (wanted: number | Element): boolean => {
    const line = lineAt(text, wanted);
    return line !== undefined && pageOf(line) === at;
  };
  /** Shows a page. The place stays the same when it is there. */
  const turnTo = (page: number): void => {
    isGuessed = false;
    show(page);
    if (!shows(place)) place = findPlace();
    onMove();
  };
  const isMoved = (): boolean => {
    if (isUnclipped) return false;
    // This is as far as the view goes. It is less when the window has become wider.
    const farthest = view.scrollWidth - view.clientWidth;
    return view.scrollTop > 0 || Math.abs(view.scrollLeft - Math.min(position, farthest)) > 2 * TOLERANCE;
  };
  /** Turns to an element, unless some of it is on this page. What a wide table hides is on the page of the table. */
  const turnToElement = (element: Element): void => {
    const pages = [...(element.closest(SCROLLS) ?? element).getClientRects()].map(pageOf);
    const page = pages.includes(at) ? at : (pages[0] ?? at);
    if (page !== at || isMoved()) turnTo(page);
  };

  /** Shows the page with the place that the reader is at, or with the selected words. */
  const showPlace = (): void => {
    const line = boxAt(text, place);
    const page = line ? pageOf(line) : count - 1;
    show(nearest(page, selected));
    if (at !== page) place = findPlace();
    onMove(); // The page can have another number now.
  };

  /** Counts the pages, and shows the one with the place that the reader is at, or with the selected words. */
  const layOut = (): void => {
    measure();
    showPlace();
  };

  // The browser moves the text as well: to a word that it has found, or to the one that a screen reader is at. That
  // ends between two pages. It is put right before the browser draws the page, unless the reader selects words.
  const align = (): void => turnTo(nearest(offset() / step, isPulled() ? selected : wanted));
  const alignSoon = (): void => {
    clearTimeout(timer);
    if (!isPressed) timer = setTimeout(align, 100);
  };
  // Chrome on Android can scroll a multi-column box to an adjacent column while a native selection handle is dragged.
  const pinAndroidTouchScroll = (): boolean => {
    if (!isTouch || selected === undefined || !isMoved() || !/\bAndroid\b/i.test(navigator.userAgent)) return false;
    clearTimeout(timer);
    view.scrollTo({ left: position, top: 0, behavior: "instant" });
    return true;
  };
  const followScroll = (): void => {
    if (pinAndroidTouchScroll()) return;
    findSelected();
    if (isMoved()) alignSoon();
    else clearTimeout(timer);
  };
  /** Keeps something in view for a moment. Safari can scroll to it a little later, and miss it by a page. */
  const expect = (part: Element | Range): void => {
    wanted = part;
    const forget = (): void => {
      if (wanted === part) wanted = undefined;
    };
    requestAnimationFrame(() => requestAnimationFrame(forget));
  };
  /**
   * Puts the page right after Safari has scrolled to the focus. It does that from a timer, and on a busy computer
   * that moment is over before the timer has its turn. One that starts in the next frame has its turn after it.
   * Safari can have told of the scroll by then, and another page has been guessed from it.
   */
  const outlastScroll = (part: Element): void => {
    isGuessed = false;
    const putRight = (): void => {
      if (stop.signal.aborted || isPulled() || !(isMoved() || isGuessed) || document.activeElement !== part) return;
      turnToElement(part);
    };
    requestAnimationFrame(() => setTimeout(putRight, 0));
  };
  const keepUp = (): void => {
    if (size && size !== sizeOfView()) refresh();
  };
  const followFocus = ({ target }: FocusEvent): void => {
    if (target === box || !isInColumns(target as Element)) return;
    keepUp();
    expect(target as Element);
    turnToElement(target as Element);
    outlastScroll(target as Element);
  };
  const followSelection = (): void => {
    pinAndroidTouchScroll();
    findSelected();
    if (shouldUnclip() && !isUnclipped && selected !== undefined) unclip();
    const words = findWords();
    const isKnown = words && known && isSame(words, known); // Safari tells of them again when the focus moves.
    known = words?.cloneRange();
    if (!words || isKnown || isPulled()) return;
    expect(words);
    if (isMoved() || nearest(at, words) !== at) align();
  };
  const settle = (): void => {
    followSelection(); // The browser can scroll to words that it has found, and tell of them only later.
    if (!isMoved() || isPulled()) return;
    if (wanted instanceof Element) return turnToElement(wanted);
    align();
    isGuessed = true;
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
  const cancelScheduledRefresh = (): void => {
    refreshQueued = false;
    if (refreshFrame !== undefined && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(refreshFrame);
    }
    refreshFrame = undefined;
  };
  const scheduleRefresh = (): void => {
    if (refreshQueued || stop.signal.aborted) return;
    refreshQueued = true;
    refreshFrame = requestAnimationFrame(() => {
      refreshFrame = undefined;
      if (!refreshQueued || stop.signal.aborted) return;
      refreshQueued = false;
      refresh();
    });
  };
  const refresh = (): void => {
    cancelScheduledRefresh();
    const wasMoved = isMoved();
    reclip();
    if (letters !== styleOfText() || size !== sizeOfView()) startAfresh();
    keepTogether();
    if (!wasMoved) return layOut();
    measure();
    alignSoon();
  };
  const onMediaEvent = (event: Event): void => {
    const target = event.target;
    if (!(target instanceof Element) || target.localName !== "img") {
      refresh();
      return;
    }
    const image = target as HTMLImageElement;
    const previous = imageSizes.get(image);
    imageSizes.delete(image);
    if (event.type === "load" && previous) {
      const { width, height } = image.getBoundingClientRect();
      if (Math.abs(width - previous.width) <= 0.5 && Math.abs(height - previous.height) <= 0.5) return;
    }
    scheduleRefresh();
  };
  /** The title of the fold that the reader opens or closes. It can go to another page, which is shown then. */
  let title: Element | null = null;
  /** Folds toggled synchronously during reveal(), plus folds awaiting their async browser toggle event. */
  let revealing: Set<Element> | undefined;
  const ignoredToggles = new WeakSet<Element>();
  const revealForFlow = (offset: number): boolean => {
    const seen = new Set<Element>();
    revealing = seen;
    let opened: HTMLDetailsElement[];
    try {
      opened = reveal(text, offset);
    } finally {
      revealing = undefined;
    }
    for (const fold of opened) {
      if (!seen.has(fold)) ignoredToggles.add(fold);
    }
    return opened.length > 0;
  };
  const findTitle = ({ target }: Event): void => {
    title = (target as Element).closest("summary");
    if (title?.parentElement) ignoredToggles.delete(title.parentElement);
  };
  const followFold = ({ target }: Event): void => {
    if (target instanceof Element) {
      if (revealing) {
        revealing.add(target);
        return;
      }
      if (ignoredToggles.delete(target)) return;
    }
    refresh();
    if (!title || title.parentElement !== target) return;
    turnToElement(title);
    title = null;
  };
  const { signal } = stop;
  const restoreScroll = (): void => {
    if (!isUnclipped) return;
    reclip();
    view.scrollTo({ left: position, top: 0, behavior: "instant" });
  };
  const press = ({ pointerType, button }: PointerEvent): void => {
    isTouch = pointerType === "touch";
    isPressed = !isTouch && button === 0;
    if (!isTouch) restoreScroll();
    findSelected();
  };
  const release = (): void => {
    if (isPressed && isMoved()) align();
    isPressed = false;
    if (shouldUnclip() && !isUnclipped) unclip();
    findSelected();
  };
  const followKey = (): void => {
    if (!isTouch) return;
    isTouch = false;
    restoreScroll();
    findSelected();
  };
  window.addEventListener("pointerdown", press, { capture: true, signal });
  for (const type of ["pointerup", "pointercancel", "dragend", "contextmenu"]) {
    window.addEventListener(type, release, { capture: true, signal });
  }
  window.addEventListener("keydown", followKey, { capture: true, signal });
  let resizePending = false;
  const sizes = new ResizeObserver(() => {
    if (resizePending || size === sizeOfView()) return;
    resizePending = true;
    requestAnimationFrame(() => {
      resizePending = false;
      if (!stop.signal.aborted) keepUp();
    });
  });
  sizes.observe(view);
  box.addEventListener("click", findTitle, { capture: true, signal });
  box.addEventListener("toggle", followFold, { capture: true, signal });
  // The box of the text has the size of a page, whatever is in it. Words stand in the place of an
  // image that has not come.
  for (const type of ["load", "error"]) box.addEventListener(type, onMediaEvent, { capture: true, signal });
  document.addEventListener("mathjax:typeset", refresh, { signal });
  const awaitFonts = fontWaiter(() => {
    letters = ""; // These are others.
    updateFormulas(); // A formula can fit into its line now, or need a box to scroll in.
    refresh();
  }, signal);
  document.addEventListener("selectionchange", followSelection, { signal });
  view.addEventListener("scroll", followScroll, { passive: true, signal });
  // Safari before 26.2 does not say when it has come to an end. It scrolls in one step.
  view.addEventListener("onscrollend" in view ? "scrollend" : "scroll", settle, { passive: true, signal });
  view.addEventListener("focusin", followFocus, { signal });

  const goTo = (target: Target): void => {
    keepUp();
    if (target === "end") return turnTo(count - 1);
    place = target === "start" ? 0 : target;
    selected = undefined;
    const opened = revealForFlow(place);
    if (opened) keepTogether();
    if (!size || opened || letters !== styleOfText()) layOut();
    else showPlace();
  };

  return {
    open(next, target) {
      text = next;
      lazyImages = new Set(box.querySelectorAll<HTMLImageElement>('img[loading="lazy"]'));
      if (typeof target === "number") revealForFlow(target);
      keepTogether();
      measure();
      goTo(target);
    },
    goTo,
    turn(by) {
      keepUp();
      const page = at + by;
      if (page < 0 || page >= count) return false;
      turnTo(page);
      return true;
    },
    place: () => place,
    shows,
    hold(wanted) {
      place = wanted;
    },
    page: () => ({ at, count }),
    isAtEnd: () => at === count - 1,
    refresh,
    keepUp,
    stop() {
      stop.abort();
      cancelScheduledRefresh();
      lazyImages.clear();
      imageSizes.clear();
      clearTimeout(timer);
      sizes.disconnect();
      reclip();
      end.remove();
      hasScrollPadding = false;
      view.style.removeProperty("scroll-padding-inline");
      view.scrollTo({ left: 0, top: 0, behavior: "instant" });
    },
  };
}

/** Whether the browser is WebKit on iOS or iPadOS, where overflow clipping suppresses selection handles in split columns. */
function isIosWebKit(): boolean {
  return (
    /\b(?:iPhone|iPad|iPod)\b/i.test(navigator.userAgent) ||
    (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
  );
}

/** The line at a place, or the first one of an element. */
function lineAt(text: ChapterText, wanted: number | Element): DOMRect | undefined {
  return typeof wanted === "number" ? boxAt(text, wanted) : lineOf(text, wanted);
}

/** Whether two parts of the page begin and end at the same places. */
function isSame(one: Range, other: Range): boolean {
  return [Range.START_TO_START, Range.END_TO_END].every((ends) => one.compareBoundaryPoints(ends, other) === 0);
}
