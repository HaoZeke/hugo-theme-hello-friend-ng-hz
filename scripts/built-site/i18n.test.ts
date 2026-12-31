// Verifies that a build of the example site in another language (German by default) delivers
// all script-written texts from <script type="application/json" id="site-i18n"> with zero
// inline executable scripts and counts zero English texts produced by scripts in Chrome.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, after, test } from "node:test";
import { type Tab, startChrome } from "../browser/chrome.ts";
import { openSite } from "../browser/site.ts";

interface TomlEntry {
  one?: string;
  other?: string;
}

interface EnglishPattern {
  key: string;
  template: string;
  regex: RegExp;
}

interface RecordedText {
  surface: string;
  text: string;
}

interface EnglishHit extends RecordedText {
  matchedKey: string;
  matchedTemplate: string;
}

const SITE_DIR = process.env.SITE ?? "exampleSite/public-de";
const FR_SITE_DIR = process.env.FR_SITE ?? "exampleSite/public";
const EMPTY_FRAME = /^Failed to execute 'postMessage' on 'DOMWindow': .* recipient window's origin \('null'\)/;

function parseI18nToml(path: string): Record<string, TomlEntry> {
  const entries: Record<string, TomlEntry> = {};
  let section = "";
  for (const rawLine of readFileSync(path, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const header = /^\[([A-Za-z0-9_.-]+)\]$/.exec(line);
    if (header?.[1]) {
      section = header[1];
      entries[section] = {};
      continue;
    }
    const pair = /^(one|other)\s*=\s*("(?:[^"\\]|\\.)*")$/.exec(line);
    if (pair?.[1] && pair[2] && section) {
      const form = pair[1] as "one" | "other";
      const target = entries[section];
      if (target) target[form] = JSON.parse(pair[2]) as string;
    }
  }
  return entries;
}

function sliceInPartial(source: string, name: string): string[] {
  const match = new RegExp(`\\$${name}\\s*:=\\s*slice([\\s\\S]*?)-\\}\\}`).exec(source);
  assert.ok(match?.[1], `script-i18n.html has no $${name} slice`);
  return [...match[1].matchAll(/"([A-Za-z0-9_]+)"/g)].map(([, key = ""]) => key);
}

const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function templateToRegex(template: string): RegExp {
  const body = template
    .split(/\{[A-Za-z0-9_]+\}/g)
    .map(escapeRegex)
    .join(".+?");
  return new RegExp(`^${body}$`);
}

const enCatalog = parseI18nToml(join(process.cwd(), "i18n/en.toml"));
const deCatalog = parseI18nToml(join(process.cwd(), "i18n/de.toml"));
const frCatalog = parseI18nToml(join(process.cwd(), "i18n/fr.toml"));
const partialSource = readFileSync(join(process.cwd(), "layouts/partials/script-i18n.html"), "utf8");

const SITE_STRINGS = sliceInPartial(partialSource, "siteStrings");
const SITE_PLURALS = sliceInPartial(partialSource, "sitePlurals");
const READER_STRINGS = sliceInPartial(partialSource, "readerStrings");
const READER_PLURALS = sliceInPartial(partialSource, "readerPlurals");
const ALL_SCRIPT_KEYS = [...SITE_STRINGS, ...SITE_PLURALS, ...READER_STRINGS, ...READER_PLURALS];

/** Every English script pattern whose German translation differs from English. */
const ENGLISH_PATTERNS: EnglishPattern[] = [];
for (const key of ALL_SCRIPT_KEYS) {
  for (const form of ["one", "other"] as const) {
    const enValue: string | undefined = enCatalog[key]?.[form];
    const deValue: string | undefined = deCatalog[key]?.[form];
    if (!enValue || !deValue || enValue === deValue) continue;
    ENGLISH_PATTERNS.push({
      key: `${key}.${form}`,
      template: enValue,
      regex: templateToRegex(enValue),
    });
  }
}
// Footnote labels append a number when a template omits `{label}` (e.g. "Footnote 1").
ENGLISH_PATTERNS.push({
  key: "footnote.numbered",
  template: "Footnote {label}",
  regex: /^Footnote \S+$/,
});

const checkedTexts: RecordedText[] = [];
const englishHits: EnglishHit[] = [];
const problems: string[] = [];

/** Splits a composite script output into the whole text plus sentence and middot segments. */
function segmentsOf(text: string): string[] {
  const trimmed = text.replace(/\s+/g, " ").trim();
  if (!trimmed) return [];
  const parts = new Set<string>([trimmed]);
  for (const segment of trimmed.split(/\s*·\s*/)) {
    if (segment) parts.add(segment);
  }
  for (const sentence of trimmed.split(/(?<=[.!?])\s+/)) {
    if (sentence) parts.add(sentence);
  }
  return [...parts];
}

