// Looking up a single selected word in Wiktionary in the language of the book, with zero network calls before click.

import assert from "node:assert/strict";
import { test } from "node:test";
import { singleWord, wiktionaryLanguage, wiktionaryUrl } from "../assets/js/lib/reader/lookup.ts";
import { bookFiles, type TestChapter, zip } from "./test-support/epub.ts";
import { click, find, press, settle } from "./test-support/page.ts";
import { openReader, select } from "./test-support/reader.ts";

test("singleWord extracts one normalized word and rejects phrases, numbers, and symbols", () => {
  assert.equal(singleWord("entropy"), "entropy");
  assert.equal(singleWord("  Entropy  "), "Entropy");
  assert.equal(singleWord("“entropy”,"), "entropy");
  assert.equal(singleWord("(fermion)."), "fermion");
  assert.equal(singleWord("don\u2019t"), "don't");
  assert.equal(singleWord("l'homme"), "l'homme");
  assert.equal(singleWord("self\u2010consistent"), "self-consistent");
  assert.equal(singleWord("co-op"), "co-op");
  assert.equal(singleWord("caf\u00e9"), "caf\u00e9");
  assert.equal(singleWord("Wissenschaft"), "Wissenschaft");
  assert.equal(singleWord("\u0928\u092e\u0938\u094d\u0924\u0947"), "\u0928\u092e\u0938\u094d\u0924\u0947");
  assert.equal(singleWord("\u65e5\u672c\u8a9e"), "\u65e5\u672c\u8a9e");
  assert.equal(singleWord("\u0395\u03bb\u03bb\u03ac\u03b4\u03b1"), "\u0395\u03bb\u03bb\u03ac\u03b4\u03b1");
  assert.equal(singleWord("a"), "a");

  assert.equal(singleWord(""), undefined);
  assert.equal(singleWord("   "), undefined);
  assert.equal(singleWord("..."), undefined);
  assert.equal(singleWord("2026"), undefined);
  assert.equal(singleWord("$100"), undefined);
  assert.equal(singleWord("heat of the sun"), undefined);
  assert.equal(singleWord("heat\nsun"), undefined);
  assert.equal(singleWord("heat\u2014light"), undefined);
  assert.equal(singleWord("foo--bar"), undefined);
  assert.equal(singleWord("foo_bar"), undefined);
  assert.equal(singleWord("a.b"), undefined);
  assert.equal(singleWord("https://example.com"), undefined);
  assert.equal(singleWord("a".repeat(65)), undefined);
  assert.equal(singleWord("\u6f22".repeat(13)), undefined);
});

test("wiktionaryLanguage maps BCP-47 tags to Wiktionary language subdomains", () => {
  assert.equal(wiktionaryLanguage("en-us"), "en");
  assert.equal(wiktionaryLanguage("en_GB"), "en");
  assert.equal(wiktionaryLanguage("fr-CA"), "fr");
  assert.equal(wiktionaryLanguage("de-AT"), "de");
  assert.equal(wiktionaryLanguage("pt-BR"), "pt");
  assert.equal(wiktionaryLanguage("hi-IN"), "hi");
  assert.equal(wiktionaryLanguage("zh-Hans"), "zh");
  assert.equal(wiktionaryLanguage("nb-NO"), "no");
  assert.equal(wiktionaryLanguage("nn-NO"), "nn");
  assert.equal(wiktionaryLanguage("zh-min-nan"), "zh-min-nan");
  assert.equal(wiktionaryLanguage("en-simple"), "simple");
  assert.equal(wiktionaryLanguage(""), "en");
  assert.equal(wiktionaryLanguage("und"), "en");
  assert.equal(wiktionaryLanguage("123"), "en");
});

test("wiktionaryUrl encodes the word and language without network requests", () => {
  assert.deepEqual(wiktionaryUrl("“Entropy”,", "en-us"), {
    word: "Entropy",
    language: "en",
    href: "https://en.wiktionary.org/w/index.php?search=Entropy&go=Go",
  });
  assert.deepEqual(wiktionaryUrl("l\u2019homme", "fr-FR"), {
    word: "l'homme",
    language: "fr",
    href: "https://fr.wiktionary.org/w/index.php?search=l%27homme&go=Go",
  });
  assert.deepEqual(wiktionaryUrl("Wissenschaft", "de"), {
    word: "Wissenschaft",
    language: "de",
    href: "https://de.wiktionary.org/w/index.php?search=Wissenschaft&go=Go",
  });
  assert.equal(wiktionaryUrl("two words", "en"), undefined);
});

