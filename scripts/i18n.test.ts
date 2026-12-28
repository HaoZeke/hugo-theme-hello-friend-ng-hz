// Script translations: the lookup module, its plural rules, and completeness of the catalog
// that layouts/partials/script-i18n.html emits from i18n/*.toml.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { mountFootnotes } from "../assets/js/lib/footnotes.ts";
import { pageLanguage, t, tn } from "../assets/js/lib/i18n.ts";
import { defaultColorName, keepColors } from "../assets/js/lib/reader/colors.ts";
import { mountVoice } from "../assets/js/lib/reader/voice.ts";
import { find, openPage, textsOf } from "./test-support/page.ts";
import { addPopovers } from "./test-support/popover.ts";

interface TomlEntry {
  one?: string;
  other?: string;
}

/** Sets `<html lang>` and puts a `#site-i18n` JSON block into the current page. */
function setCatalog(language: string, entries: Record<string, unknown> | string): void {
  document.documentElement.lang = language;
  document.getElementById("site-i18n")?.remove();
  const block = document.createElement("script");
  block.id = "site-i18n";
  block.type = "application/json";
  block.textContent = typeof entries === "string" ? entries : JSON.stringify(entries);
  document.body.append(block);
}

/** Parses one Hugo `i18n/*.toml` table file (sections with `one` / `other` string entries). */
function parseI18nToml(path: string): Record<string, TomlEntry> {
  const entries: Record<string, TomlEntry> = {};
  let section = "";
  for (const [index, rawLine] of readFileSync(path, "utf8").split(/\r?\n/).entries()) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const header = /^\[([A-Za-z0-9_.-]+)\]$/.exec(line);
    if (header?.[1]) {
      section = header[1];
      assert.equal(section in entries, false, `${path}:${index + 1}: duplicate key [${section}]`);
      entries[section] = {};
      continue;
    }
    const pair = /^(one|other)\s*=\s*("(?:[^"\\]|\\.)*")$/.exec(line);
    if (pair?.[1] && pair[2] && section) {
      const form = pair[1] as "one" | "other";
      const target = entries[section];
      assert.ok(target);
      assert.equal(form in target, false, `${path}:${index + 1}: duplicate form ${form} in [${section}]`);
      target[form] = JSON.parse(pair[2]) as string;
      continue;
    }
    assert.fail(`${path}:${index + 1}: unexpected line: ${line}`);
  }
  return entries;
}

/** Lists every `.ts` file under a directory, recursively. */
function listTypeScriptFiles(root: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const full = join(root, entry.name);
    if (entry.isDirectory()) found.push(...listTypeScriptFiles(full));
    else if (entry.isFile() && entry.name.endsWith(".ts")) found.push(full);
  }
  return found.sort();
}

/** Extracts the string literals inside one `{{- $name := slice ... -}}` block of `script-i18n.html`. */
function sliceInPartial(source: string, name: string): string[] {
  const match = new RegExp(`\\$${name}\\s*:=\\s*slice([\\s\\S]*?)-\\}\\}`).exec(source);
  assert.ok(match?.[1], `script-i18n.html has no $${name} slice`);
  return [...match[1].matchAll(/"([A-Za-z0-9_]+)"/g)].map(([, key = ""]) => key);
}

/** Sorted unique `{placeholder}` names in a translation template. */
function scriptPlaceholders(value: string): string[] {
  return [...new Set([...value.matchAll(/\{([A-Za-z0-9_]+)\}/g)].map(([, name = ""]) => name))].sort();
}

/** Sorted unique Hugo `{{ .Var }}` names in a translation template. */
function hugoPlaceholders(value: string): string[] {
  return [...new Set([...value.matchAll(/\{\{\s*(\.[A-Za-z0-9_]+)\s*\}\}/g)].map(([, name = ""]) => name))].sort();
}

