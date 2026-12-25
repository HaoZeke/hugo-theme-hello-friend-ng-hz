// What a cover shows of a book: its title, its authors, and its posts. All of that is on the page of the series.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  type Element,
  type Node,
  attribute,
  elementsIn,
  labelOf,
  textOf,
  withClass,
  withTag,
} from "../elements.ts";
import type { Parser } from "../html.ts";

export interface Post {
  /** The day on which it came out, such as "2026-01-31". A post can be without one. */
  date: string | undefined;
  /** How long it takes to read. */
  minutes: number;
  /** Reads its paragraphs, without code and formulas. */
  readText(): string;
}

export interface Book {
  /** The name that its address has. */
  name: string;
  title: string;
  authors: string[];
  /** In the order in which they came out. */
  posts: Post[];
}

/** A built site, as a page of it links to the others. */
export interface Site {
  folder: string;
  parser: Parser;
  /** What an address on this page has in front of the path of a file. */
  root: string;
}

/** Reads the page of a series. */
export function readBook(elements: Element[], name: string, authors: string[], site: Site): Book {
  const [heading] = withTag(elements, "h1");
  const title = heading ? labelOf(heading) : "";
  if (!title) throw new Error("It has no title");
  const links = withTag(withClass(elements, "series-part"), "a");
  if (!links.length) throw new Error("It has no posts");
  return { name, title, authors, posts: links.map((link) => readPost(link, site)) };
}

function readPost(link: Element, site: Site): Post {
  const parts = elementsIn(link);
  const [time] = withTag(parts, "time");
  const [facts] = withClass(parts, "series-meta");
  const [minutes = 0] = /\d+/.exec(facts ? textOf(facts, "time") : "") ?? [];
  const address = attribute(link, "href") ?? "";
  return {
    date: time && attribute(time, "datetime"),
    minutes: Number(minutes),
    readText: () => paragraphsOf(site.parser.parse(readFileSync(fileOf(address, site), "utf8"))),
  };
}

/** The file of a page. */
function fileOf(address: string, { folder, root }: Site): string {
  const path = decodeURIComponent(address.replace(/[?#].*/s, ""));
  if (!path.startsWith(root)) throw new Error(`${address} is not on this site`);
  return join(folder, path.slice(root.length), path.endsWith("/") ? "index.html" : "");
}

/** The paragraphs of an article. */
function paragraphsOf(page: Node): string {
  const elements = elementsIn(page);
  const [content] = [
    ...withClass(elements, "post-content"),
    ...withClass(elements, "e-content"),
    ...withTag(elements, "article"),
    ...withTag(elements, "main"),
  ];
  const paragraphs = content ? withTag(elementsIn(content), "p") : [];
  return paragraphs.map((paragraph) => wordsOf(paragraph).replace(TEX, " ").replace(/\s+/g, " ").trim()).join(" ");
}

/** TeX between its delimiters. */
const TEX = /\\\(.*?\\\)|\\\[.*?\\\]|\$\$.*?\$\$/gs;

/** Elements that have something else than words in them, or the number of a footnote. */
const OTHERS = new Set(["code", "math", "mjx-container", "noscript", "pre", "script", "style", "sup", "svg"]);

function wordsOf(node: Node): string {
  if ("value" in node) return node.value;
  if (!("childNodes" in node) || OTHERS.has(node.nodeName)) return "";
  return node.childNodes.map(wordsOf).join("");
}
