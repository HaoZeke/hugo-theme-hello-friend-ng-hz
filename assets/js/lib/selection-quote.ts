// Selection toolbar for blog articles: copies WICG Text Fragment permalinks (#:~:text=)
// and formatted Markdown quotes with scholarly attribution.

import { copyFor } from "./clipboard.ts";
import { append } from "./dom.ts";
import { t } from "./i18n.ts";
import { addStatus } from "./status.ts";
import { collapse } from "./text.ts";

export interface CitationMeta {
  authors: string[];
  year: string;
  title: string;
  url: string;
}

const MIN_CHARS = 8;
const MAX_SINGLE_CHARS = 120;
const MAX_SINGLE_WORDS = 12;
const ANCHOR_WORDS = 4;
const CONTEXT_WORDS = 3;
const EDGE = 12;
const GAP = 8;
const SKIP_IN =
  "pre, code, kbd, samp, input, textarea, select, button, .link-preview, .footnote-popover, .cite-this-page, .ook-tools, .ook-copy, .selection-quote";

/** Encodes one Text Fragment component per WICG Scroll-to-Text-Fragment (encoding '-' as %2D). */
export function encodeFragmentPart(text: string): string {
  return encodeURIComponent(text).replaceAll("-", "%2D");
}

/** Builds a clean WICG #:~:text= URL pointing at the selected text with optional prefix/suffix context. */
export function buildTextFragmentUrl(
  baseUrl: string,
  rawQuote: string,
  rawPrefix = "",
  rawSuffix = "",
): string {
  const url = new URL(baseUrl);
  url.hash = "";
  const quote = collapse(rawQuote);
  if (!quote) return url.href;

  const words = quote.split(" ");
  let core: string;
  if (quote.length <= MAX_SINGLE_CHARS && words.length <= MAX_SINGLE_WORDS) {
    core = encodeFragmentPart(quote);
  } else {
    const start = words.slice(0, ANCHOR_WORDS).join(" ");
    const end = words.slice(-ANCHOR_WORDS).join(" ");
    core = `${encodeFragmentPart(start)},${encodeFragmentPart(end)}`;
  }

  const prefixWords = collapse(rawPrefix).split(" ").filter(Boolean).slice(-CONTEXT_WORDS).join(" ");
  const suffixWords = collapse(rawSuffix).split(" ").filter(Boolean).slice(0, CONTEXT_WORDS).join(" ");
  const prefixPart = prefixWords ? `${encodeFragmentPart(prefixWords)}-,` : "";
  const suffixPart = suffixWords ? `,-${encodeFragmentPart(suffixWords)}` : "";

  return `${url.href}#:~:text=${prefixPart}${core}${suffixPart}`;
}

/** Reads citation metadata from Highwire Press / OpenGraph / canonical head tags. */
export function readCitationMeta(doc: Document, fallbackUrl: string): CitationMeta {
  const authors = [...doc.querySelectorAll<HTMLMetaElement>('meta[name="citation_author"]')]
    .map((m) => collapse(m.content))
    .filter(Boolean);
  if (!authors.length) {
    const fallbackAuthor = collapse(doc.querySelector<HTMLMetaElement>('meta[name="author"]')?.content ?? "");
    if (fallbackAuthor) authors.push(fallbackAuthor);
  }
  const pubDate =
    doc.querySelector<HTMLMetaElement>('meta[name="citation_publication_date"]')?.content ??
    doc.querySelector<HTMLMetaElement>('meta[property="article:published_time"]')?.content ??
    "";
  const year = /\b(\d{4})\b/.exec(pubDate)?.[1] ?? "";
  const title = collapse(
    doc.querySelector<HTMLMetaElement>('meta[name="citation_title"]')?.content ??
      doc.querySelector("h1.post-title, main h1")?.textContent ??
      doc.title,
  );
  const doi = collapse(doc.querySelector<HTMLMetaElement>('meta[name="citation_doi"]')?.content ?? "");
  const canonical = doc.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href;
  const url = doi ? `https://doi.org/${doi.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "")}` : (canonical ?? fallbackUrl);
  return { authors, year, title, url };
}

