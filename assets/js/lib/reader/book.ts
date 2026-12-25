// Reads the EPUB of a series, which has everything that the page of the reader does not hold itself.

import { collapse } from "../text.ts";
import { localizedUrl } from "../urls.ts";
import { filesInZip } from "../zip.ts";
import { decoded, writeAddress } from "./address.ts";
import { prepareChapter } from "./chapter.ts";

export interface Book {
  title: string;
  authors: string[];
  chapters: Chapter[];
  contents: Entry[];
  /** What has come of its file, which is enough to open the book again. */
  text: Blob;
}

export interface Chapter {
  /** What the address of the page calls it. */
  name: string;
  title: string;
  /** What is copied into the page to show the chapter. */
  content: Element;
}

/** A line of the contents, with those below it. */
export interface Entry {
  title: string;
  /** Where it leads to: the place of a chapter in the book, and the ID of a heading or "". */
  chapter: number;
  id: string;
  entries: Entry[];
}

/** The parts of a book. A file has the name that the archive gives it. */
interface Outline {
  title: string;
  authors: string[];
  contents: string;
  chapters: string[];
}

const DUBLIN_CORE = "http://purl.org/dc/elements/1.1/";
/** Where the files of a book seem to be while its links are read. */
const INSIDE = "https://book.invalid/";

/**
 * Loads the book that the page calls by this name. Its links lead to the page itself, or to another
 * one. Those of the site can have the address of any of its origins.
 */
export async function loadBook(address: string, name: string, origins: ReadonlySet<string>): Promise<Book> {
  const { outline, texts, text } = await download(address);
  const parse = (file: string): Document => parseXml(texts.get(file) ?? "");
  const documents = new Map(outline.chapters.map((file) => [file, parse(file)]));
  const names = nameChapters(documents);

  const addressFor = (href: string, file: string): string => {
    const target = insideBook(href, file);
    if (target) {
      const chapter = names.get(target.file);
      return chapter ? writeAddress({ book: name, chapter, id: target.id }) : "";
    }
    return localizedUrl(href, origins)?.href ?? (/^(?:https?|mailto|tel):/i.test(href) ? href : "");
  };

  return {
    title: outline.title,
    authors: outline.authors,
    contents: readContents(parse(outline.contents), outline),
    chapters: [...documents].map(([file, document]) => {
      const content = document.querySelector("article") ?? document.documentElement;
      content.setAttribute("lang", document.documentElement.getAttribute("lang") ?? "");
      prepareChapter(content, (href) => addressFor(href, file));
      return { name: names.get(file) ?? "", title: textOf(document.querySelector("h1")), content };
    }),
    text,
  };
}

/** The files of a book that have come, unpacked and as they were. */
interface Download {
  outline: Outline;
  texts: ReadonlyMap<string, string>;
  text: Blob;
}

/** Loads the text of a book. Its images come after that, and the download ends before them. */
async function download(address: string): Promise<Download> {
  // The browser asks whether the copy that it has kept is still the latest.
  const response = await fetch(address, { cache: "no-cache" }).catch(() => {
    throw new Error("The server could not be reached.");
  });
  if (!response.ok || !response.body) throw new Error(`The server answered with ${response.status}.`);

  const texts = new Map<string, string>();
  const parts: BlobPart[] = [];
  let outline: Outline | undefined;
  for await (const file of filesInZip(response.body, (part) => parts.push(part))) {
    if (!/\.(?:xml|opf|xhtml)$/.test(file.name)) continue;
    texts.set(file.name, await file.text());
    outline ??= readOutline(texts);
    if (outline && [outline.contents, ...outline.chapters].every((part) => texts.has(part))) {
      return { outline, texts, text: new Blob(parts) };
    }
  }
  throw new Error("The file is not a complete book.");
}

/** Reads the outline as soon as the two files that lead to it have come. */
function readOutline(texts: ReadonlyMap<string, string>): Outline | undefined {
  const container = texts.get("META-INF/container.xml");
  const file = container && parseXml(container).querySelector("rootfile")?.getAttribute("full-path");
  const text = file && texts.get(file);
  if (!file || !text) return undefined;

  const document = parseXml(text);
  const details = [...document.querySelectorAll("metadata > *")];
  const valuesOf = (name: string): string[] =>
    details.filter((detail) => detail.namespaceURI === DUBLIN_CORE && detail.localName === name).map(textOf);
  const items = [...document.querySelectorAll("manifest > item")];
  const fileOf = (item: Element | undefined): string => {
    const href = item?.getAttribute("href");
    return (href && insideBook(href, file)?.file) || "";
  };
  const contents = fileOf(items.find((item) => item.getAttribute("properties")?.split(/\s+/).includes("nav")));
  return {
    title: valuesOf("title")[0] ?? "",
    authors: valuesOf("creator"),
    contents,
    // What is not linear, such as the page with the cover, stands outside of the text.
    chapters: [...document.querySelectorAll('spine > itemref:not([linear="no"])')]
      .map((part) => fileOf(items.find((item) => item.getAttribute("id") === part.getAttribute("idref"))))
      .filter((chapter) => chapter && chapter !== contents),
  };
}

/** Names every chapter after the address of its post, or after its file when another one has that name. */
function nameChapters(documents: ReadonlyMap<string, Document>): Map<string, string> {
  const names = new Map<string, string>();
  for (const [file, document] of documents) {
    const name = lastPart(document.querySelector(".chapter-meta a")?.getAttribute("href") ?? "");
    const isFree = name && ![...names.values()].includes(name);
    names.set(file, isFree ? name : lastPart(file).replace(/\.\w+$/, ""));
  }
  return names;
}

function readContents(document: Document, { contents, chapters }: Outline): Entry[] {
  const read = (list: Element | null | undefined): Entry[] =>
    [...(list?.children ?? [])].flatMap((item) => {
      const link = item.querySelector(":scope > a");
      const target = insideBook(link?.getAttribute("href") ?? "", contents);
      const chapter = chapters.indexOf(target?.file ?? "");
      const entries = read(item.querySelector(":scope > ol"));
      return target && chapter >= 0 ? [{ title: textOf(link), chapter, id: target.id, entries }] : entries;
    });
  const navs = [...document.querySelectorAll("nav")];
  return read(navs.find((nav) => nav.getAttribute("epub:type") === "toc")?.querySelector("ol"));
}

/** The file and the ID that an address in a book leads to, or null when it leads out of the book. */
function insideBook(href: string, from: string): { file: string; id: string } | null {
  try {
    const url = new URL(href, INSIDE + from);
    if (!url.href.startsWith(INSIDE)) return null;
    return { file: decoded(url.pathname.slice(1)), id: decoded(url.hash.slice(1)) };
  } catch {
    return null; // Not an address.
  }
}

/** The last part of a path, such as "my-post" in "https://example.com/posts/my-post/". */
function lastPart(path: string): string {
  return decoded(path.replace(/[?#].*$/s, "").split("/").filter(Boolean).at(-1) ?? "");
}

function parseXml(text: string): Document {
  const document = new DOMParser().parseFromString(text, "application/xhtml+xml");
  if (document.querySelector("parsererror")) throw new Error("A part of the book is damaged.");
  return document;
}

function textOf(element: Element | null): string {
  return collapse(element?.textContent ?? "");
}
