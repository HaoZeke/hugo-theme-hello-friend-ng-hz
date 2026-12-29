// Inline cross-reference popovers for bibliography entries, figures, tables, and display equations
// inside the book reader. Keeps each link as an <a> so chapter text, search, highlights, and
// read-aloud stay intact, and lets the reader jump to the target with the jump-back chip active.

import { append, isPlainClick } from "../dom.ts";
import { t } from "../i18n.ts";
import { decoded, readAddress } from "./address.ts";
import type { Book } from "./book.ts";
import { elementIn } from "./text.ts";

const SHOW_AFTER = 220;
const HIDE_AFTER = 280;
const EDGE = 12;
const GAP = 10;

const SKIP_LINK =
  ".footnote-ref, .footnote-backref, .citation-backref, .heading-anchor, [role='doc-noteref'], [role='doc-backlink']";
const SKIP_CONTAINER = ".footnotes, .references, .csl-bib-body, #refs, .chapter-meta, [role='doc-bibliography']";
const BIB_CONTAINER = "#refs, .references, .csl-bib-body, [role='doc-bibliography']";
const STRIP_FROM_CLONE =
  ".footnote-backref, .citation-backref, [role='doc-backlink'], .heading-anchor, .copy-code-button, .code-block__header, .reader__plot-download, .copy-tex-btn";
const DISPLAY_MATH = '.reader-tex[data-tex], .math-block, math[display="block"], mjx-container[display="true"]';

const REF_ID = /^(?:ref|bib|cite)[-_.:]/i;
const FIG_ID = /^(?:fig|figure)[-_.:]/i;
const TBL_ID = /^(?:tbl|tab|table)[-_.:]/i;
const EQ_ID = /^(?:eq|eqn|equation|mjx-eqn)[-_.:]/i;

export type CrossrefKind = "reference" | "figure" | "table" | "equation";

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

/** Classifies a fragment target as a previewable scholarly cross-reference, or null for ordinary anchors. */
export function classifyCrossref(id: string, element: HTMLElement): { kind: CrossrefKind; source: HTMLElement } | null {
  if (element.matches(BIB_CONTAINER)) return null;

  const isBibEntry =
    REF_ID.test(id) || element.matches(".csl-entry") || element.closest(BIB_CONTAINER) !== null;
  if (isBibEntry) {
    const source = resolvePreviewSource(element, ".csl-entry, li, p");
    return source ? { kind: "reference", source } : null;
  }

  const isTableElement =
    element.localName === "table" ||
    (element.localName === "figure" &&
      Boolean(element.querySelector("table")) &&
      !element.querySelector("img, svg, picture"));
  if (isTableElement || TBL_ID.test(id)) {
    const source = resolvePreviewSource(element, "figure, table, .table-scroll");
    return source ? { kind: "table", source } : null;
  }

  if (element.localName === "figure" || FIG_ID.test(id)) {
    const source = resolvePreviewSource(element, "figure");
    return source ? { kind: "figure", source } : null;
  }

  const isEquationElement =
    EQ_ID.test(id) ||
    element.matches(DISPLAY_MATH) ||
    (element.matches("p, div.equation, div.math-block, span.equation") &&
      element.querySelector(DISPLAY_MATH) !== null);
  if (isEquationElement) {
    const source = resolvePreviewSource(element, ".math-block, div.equation, p");
    return source ? { kind: "equation", source } : null;
  }

  return null;
}

/** Resolves an empty anchor span/link (common in Org/Pandoc output) to its enclosing or following preview block. */
function resolvePreviewSource(element: HTMLElement, enclosingSelector: string): HTMLElement | null {
  const hasVisibleContent = (node: Element): boolean =>
    Boolean(node.textContent?.trim() || node.querySelector("img, svg, picture, math, table, mjx-container"));

  if (hasVisibleContent(element)) {
    if (element.matches("figcaption, caption")) {
      const parent = element.closest<HTMLElement>("figure, table");
      if (parent) return parent;
    }
    return element;
  }
  const enclosing = element.closest<HTMLElement>(enclosingSelector);
  if (enclosing && hasVisibleContent(enclosing)) return enclosing;
  const next = element.nextElementSibling;
  if (next instanceof HTMLElement && hasVisibleContent(next)) return next;
  return null;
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

function titleOf(kind: CrossrefKind): string {
  switch (kind) {
    case "reference":
      return t("readerCrossrefReference", "Reference preview");
    case "figure":
      return t("readerCrossrefFigure", "Figure preview");
    case "table":
      return t("readerCrossrefTable", "Table preview");
    case "equation":
      return t("readerCrossrefEquation", "Equation preview");
  }
}

function buildPopover(
  box: ParentNode,
  kind: CrossrefKind,
  label: string,
  source: HTMLElement,
  onJump: () => void,
): HTMLElement {
  const title = titleOf(kind);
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
