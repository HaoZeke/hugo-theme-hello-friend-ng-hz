// Writes the text of an article in Markdown. It reads the built page and not the source, since an article
// can be in Org, in Markdown or in HTML and have shortcodes in it, and the page has all of that in one form.

import { lettersOf } from "../../assets/js/lib/text.ts";
import {
  type Element,
  type Node,
  attribute,
  elementsIn,
  labelOf,
  linksIn,
  textOf,
  valuesOf,
  withClass,
  withTag,
  wordsOf,
} from "./elements.ts";
import { webAddress } from "./html-tags.ts";
import {
  BREAK,
  bold,
  callout,
  codeBlock,
  codeSpan,
  formula,
  indented,
  joined,
  labelled,
  list,
  marked,
  oneLine,
  paragraphs,
  plain,
  quote,
  table,
} from "./markdown-text.ts";

/** What has to be known about the page around an element. */
export interface Article {
  /** The address of the page. Those of its links can be relative to it. */
  address: string;
  /** The number of each footnote, by the address of the note. */
  notes: ReadonlyMap<string, number>;
  /** The addresses of the works in the references. */
  works: ReadonlySet<string>;
}

type Rule<Result> = (element: Element, article: Article) => Result;

/** Elements with lines of their own. */
const BLOCK_TAGS = new Set(
  (
    "address article aside audio blockquote dd details div dl dt figure footer h1 h2 h3 h4 h5 h6 header hr iframe " +
    "li main ol p pre section table ul video"
  ).split(" "),
);

/**
 * What says nothing to a reader of the text, or what the rule for the element around it writes.
 * Here and in the rules, a name with a period is a class, and one with "@" is a role.
 */
const LEFT_OUT = new Set(
  (
    "button canvas caption dialog embed figcaption form nav noscript object script select style summary svg " +
    "template textarea .alert-heading .alert__title .heading-anchor .ln .lnt .ook-copy .ook-tools @doc-backlink"
  ).split(" "),
);

/** How elements with lines of their own are written. An element without a rule is only what is in it. */
const BLOCKS = new Map<string, Rule<string[]>>([
  [".alert", alertOf],
  [".code-tabs", tabsOf],
  [".csl-bib-body", worksOf],
  [".sidenote", (element, article) => [quote(detailsOf(element, article))]],
  ["@doc-endnotes", notesOf],
  ["blockquote", (element, article) => [quote(blocksIn(element, article))]],
  ["details", detailsOf],
  ["dl", termsOf],
  ["figure", figureOf],
  ["hr", () => ["* * *"]], // The lines around the facts about an article have hyphens.
  ["iframe", frameOf],
  ["table", tableOf],
  ...rulesFor(".code-block pre", codeOf),
  ...rulesFor("audio video", recordingOf),
  ...rulesFor("h1 h2 h3 h4 h5 h6", headingOf),
  ...rulesFor("ol ul", listOf),
]);

/** How elements in a line are written. For a few of them, Markdown has only HTML. */
const WORDS = new Map<string, Rule<string>>([
  ["@doc-noteref", noteOf],
  ["a", linkOf],
  ["br", () => BREAK],
  ["img", pictureOf],
  ["input", checkBoxOf],
  ["kbd", around("<kbd>", "</kbd>")],
  ["math", formulaOf],
  ["q", around("“", "”")],
  ["sub", around("<sub>", "</sub>")],
  ["sup", raisedOf],
  ...rulesFor("b strong", around("**")),
  ...rulesFor("cite dfn em i var", around("*")),
  ...rulesFor("code pre samp tt", (element) => codeSpan(textOf(element))),
  ...rulesFor("del s", around("~~")),
]);

/** The words with which GitHub starts an alert, by the class that it has here. */
const ALERTS = new Map([
  ["note-alert", "NOTE"],
  ["info-alert", "NOTE"],
  ["success-alert", "TIP"],
  ["important-alert", "IMPORTANT"],
  ["warning-alert", "WARNING"],
  ["error-alert", "CAUTION"],
]);

/** Code blocks without a language have one of these names. */
const NO_LANGUAGE = /^(?:fallback|plain|plaintext|text|txt)?$/i;
const PICTURE_FILE = /\.(?:avif|gif|jpe?g|png|svg|webp)$/i;
/** A page that only shows a video in a frame. */
const VIDEO_FRAME = /^https:\/\/www\.youtube(?:-nocookie)?\.com\/embed\/([\w-]+).*$/;