/** Records a script-written text and counts any English match against i18n/en.toml. */
function recordScriptText(surface: string, raw: string | null | undefined): void {
  const text = (raw ?? "").replace(/\s+/g, " ").trim();
  assert.notEqual(text, "", `${surface}: expected non-empty script-written text`);
  checkedTexts.push({ surface, text });
  for (const segment of segmentsOf(text)) {
    const match = ENGLISH_PATTERNS.find(({ regex }) => regex.test(segment));
    if (match) {
      englishHits.push({
        surface,
        text,
        matchedKey: match.key,
        matchedTemplate: match.template,
      });
      return;
    }
  }
}

function recordAll(surface: string, values: readonly (string | null | undefined)[]): void {
  assert.ok(values.length > 0, `${surface}: expected at least one script-written text`);
  for (const value of values) recordScriptText(surface, value);
}

/** Parses `#site-i18n` from a built HTML file and checks that no inline executable script exists. */
function readBuiltCatalog(htmlPath: string): { lang: string; catalog: Record<string, unknown> } {
  const html = readFileSync(htmlPath, "utf8");
  const langMatch = /<html\b[^>]*\blang="?([A-Za-z0-9-]+)"?/i.exec(html);
  assert.ok(langMatch?.[1], `${htmlPath}: missing <html lang>`);

  for (const match of html.matchAll(/<script\b([^>]*)>/gi)) {
    const attrs = match[1] ?? "";
    if (/\bsrc=/.test(attrs)) continue;
    const typeMatch = /\btype="?([^"\s>]+)"?/i.exec(attrs);
    const mediaType = typeMatch?.[1]?.toLowerCase() ?? "";
    assert.ok(
      ["application/json", "application/ld+json", "text/plain", "math/tex", "importmap", "speculationrules"].includes(
        mediaType,
      ),
      `${htmlPath}: found inline executable <script${attrs}>`,
    );
  }

  const block = /<script\b[^>]*\bid="?site-i18n"?[^>]*>([\s\S]*?)<\/script>/i.exec(html);
  assert.ok(block?.[1], `${htmlPath}: missing <script type="application/json" id="site-i18n">`);
  return { lang: langMatch[1], catalog: JSON.parse(block[1]) as Record<string, unknown> };
}

function verifyCatalogLanguage(
  htmlPath: string,
  expectedPrefix: string,
  expectedCatalog: Record<string, TomlEntry>,
  isReader: boolean,
): void {
  const { lang, catalog } = readBuiltCatalog(htmlPath);
  assert.ok(lang.toLowerCase().startsWith(expectedPrefix), `${htmlPath}: expected lang ${expectedPrefix}*, got ${lang}`);

  const strings = isReader ? [...SITE_STRINGS, ...READER_STRINGS] : SITE_STRINGS;
  const plurals = isReader ? [...SITE_PLURALS, ...READER_PLURALS] : SITE_PLURALS;
  assert.deepEqual(Object.keys(catalog).sort(), [...strings, ...plurals].sort(), `${htmlPath}: #site-i18n key set`);

  for (const key of strings) {
    assert.equal(catalog[key], expectedCatalog[key]?.other, `${htmlPath}: #site-i18n[${key}] mismatch`);
  }
  for (const key of plurals) {
    assert.deepEqual(
      catalog[key],
      { one: expectedCatalog[key]?.one, other: expectedCatalog[key]?.other },
      `${htmlPath}: #site-i18n[${key}] plural mismatch`,
    );
  }
}

process.env.SITE = SITE_DIR;
const site = await openSite();
const chrome = await startChrome(site.origin);
after(async () => {
  await chrome.close();
  site.close();
});

async function openTab(ctx: TestContext): Promise<Tab> {
  const tab = await chrome.openTab();
  ctx.after(async () => {
    await tab.close();
    for (const problem of tab.problems) {
      if (!EMPTY_FRAME.test(problem)) problems.push(`${ctx.name}: ${problem}`);
    }
  });
  await tab.reduceMotion();
  await tab.resize(1280, 900);
  return tab;
}

