// What a page of another site, or a paper, says about itself in a few words. Other people have written
// that, so each text gets a limited length and has no markup.

import type { DefaultTreeAdapterTypes } from "parse5";
import { isRecord, records, text } from "../../assets/js/lib/json.ts";
import { clip, collapse } from "../../assets/js/lib/text.ts";
import { type Element, attribute, labelOf, valuesOf, withTag } from "./elements.ts";
import { webAddress } from "./html-tags.ts";
import { type Parser, decodeEntities } from "./html.ts";

type Node = DefaultTreeAdapterTypes.Node;
type Tags = ReadonlyMap<string, string>;

export interface Summary {
  title: string;
  /** What stands below the title, such as the authors of a paper and its year. */
  details?: string;
  text?: string;
  /** The language of the page. */
  lang?: string;
}

const MAX_TITLE = 160;
const MAX_DETAILS = 160;
const MAX_TEXT = 320;
/** What is behind this many characters of a text is not looked at. */
const MAX_READ = 2000;
/** Shorter paragraphs are dates, greetings and the like. */
const MIN_PARAGRAPH = 60;
/** That of a paragraph below a heading such as "Description". */
const MIN_INTRODUCTION = 30;
const MAX_AUTHORS = 3;
/** The longest time in seconds after which a page leads on. After a longer one, it shows what is new on it. */
const MAX_REFRESH = 10;

/** Characters that nobody sees, and those that turn the direction of the text around them. */
const UNSEEN = /[\x00-\x08\x0e-\x1f\x7f-\x9f\u00ad\u200b\u2060\ufeff\u202a-\u202e\u2066-\u2069]/g;

/** What services add to the words of the people who use them, or have in their place. */
const OF_SERVICES = [
  /Contribute to \S+ development by creating an account on GitHub\.$/,
  /\S+ has \d+ repositor(?:y|ies) available\. Follow their code on GitHub\.$/,
  /GitHub Gist: instantly share code, notes, and snippets\.$/,
  /^GitHub is where .*$/,
  /^Share your videos with friends, family,? and the world$/,
  /^Enjoy the videos and music you love, .*$/,
  /^Pastebin\.com is the number one paste tool .*$/,
  /^.+ is on Facebook\. Join Facebook to connect with .*$/,
  /^[\d,.KM]+ Followers, .*$/, // Instagram
  /^Join .+ on Patreon for exclusive content .*$/,
];

const NO_TITLE = /^https?:\/\/\S+$/;
/** Some sites have an address, an account or a number in the place of a name, or what their own templates have lost. */
const NO_NAME = /^@|:\/\/|[[\]{}]|^\P{L}*$/u;

