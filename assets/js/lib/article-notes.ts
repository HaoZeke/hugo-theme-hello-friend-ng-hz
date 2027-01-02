// Standalone blog article highlights, bookmarks, margin notes, and PKM exports,
// reusing the reader's four-color CSS Custom Highlight and W3C Web Annotation engine.

import { articleText } from "./article-text.ts";
import { copyFor } from "./clipboard.ts";
import { append, isPlainClick, revealIn, scrollBehavior, updateAttribute } from "./dom.ts";
import { download } from "./download.ts";
import { t } from "./i18n.ts";
import {
  type Colors,
  displayColor,
  HIGHLIGHT_COLORS,
  type HighlightColor,
  highlightName,
  keepColors,
} from "./reader/colors.ts";
import { asObsidianMarkdown, asReadwiseCsv, asWebAnnotationsJsonLd, type ExportBookMeta } from "./reader/exports.ts";
import { colorParts } from "./reader/highlight.ts";
import { asMarkdown, type NotedChapter } from "./reader/markdown.ts";
import { highlightAround } from "./reader/marker.ts";
import { keepMarks, type Mark, type Marks, type PlacedMark } from "./reader/marks.ts";
import { articleScopeKey } from "./reader/sync-books.ts";
import {
  type ChapterText,
  firstInView,
  indexAt,
  type Part,
  partIn,
  rangeOf,
  reveal,
} from "./reader/text.ts";
import {
  getSelectionQuoteHandle,
  SELECTION_QUOTE_EVENT,
  type SelectionQuoteHandle,
} from "./selection-quote.ts";
import { announce } from "./status.ts";
import { clip, collapse } from "./text.ts";

const ARTICLE_CHAPTER = "article";
const QUOTE_LIMIT = 200;
const INTERACTIVE = "a, button, summary, input, textarea, select, label, [data-crossref-kind]";

export interface ArticleNotesMeta {
  title: string;
  authors: readonly string[];
  date: string;
  identifier: string;
  source: string;
}

export interface ArticleNotesHandle {
  scope: string;
  marks: Marks;
  colors: Colors;
  bookmark(): void;
  highlight(color?: HighlightColor, part?: Part): Mark | undefined;
  writeNote(part?: Part): Mark | undefined;
  openNotes(): void;
  update(): void;
}

interface Entry {
  at: number;
  key: string;
  item: HTMLElement;
  field: HTMLTextAreaElement;
}

/** Reads article metadata from document citation/OpenGraph tags and DOM fallbacks. */
export function readArticleMeta(doc: Document, fallbackUrl: string): ArticleNotesMeta {
  const title = collapse(
    doc.querySelector<HTMLElement>(".post-title")?.textContent ??
      doc.querySelector<HTMLMetaElement>('meta[name="citation_title"]')?.content ??
      doc.title,
  );
  let authors = [...doc.querySelectorAll<HTMLElement>(".byline .p-author .p-name")]
    .map((el) => collapse(el.textContent ?? ""))
    .filter(Boolean);
  if (!authors.length) {
    authors = [...doc.querySelectorAll<HTMLMetaElement>('meta[name="citation_author"]')]
      .map((meta) => collapse(meta.content))
      .filter(Boolean);
  }
  if (!authors.length) {
    const fallbackAuthor = collapse(doc.querySelector<HTMLMetaElement>('meta[name="author"]')?.content ?? "");
    if (fallbackAuthor) authors = [fallbackAuthor];
  }
  const rawDate =
    doc.querySelector<HTMLMetaElement>('meta[name="citation_publication_date"]')?.content ??
    doc.querySelector<HTMLMetaElement>('meta[property="article:published_time"]')?.content ??
    doc.querySelector<HTMLTimeElement>("time.dt-published")?.dateTime ??
    "";
  const dateMatch = /(\d{4})[-/](\d{2})[-/](\d{2})/.exec(rawDate);
  const date = dateMatch ? `${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}` : "";
  const rawDoi = collapse(doc.querySelector<HTMLMetaElement>('meta[name="citation_doi"]')?.content ?? "");
  const identifier = rawDoi ? `https://doi.org/${rawDoi.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "")}` : "";
  const canonical = doc.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href;
  const source = canonical || new URL(location.pathname, fallbackUrl).href;
  return { title, authors, date, identifier, source };
}

