// The page for addresses that do not exist: suggests the pages that the reader may have meant.

import { append, byId } from "./lib/dom.ts";
import { tn } from "./lib/i18n.ts";
import { openSearchIndex } from "./lib/search-index.ts";
import type { SearchPage } from "./lib/search-page.ts";
import { sameOriginUrl } from "./lib/urls.ts";

/** How often each pair of neighbouring letters is in a text. */
type Pairs = Map<string, number>;

const MAX_ADDRESS = 512;
const MAX_WORDS = 16;
const MAX_SUGGESTIONS = 5;
const MIN_POINTS = 1.8;

/** Words that say little about a page, because so many addresses have them. */
const COMMON_WORDS = new Set([
  ..."posts post blog snippets snippet tags tag categories category series page pages".split(" "),
  ..."index html htm amp en fr the and for with".split(" "),
]);

const section = byId("not-found-suggestions");
const list = byId("not-found-suggestions-list");
if (section && list) {
  // Without suggestions the page still has its search field and its links.
  suggest(section, list).catch(() => {});
}

async function suggest(section: HTMLElement, list: HTMLElement): Promise<void> {
  const words = wordsOfAddress(section.dataset.index);
  if (!words.length) return;
  const field = byId<HTMLInputElement>("not-found-search-input");
  if (field && !field.value.trim()) field.value = words.join(" ");

  const pages = closestPages(await openSearchIndex(section.dataset).pages(), words);
  if (!pages.length) return;
  for (const page of pages) addPage(list, page);
  section.hidden = false;
  const status = byId("not-found-suggestions-status");
  if (status) {
    status.textContent = tn("suggestedPageCount", pages.length, {
      one: "Found 1 suggested page",
      other: "Found {count} suggested pages",
    });
  }
}

function addPage(list: HTMLElement, { title, link, date, section }: SearchPage): void {
  const item = append(list, "li", "not-found-suggestions__item");
  append(item, "a", "not-found-suggestions__link", title || link).href = sameOriginUrl(link);
  const details = [date, section].filter(Boolean).join(" · ");
  if (details) append(item, "span", "not-found-suggestions__meta", details);
}

/** The words of this page's address that can lead to another one. If it has only common ones, those have to do. */
function wordsOfAddress(index: unknown): string[] {
  // The index is in the folder of the site, which is in the address of every page.
  const folder = new URL(".", sameOriginUrl(index) || location.origin).pathname;
  const path = location.pathname.startsWith(folder) ? location.pathname.slice(folder.length) : location.pathname;
  const words = [...new Set(wordsIn(decoded(path).slice(0, MAX_ADDRESS)))].filter((word) => word.length > 1);
  const isDate = (word: string): boolean => /^(?:\d{1,2}|(?:19|20)\d\d)$/.test(word);
  const telling = words.filter((word) => !COMMON_WORDS.has(word) && !isDate(word));
  const chosen = telling.length ? telling : words.filter((word) => word !== "html" && word !== "index");
  return chosen.slice(0, MAX_WORDS);
}

/** The pages that fit the words, and the one that fits best comes first. */
function closestPages(pages: SearchPage[], words: string[]): SearchPage[] {
  const pairs = pairsIn(words.join(" "));
  return pages
    .filter(({ link }) => sameOriginUrl(link))
    .map((page) => ({ page, points: pointsOf(page, words, pairs) }))
    .filter(({ points }) => points >= MIN_POINTS)
    .sort((a, b) => b.points - a.points)
    .slice(0, MAX_SUGGESTIONS)
    .map(({ page }) => page);
}

function pointsOf({ title, link, tags, categories }: SearchPage, words: string[], pairs: Pairs): number {
  const address = decoded(link);
  const name = address.split("/").filter(Boolean).at(-1) ?? "";
  return (
    pointsFor(words, address, 6, 3.5) +
    pointsFor(words, title, 5, 2.5) +
    pointsFor(words, [...tags, ...categories].join(" "), 3, 0) +
    // A word with a mistake in it is not found, but most of its letters still are.
    Math.max(8 * likeness(pairs, pairsIn(name)), 6 * likeness(pairs, pairsIn(title)))
  );
}

/** Gives points for every word that is in a text, either as a word or as a part of one. */
function pointsFor(words: string[], text: string, asWord: number, asPart: number): number {
  const letters = plain(text);
  const found = new Set(wordsIn(text));
  let points = 0;
  for (const word of words) {
    if (found.has(word)) points += asWord;
    else if (letters.includes(word)) points += asPart;
  }
  return points;
}

/** How alike two texts are, from 0 to 1. */
function likeness(a: Pairs, b: Pairs): number {
  let common = 0;
  let all = 0;
  for (const [pair, count] of a) common += Math.min(count, b.get(pair) ?? 0);
  for (const count of [...a.values(), ...b.values()]) all += count;
  return all && (2 * common) / all;
}

function pairsIn(text: string): Pairs {
  const letters = [...wordsIn(text).join("")];
  const pairs: Pairs = new Map();
  for (const [at, letter] of letters.entries()) {
    const next = letters[at + 1];
    if (next) pairs.set(letter + next, (pairs.get(letter + next) ?? 0) + 1);
  }
  return pairs;
}

function wordsIn(text: string): string[] {
  return plain(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

/** In lower case and without accents, which people leave out of addresses. */
function plain(text: string): string {
  return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
}

/** An address with the letters that are written as codes in it. */
function decoded(address: string): string {
  try {
    return decodeURIComponent(address);
  } catch {
    return address; // A "%" that does not start a code.
  }
}