/** Reads what the rules have to know about a page. */
export function readArticle(elements: Element[], address: string): Article {
  const addressesOf = (parts: Element[]): string[] =>
    valuesOf(parts, "id").map((id) => addressOf(`#${id}`, address));
  const notes = elements.filter((element) => hasRole(element, "doc-endnotes")).flatMap((part) => elementsIn(part));
  return {
    address,
    notes: new Map(addressesOf(withTag(notes, "li")).map((note, index) => [note, index + 1])),
    works: new Set(addressesOf(withClass(elements, "csl-entry"))),
  };
}

/** What is in an element, as blocks. Words between two of its elements are a paragraph, too. */
export function blocksIn(parent: Element, article: Article): string[] {
  const blocks: string[] = [];
  let words = "";
  const endParagraph = (): void => {
    blocks.push(...paragraphs(words));
    words = "";
  };
  for (const node of parent.childNodes) {
    if ("tagName" in node && elementsIn(node).some(({ tagName }) => BLOCK_TAGS.has(tagName))) {
      endParagraph();
      blocks.push(...blocksOf(node, article));
    } else {
      words = withWords(words, node, article);
    }
  }
  endParagraph();
  return blocks;
}

/** What is in an element, as words for one line. */
export function lineOf(element: Element, article: Article): string {
  return element.childNodes.reduce((words, node) => withWords(words, node, article), "");
}

function blocksOf(element: Element, article: Article): string[] {
  if (isLeftOut(element)) return [];
  const rule = ruleOf(element, BLOCKS) ?? blocksIn;
  return rule(element, article).filter(Boolean);
}

/** Adds a text or an element to the words before it. */
function withWords(before: string, node: Node, article: Article): string {
  if ("value" in node) return before + plain(node.value);
  if (!("tagName" in node) || isLeftOut(node)) return before;
  const words = (ruleOf(node, WORDS) ?? lineOf)(node, article);
  if (BLOCK_TAGS.has(node.tagName)) return `${before} ${words} `;
  // A "!" would make a picture of the link behind it.
  return (words.startsWith("[") ? before.replace(/!$/, "\\!") : before) + words;
}

/** Whether nobody can see an element, or a rule leaves it out. The panel of a tab is hidden, but its tab shows it. */
function isLeftOut(element: Element): boolean {
  const isHidden = attribute(element, "hidden") !== undefined || attribute(element, "aria-hidden") === "true";
  return isHidden || namesOf(element).some((name) => LEFT_OUT.has(name));
}

/** The names that an element can have in a rule. The first one that has a rule counts. */
function namesOf(element: Element): string[] {
  const classes = wordsOf(element, "class").map((name) => `.${name}`);
  const roles = wordsOf(element, "role").map((name) => `@${name}`);
  return [...classes, ...roles, element.tagName];
}

function hasRole(element: Element, role: string): boolean {
  return wordsOf(element, "role").includes(role);
}

function ruleOf<Result>(element: Element, rules: ReadonlyMap<string, Rule<Result>>): Rule<Result> | undefined {
  return namesOf(element).flatMap((name) => rules.get(name) ?? [])[0];
}

/** The same rule for several names. */
function rulesFor<Result>(names: string, rule: Rule<Result>): [string, Rule<Result>][] {
  return names.split(" ").map((name) => [name, rule]);
}

/** A rule for elements that are marks around words. */
function around(start: string, end = start): Rule<string> {
  return (element, article) => marked(lineOf(element, article), start, end);
}

/** The line of the first element with one of these names, or nothing. */
function lineIn(element: Element, names: string[], article: Article): string {
  const part = elementsIn(element).find((inner) => namesOf(inner).some((name) => names.includes(name)));
  return part ? oneLine(lineOf(part, article)) : "";
}

function headingOf(element: Element, article: Article): string[] {
  const words = oneLine(lineOf(element, article));
  return [words && `${"#".repeat(Number(element.tagName.slice(1)))} ${words}`];
}