test("built German HTML pages embed a complete German #site-i18n JSON block without inline scripts", () => {
  const sitePages = [
    "index.html",
    "posts/index.html",
    "search/index.html",
    "series/index.html",
    "tags/index.html",
    "stats/index.html",
    "packages/index.html",
    "404.html",
  ];
  for (const page of sitePages) {
    verifyCatalogLanguage(join(SITE_DIR, page), "de", deCatalog, false);
  }
  verifyCatalogLanguage(join(SITE_DIR, "read/index.html"), "de", deCatalog, true);

  const frHome = join(FR_SITE_DIR, "fr/index.html");
  if (existsSync(frHome)) {
    verifyCatalogLanguage(frHome, "fr", frCatalog, false);
    const frSearch = join(FR_SITE_DIR, "fr/search/index.html");
    if (existsSync(frSearch)) verifyCatalogLanguage(frSearch, "fr", frCatalog, false);
  }
});

test("a tag preview uses the index heading and the titles listed under the tag", async (ctx) => {
  const tab = await openTab(ctx);
  await tab.go("/tags/");
  const index = await tab.run(() => document.querySelector("main h1")?.textContent?.trim());
  assert.ok(index);
  await tab.go("/tags/golang/");
  const tag = await tab.run(() => {
    const meta = (key: string) =>
      document.querySelector(`meta[property="${key}"],meta[name="${key}"]`)?.getAttribute("content");
    return {
      heading: document.querySelector("main h1")?.textContent?.trim(),
      first: document.querySelector(".archive-title")?.textContent?.trim(),
      title: document.title,
      titles: [meta("og:title"), meta("twitter:title")],
      descriptions: [meta("description"), meta("og:description"), meta("twitter:description")],
    };
  });
  assert.equal(tag.heading, "Golang");
  const title = `${index} / ${tag.heading}`;
  assert.ok(tag.title.startsWith(title));
  assert.deepEqual(tag.titles, [title, title]);
  assert.ok(tag.first);
  for (const description of tag.descriptions) assert.ok(description?.includes(tag.first));
});