/** Headings above a text about the subject of a page, also with a number. */
const INTRODUCTIONS = /^(?:[\dIVX]+[. ]+)*(?:about|abstract|description|introduction|name|overview|preface|summary)\b/i;
/** Paragraphs that look like a text, but are none. Manuals from Texinfo start with links to the pages around. */
const NO_INTRODUCTION = /^(?:copyright|©|(?:next|previous|up): )|\{\{/i;

/** Parts of a page that say nothing about its subject. */
const ASIDE_TAGS = new Set("aside blockquote dialog figure footer form header nav table template".split(" "));
const ASIDE_ROLES = new Set("alert banner complementary contentinfo dialog navigation note search status".split(" "));
const ASIDE_NAMES = new RegExp(
  "consent|cookie|copyright|licen[cs]e|(?:^|\\s)" +
    "(?:admonition|alert|banner|breadcrumb|comment|footer|hatnote|infobox|menu|notice|sidebar|warning)",
  "i",
);

/** Elements with text that is no part of a sentence. A title in an abstract is only the word "Abstract". */
const UNREAD = new Set("annotation jats:tex-math jats:title mml:annotation noscript script style".split(" "));
/** Elements that end a line. */
const BLOCKS = new Set("br div jats:list-item jats:p jats:sec li p".split(" "));

/** The delay in seconds, and then the address, with or without quotes. */
const REFRESH = /^\s*(\d+)[\d.]*\s*[;,]\s*(?:url\s*=\s*)?(["']?)(.+?)\2\s*$/i;

/** Where a page leads without a click. Some sites leave such a page at an old address. */
export function nextAddress(elements: Element[], address: URL): URL | undefined {
  const isRefresh = (meta: Element): boolean => attribute(meta, "http-equiv")?.trim().toLowerCase() === "refresh";
  const content = valuesOf(withTag(elements, "meta").filter(isRefresh), "content")[0] ?? "";
  const [, seconds, , target = ""] = REFRESH.exec(content) ?? [];
  return Number(seconds) <= MAX_REFRESH ? webAddress(target, address.href) : undefined;
}

/** What a page says about itself. Undefined when it has no title, or one that says nothing. */
export function summaryOfPage(elements: Element[], address: URL): Summary | undefined {
  const tags = metaTags(elements);
  const site = tags.get("og:site_name") ?? "";
  const fullTitle = titleOf(elements, tags, address);
  const isFrontPage = address.pathname === "/";
  // The name of its site says nothing more in the title of a page. A front page may have no other.
  const title = isFrontPage ? fullTitle : withoutEnd(withoutStart(fullTitle, site), site);
  const summary = descriptionOf(elements, tags, title, site, address);
  if (!title || (!isFrontPage && !summary && [site, address.hostname].some((name) => says(name, title)))) {
    return undefined;
  }
  const author = authorIn(tags);
  return summaryWith({
    title: withoutEnd(title, summary),
    details: [
      says(`${title} ${site}`, author) ? "" : author,
      says(`${title} ${address.hostname}`, site) ? "" : site,
      dayOf(tags.get("article:published_time")),
    ],
    text: summary,
    lang: valuesOf(withTag(elements, "html"), "lang")[0],
  });
}

/** What the registry of a DOI knows about a work, in CSL JSON. Undefined when that has no title. */
export function summaryOfWork(work: unknown, { parseFragment }: Parser): Summary | undefined {
  if (!isRecord(work)) return undefined;
  const plain = (markup: unknown): string => clean(proseOf(parseFragment(text(first(markup)))));
  const title = plain(work.title);
  if (!title) return undefined;
  const authors = records(work.author).map(nameOf).filter(Boolean);
  const names = authors.length > MAX_AUTHORS ? `${authors[0]} et al.` : authors.join(", ");
  return summaryWith({
    title,
    details: [names, plain(work["container-title"]) || plain(work.publisher), yearOf(work.issued)],
    text: plain(work.abstract),
    lang: text(work.language),
  });
}

function summaryWith(parts: { title: string; details: string[]; text: string; lang?: string }): Summary {
  const details = [...new Set(parts.details)].filter(Boolean).join(" · ");
  const lang = parts.lang?.trim().replace("_", "-") ?? "";
  return {
    title: clip(parts.title, MAX_TITLE),
    details: clip(details, MAX_DETAILS) || undefined,
    text: clip(parts.text, MAX_TEXT) || undefined,
    lang: /^[a-z]{2,3}(?:-[a-z\d]{2,8})*$/i.test(lang) ? lang : undefined,
  };
}

/** A text on one line. */
function clean(text: string): string {
  return collapse(text.replace(UNSEEN, "")).slice(0, MAX_READ);
}

/** Whether a text has the words of another one, so that this one would say nothing new. */
function says(text: string, words: string): boolean {
  return lettersOf(text).includes(lettersOf(words));
}

/** Only the letters and digits, without accents, since addresses have none. */
function lettersOf(text: string): string {
  return text.normalize("NFD").toLowerCase().replace(/[^\p{L}\d]/gu, "");
}

/** The tags in which a page describes itself, each with its first value. */
function metaTags(elements: Element[]): Tags {
  const tags = new Map<string, string>();
  for (const element of withTag(elements, "meta")) {
    const name = (attribute(element, "property") || attribute(element, "name") || "").trim().toLowerCase();
    // Some sites have written "&" in it as "&amp;" twice.
    const content = clean(decodeEntities(attribute(element, "content") ?? ""));
    if (content && !tags.has(name)) tags.set(name, content);
  }
  return tags;
}

function titleOf(elements: Element[], tags: Tags, { hostname }: URL): string {
  const isOfPage = ({ namespaceURI }: Element): boolean => !namespaceURI.endsWith("/svg"); // A drawing can have one.
  const own = withTag(elements, "title").filter(isOfPage).map((title) => clean(labelOf(title)));
  const shared = [tags.get("og:title"), tags.get("twitter:title")];
  // For a person, GitHub has "name (Full Name)" in the first and only "name - Overview" in the others.
  const titles = hostname === "github.com" ? [...own, ...shared] : [...shared, ...own];
  const headings = withTag(elements, "h1").map((heading) => clean(proseOf(heading)));
  const title = [...titles, ...headings].find((text) => text && !NO_TITLE.test(text)) ?? "";
  return title.replace(/^(.+) [-–—|·•»] \1$/, "$1").replace(/ [-–—|·•»]$/, "");
}

/**
 * The longest description that says more than the title, since the others are often its start.
 * A page without any has paragraphs.
 */
function descriptionOf(elements: Element[], tags: Tags, title: string, site: string, { hostname }: URL): string {
  const subject = title.replace(/: .*$/, ""); // In "a/b: What it is".
  const owner = title.split(/ [-–—|·•»] /).at(-1) ?? ""; // In "A file · a/b".
  const isNew = (words: string): boolean =>
    words.includes(" ") && lettersOf(words) !== lettersOf(title) && !says(subject, words) && !says(hostname, words);
  const descriptions = ["description", "og:description", "twitter:description"]
    .map((name) => OF_SERVICES.reduce((words, addition) => words.replace(addition, ""), tags.get(name) ?? ""))
    .map((words) => [site, subject, owner].reduce((rest, name) => withoutEnd(rest, name), words.trim()))
    .filter(isNew);
  const longest = descriptions.reduce((best, next) => (next.length > best.length ? next : best), "");
  return longest || firstParagraph(elements, title);
}

/** Without a name at its start, as in "GitHub - a/b". */
function withoutStart(title: string, name: string): string {
  if (!name || !title.toLowerCase().startsWith(name.toLowerCase())) return title;
  return /^ [-–—|·•»] (.+)$/.exec(title.slice(name.length))?.[1] ?? title;
}

/** Without a name at its end, as in "Ice - A site" or "a/b: What it is". */
function withoutEnd(title: string, name: string): string {
  const [start, end] = [title, name].map((text) => text.replace(/\.$/, "")) as [string, string];
  if (!end || !start.toLowerCase().endsWith(end.toLowerCase())) return title;
  return /^(.+?)(?: [-–—|·•»]|:) $/.exec(start.slice(0, -end.length))?.[1] ?? title;
}

/** Who has written a page, without an address for mail. */
function authorIn(tags: Tags): string {
  const names = ["author", "article:author"].map((name) => (tags.get(name) ?? "").replace(/\s*<[^<>]*>/g, ""));
  return names.find((name) => !NO_NAME.test(name)) ?? "";
}

/** A day such as "25 February 2021". Undated pages of some sites are from the year 1. */
function dayOf(time = ""): string {
  const date = new Date(time);
  if (!(date.getUTCFullYear() > 1980)) return "";
  return date.toLocaleDateString("en-GB", { dateStyle: "long", timeZone: "UTC" });
}

/** The first paragraph that says something, from the part of a page that is about its subject. */
function firstParagraph(elements: Element[], title: string): string {
  const isMain = (element: Element): boolean => element.tagName === "main" || attribute(element, "role") === "main";
  const parts = [elements.find(isMain), withTag(elements, "article")[0], withTag(elements, "body")[0]];
  return parts.map((part) => (part ? introductionIn(part, title) : "")).find(Boolean) ?? "";
}

/** A paragraph below the first heading, that of the page, or one for an introduction. The others are about details. */
function introductionIn(part: Element, title: string): string {
  let headings = 0;
  let minLength = MIN_PARAGRAPH;
  for (const block of paragraphsIn(part)) {
    const words = clean(proseOf(block));
    if (block.tagName === "p") {
      if (words.length >= minLength && !NO_INTRODUCTION.test(words)) return words;
    } else {
      headings += 1;
      minLength = headings === 1 || says(title, words) ? MIN_PARAGRAPH : Infinity;
      if (INTRODUCTIONS.test(words)) minLength = MIN_INTRODUCTION;
    }
  }
  return "";
}

/** The paragraphs and the headings in a part of a page, in their order. */
function paragraphsIn(parent: Element): Element[] {
  return parent.childNodes.flatMap((child) => {
    if (!("tagName" in child) || isAside(child)) return [];
    return /^(?:h[1-6]|p)$/.test(child.tagName) ? [child] : paragraphsIn(child);
  });
}

function isAside(element: Element): boolean {
  const names = valuesOf([element], "class").concat(valuesOf([element], "id")).join(" ");
  const role = attribute(element, "role") ?? "";
  return ASIDE_TAGS.has(element.tagName) || ASIDE_ROLES.has(role) || ASIDE_NAMES.test(names);
}

/** The text of an element as someone would read it, so without marks such as "[1]". */
function proseOf(node: Node): string {
  if ("value" in node) return node.value;
  if (!("childNodes" in node) || UNREAD.has(node.nodeName)) return "";
  const prose = node.childNodes.map(proseOf).join("");
  if (node.nodeName === "sup" && /^\s*\[.*\]\s*$/s.test(prose)) return "";
  return BLOCKS.has(node.nodeName) ? ` ${prose} ` : prose;
}

const first = (value: unknown): unknown => (Array.isArray(value) ? value[0] : value);

/** The name of a person or a group. */
function nameOf({ given, family, literal, name }: Record<string, unknown>): string {
  const firstName = withoutCapitals(text(given), 3); // Two of them are initials.
  const lastName = withoutCapitals(text(family), 2);
  return clean(`${firstName} ${lastName}`) || clean(text(literal) || text(name));
}

/** Some journals have the names of their authors in capitals. */
function withoutCapitals(name: string, minLength: number): string {
  if (/\p{Ll}/u.test(name)) return name;
  const word = new RegExp(`(\\p{Lu})([\\p{Lu}\\p{M}]{${minLength - 1},})`, "gu");
  return name.replace(word, (_, start: string, rest: string) => start + rest.toLowerCase());
}

function yearOf(date: unknown): string {
  return text(isRecord(date) ? first(first(date["date-parts"])) : "");
}
