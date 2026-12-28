// Assembles the whole book (title page, table of contents, and all chapters with saved highlights and
// rendered math) into a dedicated print root, invokes window.print(), and cleans up afterward.

import { append, isText } from "../dom.ts";
import { t } from "../i18n.ts";
import { announce } from "../status.ts";
import { decoded, readAddress } from "./address.ts";
import type { Book, Entry } from "./book.ts";
import { displayColor, type HighlightColor } from "./colors.ts";
import type { PlacedMark } from "./marks.ts";
import type { Typeset } from "./math.ts";
import { partOf } from "./parts.ts";
import { readText } from "./text.ts";

export interface PrintBookOptions {
  book: Book;
  name: string;
  cover?: string | undefined;
  highlights(): readonly PlacedMark[];
  typeset: Typeset;
  print?: () => void;
}

export interface PrintBook {
  print(): Promise<void>;
  cleanup(): void;
}

interface ChapterHighlight {
  from: number;
  to: number;
  color: HighlightColor;
  hasNote: boolean;
}

function prefixId(chapter: number, id: string): string {
  return `reader-print-ch-${chapter}-${id}`;
}

function renderTocEntries(parent: HTMLElement, entries: readonly Entry[]): void {
  if (!entries.length) return;
  const list = append(parent, "ol", "reader-print__toc-list");
  for (const entry of entries) {
    const item = append(list, "li");
    const link = append(item, "a", "", entry.title);
    link.href = `#${entry.id ? prefixId(entry.chapter, entry.id) : `reader-print-ch-${entry.chapter}`}`;
    renderTocEntries(item, entry.entries);
  }
}

/** Rewrites IDs and intra-book links inside one cloned chapter so chapters never collide in the DOM. */
function rewriteChapterAnchors(
  article: HTMLElement,
  chapterIndex: number,
  bookName: string,
  chapterIndices: ReadonlyMap<string, number>,
): void {
  const localIds = new Set<string>();
  for (const element of article.querySelectorAll<HTMLElement>("[id]")) {
    const oldId = element.id;
    if (!oldId) continue;
    localIds.add(oldId);
    element.id = prefixId(chapterIndex, oldId);
  }

  for (const link of article.querySelectorAll<HTMLAnchorElement>("a[href]")) {
    const href = link.getAttribute("href") ?? "";
    if (href.startsWith("#")) {
      const target = decoded(href.slice(1));
      if (localIds.has(target)) link.setAttribute("href", `#${prefixId(chapterIndex, target)}`);
      continue;
    }
    const address = readAddress(href);
    if (address?.book !== bookName) continue;
    const targetChapter = chapterIndices.get(address.chapter);
    if (targetChapter === undefined) continue;
    link.setAttribute(
      "href",
      `#${address.id ? prefixId(targetChapter, address.id) : `reader-print-ch-${targetChapter}`}`,
    );
  }
}

/** Wraps saved highlight ranges in a cloned chapter as <mark> elements, preserving TeX spans intact for MathJax. */
export function applyPrintHighlights(article: HTMLElement, highlights: readonly ChapterHighlight[]): void {
  if (!highlights.length) return;
  const { pieces } = readText(article);
  const doc = article.ownerDocument;

  for (const { node, start, end } of pieces) {
    const overlapping = highlights.filter(({ from, to }) => from < end && to > start);
    if (!overlapping.length) continue;

    if (!isText(node)) {
      if (node.classList.contains("reader-tex")) {
        const top = overlapping[overlapping.length - 1]!;
        node.classList.add("reader-print-mark");
        node.setAttribute("data-color", top.color);
        if (overlapping.some(({ hasNote }) => hasNote)) node.setAttribute("data-has-note", "true");
      }
      continue;
    }

    const formula = node.parentElement?.closest(".reader-tex");
    if (formula) {
      const top = overlapping[overlapping.length - 1]!;
      formula.classList.add("reader-print-mark");
      formula.setAttribute("data-color", top.color);
      if (overlapping.some(({ hasNote }) => hasNote)) formula.setAttribute("data-has-note", "true");
      continue;
    }

    const cuts = new Set<number>([start, end]);
    for (const { from, to } of overlapping) {
      cuts.add(Math.max(start, from));
      cuts.add(Math.min(end, to));
    }
    const points = [...cuts].sort((a, b) => a - b);
    const fragment = doc.createDocumentFragment();
    for (let i = 0; i < points.length - 1; i += 1) {
      const a = points[i]!;
      const b = points[i + 1]!;
      if (b <= a) continue;
      const slice = node.data.slice(a - start, b - start);
      const covering = overlapping.filter(({ from, to }) => from < b && to > a);
      if (!covering.length) {
        fragment.append(doc.createTextNode(slice));
      } else {
        const top = covering[covering.length - 1]!;
        const mark = doc.createElement("mark");
        mark.className = "reader-print-mark";
        mark.dataset.color = top.color;
        if (covering.some(({ hasNote }) => hasNote)) mark.dataset.hasNote = "true";
        mark.textContent = slice;
        fragment.append(mark);
      }
    }
    node.replaceWith(fragment);
  }
}

