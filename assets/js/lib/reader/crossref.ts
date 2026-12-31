// Inline cross-reference popovers for bibliography entries, figures, tables, and display equations
// inside the book reader. Keeps each link as an <a> so chapter text, search, highlights, and
// read-aloud stay intact, and lets the reader jump to the target with the jump-back chip active.

import {
  BIB_CONTAINER,
  type CrossrefKind,
  classifyCrossref,
  crossrefTitle,
} from "../crossref.ts";
import { append, isPlainClick } from "../dom.ts";
import { t } from "../i18n.ts";
import { decoded, readAddress } from "./address.ts";
import type { Book } from "./book.ts";
import { elementIn } from "./text.ts";

export { classifyCrossref, type CrossrefKind };

const SHOW_AFTER = 220;
const HIDE_AFTER = 280;
const EDGE = 12;
const GAP = 10;

const SKIP_LINK =
  ".footnote-ref, .footnote-backref, .citation-backref, .heading-anchor, [role='doc-noteref'], [role='doc-backlink']";
const SKIP_CONTAINER = `${BIB_CONTAINER}, .footnotes, .chapter-meta`;
const STRIP_FROM_CLONE =
  ".footnote-backref, .citation-backref, [role='doc-backlink'], .heading-anchor, .copy-code-button, .code-block__header, .reader__plot-download, .copy-tex-btn";

export interface CrossrefContext {
  book: Book;
  /** Book slug used in reader addresses. */
  name: string;
  /** Index of the currently open chapter. */
  chapter: number;
  /** Jumps to a target in the same or another chapter (activating jump-back history). */
  onJump: (chapter: number, id: string) => void;
}

interface Entry {
  link: HTMLAnchorElement;
  popover: HTMLElement;
}

/** Mounts inline cross-reference popovers on qualifying links inside an open reader chapter. */
export function mountCrossRefs(
  article: HTMLElement,
  box: ParentNode,
  { book, name, chapter, onJump }: CrossrefContext,
  signal?: AbortSignal,
): void {
  if (!("showPopover" in HTMLElement.prototype)) return;

  let shown: Entry | undefined;
  let pinned: Entry | undefined;
  let opening: Entry | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const clearTimer = (): void => {
    clearTimeout(timer);
    opening = undefined;
  };

  for (const link of article.querySelectorAll<HTMLAnchorElement>("a[href]")) {
    if (link.matches(SKIP_LINK) || link.closest(SKIP_CONTAINER)) continue;
    const resolved = resolveLinkTarget(link, article, book, name, chapter);
    if (!resolved) continue;
    if (resolved.target.contains(link)) continue;
    const classified = classifyCrossref(resolved.id, resolved.target);
    if (!classified) continue;
    mountOne(link, classified.kind, classified.source, resolved.chapter, resolved.id);
  }

  const follow = (): void => {
    if (opening) clearTimer();
    if (shown) place(shown);
  };
  window.addEventListener("scroll", follow, { capture: true, passive: true, signal });
  window.addEventListener("resize", follow, { signal });
  window.visualViewport?.addEventListener("resize", follow, { signal });
  window.visualViewport?.addEventListener("scroll", follow, { signal });
  document.addEventListener(
    "focusin",
    ({ target }) => {
      if (target instanceof Node && (shown?.popover.contains(target) || target === shown?.link)) return;
      clearTimer();
      if (shown && shown !== pinned) shown.popover.hidePopover();
    },
    { signal },
  );
  signal?.addEventListener("abort", clearTimer);

  function mountOne(
    link: HTMLAnchorElement,
    kind: CrossrefKind,
    source: HTMLElement,
    targetChapter: number,
    targetId: string,
  ): void {
    const label = link.textContent?.trim() ?? "";
    const popover = buildPopover(box, kind, label, source, () => {
      clearTimer();
      if (shown === entry) popover.hidePopover();
      onJump(targetChapter, targetId);
    });
    link.classList.add("reader-crossref");
    link.dataset.readerCrossref = kind;
    link.setAttribute("aria-haspopup", "dialog");
    link.setAttribute("aria-expanded", "false");
    const entry: Entry = { link, popover };

    link.addEventListener("click", (event) => {
      if (!isPlainClick(event)) return;
      event.preventDefault();
      event.stopPropagation();
      clearTimer();
      if (shown === entry && pinned === entry) {
        popover.hidePopover();
        link.focus({ preventScroll: true });
        return;
      }
      link.focus({ preventScroll: true });
      if (shown === entry && pinned !== entry) popover.hidePopover();
      pinned = entry;
      popover.showPopover();
    });

    popover.addEventListener("beforetoggle", ({ newState }) => {
      if (newState === "open") {
        shown = entry;
        queueMicrotask(() => {
          if (shown === entry && popover.matches(":popover-open")) place(entry);
        });
        return;
      }
      clearTimer();
      if (shown === entry) shown = undefined;
      if (pinned === entry) pinned = undefined;
    });
    popover.addEventListener("toggle", () => {
      link.setAttribute("aria-expanded", String(shown === entry));
      if (shown === entry) place(entry);
      if (pinned === entry) popover.focus({ preventScroll: true });
    });

    onMouse("pointerenter", link, () => {
      opening = entry;
      timer = setTimeout(() => {
        opening = undefined;
        if (shown !== entry) popover.showPopover();
      }, SHOW_AFTER);
    });
    onMouse("pointerenter", popover, () => {});
    for (const element of [link, popover]) {
      onMouse("pointerleave", element, () => {
        timer = setTimeout(() => {
          if (shown !== pinned) shown?.popover.hidePopover();
        }, HIDE_AFTER);
      });
    }
  }

  function onMouse(type: "pointerenter" | "pointerleave", element: HTMLElement, run: () => void): void {
    element.addEventListener(type, ({ pointerType }) => {
      if (pointerType !== "mouse") return;
      clearTimer();
      run();
    });
  }
}