test("article scripts (footnotes, copy, code fold, sembr, link previews, command palette) produce zero English text", async (ctx) => {
  const showcase = await site.postWith(/\sclass="?footnote-ref\b/);
  assert.ok(showcase, "German exampleSite needs a post with footnotes");
  const tab = await openTab(ctx);
  await tab.go(showcase);

  // Footnotes
  await tab.until(() => document.querySelector(".footnote-popover__btn") !== null);
  await tab.click(".footnote-popover__btn");
  await tab.until(() => document.querySelector(".footnote-popover:popover-open") !== null);
  const footnoteTexts = await tab.run(() => {
    const btn = document.querySelector(".footnote-popover__btn");
    const popover = document.querySelector(".footnote-popover:popover-open");
    return [
      btn?.getAttribute("aria-label"),
      popover?.getAttribute("aria-label"),
      popover?.querySelector(".footnote-popover__title")?.textContent,
      popover?.querySelector(".footnote-popover__close")?.getAttribute("aria-label"),
    ];
  });
  recordAll("footnotes", footnoteTexts);
  await tab.press("Escape");

  // Bibliography drawer
  if (await tab.run(() => document.querySelector("[data-bib-drawer]") !== null)) {
    await tab.until(() => document.querySelector("[data-bib-controls]:not([hidden])") !== null);
    await tab.click("[data-bib-drawer] > summary");
    await tab.click('[data-bib-format="biblatex"]');
    await tab.until(() => (document.querySelector("[data-bib-status]")?.textContent?.trim() ?? "") !== "");
    const bibTexts = await tab.run(() => [
      document.querySelector("[data-bib-status]")?.textContent,
      document.querySelector("[data-bib-entry-copy]")?.getAttribute("aria-label"),
    ]);
    recordAll("bibliography-drawer", bibTexts);
    await tab.click("[data-bib-drawer] > summary");
  }

  // Copy buttons
  const copyBefore = await tab.run(() => {
    const btn = document.querySelector(".copy-code-button");
    return [btn?.textContent, btn?.getAttribute("aria-label")];
  });
  recordAll("copy-button", copyBefore);

  // Code fold
  const hasFold = await tab.run(() => document.querySelector(".fold") !== null);
  if (hasFold) {
    const foldClosed = await tab.run(() => {
      const btn = document.querySelector(".fold");
      return [btn?.textContent, btn?.getAttribute("aria-label")];
    });
    recordAll("codefold-closed", foldClosed);
    await tab.click(".fold");
    const foldOpen = await tab.run(() => {
      const btn = document.querySelector(".fold");
      return [btn?.textContent, btn?.getAttribute("aria-label")];
    });
    recordAll("codefold-open", foldOpen);
  }

  // Semantic line breaks toggle
  const sembrBefore = await tab.run(() => {
    const btn = document.querySelector(".sembr-toggle");
    return [btn?.getAttribute("title"), btn?.querySelector(".sembr-state")?.textContent];
  });
  recordAll("sembr-before", sembrBefore);
  await tab.click(".sembr-toggle");
  const sembrAfter = await tab.run(() => document.querySelector(".sembr-toggle .sembr-state")?.textContent);
  recordScriptText("sembr-after", sembrAfter);

  // Link previews
  const hasPreviewLink = await tab.run(() => {
    const link = [...document.querySelectorAll<HTMLAnchorElement>(".post-content p > a[href]")].find(
      (candidate) => candidate.origin === location.origin && candidate.pathname !== location.pathname && candidate.checkVisibility(),
    );
    if (link) link.id = "i18n-preview-link";
    return link !== undefined;
  });
  assert.ok(hasPreviewLink, "Showcase post needs an internal link for link previews");
  await tab.hover("#i18n-preview-link");
  await tab.until(() => document.querySelector(".link-preview:popover-open") !== null);
  const previewTexts = await tab.run(() => {
    const preview = document.querySelector(".link-preview:popover-open");
    return [
      preview?.getAttribute("aria-label"),
      preview?.querySelector(".link-preview__place")?.textContent,
      preview?.querySelector(".link-preview__off")?.textContent,
      preview?.querySelector(".link-preview__off")?.getAttribute("aria-label"),
    ];
  });
  recordAll("link-preview", previewTexts);
  await tab.press("Escape");
  await tab.press("l");
  await tab.until(() => (document.querySelector(".link-previews-status")?.textContent?.trim() ?? "") !== "");
  const previewOff = await tab.run(() => document.querySelector(".link-previews-status")?.textContent?.trim() ?? "");
  recordScriptText("link-previews-off", previewOff);
  await tab.press("l");
  await tab.until((previous) => {
    const current = document.querySelector(".link-previews-status")?.textContent?.trim() ?? "";
    return current !== "" && current !== previous;
  }, previewOff);
  recordScriptText("link-previews-on", await tab.run(() => document.querySelector(".link-previews-status")?.textContent));

  // Command palette
  await tab.press("k", { ctrlKey: true });
  await tab.until(() => (document.querySelector("#command-palette-status")?.textContent?.trim() ?? "") !== "");
  const paletteInitial = await tab.run(() => [
    document.querySelector("#command-palette-status")?.textContent,
    ...[...document.querySelectorAll("#command-palette-results .command-palette__title")].slice(0, 6).map((el) => el.textContent),
    ...[...document.querySelectorAll("#command-palette-results .command-palette__meta")].slice(0, 6).map((el) => el.textContent),
  ]);
  recordAll("command-palette-initial", paletteInitial);

  await tab.type("#");
  await tab.until(() => {
    const text = document.querySelector("#command-palette-status")?.textContent ?? "";
    return text.includes("Abschnitt");
  });
  recordScriptText("command-palette-headings", await tab.run(() => document.querySelector("#command-palette-status")?.textContent));

  await tab.type("zzzzzz");
  await tab.until(() => (document.querySelector("#command-palette-status")?.textContent ?? "").includes("zzzzzz"));
  recordScriptText("command-palette-no-heading", await tab.run(() => document.querySelector("#command-palette-status")?.textContent));

  await tab.press("Escape");
  await tab.press("/");
  await tab.until(() => document.querySelector("dialog#command-palette[open]") !== null);
  await tab.run(() => {
    const input = document.querySelector<HTMLInputElement>("#command-palette-input");
    if (input) {
      input.value = "";
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
  await tab.type("zzzzzz");
  await tab.until(() => {
    const status = document.querySelector("#command-palette-status")?.textContent ?? "";
    const fallback = document.querySelector("#command-palette-results .command-palette__item--search");
    return status.includes("zzzzzz") && fallback !== null;
  });
  recordAll(
    "command-palette-no-match",
    await tab.run(() => [
      document.querySelector("#command-palette-status")?.textContent,
      document.querySelector("#command-palette-results .command-palette__item--search .command-palette__title")
        ?.textContent,
      document.querySelector("#command-palette-results .command-palette__item--search .command-palette__meta")
        ?.textContent,
    ]),
  );
  await tab.press("Escape");
});

test("ecosystem demo (lightbox, reading shelf, meerkat contributions) and runnable R blocks produce zero English text", async (ctx) => {
  const tab = await openTab(ctx);

  const demo = await site.postWith(/data-ook-shelf/);
  assert.ok(demo, "German exampleSite needs ecosystem-integrations-demo post");
  await tab.go(demo);

  // Lightbox / image viewer
  const enlargeLabel = await tab.run(() => {
    const target = document.querySelector<HTMLElement>(".post-content figure img[aria-label], .post-content img[role='button']");
    return target?.getAttribute("aria-label") ?? "";
  });
  if (enlargeLabel) {
    recordScriptText("article-image-enlarge", enlargeLabel);
    await tab.click(".post-content figure img");
    await tab.until(() => document.querySelector("dialog#article-lightbox[open]") !== null);
    recordAll(
      "image-viewer",
      await tab.run(() => {
        const dialog = document.querySelector("#article-lightbox");
        return [
          dialog?.getAttribute("aria-label"),
          dialog?.querySelector(".lightbox__toggle")?.textContent,
          dialog?.querySelector(".lightbox__open")?.textContent,
          dialog?.querySelector(".lightbox__close")?.getAttribute("aria-label"),
          dialog?.querySelector(".lightbox__nav--prev")?.getAttribute("aria-label"),
          dialog?.querySelector(".lightbox__nav--next")?.getAttribute("aria-label"),
        ];
      }),
    );
    await tab.press("Escape");
  }

  // OokCite reading shelf filter
  const shelfCountBefore = await tab.run(
    () => document.querySelector("[data-ook-shelf] [data-ook-shelf-count]")?.textContent?.trim() ?? "",
  );
  await tab.click("[data-ook-shelf] [data-ook-shelf-filter]");
  await tab.type("zzzzzz");
  await tab.until((previous) => {
    const empty = document.querySelector("[data-ook-shelf] [data-ook-shelf-empty-msg]")?.textContent?.trim() ?? "";
    const count = document.querySelector("[data-ook-shelf] [data-ook-shelf-count]")?.textContent?.trim() ?? "";
    return empty !== "" && count !== "" && count !== previous;
  }, shelfCountBefore);
  recordAll(
    "ookcite-shelf",
    await tab.run(() => [
      document.querySelector("[data-ook-shelf] [data-ook-shelf-count]")?.textContent,
      document.querySelector("[data-ook-shelf] [data-ook-shelf-empty-msg]")?.textContent,
    ]),
  );

  // Embedded Meerkat contributions filter
  await tab.click('[data-meerkat-rollup="contributions"] [data-meerkat-filter]');
  await tab.type("zzzzzz");
  await tab.until(() => {
    const empty =
      document.querySelector('[data-meerkat-rollup="contributions"] [data-meerkat-empty-msg]')?.textContent?.trim() ?? "";
    const count =
      document.querySelector('[data-meerkat-rollup="contributions"] [data-meerkat-count]')?.textContent?.trim() ?? "";
    return empty !== "" && count !== "";
  });
  recordAll(
    "meerkat-contributions",
    await tab.run(() => [
      document.querySelector('[data-meerkat-rollup="contributions"] [data-meerkat-count]')?.textContent,
      document.querySelector('[data-meerkat-rollup="contributions"] [data-meerkat-empty-msg]')?.textContent,
    ]),
  );

  // Runnable R code block buttons and reproducible export controls
  const rPost = await site.postWith(/data-run="?r\b/);
  assert.ok(rPost, "German exampleSite needs the runnable R post");
  await tab.go(rPost);
  await tab.until(() => document.querySelector(".code-block__button") !== null);
  const rButtons = await tab.run(() =>
    [...document.querySelectorAll(".code-block__button")].slice(0, 6).flatMap((btn) => [
      btn.textContent,
      btn.getAttribute("aria-label"),
    ]),
  );
  recordAll("run-code-buttons", rButtons);

  const exportTexts = await tab.run(() => {
    const bar = document.querySelector<HTMLElement>("[data-run-export-bar]");
    return [
      bar?.getAttribute("aria-label"),
      bar?.querySelector(".run-code-exports__label")?.textContent,
      ...[...document.querySelectorAll("[data-run-export]")].map((btn) => btn.textContent),
    ];
  });
  recordAll("run-code-exports", exportTexts);
  await tab.run(() => {
    HTMLAnchorElement.prototype.click = () => {};
  });
  await tab.click('[data-run-export="r"]');
  await tab.until(() => (document.querySelector("[data-run-code-status]")?.textContent?.trim() ?? "") !== "");
  recordScriptText(
    "run-code-export-status",
    await tab.run(() => document.querySelector("[data-run-code-status]")?.textContent),
  );
});

test("search, filters (series, tags, stats, packages, write-access), and smart 404 produce zero English text", async (ctx) => {
  const tab = await openTab(ctx);

  // /search/
  await tab.go("/search/");
  await tab.click("#search-query");
  await tab.type("a");
  await tab.until(() => (document.querySelector("#search-status")?.textContent?.trim() ?? "") !== "");
  recordScriptText("search-min-chars", await tab.run(() => document.querySelector("#search-status")?.textContent));

  await tab.type("zzzzzz");
  await tab.until(() => {
    const status = document.querySelector("#search-status")?.textContent ?? "";
    return status !== "" && !status.includes("2");
  });
  recordScriptText("search-no-matches", await tab.run(() => document.querySelector("#search-status")?.textContent));

  await tab.go("/search/?q=Hugo");
  await tab.until(() => document.querySelector("#search-results a.search-link") !== null);
  recordAll(
    "search-results",
    await tab.run(() => [
      document.querySelector("#search-status")?.textContent,
      ...[...document.querySelectorAll("#search-results .search-meta")].slice(0, 2).map((el) => el.textContent),
    ]),
  );

  // /series/
  await tab.go("/series/");
  const seriesCountBefore = await tab.run(() => document.querySelector("[data-collections-count]")?.textContent?.trim() ?? "");
  await tab.click("[data-collections-filter]");
  await tab.type("zzzzzz");
  await tab.until((previous) => {
    const empty = document.querySelector("[data-collections-empty-msg]")?.textContent?.trim() ?? "";
    const count = document.querySelector("[data-collections-count]")?.textContent?.trim() ?? "";
    return empty !== "" && count !== "" && count !== previous;
  }, seriesCountBefore);
  recordAll(
    "collections-filter",
    await tab.run(() => [
      document.querySelector("[data-collections-count]")?.textContent,
      document.querySelector("[data-collections-empty-msg]")?.textContent,
    ]),
  );

  // /tags/
  await tab.go("/tags/");
  await tab.click("#tag-query");
  await tab.type("zzzzzz");
  await tab.until(() => {
    const empty = document.querySelector("#tag-empty-msg")?.textContent?.trim() ?? "";
    const count = document.querySelector("#tag-count")?.textContent?.trim() ?? "";
    return empty !== "" && count !== "";
  });
  const tagsEmptyCount = await tab.run(() => document.querySelector("#tag-count")?.textContent?.trim() ?? "");
  recordAll(
    "tags-filter-empty",
    await tab.run(() => [
      document.querySelector("#tag-count")?.textContent,
      document.querySelector("#tag-empty-msg")?.textContent,
    ]),
  );
  await tab.press("Escape");
  await tab.until((previous) => {
    const count = document.querySelector("#tag-count")?.textContent?.trim() ?? "";
    return count !== "" && count !== previous;
  }, tagsEmptyCount);
  recordScriptText("tags-filter-all", await tab.run(() => document.querySelector("#tag-count")?.textContent));

  // /stats/
  await tab.go("/stats/");
  await tab.click("[data-meerkat-rollup]:not([data-meerkat-embedded]) [data-meerkat-filter]");
  await tab.type("zzzzzz");
  await tab.until(() => {
    const empty =
      document.querySelector("[data-meerkat-rollup]:not([data-meerkat-embedded]) [data-meerkat-empty-msg]")?.textContent?.trim() ??
      "";
    const count =
      document.querySelector("[data-meerkat-rollup]:not([data-meerkat-embedded]) [data-meerkat-count]")?.textContent?.trim() ?? "";
    return empty !== "" && count !== "";
  });
  recordAll(
    "meerkat-stats",
    await tab.run(() => [
      document.querySelector("[data-meerkat-rollup]:not([data-meerkat-embedded]) [data-meerkat-count]")?.textContent,
      document.querySelector("[data-meerkat-rollup]:not([data-meerkat-embedded]) [data-meerkat-empty-msg]")?.textContent,
    ]),
  );

  // /packages/ + write-access panel
  await tab.go("/packages/");
  await tab.click("[data-pkg-filter]");
  await tab.type("zzzzzz");
  await tab.until(() => {
    const empty = document.querySelector("[data-pkg-filter-empty-msg]")?.textContent?.trim() ?? "";
    const status = document.querySelector("[data-pkg-filter-status]")?.textContent?.trim() ?? "";
    return empty !== "" && status !== "";
  });
  recordAll(
    "packages-filter",
    await tab.run(() => [
      document.querySelector("[data-pkg-filter-status]")?.textContent,
      document.querySelector("[data-pkg-filter-empty-msg]")?.textContent,
    ]),
  );

  await tab.click("[data-write-access] > summary");
  await tab.until(() => document.querySelector("[data-wa-orgs] button") !== null);
  recordScriptText("write-access-status", await tab.run(() => document.querySelector("[data-wa-status]")?.textContent));
  await tab.click("[data-wa-orgs] button:not([hidden])");
  await tab.until(() => (document.querySelector("[data-wa-repos-meta]")?.textContent?.trim() ?? "") !== "");
  recordScriptText("write-access-repos-meta", await tab.run(() => document.querySelector("[data-wa-repos-meta]")?.textContent));
  await tab.click("[data-wa-org-filter]");
  await tab.type("zzzzzz");
  await tab.until(() => (document.querySelector("[data-wa-org-empty-msg]")?.textContent?.trim() ?? "") !== "");
  recordScriptText("write-access-empty", await tab.run(() => document.querySelector("[data-wa-org-empty-msg]")?.textContent));

  // Smart 404 suggestions
  const post = site.rows.find(({ section }) => section === "posts");
  assert.ok(post, "German exampleSite needs posts");
  await tab.go(post.link.replace(/.\/?$/, "/"));
  await tab.until(() => (document.querySelector("#not-found-suggestions-status")?.textContent?.trim() ?? "") !== "");
  recordScriptText("smart-404", await tab.run(() => document.querySelector("#not-found-suggestions-status")?.textContent));
});

test("reader scripts (chapter footer, search, marks, notes, flashcards, review, shelf) produce zero English text", async (ctx) => {
  const tab = await openTab(ctx);
  await tab.go("/read/");
  const book = await tab.run(() => document.querySelector<HTMLElement>("[data-reader-book]")?.dataset.readerBook ?? "");
  assert.ok(book, "German exampleSite needs a book on /read/");

  await tab.go(`/read/?book=${encodeURIComponent(book)}`);
  await tab.until(() => document.querySelector('[data-reader][data-state="open"]') !== null);
  await tab.until(() => (document.querySelector(".reader__place-chapter")?.textContent?.trim() ?? "") !== "");

  // Footer place and navigation buttons
  const footerTexts = await tab.run(() => [
    document.querySelector(".reader__place-chapter")?.textContent,
    document.querySelector(".reader__place-page")?.textContent,
    document.querySelector("[data-reader-back]")?.getAttribute("aria-label"),
    document.querySelector("[data-reader-next]")?.getAttribute("aria-label"),
  ]);
  recordAll("reader-footer", footerTexts);

  // Advance one page so progress is saved for the shelf check.
  await tab.press("ArrowRight");

  // In-book search
  await tab.click('[aria-controls="reader-search"]');
  await tab.until(() => document.querySelector("#reader-search:not([hidden])") !== null);
  await tab.click("[data-reader-query]");
  await tab.type("zzzzzz");
  await tab.until(() => (document.querySelector("[data-reader-count]")?.textContent?.trim() ?? "") !== "");
  recordScriptText("reader-search-empty", await tab.run(() => document.querySelector("[data-reader-count]")?.textContent));

  await tab.run(() => {
    const input = document.querySelector<HTMLInputElement>("[data-reader-query]");
    if (input) {
      input.value = "";
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
  await tab.type("Hugo");
  await tab.until(() => document.querySelector("[data-reader-matches] li") !== null);
  recordScriptText("reader-search-matches", await tab.run(() => document.querySelector("[data-reader-count]")?.textContent));
  await tab.click("#reader-search [data-reader-close]");

  // Bookmark + Notes panel
  await tab.click("[data-reader-bookmark]");
  await tab.until(() => (document.querySelector("[data-reader-status]")?.textContent?.trim() ?? "") !== "");
  recordScriptText("reader-bookmark-status", await tab.run(() => document.querySelector("[data-reader-status]")?.textContent));

  await tab.click('[aria-controls="reader-notes"]');
  await tab.until(() => document.querySelector("#reader-notes:not([hidden])") !== null);
  const notesTexts = await tab.run(() => {
    const item = document.querySelector("[data-reader-marks] li.reader__mark");
    const noteField = item?.querySelector<HTMLTextAreaElement>("textarea");
    return [
      document.querySelector("[data-reader-cards-count]")?.textContent,
      item?.querySelector(".reader__mark-place")?.textContent,
      item?.querySelector(".reader__mark-card")?.textContent,
      item?.querySelector(".reader__mark-card")?.getAttribute("aria-label"),
      item?.querySelector(".reader__close")?.getAttribute("aria-label"),
      noteField?.placeholder,
      noteField?.getAttribute("aria-label"),
    ];
  });
  recordAll("reader-notes", notesTexts);

  // Flashcard editor: empty validation + create card
  await tab.click("[data-reader-cards-new]");
  await tab.until(() => document.querySelector("[data-reader-card-dialog][open]") !== null);
  recordScriptText("reader-card-title", await tab.run(() => document.querySelector("[data-reader-card-dialog-title]")?.textContent));
  await tab.click("[data-reader-card-save]");
  await tab.until(() => (document.querySelector("[data-reader-card-error]")?.textContent?.trim() ?? "") !== "");
  recordScriptText("reader-card-error", await tab.run(() => document.querySelector("[data-reader-card-error]")?.textContent));

  await tab.click("[data-reader-card-front]");
  await tab.type("Was ist Hugo?");
  await tab.click("[data-reader-card-back]");
  await tab.type("Ein Generator für statische Websites.");
  await tab.click("[data-reader-card-save]");
  await tab.until(() => document.querySelector("[data-reader-card-dialog][open]") === null);
  await tab.until(() => {
    const status = document.querySelector("[data-reader-status]")?.textContent?.trim() ?? "";
    const count = document.querySelector("[data-reader-cards-count]")?.textContent?.trim() ?? "";
    return status !== "" && count !== "";
  });
  recordAll(
    "reader-card-saved",
    await tab.run(() => [
      document.querySelector("[data-reader-status]")?.textContent,
      document.querySelector("[data-reader-cards-count]")?.textContent,
    ]),
  );

  // Flashcard review dialog
  await tab.click("[data-reader-cards-review]");
  await tab.until(() => document.querySelector("[data-reader-review-dialog][open]") !== null);
  recordAll(
    "reader-review-front",
    await tab.run(() => [
      document.querySelector("[data-reader-review-progress]")?.textContent,
      document.querySelector("[data-reader-review-book] option")?.textContent,
    ]),
  );
  await tab.click("[data-reader-review-show]");
  await tab.until(() => document.querySelector("[data-reader-review-answer]:not([hidden])") !== null);
  const ratingTexts = await tab.run(() =>
    [...document.querySelectorAll("[data-reader-rate]")].flatMap((btn) => [
      btn.querySelector(".reader-review__rate-name")?.textContent,
      btn.querySelector("[data-reader-rate-due]")?.textContent,
    ]),
  );
  recordAll("reader-review-ratings", ratingTexts);

  await tab.click('[data-reader-rate="3"]');
  await tab.until(() => document.querySelector("[data-reader-review-done]:not([hidden])") !== null);
  recordAll(
    "reader-review-done",
    await tab.run(() => [
      document.querySelector("[data-reader-review-done-title]")?.textContent,
      document.querySelector("[data-reader-review-done-detail]")?.textContent,
    ]),
  );
  await tab.click("[data-reader-review-done-close]");

  // Return to shelf: reading progress + flashcard summary + shelf search
  await tab.go("/read/");
  await tab.until(() => (document.querySelector(".reader-book__progress")?.textContent?.trim() ?? "") !== "");
  recordAll(
    "reader-shelf",
    await tab.run(() => [
      document.querySelector(".reader-book__progress")?.textContent,
      document.querySelector("[data-reader-cards-shelf-summary]")?.textContent,
    ]),
  );

  await tab.click("[data-reader-shelf-query]");
  await tab.type("zzzzzz");
  await tab.until(() => (document.querySelector("[data-reader-shelf-count]")?.textContent?.trim() ?? "") !== "");
  await tab.until(() => !(document.querySelector("[data-reader-shelf-count]")?.textContent ?? "").endsWith("…"));
  recordScriptText("reader-shelf-search-empty", await tab.run(() => document.querySelector("[data-reader-shelf-count]")?.textContent));

  await tab.click("[data-reader-shelf-clear]");
  await tab.click("[data-reader-shelf-query]");
  await tab.type("Hugo");
  await tab.until(() => document.querySelector("[data-reader-shelf-results] li") !== null);
  await tab.until(() => !(document.querySelector("[data-reader-shelf-count]")?.textContent ?? "").endsWith("…"));
  recordAll(
    "reader-shelf-search-matches",
    await tab.run(() => [
      document.querySelector("[data-reader-shelf-count]")?.textContent,
      document.querySelector("[data-reader-shelf-results] .reader-shelf__book-count")?.textContent,
    ]),
  );
});

test("zero English texts were written by scripts and zero script errors occurred", (ctx) => {
  ctx.diagnostic(`Checked ${checkedTexts.length} script-written texts; English matches: ${englishHits.length}`);
  assert.ok(checkedTexts.length >= 60, `Expected at least 60 script-written texts, checked only ${checkedTexts.length}`);
  assert.deepEqual(englishHits, [], `Found ${englishHits.length} English text(s) written by scripts`);
  assert.deepEqual(problems, [], "Unexpected browser script errors");
});
