// What a page of another site says about itself, and what a registry says about a paper.

import assert from "node:assert/strict";
import { test } from "node:test";
import { elementsIn } from "./lib/elements.ts";
import { loadParser } from "./lib/html.ts";
import { type Summary, nextAddress, summaryOfPage, summaryOfWork } from "./lib/page-summary.ts";

const parser = await loadParser();
const FRONT = "https://site.example/";
const PAGE = "https://site.example/ice";

const summaryOf = (html: string, address = PAGE): Summary | undefined =>
  summaryOfPage(elementsIn(parser.parse(html)), new URL(address));

/** The tags of a page with these properties. */
const tags = (properties: Record<string, string>): string =>
  Object.entries(properties).map(([name, content]) => `<meta property="${name}" content="${content}">`).join("");

test("the title is the one for link cards, or else that of the page or its first heading", () => {
  const titles: Record<string, string> = {
    '<title>A</title><meta name="twitter:title" content="B"><meta property="og:title" content="C">': "C",
    '<title>A</title><META NAME="Twitter:Title" CONTENT="B"><meta property="og:title" content=" ">': "B",
    "<title>\n  A &amp;\u200b\n B\n</title><h1>C</h1>": "A & B",
    "<svg><title>A drawing</title></svg><h1>\n<a>C</a> <sup>[1]</sup></h1><h1>D</h1>": "C",
    "<title>https://site.example/ice</title><h1>C</h1>": "C",
  };
  for (const [html, title] of Object.entries(titles)) assert.equal(summaryOf(html)?.title, title, html);
  const user = `<title>pauling (Linus Pauling)</title>${tags({ "og:title": "pauling - Overview" })}`;
  assert.equal(summaryOf(user, "https://github.com/pauling")?.title, "pauling (Linus Pauling)");
});

test("the title of a page does not repeat itself, its site or its description", () => {
  const titles: [title: string, description: string, expected: string][] = [
    ["Ice - Ice", "", "Ice"],
    ["Ice - The Site", "", "Ice"],
    ["Ice | the site", "", "Ice"],
    ["Ice -", "", "Ice"],
    ["The Site · Ice", "", "Ice"],
    ["The Site: Ice", "", "The Site: Ice"],
    ["Ice from The Site", "", "Ice from The Site"],
    ["a/ice: How it melts", "How it melts.", "a/ice"],
  ];
  for (const [title, description, expected] of titles) {
    const html = tags({ "og:title": title, "og:description": description, "og:site_name": "The Site" });
    assert.equal(summaryOf(html)?.title, expected, title);
  }
  const front = tags({ "og:title": "The Site - Ice for all", "og:site_name": "The Site" });
  assert.equal(summaryOf(front, FRONT)?.title, "The Site - Ice for all");
});

test("a page that names only its site has no summary, unless it has a text or is the front page", () => {
  const named = tags({ "og:title": "The Site", "og:site_name": "The Site" });
  assert.equal(summaryOf(named), undefined);
  assert.equal(summaryOf("<title>Site.example</title>"), undefined);
  assert.equal(summaryOf(named + tags({ description: "All about ice." }))?.title, "The Site");
  assert.equal(summaryOf(named, FRONT)?.title, "The Site");
  assert.equal(summaryOf("<title> </title><p>Text</p>", FRONT), undefined);
});

test("the text is the longest description that says more than the title", () => {
  const long = "Ice melts at 273 K.";
  const texts: [properties: Record<string, string>, expected: string | undefined][] = [
    [{ "og:description": "Ice…", "twitter:description": "Ice melts.", description: long }, long],
    [{ description: "How it melts - A/ice." }, "How it melts"],
    [{ description: "How it melts | The Site", "og:site_name": "The Site" }, "How it melts"],
    [{ description: "Salt &amp;amp; ice" }, "Salt & ice"],
    [{ description: "a / ice" }, undefined],
    [{ description: "Site Example" }, undefined],
    [{ description: "frozen-water" }, undefined],
  ];
  for (const [properties, text] of texts) {
    assert.equal(summaryOf(tags({ "og:title": "a/ice", ...properties }))?.text, text, JSON.stringify(properties));
  }
  const file = tags({ "og:title": "melt.py at main · a/ice", description: "How it melts - a/ice" });
  assert.equal(summaryOf(file)?.text, "How it melts");
});