/** Formats a Markdown blockquote with author/year/title/link attribution. */
export function formatQuotedCitation(rawQuote: string, meta: CitationMeta): string {
  const quote = collapse(rawQuote);
  const who = meta.authors.join(", ");
  const whoYear = who && meta.year ? `${who} (${meta.year})` : who || (meta.year ? `(${meta.year})` : "");
  const parts = [whoYear, meta.title, meta.url].filter(Boolean);
  if (!parts.length) return `> "${quote}"`;
  return `> "${quote}"\n>\n> -- ${parts.join(", ")}`;
}

export interface SelectionQuoteHandle {
  bar: HTMLElement;
  /** The Range currently shown in the selection toolbar, when active. */
  range(): Range | undefined;
  /** Clears the browser selection and hides the toolbar. */
  clear(): void;
  /** Hides the toolbar without changing the selection. */
  hide(): void;
  /** Registers a callback invoked whenever the toolbar opens or updates for a selection. */
  onUpdate(fn: (range: Range) => void): void;
}

export const SELECTION_QUOTE_EVENT = "hf-selection-quote-bar";

const handles = new WeakMap<Document, SelectionQuoteHandle>();

/** Returns the selection toolbar handle for a document once the bar has been created. */
export function getSelectionQuoteHandle(doc: Document): SelectionQuoteHandle | undefined {
  return handles.get(doc);
}

interface Captured {
  quote: string;
  prefix: string;
  suffix: string;
  rect: DOMRect;
  range: Range;
}

