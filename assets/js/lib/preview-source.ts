// What a link leads to, in short: the start of another page of this site, or a part of a page.

import {
  type CrossrefKind,
  THEOREM_SELECTOR,
  classifyCrossref,
  crossrefTitle,
  isDisplayMathTarget,
} from "./crossref.ts";
import { append, FOOTNOTE_NUMBER, fragmentTarget, isShown, removeFootnoteNumbers } from "./dom.ts";
import { addFormulaStyles } from "./formula-styles.ts";
import { t } from "./i18n.ts";
import { once } from "./once.ts";
import { collapse, headingText } from "./text.ts";
import { parseMarkup } from "./trusted-types.ts";
import { localizedUrl, trustedOrigins, webUrl } from "./urls.ts";

export interface Preview {
  /** Where the link leads, such as "On this page". */
  place: string;
  title: string;
  /** What stands below the title, such as a date. */
  details: string;
  content: Node[];
  /** The language that it is written in. */
  lang: string;
  /** Scholarly cross-reference category for same-page references, figures, tables, equations, and theorems. */
  crossref?: CrossrefKind;
}

export interface PreviewSource {
  /** Whether a link can have a preview. Nothing is loaded to find out. */
  has(link: HTMLAnchorElement): boolean;
  /** Fails when the page does not load. Undefined when there is nothing to show from it. */
  read(link: HTMLAnchorElement): Promise<Preview | undefined>;
}

interface Page {
  page: Document;
  /** What the addresses in it are relative to. */
  address: string;
}