test("the text has nothing that a service has put in place of a description", () => {
  const invitation = "Contribute to a/ice development by creating an account on GitHub.";
  const texts: [address: string, description: string, expected: string | undefined][] = [
    ["https://github.com/a/ice", `How it melts. ${invitation}`, "How it melts."],
    ["https://github.com/a/ice", invitation, undefined],
    [
      "https://github.com/a",
      "A physicist. a has 12 repositories available. Follow their code on GitHub.",
      "A physicist.",
    ],
    ["https://gist.github.com/a/1", "GitHub Gist: instantly share code, notes, and snippets.", undefined],
    ["https://youtube.example/", "Share your videos with friends, family, and the world", undefined],
    [
      "https://facebook.example/a",
      "Linus Pauling is on Facebook. Join Facebook to connect with Linus Pauling and others you may know.",
      undefined,
    ],
    ["https://instagram.example/a", "1,109 Followers, 38 Following, 30 Posts - Linus Pauling (@a)", undefined],
    [
      "https://patreon.example/a",
      "Join Linus Pauling on Patreon for exclusive content and member-only benefits.",
      undefined,
    ],
  ];
  for (const [address, description, text] of texts) {
    assert.equal(summaryOf(`<title>a/ice</title>${tags({ description })}`, address)?.text, text, description);
  }
});

const PARAGRAPH = "Ice is water that is frozen into a solid state, at or below 273 K.";
const other = (words: string): string => `<p>${words.repeat(12)}</p>`;

test("a page without a description has its first paragraph that says something", () => {
  const pages = [
    `<p>Short.</p><p>${PARAGRAPH}</p>`,
    `${other("Site. ")}<main><p>Short.</p><div><p>${PARAGRAPH}<sup>[1]</sup></p></div></main>`,
    `<div role="main"><nav>${other("Menu ")}</nav><div class="see hatnote">${other("See also. ")}</div>
      <div id="cookies">${other("Cookies. ")}</div><p role="note">${"Note. ".repeat(12)}</p><p>${PARAGRAPH}</div>`,
    `<article><blockquote>${other("Someone else. ")}</blockquote><p>Ice is<br>water that is frozen into a solid
      state,<style>p { color: red }</style> at or below 273 K.</p></article>`,
    `<p>Next: <a>Snow and hail</a>, Previous: <a>Water</a>, Up: <a>Solids</a> &nbsp; [<a>Contents</a>][<a>Index</a>]</p>
      <p>${PARAGRAPH}</p>`,
    `<p>© 1935 ${"Pauling ".repeat(12)}</p><p>{{ ${"page.text ".repeat(12)} }}</p><p>${PARAGRAPH}</p>`,
  ];
  for (const html of pages) assert.equal(summaryOf(`<title>Ice</title>${html}`)?.text, PARAGRAPH, html);
  const without = `<title>Ice</title><p>Short.</p><div class="comments">${other("I agree. ")}</div>`;
  assert.equal(summaryOf(without)?.text, undefined);
});

test("a paragraph further down has to be an introduction", () => {
  const textBelow = (heading: string, paragraph = PARAGRAPH): string | undefined =>
    summaryOf(`<title>Ice and snow</title><h1>Welcome</h1><h2>${heading}</h2><p>${paragraph}</p>`)?.text;
  for (const heading of ["Snow", "1. Introduction", "II Overview", "About this page"]) {
    assert.equal(textBelow(heading), PARAGRAPH, heading);
  }
  for (const heading of ["How to get it", "Names"]) assert.equal(textBelow(heading), undefined, heading);
  const short = "Snow is made of crystals of ice.";
  assert.equal(textBelow("Description", short), short);
  assert.equal(textBelow("Snow", short), undefined);
});

test("the details name who has written a page, its site and its day", () => {
  const detailsOf = (properties: Record<string, string>): string | undefined =>
    summaryOf(`<title>Snow</title>${tags(properties)}`, "https://www.ice-site.example/snow")?.details;
  const day = "article:published_time";
  const details: [properties: Record<string, string>, expected: string | undefined][] = [
    [{ author: "L. Pauling", "og:site_name": "A Blog" }, "L. Pauling · A Blog"],
    [{ author: "L. Pauling <l@ice.example>", [day]: "2021-02-25T23:30:00-05:00" }, "L. Pauling · 26 February 2021"],
    [{ author: "@pauling", "article:author": "L. Pauling" }, "L. Pauling"],
    [{ author: "map[name:Pauling]", "article:author": "https://social.example/pauling" }, undefined],
    [{ author: "1901" }, undefined],
    [{ author: "Pauling", "og:site_name": "Pauling's Blog" }, "Pauling's Blog"],
    [{ "og:site_name": "Ice Site", [day]: "0001-01-01T00:00:00Z" }, undefined],
  ];
  for (const [properties, expected] of details) {
    assert.equal(detailsOf(properties), expected, JSON.stringify(properties));
  }
});