/** Mounts a lazy popover selection toolbar on standalone blog articles (.post-content). */
export function mountSelectionQuote(doc: Document, box: ParentNode): void {
  if (!("showPopover" in HTMLElement.prototype)) return;
  if (doc.querySelector(".reader") || !doc.querySelector(".post-content")) return;

  let bar: HTMLElement | undefined;
  let linkBtn: HTMLButtonElement | undefined;
  let quoteBtn: HTMLButtonElement | undefined;
  let status: HTMLElement | undefined;
  let active: Captured | undefined;
  let open = false;
  let pointerDown = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const updateListeners: Array<(range: Range) => void> = [];

  const getStatus = (): HTMLElement => (status ??= addStatus(box));

  const hide = (): void => {
    clearTimeout(timer);
    active = undefined;
    if (bar && open) {
      open = false;
      bar.hidePopover();
    }
  };

  const ensureBar = (): HTMLElement => {
    if (bar) return bar;
    bar = append(doc.body, "div", "selection-quote");
    bar.popover = "manual";
    bar.setAttribute("role", "toolbar");
    bar.setAttribute("aria-label", t("selectionQuoteLabel", "Quote actions"));
    bar.dataset.pagefindIgnore = "all";
    bar.addEventListener("toggle", (event) => {
      open = (event as ToggleEvent).newState === "open";
    });
    bar.addEventListener("pointerdown", (event) => {
      event.preventDefault(); // Keep the text selection intact while activating a button.
    });

    linkBtn = append(bar, "button", "selection-quote__btn", t("selectionCopyLink", "Copy link"));
    linkBtn.type = "button";
    linkBtn.dataset.quoteLink = "";
    linkBtn.addEventListener("click", () => {
      if (!active) return;
      const base = doc.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href ?? location.href;
      const url = buildTextFragmentUrl(base, active.quote, active.prefix, active.suffix);
      void copyFor(linkBtn!, {
        text: url,
        status: getStatus(),
        copied: t("selectionLinkCopied", "Link to quote copied to clipboard"),
        refused: () => ({ message: t("selectionCouldNotCopy", "Could not copy selection") }),
      });
    });

    quoteBtn = append(bar, "button", "selection-quote__btn", t("selectionCopyQuote", "Copy quote"));
    quoteBtn.type = "button";
    quoteBtn.dataset.quoteCopy = "";
    quoteBtn.addEventListener("click", () => {
      if (!active) return;
      const base = doc.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href ?? location.href;
      const meta = readCitationMeta(doc, base);
      const fragmentUrl = buildTextFragmentUrl(base, active.quote, active.prefix, active.suffix);
      const formatted = formatQuotedCitation(active.quote, { ...meta, url: fragmentUrl });
      void copyFor(quoteBtn!, {
        text: formatted,
        status: getStatus(),
        copied: t("selectionQuoteCopied", "Quote with citation copied to clipboard"),
        refused: () => ({ message: t("selectionCouldNotCopy", "Could not copy selection") }),
      });
    });

    const handle: SelectionQuoteHandle = {
      bar,
      range: () => active?.range,
      clear: () => {
        doc.getSelection()?.removeAllRanges();
        hide();
      },
      hide,
      onUpdate(fn) {
        updateListeners.push(fn);
        if (active?.range) fn(active.range);
      },
    };
    handles.set(doc, handle);
    doc.dispatchEvent(new CustomEvent<SelectionQuoteHandle>(SELECTION_QUOTE_EVENT, { detail: handle }));

    return bar;
  };

  const capture = (): Captured | undefined => {
    const sel = doc.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return undefined;
    const range = sel.getRangeAt(0);
    const startEl =
      range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
    const endEl = range.endContainer instanceof Element ? range.endContainer : range.endContainer.parentElement;
    if (!startEl || !endEl) return undefined;
    const startPost = startEl.closest(".post-content");
    const endPost = endEl.closest(".post-content");
    if (!startPost || startPost !== endPost) return undefined;
    if (startEl.closest(SKIP_IN) || endEl.closest(SKIP_IN)) return undefined;

    const quote = collapse(sel.toString());
    if (quote.replace(/\s+/g, "").length < MIN_CHARS) return undefined;

    const rect = range.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) return undefined;

    // Extract nearby context words from the enclosing text node when available.
    const prefix =
      range.startContainer.nodeType === Node.TEXT_NODE
        ? (range.startContainer.textContent ?? "").slice(0, range.startOffset)
        : "";
    const suffix =
      range.endContainer.nodeType === Node.TEXT_NODE
        ? (range.endContainer.textContent ?? "").slice(range.endOffset)
        : "";
    const capturedRange = typeof range.cloneRange === "function" ? range.cloneRange() : range;
    return { quote, prefix, suffix, rect, range: capturedRange };
  };

  const update = (): void => {
    const next = capture();
    if (!next) {
      hide();
      return;
    }
    active = next;
    const root = ensureBar();
    for (const fn of updateListeners) fn(next.range);
    if (!open) {
      open = true;
      root.showPopover();
    }
    positionBar(root, next.rect);
  };

  doc.addEventListener("pointerdown", ({ target }) => {
    if (target instanceof Node && bar?.contains(target)) return;
    pointerDown = true;
    hide();
  });
  doc.addEventListener("pointerup", ({ target }) => {
    if (target instanceof Node && bar?.contains(target)) return;
    pointerDown = false;
    clearTimeout(timer);
    timer = setTimeout(update, 40);
  });
  doc.addEventListener("selectionchange", () => {
    if (pointerDown) return;
    clearTimeout(timer);
    const sel = doc.getSelection();
    if (!sel || sel.isCollapsed) {
      hide();
      return;
    }
    timer = setTimeout(update, 220);
  });
  doc.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      hide();
    }
  });
  window.addEventListener("scroll", hide, { passive: true });
  window.addEventListener("resize", hide);
  window.addEventListener("pagehide", hide);
}

function positionBar(root: HTMLElement, rect: DOMRect): void {
  const { clientWidth, clientHeight } = document.documentElement;
  const { width, height } = root.getBoundingClientRect();
  const barW = width || 190;
  const barH = height || 36;
  const fitsAbove = rect.top - GAP - barH >= EDGE;
  const top = fitsAbove ? rect.top - GAP - barH : Math.min(clientHeight - EDGE - barH, rect.bottom + GAP);
  const center = rect.left + rect.width / 2 - barW / 2;
  const left = Math.max(EDGE, Math.min(center, clientWidth - EDGE - barW));
  root.style.setProperty("--selection-quote-top", `${Math.round(top)}px`);
  root.style.setProperty("--selection-quote-left", `${Math.round(left)}px`);
}