test("t() and tn() return their English fallbacks when no #site-i18n block is present", (ctx) => {
  openPage(ctx, "");
  assert.equal(pageLanguage(), "en");
  assert.equal(t("copy", "Copy"), "Copy");
  assert.equal(t("readerPageOf", "Page {current} of {total}", { current: 2, total: 9 }), "Page 2 of 9");
  assert.equal(t("missing", "Keep {unknown}", { other: 1 }), "Keep {unknown}");
  assert.equal(tn("matchCount", 1, { one: "1 match", other: "{count} matches" }), "1 match");
  assert.equal(tn("matchCount", 0, { one: "1 match", other: "{count} matches" }), "0 matches");
  assert.equal(tn("matchCount", 4, { one: "1 match", other: "{count} matches" }), "4 matches");
});

test("t() and tn() read translations from #site-i18n, update when the element is replaced, and tolerate bad JSON", (ctx) => {
  openPage(ctx, "");
  setCatalog("de", {
    copy: "Kopieren",
    readerPageOf: "Seite {current} von {total}",
    matchCount: { one: "1 Treffer", other: "{count} Treffer" },
    readerIntervalMonths: { one: "1 Monat", other: "{count} Monate" },
    ignored: 42,
    brokenPlural: { one: "only one" },
  });

  assert.equal(pageLanguage(), "de");
  assert.equal(t("copy", "Copy"), "Kopieren");
  assert.equal(t("readerPageOf", "Page {current} of {total}", { current: 3, total: 10 }), "Seite 3 von 10");
  assert.equal(t("matchCount", "Matches", { count: 7 }), "7 Treffer");
  assert.equal(t("ignored", "Fallback"), "Fallback");
  assert.equal(t("brokenPlural", "Fallback"), "Fallback");
  assert.equal(tn("matchCount", 1, { one: "1 match", other: "{count} matches" }), "1 Treffer");
  assert.equal(tn("matchCount", 5, { one: "1 match", other: "{count} matches" }), "5 Treffer");
  assert.equal(
    tn("readerIntervalMonths", 1.5, { one: "1 month", other: "{count} months" }, { count: "1.5" }),
    "1.5 Monate",
  );

  // Replacing the element clears the WeakMap cache for the new element.
  setCatalog("es", { copy: "Copiar" });
  assert.equal(pageLanguage(), "es");
  assert.equal(t("copy", "Copy"), "Copiar");

  // Malformed or non-object JSON falls back cleanly.
  setCatalog("fr", "{not valid json");
  assert.equal(t("copy", "Copy"), "Copy");
  setCatalog("fr", '["not", "an", "object"]');
  assert.equal(t("copy", "Copy"), "Copy");
});

test("tn() handles zero cleanly in languages whose PluralRules put 0 in category 'one'", (ctx) => {
  openPage(ctx, "");
  for (const lang of ["fr", "hi"]) {
    setCatalog(lang, {
      hardcodedOne: { one: "1 résultat", other: "{count} résultats" },
      countedOne: { one: "{count} résultat", other: "{count} résultats" },
    });
    assert.equal(tn("hardcodedOne", 0, { one: "1 result", other: "{count} results" }), "0 résultats", lang);
    assert.equal(tn("hardcodedOne", 1, { one: "1 result", other: "{count} results" }), "1 résultat", lang);
    assert.equal(tn("hardcodedOne", 2, { one: "1 result", other: "{count} results" }), "2 résultats", lang);
    assert.equal(tn("countedOne", 0, { one: "1 result", other: "{count} results" }), "0 résultat", lang);
    assert.equal(tn("countedOne", 1, { one: "1 result", other: "{count} results" }), "1 résultat", lang);
    assert.equal(tn("countedOne", 2, { one: "1 result", other: "{count} results" }), "2 résultats", lang);
  }
});

test("footnotes use translated labels from #site-i18n with or without a {label} placeholder", (ctx) => {
  for (const [closeTemplate, expectedClose] of [
    ["Fußnote {label} schließen", "Fußnote 1 schließen"],
    ["Fußnote schließen", "Fußnote schließen 1"],
  ] as const) {
    openPage(
      ctx,
      `<article><p>Text<sup id="fnref:1"><a href="#fn:1" class="footnote-ref">1</a></sup></p>
       <div class="footnotes"><ol><li id="fn:1"><p>Note.</p></li></ol></div></article>`,
    );
    addPopovers(ctx);
    setCatalog("de", { footnote: "Fußnote", closeFootnote: closeTemplate });
    mountFootnotes(find("article"), document.body);
    assert.equal(find(".footnote-popover__btn").getAttribute("aria-label"), "Fußnote 1");
    assert.equal(find(".footnote-popover__title").textContent, "Fußnote 1");
    assert.equal(find(".footnote-popover__close").getAttribute("aria-label"), expectedClose);
  }
});