/** A block of code. The name of its file, if it has one, stands behind its language. */
function codeOf(element: Element): string[] {
  const elements = elementsIn(element);
  const code = withTag(elements, "code").at(-1) ?? element; // The numbers of the lines can be in one of their own.
  const names = elements.flatMap((part) => wordsOf(part, "class")).filter((name) => name.startsWith("language-"));
  const language = valuesOf(elements, "data-lang")[0] ?? names[0]?.replace("language-", "") ?? "";
  const title = withClass(elements, "code-block__title").map(labelOf)[0]?.replace(/["`]/g, "'");
  const name = NO_LANGUAGE.test(language) ? "" : language;
  return [codeBlock(sourceIn(code), title ? `${name || "text"} title="${title}"` : name)];
}

/** Code as it is in its file, without the numbers of the lines. */
function sourceIn(node: Node): string {
  if ("value" in node) return node.value;
  if (!("tagName" in node) || isLeftOut(node)) return "";
  return node.childNodes.map(sourceIn).join("");
}

function tabsOf(element: Element, article: Article): string[] {
  return withClass(elementsIn(element), "code-tabs__panel").flatMap((panel) => [
    bold(plain(attribute(panel, "data-tab-label") ?? "")),
    ...blocksIn(panel, article),
  ]);
}

function alertOf(element: Element, article: Article): string[] {
  const kinds = wordsOf(element, "class").filter((name) => ALERTS.has(name));
  const word = ALERTS.get(kinds[0] ?? "") ?? "NOTE";
  const title = lineIn(element, [".alert-heading", ".alert__title"], article);
  // A title such as "Note" says only what the word does.
  const isKind = [word, ...kinds].some((kind) => lettersOf(kind.replace("-alert", "")) === lettersOf(title));
  return [callout(word, [isKind ? "" : bold(title), ...blocksIn(element, article)])];
}

function detailsOf(element: Element, article: Article): string[] {
  return [bold(lineIn(element, ["summary"], article)), ...blocksIn(element, article)];
}

function listOf(element: Element, article: Article): string[] {
  const items = childrenOf(element, "li");
  const first = numberIn(element, "start");
  const isLoose = items.some((item) => childrenOf(item, "p").length > 0);
  const markOf = (index: number): string => (element.tagName === "ol" ? `${first + index}. ` : "- ");
  return [list(items.map((item) => blocksIn(item, article)), isLoose, markOf)];
}

/** A list of terms. Markdown has none, so each term is an item of a list, in bold. */
function termsOf(element: Element, article: Article): string[] {
  const items: { term: string; blocks: string[] }[] = [];
  const parts = childrenOf(element, "dt", "dd", "div").flatMap((part) =>
    part.tagName === "div" ? childrenOf(part, "dt", "dd") : part,
  );
  for (const part of parts) {
    if (part.tagName === "dt") items.push({ term: oneLine(lineOf(part, article)), blocks: [] });
    else items.at(-1)?.blocks.push(...blocksIn(part, article));
  }
  const labelFor = (term: string): string => bold(term) + (/[.:?!]\**$/.test(term) ? "" : ":");
  return [list(items.map(({ term, blocks }) => labelled(labelFor(term), blocks)), false)];
}

function tableOf(element: Element, article: Article): string[] {
  const elements = elementsIn(element);
  const rows = withTag(elements, "tr").map((row) => childrenOf(row, "td", "th"));
  const cells = rows.map((row) => row.flatMap((cell) => acrossColumns(cell, oneLine(lineOf(cell, article)))));
  const hasHead = rows[0]?.every(({ tagName }) => tagName === "th");
  const sides = rows.at(-1)?.flatMap((cell) => acrossColumns(cell, sideOf(cell))) ?? [];
  return [...paragraphs(lineIn(element, ["caption"], article)), table(hasHead ? cells : [[], ...cells], sides)];
}

/** What a cell has in each of its columns. It can be as wide as several of them. */
function acrossColumns(cell: Element, value: string): string[] {
  return [value, ...Array<string>(Math.max(numberIn(cell, "colspan") - 1, 0)).fill("")];
}

/** Where the text of a cell is, when that is not on the left. */
function sideOf(cell: Element): string {
  const names = ["align", "class", "style"].flatMap((name) => valuesOf([cell], name)).join(" ");
  return /\b(?:center|right)\b/.exec(names)?.[0] ?? "";
}

/** A picture with its caption, unless that is what the picture has as its text already. */
function figureOf(element: Element, article: Article): string[] {
  const elements = elementsIn(element);
  const captions = withTag(elements, "figcaption");
  const texts = valuesOf(withTag(elements, "img"), "alt").map(lettersOf);
  const isNew = (caption: Element): boolean =>
    linksIn(caption).length > 0 || !texts.some((text) => text.includes(lettersOf(textOf(caption))));
  return [
    ...blocksIn(element, article),
    ...captions.filter(isNew).flatMap((caption) => blocksIn(caption, article)),
  ];
}

/** A page of another site in a frame. For a video, the address is that of its own page. */
function frameOf(element: Element): string[] {
  const address = webAddress(attribute(element, "src") ?? "")?.href;
  const page = address?.replace(VIDEO_FRAME, "https://www.youtube.com/watch?v=$1");
  return page ? [link(plain(attribute(element, "title") ?? ""), page)] : [];
}

/** A sound or a video. The address is its own, or that of its first source. */
function recordingOf(element: Element, article: Article): string[] {
  const [source = ""] = valuesOf(elementsIn(element), "src");
  const [name = ""] = ["aria-label", "title"].flatMap((label) => valuesOf([element], label));
  const address = addressOf(source, article.address);
  return address ? [link(plain(name), address)] : [];
}

function worksOf(element: Element, article: Article): string[] {
  return [list(withClass(elementsIn(element), "csl-entry").map((work) => blocksIn(work, article)), false)];
}

function notesOf(element: Element, article: Article): string[] {
  return withTag(elementsIn(element), "li").flatMap((item) => {
    const number = article.notes.get(addressOf(`#${attribute(item, "id")}`, article.address));
    return number ? indented(joined(labelled(`[^${number}]:`, blocksIn(item, article))), 4) : [];
  });
}

/** The mark for a footnote. */
function noteOf(element: Element, article: Article): string {
  const number = article.notes.get(addressOf(attribute(element, "href"), article.address));
  return number ? `[^${number}]` : lineOf(element, article);
}

/** The number of a footnote is a raised one already. */
function raisedOf(element: Element, article: Article): string {
  const words = lineOf(element, article);
  return linksIn(element).some((inner) => hasRole(inner, "doc-noteref")) ? words : marked(words, "<sup>", "</sup>");
}

function linkOf(element: Element, article: Article): string {
  const words = lineOf(element, article) || plain(attribute(element, "aria-label") ?? "");
  const address = addressOf(attribute(element, "href"), article.address);
  // The names and the year of a citation are enough to find it in the references.
  if (!words || !address || article.works.has(address)) return words;
  const [picture] = withTag(elementsIn(element), "img");
  if (picture && !labelOf(element) && PICTURE_FILE.test(address)) return pictureOf(picture, article, address);
  const isAddress = [address, address.replace(/\/$/, "")].includes(labelOf(element));
  return link(isAddress ? "" : words, address);
}

/** Where a link leads to. Nothing when only the page itself could use its address. */
function addressOf(href = "", page: string): string {
  const target = href.trim();
  if (/^mailto:/i.test(target)) return target;
  return (target && webAddress(target, page)?.href) || "";
}

/** A link. Without words, it is only the address. */
function link(words: string, address: string): string {
  return words.trim() ? marked(words, "[", `](${bracketed(address)})`) : `<${address}>`;
}

function pictureOf(element: Element, article: Article, address = attribute(element, "src") ?? ""): string {
  const text = oneLine(plain(attribute(element, "alt") ?? "")).replace(/(?<!\\)[[\]]/g, "\\$&");
  const file = addressOf(address, article.address);
  return file ? `![${text}](${bracketed(file)})` : text;
}

/** An address with a parenthesis would end at it. */
function bracketed(address: string): string {
  return /[()\s]/.test(address) ? `<${address}>` : address;
}

function checkBoxOf(element: Element): string {
  if (attribute(element, "type") !== "checkbox") return "";
  return attribute(element, "checked") === undefined ? "[ ]" : "[x]";
}

/** A formula that is MathML has its TeX in a note. */
function formulaOf(element: Element): string {
  const isTex = (note: Element): boolean => attribute(note, "encoding") === "application/x-tex";
  const tex = withTag(elementsIn(element), "annotation").filter(isTex).map((note) => textOf(note))[0];
  return tex === undefined ? plain(textOf(element)) : formula(tex, attribute(element, "display") === "block");
}

/** The whole number in an attribute, or 1. */
function numberIn(element: Element, name: string): number {
  const number = Number.parseInt(attribute(element, name) ?? "", 10);
  return Number.isNaN(number) ? 1 : number;
}

/** The elements directly in another one that have one of these tags. */
function childrenOf(parent: Element, ...tags: string[]): Element[] {
  return parent.childNodes.flatMap((node) => ("tagName" in node && tags.includes(node.tagName) ? node : []));
}