function canonicalPathname(doc: Document): string {
  const canonical = doc.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href;
  if (canonical) {
    try {
      const parsed = new URL(canonical, location.href);
      if (parsed.origin === location.origin) return parsed.pathname;
    } catch {
      // Fall back to location.pathname.
    }
  }
  return location.pathname;
}

/** Mounts standalone article highlights, bookmarks, margin notes, and PKM exports. */
export function mountArticleNotes(
  root: HTMLElement,
  content: HTMLElement,
  overrides: Partial<ArticleNotesMeta> = {},
): ArticleNotesHandle | undefined {
  const bookmarkBtn = root.querySelector<HTMLButtonElement>("[data-article-bookmark]");
  const panel = root.querySelector<HTMLElement>("[data-article-notes-panel]");
  if (!bookmarkBtn || !panel) return undefined;

  const status = root.querySelector<HTMLElement>("[data-article-status]");
  const countBadge = root.querySelector<HTMLElement>("[data-article-notes-count]");
  const list = panel.querySelector<HTMLElement>("[data-article-marks]");
  const hint = panel.querySelector<HTMLElement>("[data-article-notes-hint]");
  const unkept = panel.querySelector<HTMLElement>("[data-article-unkept]");
  const filterBar = panel.querySelector<HTMLElement>("[data-article-filter-bar]");
  const filter = panel.querySelector<HTMLSelectElement>("[data-article-filter]");
  const search = panel.querySelector<HTMLInputElement>("[data-article-notes-search]");
  const filterEmpty = panel.querySelector<HTMLElement>("[data-article-filter-empty]");
  const copyBtn = panel.querySelector<HTMLButtonElement>("[data-article-copy]");
  const downloadMd = panel.querySelector<HTMLButtonElement>("[data-article-download-md]");
  const exportsBox = panel.querySelector<HTMLElement>("[data-article-exports]");
  const exportObsidian = panel.querySelector<HTMLButtonElement>("[data-article-export-obsidian]");
  const exportReadwise = panel.querySelector<HTMLButtonElement>("[data-article-export-readwise]");
  const exportW3c = panel.querySelector<HTMLButtonElement>("[data-article-export-w3c]");
  if (!list) return undefined;

  const baseMeta = readArticleMeta(document, location.href);
  const meta: ArticleNotesMeta = {
    title: overrides.title || baseMeta.title,
    authors: overrides.authors?.length ? overrides.authors : baseMeta.authors,
    date: overrides.date ?? baseMeta.date,
    identifier: overrides.identifier ?? baseMeta.identifier,
    source: overrides.source || baseMeta.source,
  };
  const scope = articleScopeKey(canonicalPathname(document));
  const chapterText: ChapterText = articleText(content);
  const chapters: readonly NotedChapter[] = [
    { title: meta.title || document.title, address: meta.source },
    { title: t("readerNoLongerInText", "no longer in the text"), address: "" },
  ];

  const say = (text: string): void => {
    if (status) announce(status, text);
  };

  let entries: Entry[] = [];
  let panelOpen = false;
  const attachedBars = new WeakSet<HTMLElement>();
  let barColorButtons: Array<{ color: HighlightColor; button: HTMLButtonElement }> = [];
  let barRemoveBtn: HTMLButtonElement | undefined;

  panel.addEventListener("beforetoggle", (event) => {
    panelOpen = (event as ToggleEvent).newState === "open";
  });
  panel.addEventListener("toggle", (event) => {
    panelOpen = (event as ToggleEvent).newState === "open";
  });

  const colors = keepColors(() => {
    update();
  });

  const marks = keepMarks(scope, [ARTICLE_CHAPTER], [chapterText.text], () => {
    update();
  });

  const wordsMarks = (): PlacedMark[] =>
    marks.list().filter(({ mark, isThere }) => isThere && mark.kind === "words");

  const pageMarks = (): PlacedMark[] =>
    marks.list().filter(({ mark, isThere }) => isThere && mark.kind === "page");

  const paintHighlights = (): void => {
    const highlights = wordsMarks();
    const hasNote = ({ mark }: PlacedMark): boolean => mark.note.trim() !== "";
    for (const shade of HIGHLIGHT_COLORS) {
      const ofShade = highlights.filter(({ mark }) => displayColor(mark.color) === shade);
      colorParts(
        highlightName(shade, false),
        chapterText,
        ofShade.filter((each) => !hasNote(each)),
      );
      colorParts(highlightName(shade, true), chapterText, ofShade.filter(hasNote));
    }
  };

  const visibleBounds = (): { top: number; bottom: number } => {
    const top = firstInView(chapterText, (box) => box.bottom <= 48);
    const viewportBottom = Math.max(window.innerHeight - 24, 160);
    const bottom = firstInView(chapterText, (box) => box.top < viewportBottom);
    return { top, bottom: Math.max(top, bottom) };
  };

  const bookmarksInView = (): Mark[] => {
    const bookmarks = pageMarks();
    if (!bookmarks.length) return []; // To find the text in view, the browser has to lay out the article first.
    const { top, bottom } = visibleBounds();
    const lo = Math.max(0, top - 16);
    const hi = Math.max(top + 240, bottom);
    return bookmarks.filter(({ from }) => from >= lo && from <= hi).map(({ mark }) => mark);
  };

  const syncBookmarkState = (): void => {
    updateAttribute(bookmarkBtn, "aria-pressed", String(bookmarksInView().length > 0));
  };

  const openNotes = (): void => {
    if (typeof panel.showPopover === "function") {
      if (!panelOpen) {
        panel.showPopover();
        panelOpen = true;
      }
    } else {
      panel.hidden = false;
      panelOpen = true;
    }
  };

  const closeNotes = (): void => {
    if (typeof panel.hidePopover === "function") {
      if (panelOpen) {
        panel.hidePopover();
        panelOpen = false;
      }
    } else {
      panel.hidden = true;
      panelOpen = false;
    }
  };

  const jumpTo = (placed: PlacedMark): void => {
    closeNotes();
    reveal(chapterText, placed.from);
    const piece = chapterText.pieces[indexAt(chapterText.pieces, placed.from)];
    const target = piece ? (piece.node instanceof Element ? piece.node : piece.node.parentElement) : null;
    if (target && typeof target.scrollIntoView === "function") {
      target.scrollIntoView({ block: "center", behavior: scrollBehavior() });
    }
  };

  const removeMarks = (gone: readonly Mark[]): boolean => {
    if (!gone.length) return false;
    const hasNote = gone.some(({ note }) => note.trim() !== "");
    if (hasNote && !window.confirm(t("readerConfirmRemoveWithNote", "The note is removed as well."))) return false;
    marks.remove(gone);
    say(
      gone[0]?.kind === "page"
        ? t("readerBookmarkRemoved", "Bookmark removed")
        : t("readerHighlightRemoved", "Highlight removed"),
    );
    return true;
  };

  const placeOf = (placed: PlacedMark): string => {
    if (!placed.isThere) return t("readerNoLongerInText", "no longer in the text");
    const total = Math.max(1, chapterText.text.length);
    return `${Math.round((placed.from / total) * 100)} %`;
  };

  const selectedPart = (explicitRange?: Range): Part | undefined => {
    const range = explicitRange ?? (window.getSelection()?.rangeCount ? window.getSelection()?.getRangeAt(0) : undefined);
    if (!range) return undefined;
    return partIn(chapterText, range);
  };

  const highlight = (shade?: HighlightColor, explicitPart?: Part): Mark | undefined => {
    if (shade) colors.choose(shade);
    const part = explicitPart ?? selectedPart();
    if (!part) return undefined;
    const existing = highlightAround(wordsMarks(), part);
    if (existing) {
      if (shade) {
        if (existing.mark.color !== shade) {
          marks.recolor(existing.mark, shade);
          say(t("readerHighlightColorSet", "Highlight color set to {color}", { color: colors.nameOf(shade) }));
        }
        return existing.mark;
      }
      removeMarks([existing.mark]);
      return undefined;
    }
    const chosen = shade ?? colors.chosen();
    const created = marks.highlight(0, part, chosen);
    say(t("readerHighlightedIn", "Highlighted in {color}", { color: colors.nameOf(chosen) }));
    return created;
  };

  const bookmark = (): void => {
    const inView = bookmarksInView();
    if (inView.length) {
      removeMarks(inView);
      return;
    }
    const { top } = visibleBounds();
    marks.bookmark(0, top);
    say(t("readerBookmarkSet", "Bookmark set"));
  };

  const focusNote = (at: number): void => {
    let entry = entries.find((each) => each.at === at);
    if (!entry && isFiltered() && filter && search) {
      filter.value = "all";
      search.value = "";
      update();
      entry = entries.find((each) => each.at === at);
    }
    if (!entry) return;
    revealIn(panel, entry.item);
    entry.field.focus({ preventScroll: true });
    entry.field.setSelectionRange(entry.field.value.length, entry.field.value.length);
  };

  const writeNote = (explicitPart?: Part): Mark | undefined => {
    const part = explicitPart ?? selectedPart();
    let target: Mark;
    if (part) {
      target = highlightAround(wordsMarks(), part)?.mark ?? marks.highlight(0, part, colors.chosen());
    } else {
      target = bookmarksInView()[0] ?? marks.bookmark(0, visibleBounds().top);
    }
    openNotes();
    focusNote(target.at);
    return target;
  };

  // Custom highlight color name inputs inside the Notes drawer.
  const nameFields = HIGHLIGHT_COLORS.flatMap((color) => {
    const field = panel.querySelector<HTMLInputElement>(`[data-article-color-name="${color}"]`);
    if (!field) return [];
    field.addEventListener("input", () => colors.rename(color, field.value));
    field.addEventListener("blur", () => {
      field.value = colors.customName(color);
    });
    return [{ color, field }];
  });

  const syncColorInputs = (): void => {
    for (const { color, field } of nameFields) {
      const custom = colors.customName(color);
      if (document.activeElement !== field && field.value !== custom) field.value = custom;
      const option = filter?.querySelector<HTMLOptionElement>(`option[value="${color}"]`);
      if (option) option.textContent = colors.nameOf(color);
    }
    const active = colors.chosen();
    for (const { color, button } of barColorButtons) {
      const label = colors.nameOf(color);
      button.title = label;
      updateAttribute(button, "aria-pressed", String(color === active));
      const sr = button.querySelector(".screen-reader-text");
      if (sr) sr.textContent = `${t("readerHighlight", "Highlight")}: ${label}`;
    }
  };

  const isFiltered = (): boolean => (filter ? filter.value !== "all" : false) || (search ? search.value.trim() !== "" : false);

  const matchesFilter = (placed: PlacedMark): boolean => {
    const { mark, quote } = placed;
    const shown = filter?.value ?? "all";
    if (shown === "page" && mark.kind !== "page") return false;
    if (shown !== "all" && shown !== "page" && (mark.kind !== "words" || displayColor(mark.color) !== shown)) {
      return false;
    }
    const query = search?.value.trim().toLocaleLowerCase() ?? "";
    if (!query) return true;
    const haystack = [quote, mark.note, mark.kind === "words" ? colors.nameOf(mark.color) : ""]
      .join("\n")
      .toLocaleLowerCase();
    return query.split(/\s+/).every((term) => haystack.includes(term));
  };

  const keyOf = (mark: Mark): string =>
    mark.kind === "page" ? "page" : `${displayColor(mark.color)}:${colors.nameOf(mark.color)}`;

  const writeEntry = (item: HTMLElement, placed: PlacedMark): Entry => {
    const { mark } = placed;
    const quote = clip(placed.quote, QUOTE_LIMIT);
    const kind = mark.kind === "page" ? t("readerBookmark", "Bookmark") : t("readerHighlight", "Highlight");
    const where = placeOf(placed);

    const button = append(item, "button", "article-reading__mark-btn");
    button.type = "button";
    button.disabled = !placed.isThere;
    if (mark.kind === "page") {
      append(button, "span", "article-reading__mark-place", `${kind} · ${where}`);
    } else {
      const place = append(button, "span", "article-reading__mark-place");
      const swatch = append(place, "span", "reader__swatch");
      swatch.dataset.color = displayColor(mark.color);
      swatch.setAttribute("aria-hidden", "true");
      place.append(`${kind} · ${colors.nameOf(mark.color)} · ${where}`);
    }
    button.append(" ", quote);
    button.addEventListener("click", () => jumpTo(placed));

    const cross = append(item, "button", "article-reading__mark-remove", "\u00d7");
    cross.type = "button";
    cross.setAttribute(
      "aria-label",
      mark.kind === "page"
        ? t("readerRemoveBookmarkLabel", "Remove the bookmark: {quote}", { quote })
        : t("readerRemoveHighlightLabel", "Remove the highlight: {quote}", { quote }),
    );
    cross.addEventListener("click", () => removeMarks([mark]));

    const field = append(item, "textarea", "article-reading__mark-note");
    field.rows = 1;
    field.placeholder = t("readerAddNotePlaceholder", "Add a note");
    field.setAttribute("aria-label", t("readerNoteLabel", "Note: {quote}", { quote }));
    field.addEventListener("input", () => marks.write(mark, field.value));
    return { at: mark.at, key: keyOf(mark), item, field };
  };

  const writeList = (placed: readonly PlacedMark[]): void => {
    const focused = entries.findIndex(({ item }) => item.contains(document.activeElement));
    const focusedAt = entries[focused]?.at;
    list.replaceChildren();
    entries = placed.map((mark) => writeEntry(append(list, "li", "article-reading__mark"), mark));
    if (focused < 0) return;
    const next = entries[focused] ?? entries.at(-1);
    const target = entries.find((entry) => entry.at === focusedAt)?.field ?? next?.item.querySelector("button:not(:disabled)");
    ((target as HTMLElement | undefined) ?? panel).focus({ preventScroll: true });
  };

  const update = (): void => {
    const placed = marks.list();
    paintHighlights();
    syncBookmarkState();
    syncColorInputs();

    if (countBadge) {
      countBadge.textContent = String(placed.length);
      countBadge.hidden = placed.length === 0;
    }
    if (hint) hint.hidden = placed.length > 0;
    if (unkept) unkept.hidden = marks.areKept();
    if (filterBar) filterBar.hidden = placed.length === 0;
    if (!placed.length && filter && search) {
      filter.value = "all";
      search.value = "";
    }

    const visible = placed.filter(matchesFilter);
    const filtered = isFiltered();
    if (filterEmpty) filterEmpty.hidden = !placed.length || visible.length > 0;
    if (copyBtn) {
      copyBtn.hidden = !visible.length;
      if (!copyBtn.dataset.copied) {
        copyBtn.textContent = filtered
          ? (copyBtn.dataset.labelShown ?? t("readerCopyShownNotes", "Copy shown as Markdown"))
          : (copyBtn.dataset.labelAll ?? t("readerCopyNotes", "Copy all as Markdown"));
      }
    }
    if (downloadMd) {
      downloadMd.hidden = !visible.length;
      downloadMd.textContent = filtered
        ? (downloadMd.dataset.labelShown ?? t("readerDownloadShownNotes", "Download shown .md"))
        : (downloadMd.dataset.labelAll ?? t("readerDownloadNotes", "Download .md"));
    }
    if (exportsBox) exportsBox.hidden = !visible.length;

    const isSame =
      visible.length === entries.length &&
      visible.every(({ mark }, index) => mark.at === entries[index]?.at && keyOf(mark) === entries[index]?.key);
    if (!isSame) writeList(visible);
    for (const [index, { mark }] of visible.entries()) {
      const field = entries[index]?.field;
      if (field && field.value !== mark.note) field.value = mark.note;
    }
  };

  const safeFileBase = (): string => meta.title.replace(/[\\/:*?"<>|]+/g, "-").trim() || "article";
  const exportMeta = (): ExportBookMeta => ({
    title: meta.title || document.title,
    name: scope,
    authors: meta.authors,
    date: meta.date || undefined,
    identifier: meta.identifier || undefined,
    source: meta.source,
    texts: [chapterText.text],
  });

  // Wire selection-quote toolbar extension when available.
  const attachSelectionBar = (handle: SelectionQuoteHandle): void => {
    if (attachedBars.has(handle.bar)) return;
    attachedBars.add(handle.bar);

    const sep = append(handle.bar, "span", "selection-quote__sep");
    sep.setAttribute("aria-hidden", "true");

    const colorGroup = append(handle.bar, "div", "selection-quote__colors");
    colorGroup.setAttribute("role", "group");
    colorGroup.setAttribute("aria-label", t("readerHighlightColor", "Highlight color"));

    barColorButtons = HIGHLIGHT_COLORS.map((color) => {
      const button = append(colorGroup, "button", "selection-quote__btn selection-quote__color");
      button.type = "button";
      button.dataset.articleColor = color;
      const swatch = append(button, "span", "reader__swatch");
      swatch.dataset.color = color;
      swatch.setAttribute("aria-hidden", "true");
      const label = colors.nameOf(color);
      button.title = label;
      button.setAttribute("aria-pressed", String(color === colors.chosen()));
      append(button, "span", "screen-reader-text", `${t("readerHighlight", "Highlight")}: ${label}`);
      button.addEventListener("click", () => {
        const part = selectedPart(handle.range());
        if (!part) return;
        highlight(color, part);
        handle.clear();
      });
      return { color, button };
    });

    const removeBtn = append(
      handle.bar,
      "button",
      "selection-quote__btn",
      t("readerRemoveHighlight", "Remove the highlight"),
    );
    removeBtn.type = "button";
    removeBtn.dataset.articleQuoteRemove = "";
    removeBtn.hidden = true;
    removeBtn.addEventListener("click", () => {
      const part = selectedPart(handle.range());
      const existing = part && highlightAround(wordsMarks(), part);
      if (!existing || !removeMarks([existing.mark])) return;
      handle.clear();
    });
    barRemoveBtn = removeBtn;

    const noteBtn = append(handle.bar, "button", "selection-quote__btn", t("readerNote", "Note"));
    noteBtn.type = "button";
    noteBtn.dataset.articleQuoteNote = "";
    noteBtn.addEventListener("click", () => {
      const part = selectedPart(handle.range());
      if (!part) return;
      handle.clear();
      writeNote(part);
    });

    handle.onUpdate((range) => {
      const part = partIn(chapterText, range);
      const existing = part ? highlightAround(wordsMarks(), part) : undefined;
      const active = existing ? displayColor(existing.mark.color) : colors.chosen();
      for (const { color, button } of barColorButtons) {
        const label = colors.nameOf(color);
        button.title = label;
        updateAttribute(button, "aria-pressed", String(color === active));
        const sr = button.querySelector(".screen-reader-text");
        if (sr) sr.textContent = `${t("readerHighlight", "Highlight")}: ${label}`;
      }
      if (barRemoveBtn) barRemoveBtn.hidden = existing === undefined;
    });
  };

  const existingHandle = getSelectionQuoteHandle(document);
  if (existingHandle) attachSelectionBar(existingHandle);
  document.addEventListener(SELECTION_QUOTE_EVENT, (event) => {
    const detail = (event as CustomEvent<SelectionQuoteHandle>).detail;
    if (detail) attachSelectionBar(detail);
  });

  // Clicking an existing highlight opens the Notes drawer focused on that mark's note.
  content.addEventListener("click", (event) => {
    if (!isPlainClick(event)) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest(INTERACTIVE)) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return;
    const { clientX: x, clientY: y } = event;
    const hits = (rect: DOMRect): boolean => rect.left <= x && x <= rect.right && rect.top <= y && y <= rect.bottom;
    const found = wordsMarks().find((each) => [...rangeOf(chapterText, each.from, each.to).getClientRects()].some(hits));
    if (!found) return;
    openNotes();
    focusNote(found.mark.at);
  });

  bookmarkBtn.addEventListener("click", bookmark);
  filter?.addEventListener("change", update);
  search?.addEventListener("input", update);

  copyBtn?.addEventListener("click", () => {
    const visible = marks.list().filter(matchesFilter);
    if (!visible.length || !status) return;
    void copyFor(copyBtn, {
      text: asMarkdown(meta.title || document.title, chapters, visible, (color) => colors.nameOf(color)),
      status,
      copied: t("readerNotesCopied", "The notes are copied"),
      refused: () => ({
        label: t("readerNotCopied", "Not copied"),
        message: t("readerNotesNotCopied", "The browser did not copy the notes"),
      }),
    });
  });

  downloadMd?.addEventListener("click", () => {
    const visible = marks.list().filter(matchesFilter);
    if (!visible.length) return;
    const markdown = asMarkdown(meta.title || document.title, chapters, visible, (color) => colors.nameOf(color));
    download(new Blob([markdown], { type: "text/markdown;charset=utf-8" }), `${safeFileBase()}-notes.md`);
    say(t("readerNotesDownloaded", "Notes downloaded as Markdown"));
  });

  exportObsidian?.addEventListener("click", () => {
    const visible = marks.list().filter(matchesFilter);
    if (!visible.length) return;
    const output = asObsidianMarkdown(exportMeta(), chapters, visible, (color) => colors.nameOf(color));
    download(new Blob([output], { type: "text/markdown;charset=utf-8" }), `${safeFileBase()}-obsidian.md`);
    say(t("readerExportedObsidian", "Notes downloaded for Obsidian"));
  });

  exportReadwise?.addEventListener("click", () => {
    const visible = marks.list().filter(matchesFilter);
    if (!visible.length) return;
    const output = asReadwiseCsv(exportMeta(), chapters, visible);
    download(new Blob([output], { type: "text/csv;charset=utf-8" }), `${safeFileBase()}-readwise.csv`);
    say(t("readerExportedReadwise", "Notes downloaded as Readwise CSV"));
  });

  exportW3c?.addEventListener("click", () => {
    const visible = marks.list().filter(matchesFilter);
    if (!visible.length) return;
    const output = asWebAnnotationsJsonLd(exportMeta(), chapters, visible, (color) => colors.nameOf(color));
    download(
      new Blob([output], { type: "application/ld+json;charset=utf-8" }),
      `${safeFileBase()}-annotations.jsonld`,
    );
    say(t("readerExportedW3c", "Notes downloaded as Web Annotations"));
  });

  let scrollTimer: ReturnType<typeof setTimeout> | undefined;
  window.addEventListener(
    "scroll",
    () => {
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(syncBookmarkState, 120);
    },
    { passive: true },
  );

  update();

  return {
    scope,
    marks,
    colors,
    bookmark,
    highlight,
    writeNote,
    openNotes,
    update,
  };
}