test("reader highlight colors use translated default names without treating them as custom names", (ctx) => {
  openPage(ctx, "");
  setCatalog("de", {
    readerColorGreen: "Grün",
    readerColorYellow: "Gelb",
    readerColorBlue: "Blau",
    readerColorPink: "Rosa",
  });
  assert.equal(defaultColorName("green"), "Grün");
  const colors = keepColors(() => {});
  assert.equal(colors.nameOf("green"), "Grün");
  assert.equal(colors.nameOf("yellow"), "Gelb");
  colors.rename("green", "Grün");
  assert.equal(colors.customName("green"), "");
  assert.deepEqual(colors.customNames(), {});
  colors.rename("green", "Beweise");
  assert.equal(colors.customName("green"), "Beweise");
  assert.equal(colors.nameOf("green"), "Beweise");
});

test("voice selector formats region names in the page language", (ctx) => {
  openPage(
    ctx,
    `<div id="row">
       <select name="rate" data-reader-speed><option value="1" selected>1×</option></select>
       <select name="voice" data-reader-voices><option value="">Standard</option></select>
     </div>`,
  );
  setCatalog("de", {});
  const voices = [
    { name: "Anna", lang: "de-DE", voiceURI: "anna", localService: true, default: true },
    { name: "Petra", lang: "de-AT", voiceURI: "petra", localService: true, default: false },
  ] as SpeechSynthesisVoice[];
  mountVoice(
    find("#row"),
    {
      voices: () => voices,
      onVoices: () => {},
      say: () => {},
      stop: () => {},
    },
    "de",
    () => {},
  );
  assert.deepEqual(textsOf("#row [data-reader-voices] option"), [
    "Standard",
    "Anna (Deutschland)",
    "Petra (Österreich)",
  ]);
});