function resolveLinkTarget(
  link: HTMLAnchorElement,
  article: HTMLElement,
  book: Book,
  bookName: string,
  chapterIndex: number,
): { chapter: number; id: string; target: HTMLElement } | null {
  const rawHref = link.getAttribute("href") ?? "";
  if (rawHref.startsWith("#") && rawHref.length > 1) {
    const id = decoded(rawHref.slice(1));
    const target = elementIn(article, id);
    return target ? { chapter: chapterIndex, id, target } : null;
  }
  const address = readAddress(link.href);
  if (!address || address.book !== bookName || !address.id) return null;
  const targetChapter = book.chapters.findIndex((each) => each.name === address.chapter);
  if (targetChapter < 0) return null;
  const scope = targetChapter === chapterIndex ? article : book.chapters[targetChapter]?.content;
  const target = scope ? elementIn(scope, address.id) : null;
  return target ? { chapter: targetChapter, id: address.id, target } : null;
}

function buildPopover(
  box: ParentNode,
  kind: CrossrefKind,
  label: string,
  source: HTMLElement,
  onJump: () => void,
): HTMLElement {
  const title = crossrefTitle(kind);
  const popover = append(box, "aside", "reader-crossref-popover");
  popover.dataset.readerCrossrefPopover = "";
  popover.dataset.kind = kind;
  popover.popover = "auto";
  popover.tabIndex = -1;
  popover.setAttribute("role", "note");
  popover.setAttribute("aria-label", label ? `${title}: ${label}` : title);

  const head = append(popover, "div", "reader-crossref-popover__head");
  append(head, "span", "reader-crossref-popover__title", title);
  const actions = append(head, "div", "reader-crossref-popover__actions");

  const jump = append(actions, "button", "reader-crossref-popover__jump", t("readerCrossrefJump", "Jump to target"));
  jump.type = "button";
  jump.setAttribute("aria-label", t("readerCrossrefJumpLabel", "Jump to {label}", { label: label || title }));
  jump.addEventListener("click", onJump);

  const close = append(actions, "button", "reader-crossref-popover__close", "\u00d7");
  close.type = "button";
  close.setAttribute("aria-label", t("linkPreviewClose", "Close preview"));
  close.popoverTargetElement = popover;
  close.popoverTargetAction = "hide";

  const copy = source.cloneNode(true) as HTMLElement;
  for (const unwanted of copy.querySelectorAll(STRIP_FROM_CLONE)) unwanted.remove();
  copy.removeAttribute("id");
  copy.removeAttribute("data-reader-target");
  for (const element of copy.querySelectorAll("[id], [data-reader-target]")) {
    element.removeAttribute("id");
    element.removeAttribute("data-reader-target");
  }
  const body = append(popover, "div", "reader-crossref-popover__body");
  if (copy.matches("figure, table")) body.append(copy);
  else body.append(...copy.childNodes);
  return popover;
}

function place({ link, popover }: Entry): void {
  const vv = window.visualViewport;
  const useVv = vv !== null && vv !== undefined && vv.scale <= 1.05;
  const widthLimit = useVv ? vv.width : window.innerWidth;
  const heightLimit = useVv ? vv.height : window.innerHeight;
  const leftOffset = useVv ? vv.offsetLeft : 0;
  const topOffset = useVv ? vv.offsetTop : 0;
  const { left, top, bottom, width } = link.getBoundingClientRect();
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