test("texts of other people have a limited length, and no characters that nobody sees", () => {
  const long = { "og:title": "ice ".repeat(100), author: "me ".repeat(100), description: "cold ".repeat(100) };
  const { title, details, text } = summaryOf(tags(long)) ?? {};
  assert.deepEqual([title, details, text].map((part) => part?.length), [160, 159, 320]);
  assert.equal(summaryOf("<title>\u202eIce\u0007 \u00adcream</title>")?.title, "Ice cream");
});

test("the language is the one of the page, when it has one", () => {
  const none = { "": undefined, "x y": undefined, "&quot;>": undefined };
  const languages = { de: "de", en_US: "en-US", " pt-BR ": "pt-BR", ...none };
  for (const [language, expected] of Object.entries(languages)) {
    assert.equal(summaryOf(`<html lang="${language}"><title>Ice</title>`)?.lang, expected, language);
  }
});

test("a page can lead to another one, unless it shows itself for longer", () => {
  const targets: Record<string, string | undefined> = {
    "0; url=/new/": "https://site.example/new/",
    "5;URL='https://new.example/a?b=c'": "https://new.example/a?b=c",
    " 0.5 ; url = new ": "https://site.example/new",
    "0,https://new.example/": "https://new.example/",
    "300; url=/ice": undefined,
    "0; url=javascript:alert(1)": undefined,
    "30": undefined,
  };
  for (const [content, target] of Object.entries(targets)) {
    const page = parser.parse(`<meta name="a" content="b"><meta http-equiv="Refresh" content="${content}">`);
    assert.equal(nextAddress(elementsIn(page), new URL(PAGE))?.href, target, content);
  }
  assert.equal(nextAddress([], new URL(PAGE)), undefined);
});

const PAPER = {
  title: "The structure of <i>ice</i> <scp>I</scp> &amp; water",
  author: [{ given: "Linus", family: "Pauling" }],
  "container-title": "J. Am. Chem. Soc.",
  publisher: "ACS",
  issued: { "date-parts": [[1935, 12]] },
  abstract:
    "<jats:title>Abstract</jats:title><jats:p>It has <jats:italic>N</jats:italic> states" +
    "<jats:tex-math>\\begin{document}N\\end{document}</jats:tex-math>.</jats:p><jats:p>More.</jats:p>",
  language: "en",
};

test("a paper has its authors, its journal, its year and its abstract", () => {
  assert.deepEqual(summaryOfWork(PAPER, parser), {
    title: "The structure of ice I & water",
    details: "Linus Pauling · J. Am. Chem. Soc. · 1935",
    text: "It has N states. More.",
    lang: "en",
  });
  const bare = { title: ["Data"], publisher: "Zenodo", issued: { "date-parts": [["2024"]] }, "container-title": [] };
  const { title, details, text, lang } = summaryOfWork(bare, parser) ?? {};
  assert.deepEqual([title, details, text, lang], ["Data", "Zenodo · 2024", undefined, undefined]);
  for (const nothing of [null, "Ice", {}, { title: " " }, { title: null }]) {
    assert.equal(summaryOfWork(nothing, parser), undefined);
  }
});

test("the names of authors are written the same way, and more than three are cut short", () => {
  const people = {
    "L. Pauling": [{ given: "L.", family: "PAULING" }],
    "Jean-Paul Lefèvre, LK Wu": [{ given: "JEAN-PAUL", family: "LEFÈVRE" }, { given: "LK", family: "WU" }],
    "The Ice Group, A. van der Berg": [{ literal: "The Ice Group" }, { given: "A.", family: "van der Berg" }],
    "A. One, B. Two, C. Three": ["One", "Two", "Three"].map((family, at) => ({ given: `${"ABC"[at]}.`, family })),
    "A. One et al.": ["One", "Two", "Three", "Four"].map((family, at) => ({ given: `${"ABCD"[at]}.`, family })),
  };
  for (const [names, author] of Object.entries(people)) {
    assert.equal(summaryOfWork({ title: "Ice", author }, parser)?.details, names);
  }
});