const HEADING = "h1, h2, h3, h4, h5, h6";
/** A heading and the link to it. */
const HEADING_LINE = ".heading-line";
/** Elements that are only a part of a text. Someone who links to one means the text around it. */
const INLINE = "a, abbr, b, cite, code, dfn, em, i, img, kbd, mark, q, s, small, span, strong, sub, sup, u, var";
const BLOCK = "p, li, dt, dd, th, td, blockquote, figure, pre, .csl-entry, mjx-container";
/** Elements that hold something without having text. */
const MEDIA = "img, svg, math, canvas, mjx-container";
/** What a copy leaves out: everything that needs a script or that belongs to the margin of its page. */
const LEFT_OUT = [
  "script, style, link, template, iframe, object, embed, audio, video, dialog, form",
  "button, select, textarea, input:not([disabled])",
  ".heading-anchor, .footnote-backref, .citation-backrefs, .citation-backref, .sidenote, .snapper-br",
  FOOTNOTE_NUMBER,
].join();
/** What only the original may have: its ID, its references to others, and what scripts have added to it. */
const NOT_COPIED = [
  "id",
  "aria-labelledby",
  "aria-describedby",
  "aria-controls",
  "aria-haspopup",
  "tabindex",
  "data-folded",
  "data-lightbox-ready",
  "data-snapper-done",
];
/** Formulas in TeX, which MathJax sets on their own page only. */
const TEX = /\\\(|\\\[|\$\$/;
/** A formula that was drawn when the site was built. */
const DRAWN = "mjx-container";

const TIMEOUT = 8000;
/** A section ends after the block that reaches this many characters. */
const ENOUGH = 900;
/** Something longer, such as a whole catalog, is no preview. */
const TOO_LONG = 10_000;
const MAX_ENTRIES = 5;

export function previewSource(): PreviewSource {
  const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href;
  const origins = trustedOrigins(canonical);
  const pages = new Map<string, () => Promise<Page | undefined>>();

  const load = (address: string): Promise<Page | undefined> => {
    const page = pages.get(address) ?? once(() => fetchPage(address, origins));
    pages.set(address, page);
    return page();
  };

  return {
    has(link) {
      const address = localizedUrl(link.href, origins);
      if (!address) return false;
      if (isThisPage(address)) {
        const blocks = blocksAt(document, address.hash);
        const [first] = blocks;
        return first !== undefined && !isInView(first, blocks.at(-1) ?? first);
      }
      return leadsToPage(address) && !savesData();
    },
    async read(link) {
      const address = localizedUrl(link.href, origins);
      if (!address) return undefined;
      if (isThisPage(address)) return partOf({ page: document, address: location.href }, address.hash);
      const page = await load(`${address.origin}${address.pathname}`);
      if (!page) return undefined;
      const part = partOf(page, address.hash);
      const isReady = !part?.content.some(isDrawn) || (await addFormulaStyles(page.page, page.address));
      return (isReady && part) || startOf(page);
    },
  };
}

async function fetchPage(
  address: string,
  origins: ReadonlySet<string>,
  isMoved = false,
): Promise<Page | undefined> {
  const response = await fetch(address, { signal: AbortSignal.timeout(TIMEOUT) });
  const type = response.headers.get("content-type") ?? "";
  if (!response.ok || !type.startsWith("text/html")) return undefined;
  const page = parseMarkup(await response.text(), "text/html");
  // At an old address of a page, Hugo leaves one that only leads to the new address.
  const refresh = page.querySelector('meta[http-equiv="refresh"]')?.getAttribute("content") ?? "";
  const next = localizedUrl(/url=(.+)/i.exec(refresh)?.[1], origins);
  if (next && !isMoved) return fetchPage(next.href, origins, true);
  return { page, address: response.url || address };
}

/** The start of a page: an article with its date and its description, or a list with its first entries. */
function startOf({ page }: Page): Preview | undefined {
  const main = page.querySelector("main");
  const title = titleOf(page);
  if (!main || !title) return undefined;
  const isList = main.matches(".posts");
  const facts = isList ? [".series-summary"] : [".byline .dt-published", ".byline .reading-time"];
  const details = facts.flatMap((selector) => textsOf(main, selector).slice(0, 1)).join(" · ");
  const content = (isList && firstEntries(main)) || description(page);
  if (!details && !content) return undefined;
  return {
    place: t("linkPreviewOnSite", "On this site"),
    title,
    details,
    content: content ? [content] : [],
    lang: page.documentElement.lang,
  };
}

function firstEntries(main: Element): Node | undefined {
  const titles = textsOf(main, ".series-part > span:first-child, .archive-title, .collection-title");
  if (!titles.length) return undefined;
  const list = document.createElement("ul");
  for (const title of titles.slice(0, MAX_ENTRIES)) append(list, "li", "", title);
  const others = titles.length - MAX_ENTRIES;
  if (main.querySelector(".navPagi")) append(list, "li", "", t("linkPreviewAndMore", "and more"));
  else if (others > 0) append(list, "li", "", t("linkPreviewAndCountMore", "and {count} more", { count: others }));
  return list;
}

function description(page: Document): Node | undefined {
  const meta = page.querySelector('meta[property="og:description"]') ?? page.querySelector('meta[name="description"]');
  return paragraphOf(collapse(meta?.getAttribute("content") ?? ""));
}

/** A paragraph with this text. Undefined when there is none. */
export function paragraphOf(text: string): HTMLElement | undefined {
  if (!text) return undefined;
  const paragraph = document.createElement("p");
  paragraph.textContent = text;
  return paragraph;
}

/** The part of a page that a fragment such as "#results" leads to. */
function partOf({ page, address }: Page, fragment: string): Preview | undefined {
  const blocks = blocksAt(page, fragment);
  if (blocks.reduce((length, block) => length + lengthOf(block), 0) > TOO_LONG) return undefined;
  const isHere = page === document;
  const crossref = isHere ? crossrefFor(page, fragment, blocks[0]) : undefined;
  const heading = blocks[0]?.matches(HEADING) ? blocks.shift() : undefined;
  const content = blocks.flatMap((block) => copyOf(block, address));
  if (!content.length || (!isHere && content.some(hasTeX))) return undefined;
  const pageTitle = isHere ? "" : titleOf(page);
  return {
    place: crossref
      ? crossrefTitle(crossref)
      : isHere
        ? t("linkPreviewOnPage", "On this page")
        : t("linkPreviewOnSite", "On this site"),
    title: heading ? headingText(heading.textContent ?? "") : pageTitle,
    details: heading ? pageTitle : "",
    content,
    lang: page.documentElement.lang,
    ...(crossref ? { crossref } : {}),
  };
}

/** Classifies a same-page fragment target when it points to a scholarly cross-reference. */
function crossrefFor(page: Document, fragment: string, firstBlock: Element | undefined): CrossrefKind | undefined {
  if (fragment.length <= 1 || !(firstBlock instanceof HTMLElement)) return undefined;
  if (firstBlock.matches(HEADING)) return undefined;
  let id = fragment.slice(1);
  try {
    id = decodeURIComponent(id);
  } catch {
    // Keep raw fragment when percent-encoding is malformed.
  }
  const target = fragmentTarget(fragment, page);
  if (target instanceof HTMLElement) {
    const direct = classifyCrossref(id, target);
    if (direct) return direct.kind;
  }
  return classifyCrossref(id, firstBlock)?.kind;
}

/** The elements that a fragment stands for. Those of a section start with its heading. */
function blocksAt(page: Document, fragment: string): Element[] {
  const target = fragment.length > 1 ? fragmentTarget(fragment, page) : null;
  if (!target?.closest(".post-content")) return [];
  const mathBox = isDisplayMathTarget(target);
  let block: Element =
    (mathBox ? (mathBox.closest(".math-block, div.equation") ?? mathBox) : null) ??
    target.closest(HEADING) ??
    (target.matches(INLINE) ? target.closest(BLOCK) : null) ??
    target;
  // An empty anchor, or a paragraph with nothing else in it, marks what follows.
  while (isEmpty(block)) {
    if (!block.nextElementSibling) return [];
    block = block.nextElementSibling;
  }
  const heading = headingOf(block);
  if (heading) return [heading, ...sectionBelow(heading)];
  const theorem = block.matches(THEOREM_SELECTOR) ? block : block.closest(THEOREM_SELECTOR);
  if (theorem?.closest(".post-content")) block = theorem;
  const next = block.nextElementSibling;
  const isCaptioned = block.matches(".table-caption") || next?.matches(".src-block-caption");
  return next && isCaptioned ? [block, next] : [block];
}

/** The heading that a block is, or that stands in it beside its link. */
const headingOf = (block: Element): Element | null =>
  block.matches(HEADING_LINE) ? block.querySelector(HEADING) : block.closest(HEADING);

/** What follows a heading, up to the next one that does not belong to it. */
function sectionBelow(heading: Element): Element[] {
  const blocks: Element[] = [];
  let length = 0;
  let next = (heading.closest(HEADING_LINE) ?? heading).nextElementSibling;
  for (; next; next = next.nextElementSibling) {
    const title = headingOf(next);
    const isOver = title !== null && title.localName <= heading.localName; // "h2" comes before "h3".
    if (isOver || length >= ENOUGH || next.matches(".footnotes, .references")) break;
    const block = title ?? next;
    blocks.push(block);
    length += lengthOf(block);
  }
  return blocks;
}

/** Copies a block without what belongs to its page only. Its links lead to the same places as before. */
function copyOf(block: Element, address: string): Node[] {
  if (block.matches(LEFT_OUT)) return [];
  const copy = document.importNode(block, true);
  removeFootnoteNumbers(copy);
  for (const element of copy.querySelectorAll(LEFT_OUT)) {
    const prev = element.previousSibling;
    if (
      element.matches(".citation-backrefs, .citation-backref, .footnote-backref") &&
      prev?.nodeType === Node.TEXT_NODE &&
      prev.textContent
    ) {
      prev.textContent = prev.textContent.replace(/\s+$/, "");
    }
    element.remove();
  }
  for (const element of [copy, ...copy.querySelectorAll("*")]) {
    if (element.closest("svg")) continue; // The parts of a drawing refer to each other.
    for (const name of NOT_COPIED) element.removeAttribute(name);
    for (const name of ["href", "src"]) {
      const full = webUrl(element.getAttribute(name), address);
      if (full) element.setAttribute(name, full);
    }
    if (element.matches("img")) {
      element.removeAttribute("role"); // It was a button that opened the image.
      element.removeAttribute("aria-label");
    }
  }
  if (copy.matches("details")) copy.setAttribute("open", "");
  if (isEmpty(copy)) return [];
  // These make sense only in their list or table.
  return copy.matches("li, dt, dd, th, td") ? [...copy.childNodes] : [copy];
}

function hasTeX(node: Node): boolean {
  if (!(node instanceof Element)) return TEX.test(node.textContent ?? "");
  if (node.matches("pre, code")) return false;
  return [...node.childNodes].some(hasTeX);
}

function isDrawn(node: Node): boolean {
  return node instanceof Element && (node.matches(DRAWN) || node.querySelector(DRAWN) !== null);
}

function isEmpty(element: Element): boolean {
  return !element.textContent?.trim() && !element.matches(MEDIA) && !element.querySelector(MEDIA);
}

const lengthOf = (element: Element): number => element.textContent?.length ?? 0;

/** Whether the reader has everything between these two elements in view already, or half a window of it. */
function isInView(first: Element, last: Element): boolean {
  const { top } = first.getBoundingClientRect();
  const end = Math.min(last.getBoundingClientRect().bottom, top + window.innerHeight / 2);
  return isShown(first) && top >= 0 && end <= window.innerHeight;
}

function isThisPage({ pathname }: URL): boolean {
  const pathOf = (path: string): string => path.replace(/(?:index\.html)?$/, "").replace(/\/$/, "");
  return pathOf(pathname) === pathOf(location.pathname);
}

/** Whether an address is that of a page. Other files have an ending in their names. */
function leadsToPage({ pathname }: URL): boolean {
  return /\.html?$/.test(pathname) || !/\.\w+$/.test(pathname);
}

/** Whether the reader has asked the browser to load less. Some browsers do not tell. */
export function savesData(): boolean {
  return (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true;
}

function titleOf(page: Document): string {
  return headingText(page.querySelector("main h1")?.textContent ?? "");
}

function textsOf(root: Element, selector: string): string[] {
  return [...root.querySelectorAll(selector)].map(({ textContent }) => collapse(textContent ?? "")).filter(Boolean);
}