test("selecting one word shows a Wiktionary link in the book language and makes zero network calls", async (t) => {
  const chapters: TestChapter[] = [
    {
      post: "https://example.com/posts/chaleur/",
      title: "Chaleur",
      body: "<p>0000 text L\u2019entropie, loi 2026.</p>",
    },
  ];
  const { requests, inView } = await openReader(t, chapters, {
    answer: () => new Response(zip(bookFiles("Physique", chapters, [], "fr-FR"))),
  });
  press(document.body, "ArrowRight");
  await settle();
  assert.ok(inView().includes("L\u2019entropie, loi 2026."));

  const requestsAfterLoad = requests.length;
  const marker = find("[data-reader-marker]");
  const lookup = find<HTMLAnchorElement>("[data-reader-lookup]");
  assert.equal(lookup.hidden, true);
  assert.equal(lookup.getAttribute("href"), null);

  // One word with curly apostrophe and trailing comma opens the French Wiktionary link.
  select(t, "L\u2019entropie,");
  await settle();
  assert.equal(marker.hidden, false);
  assert.equal(lookup.hidden, false);
  assert.equal(lookup.href, "https://fr.wiktionary.org/w/index.php?search=L%27entropie&go=Go");
  assert.equal(lookup.hreflang, "fr");
  assert.equal(lookup.target, "_blank");
  assert.equal(lookup.rel, "noopener noreferrer");
  assert.equal(lookup.getAttribute("aria-label"), 'Look up "L\'entropie" in Wiktionary');

  // Another single word on the same page updates the link.
  select(t, "loi");
  await settle();
  assert.equal(marker.hidden, false);
  assert.equal(lookup.hidden, false);
  assert.equal(lookup.href, "https://fr.wiktionary.org/w/index.php?search=loi&go=Go");

  // Multiple words hide the lookup link and clear href while keeping the marker open.
  select(t, "L\u2019entropie, loi");
  await settle();
  assert.equal(marker.hidden, false);
  assert.equal(lookup.hidden, true);
  assert.equal(lookup.getAttribute("href"), null);

  // Pure numbers hide the lookup link too while keeping the marker open.
  select(t, "2026");
  await settle();
  assert.equal(marker.hidden, false);
  assert.equal(lookup.hidden, true);
  assert.equal(lookup.getAttribute("href"), null);

  // Dismissing the marker hides it and clears the link attributes.
  select(t, "loi");
  await settle();
  assert.equal(lookup.hidden, false);
  press(document.body, "Escape");
  await settle();
  assert.equal(marker.hidden, true);
  assert.equal(lookup.hidden, true);
  assert.equal(lookup.getAttribute("href"), null);

  // No requests were sent while selecting or updating the lookup link.
  assert.equal(requests.length, requestsAfterLoad);
});

test("clicking a single-word highlight keeps the lookup link in the book language", async (t) => {
  const chapters: TestChapter[] = [
    {
      post: "https://example.com/posts/waerme/",
      title: "Waerme",
      body: "<p>0000 text Wissenschaft und Kunst.</p>",
    },
  ];
  const { requests, colored } = await openReader(t, chapters, {
    answer: () => new Response(zip(bookFiles("Physik", chapters, [], "de-AT"))),
  });
  press(document.body, "ArrowRight");
  await settle();
  const requestsAfterLoad = requests.length;

  select(t, "Wissenschaft");
  await settle();
  click(find("[data-reader-highlight]"));
  await settle();
  assert.deepEqual(colored("reader-mark"), ["Wissenschaft"]);

  const marker = find("[data-reader-marker]");
  const lookup = find<HTMLAnchorElement>("[data-reader-lookup]");
  assert.equal(marker.hidden, true);

  // Clicking the saved single-word highlight reopens the marker with its Wiktionary link.
  const article = find("[data-reader-text] > article");
  click(article, { clientX: 10, clientY: 60 });
  await settle();
  assert.equal(marker.hidden, false);
  assert.equal(lookup.hidden, false);
  assert.equal(lookup.href, "https://de.wiktionary.org/w/index.php?search=Wissenschaft&go=Go");
  assert.equal(lookup.hreflang, "de");
  assert.equal(lookup.target, "_blank");
  assert.equal(lookup.rel, "noopener noreferrer");

  assert.equal(requests.length, requestsAfterLoad);
});