/** Wires the "Print whole book" menu button to assemble, typeset, print, and clean up the full book view. */
export function mountPrintBook(
  frame: HTMLElement,
  { book, name, cover, highlights, typeset, print = () => window.print() }: PrintBookOptions,
): PrintBook {
  const button = frame.querySelector<HTMLButtonElement>("[data-reader-print-book]");
  const root = frame.querySelector<HTMLElement>("[data-reader-print-root]");
  const status = partOf(frame, "status");
  const chapterIndices = new Map(book.chapters.map((chapter, index) => [chapter.name, index]));

  let active: AbortController | undefined;

  const cleanup = (): void => {
    active?.abort();
    active = undefined;
    delete frame.dataset.printingBook;
    if (root) {
      root.hidden = true;
      root.replaceChildren();
    }
    if (button) button.disabled = false;
  };

  const buildBook = (): HTMLElement[] => {
    if (!root) return [];
    const doc = root.ownerDocument;
    const fragment = doc.createDocumentFragment();

    // Title page
    const titlePage = doc.createElement("section");
    titlePage.className = "reader-print__title-page";
    if (cover) {
      const img = append(titlePage, "img", "reader-print__cover");
      img.src = cover;
      img.alt = "";
      img.loading = "eager";
    }
    append(titlePage, "h1", "reader-print__title", book.title);
    if (book.authors.length) append(titlePage, "p", "reader-print__authors", book.authors.join(", "));
    if (book.date) append(titlePage, "p", "reader-print__date", book.date);
    fragment.append(titlePage);

    // Table of contents
    if (book.contents.length) {
      const toc = doc.createElement("nav");
      toc.className = "reader-print__toc";
      const tocTitle = t("readerContents", "Contents");
      toc.setAttribute("aria-label", tocTitle);
      append(toc, "h2", "reader-print__toc-title", tocTitle);
      renderTocEntries(toc, book.contents);
      fragment.append(toc);
    }

    // Group saved highlights by chapter index.
    const byChapter = new Map<number, ChapterHighlight[]>();
    for (const placed of highlights()) {
      if (!placed.isThere || placed.mark.kind !== "words") continue;
      let list = byChapter.get(placed.chapter);
      if (!list) {
        list = [];
        byChapter.set(placed.chapter, list);
      }
      list.push({
        from: placed.from,
        to: placed.to,
        color: displayColor(placed.mark.color),
        hasNote: placed.mark.note.trim() !== "",
      });
    }

    // Chapters
    const sections: HTMLElement[] = [];
    for (const [index, chapter] of book.chapters.entries()) {
      const section = doc.createElement("section");
      section.className = "reader-print__chapter";
      section.id = `reader-print-ch-${index}`;
      const article = doc.importNode(chapter.content, true) as HTMLElement;
      for (const image of article.querySelectorAll<HTMLImageElement>("img")) {
        if (image.loading === "lazy") image.loading = "eager";
      }
      applyPrintHighlights(article, byChapter.get(index) ?? []);
      rewriteChapterAnchors(article, index, name, chapterIndices);
      section.append(article);
      fragment.append(section);
      sections.push(section);
    }

    root.replaceChildren(fragment);
    return sections;
  };

  const printWholeBook = async (): Promise<void> => {
    if (!root) return;
    cleanup();
    const controller = new AbortController();
    active = controller;
    if (button) button.disabled = true;
    const menu = button?.closest<HTMLElement>("[popover]");
    if (menu && typeof menu.hidePopover === "function") menu.hidePopover();
    announce(status, t("readerPrintBookPreparing", "Preparing whole book for printing…"));

    const sections = buildBook();
    root.hidden = false;
    frame.dataset.printingBook = "on";

    try {
      for (const section of sections) {
        if (controller.signal.aborted) return;
        await typeset(section, controller.signal);
      }
      if (controller.signal.aborted) return;
      const done = (): void => {
        if (active === controller) cleanup();
      };
      window.addEventListener("afterprint", done, { once: true, signal: controller.signal });
      window.addEventListener("pagehide", done, { once: true, signal: controller.signal });
      print();
    } catch {
      if (active === controller) cleanup();
    }
  };

  button?.addEventListener("click", () => void printWholeBook());

  return { print: printWholeBook, cleanup };
}