test("every t() and tn() key in assets/js matches layouts/partials/script-i18n.html", () => {
  const jsRoot = join(process.cwd(), "assets/js");
  const usedStrings = new Map<string, Set<string>>();
  const usedPlurals = new Map<string, Set<string>>();
  const record = (map: Map<string, Set<string>>, key: string, file: string): void => {
    let files = map.get(key);
    if (!files) {
      files = new Set();
      map.set(key, files);
    }
    files.add(file);
  };

  for (const file of listTypeScriptFiles(jsRoot)) {
    const rel = relative(jsRoot, file);
    if (rel === "lib/i18n.ts") continue;
    const source = readFileSync(file, "utf8");

    // Reject dynamic t(...) / tn(...) calls outside the two known key-table helpers.
    for (const match of source.matchAll(/(?<![A-Za-z0-9_$.])(t|tn)\(\s*([^,\s)]+)/g)) {
      const fn = match[1] ?? "";
      const arg = match[2] ?? "";
      if (arg.startsWith('"')) {
        const key = arg.slice(1, -1);
        record(fn === "t" ? usedStrings : usedPlurals, key, rel);
      } else {
        const isKnownDynamic =
          (rel === "lib/footnotes.ts" && fn === "t" && arg === "key") ||
          (rel === "lib/reader/colors.ts" && fn === "t" && arg === "COLOR_KEYS[color]");
        assert.ok(isKnownDynamic, `Untracked dynamic ${fn}(${arg}) call in assets/js/${rel}`);
      }
    }

    if (rel === "lib/footnotes.ts") {
      for (const match of source.matchAll(/\bnumbered\(\s*"([A-Za-z0-9_]+)"/g)) {
        record(usedStrings, match[1] ?? "", rel);
      }
    }
    if (rel === "lib/reader/colors.ts") {
      const block = /COLOR_KEYS[\s\S]*?\{([\s\S]*?)\}/.exec(source)?.[1] ?? "";
      for (const match of block.matchAll(/:\s*"([A-Za-z0-9_]+)"/g)) {
        record(usedStrings, match[1] ?? "", rel);
      }
    }
  }

  const partial = readFileSync(join(process.cwd(), "layouts/partials/script-i18n.html"), "utf8");
  const siteStrings = sliceInPartial(partial, "siteStrings");
  const sitePlurals = sliceInPartial(partial, "sitePlurals");
  const readerStrings = sliceInPartial(partial, "readerStrings");
  const readerPlurals = sliceInPartial(partial, "readerPlurals");

  const allListed = [...siteStrings, ...sitePlurals, ...readerStrings, ...readerPlurals];
  const duplicates = allListed.filter((key, index) => allListed.indexOf(key) !== index);
  assert.deepEqual(duplicates, [], "duplicate keys in script-i18n.html");

  const listedStrings = [...new Set([...siteStrings, ...readerStrings])].sort();
  const listedPlurals = [...new Set([...sitePlurals, ...readerPlurals])].sort();
  assert.deepEqual([...usedStrings.keys()].sort(), listedStrings, "string keys mismatch script-i18n.html");
  assert.deepEqual([...usedPlurals.keys()].sort(), listedPlurals, "plural keys mismatch script-i18n.html");

  for (const key of [...readerStrings, ...readerPlurals]) {
    const users = [...(usedStrings.get(key) ?? []), ...(usedPlurals.get(key) ?? [])];
    for (const file of users) {
      assert.ok(
        file === "reader.ts" || file.startsWith("lib/reader/"),
        `Reader-only key "${key}" is used outside the reader in assets/js/${file}`,
      );
    }
  }
});

// Genuine cognates and pure placeholder templates that match English verbatim in each language.
const ALLOWED_SAME_AS_ENGLISH: Readonly<Record<string, ReadonlySet<string>>> = {
  de: new Set([
    "feeds",
    "codeLabel",
    "readerPaperSepia",
    "readerFontSystem",
    "feed",
    "blogroll",
    "sortNameAlpha",
    "sortDownloads",
    "sortCommits",
    "codeFoldLabel",
    "codeBlockButtonLabel",
    "listTotalOrdered",
    "listTotal",
    "readerShelfSearchSummaryMatches",
    "readerColumnsAuto",
    "readerTabCode",
  ]),
  es: new Set([
    "readingTimeShort",
    "readerPaperSepia",
    "readerColumnsAuto",
    "pluralSeries",
    "sortCommits",
    "codeFoldLabel",
    "codeBlockButtonLabel",
    "searchIndexLocal",
    "searchReadingMinutes",
    "listTotalOrdered",
    "listTotal",
    "readerDurationUnderMinute",
    "readerDurationMinutes",
    "readerDurationHours",
    "readerDurationHoursMinutes",
    "readerIntervalMinutes",
  ]),
  fr: new Set([
    "alertNote",
    "alertImportant",
    "readingTime",
    "pagination",
    "page",
    "readingTimeShort",
    "codeLabel",
    "readerOptions",
    "readerFlowPages",
    "readerColumnsAuto",
    "readerColumnsOne",
    "readerColumnsTwo",
    "readerNotes",
    "readerNote",
    "siteCountUnit",
    "pluralCollections",
    "sortCitations",
    "sortCommits",
    "codeFoldLabel",
    "codeBlockButtonLabel",
    "imageViewerImage",
    "paletteAction",
    "searchIndexLocal",
    "searchReadingMinutes",
    "listTotalOrdered",
    "listTotal",
    "webmentionsPageLabel",
    "readerDurationUnderMinute",
    "readerDurationMinutes",
    "readerDurationHours",
    "readerDurationHoursMinutes",
    "readerIntervalMinutes",
    "readerTabFigures",
    "readerTabCode",
    "readerFigureFallback",
    "readerBadgeNotes",
  ]),
  hi: new Set(["codeFoldLabel", "listTotalOrdered", "listTotal"]),
  it: new Set([
    "home",
    "readingTimeShort",
    "feed",
    "blogroll",
    "codeFoldLabel",
    "codeBlockButtonLabel",
    "searchIndexOffline",
    "searchReadingMinutes",
    "listTotalOrdered",
    "listTotal",
    "readerShelfSearchSummaryMatches",
    "readerDurationUnderMinute",
    "readerDurationMinutes",
    "readerDurationHours",
    "readerDurationHoursMinutes",
    "readerIntervalMinutes",
    "readerColumnsAuto",
  ]),
  "pt-br": new Set([
    "feeds",
    "readingTimeShort",
    "readerColumnsAuto",
    "feed",
    "siteCountUnit",
    "sortDownloads",
    "sortCommits",
    "codeFoldLabel",
    "codeBlockButtonLabel",
    "searchIndexOffline",
    "searchIndexLocal",
    "searchReadingMinutes",
    "listTotalOrdered",
    "listTotal",
    "readerDurationUnderMinute",
    "readerDurationMinutes",
    "readerDurationHours",
    "readerDurationHoursMinutes",
    "readerIntervalMinutes",
  ]),
};

test("all i18n/*.toml files have full key, plural-form, and placeholder parity with en.toml", () => {
  const i18nDir = join(process.cwd(), "i18n");
  const languages = readdirSync(i18nDir)
    .filter((name) => name.endsWith(".toml"))
    .map((name) => name.slice(0, -".toml".length))
    .sort();
  assert.ok(languages.includes("en"), "i18n/en.toml must exist");

  const catalogs: Record<string, Record<string, TomlEntry>> = Object.fromEntries(
    languages.map((lang) => [lang, parseI18nToml(join(i18nDir, `${lang}.toml`))]),
  );
  const en: Record<string, TomlEntry> | undefined = catalogs.en;
  assert.ok(en);
  const enKeys = Object.keys(en).sort();

  const partial = readFileSync(join(process.cwd(), "layouts/partials/script-i18n.html"), "utf8");
  for (const key of [...sliceInPartial(partial, "siteStrings"), ...sliceInPartial(partial, "readerStrings")]) {
    assert.ok(en[key]?.other, `script-i18n string key [${key}] missing 'other' in i18n/en.toml`);
  }
  for (const key of [...sliceInPartial(partial, "sitePlurals"), ...sliceInPartial(partial, "readerPlurals")]) {
    assert.ok(en[key]?.one && en[key]?.other, `script-i18n plural key [${key}] missing 'one'/'other' in i18n/en.toml`);
  }

  for (const lang of languages) {
    if (lang === "en") continue;
    const catalog: Record<string, TomlEntry> | undefined = catalogs[lang];
    assert.ok(catalog);
    assert.deepEqual(Object.keys(catalog).sort(), enKeys, `key set mismatch in i18n/${lang}.toml`);

    const allowed = ALLOWED_SAME_AS_ENGLISH[lang] ?? new Set<string>();
    const untranslated: string[] = [];
    for (const key of enKeys) {
      const enEntry: TomlEntry | undefined = en[key];
      const langEntry: TomlEntry | undefined = catalog[key];
      assert.ok(enEntry && langEntry);
      assert.equal(
        Boolean(langEntry.one),
        Boolean(enEntry.one),
        `i18n/${lang}.toml [${key}]: plural 'one' mismatch with en.toml`,
      );
      assert.equal(
        Boolean(langEntry.other),
        Boolean(enEntry.other),
        `i18n/${lang}.toml [${key}]: 'other' mismatch with en.toml`,
      );
      for (const form of ["one", "other"] as const) {
        const enValue: string | undefined = enEntry[form];
        const langValue: string | undefined = langEntry[form];
        if (enValue === undefined || langValue === undefined) continue;
        assert.notEqual(langValue.trim(), "", `i18n/${lang}.toml [${key}].${form} is empty`);
        assert.deepEqual(
          scriptPlaceholders(langValue),
          scriptPlaceholders(enValue),
          `i18n/${lang}.toml [${key}].${form}: {placeholder} mismatch`,
        );
        assert.deepEqual(
          hugoPlaceholders(langValue),
          hugoPlaceholders(enValue),
          `i18n/${lang}.toml [${key}].${form}: Hugo {{ .Var }} mismatch`,
        );
        if (langValue === enValue && !allowed.has(key)) {
          untranslated.push(`${key}.${form} = ${JSON.stringify(langValue)}`);
        }
      }
    }
    assert.deepEqual(untranslated, [], `i18n/${lang}.toml has untranslated English entries`);
  }
});
