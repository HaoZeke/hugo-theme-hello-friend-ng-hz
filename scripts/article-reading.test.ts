// Article reading-comfort preferences, zero-FOUC restore, options form, and standalone Read Aloud.

import assert from "node:assert/strict";
import { test } from "node:test";
import { mountArticleAloud } from "../assets/js/lib/article-aloud.ts";
import { mountArticleOptions } from "../assets/js/lib/article-options.ts";
import {
  applyArticleReading,
  ARTICLE_READING_KEY,
  DEFAULT_ARTICLE_READING,
  normalizeArticleReading,
  readArticleReading,
  saveArticleReading,
} from "../assets/js/lib/article-reading-prefs.ts";
import { choose, click, expectElement, find, openPage, settle } from "./test-support/page.ts";
import { addHighlights } from "./test-support/reader.ts";
import { addVoices, voiceCalled } from "./test-support/speech.ts";

const ARTICLE_MARKUP = `
  <h1 class="post-title">Test Article</h1>
  <div class="byline"><span class="p-author"><span class="p-name">Jane Doe</span></span></div>
  <div class="article-reading" data-article-reading-root>
    <div class="article-reading__bar">
      <button type="button" popovertarget="article-reading-options">Reading options</button>
      <button type="button" aria-expanded="false" data-article-aloud hidden>Read aloud</button>
    </div>
    <div data-article-voice hidden>
      <button type="button" data-article-sentence-back>Previous</button>
      <button type="button" aria-pressed="false" data-article-play>Play</button>
      <button type="button" data-article-sentence-next>Next</button>
      <select name="rate" data-reader-speed>
        <option value="0.75">0.75 x</option>
        <option value="1" selected>1 x</option>
        <option value="1.5">1.5 x</option>
      </select>
      <select name="voice" data-reader-voices hidden>
        <option value="">Usual voice</option>
      </select>
      <button type="button" data-article-stop>Stop</button>
      <p role="status" data-article-said></p>
    </div>
    <div id="article-reading-options" popover>
      <form data-article-reading-form>
        <output for="article-reading-size">100 %</output>
        <input id="article-reading-size" type="range" name="size" min="80" max="160" step="10" value="100">
        <input type="radio" name="font" value="usual" checked>
        <input type="radio" name="font" value="serif">
        <input type="radio" name="font" value="sans">
        <input type="radio" name="font" value="hyperlegible">
        <input type="radio" name="font" value="opendyslexic">
        <input type="radio" name="lines" value="tight">
        <input type="radio" name="lines" value="normal" checked>
        <input type="radio" name="lines" value="loose">
        <input type="radio" name="measure" value="narrow">
        <input type="radio" name="measure" value="normal" checked>
        <input type="radio" name="measure" value="wide">
        <input type="radio" name="surface" value="usual" checked>
        <input type="radio" name="surface" value="paper">
        <input type="radio" name="surface" value="sepia">
        <input type="radio" name="surface" value="contrast">
        <button type="reset">Reset</button>
      </form>
    </div>
    <span role="status" data-article-status></span>
  </div>
  <div class="post-content">
    <p>First sentence. Second sentence.</p>
    <details><summary>Hidden summary</summary><p>Folded detail text.</p></details>
    <p>Final sentence.</p>
    <div class="footnotes"><ol><li id="fn:1"><p>Footnote text.</p></li></ol></div>
  </div>
`;

test("article reading preferences normalize, persist, and omit default root attributes", (t) => {
  openPage(t, "");
  assert.deepEqual(
    normalizeArticleReading({ font: "bogus", size: 134, lines: "loose", measure: "wide", surface: "paper" }),
    { font: "usual", size: 130, lines: "loose", measure: "wide", surface: "paper" },
  );
  assert.equal(normalizeArticleReading({ size: 20 }).size, 80);
  assert.equal(normalizeArticleReading({ size: 999 }).size, 160);
  assert.equal(normalizeArticleReading({ size: "bad" }).size, 100);

  const custom = {
    font: "hyperlegible",
    size: 120,
    lines: "loose",
    measure: "narrow",
    surface: "sepia",
  } as const;
  assert.equal(saveArticleReading(custom), true);
  assert.deepEqual(readArticleReading(), custom);

  applyArticleReading(custom);
  const root = document.documentElement;
  assert.equal(root.dataset.articleFont, "hyperlegible");
  assert.equal(root.dataset.articleSize, "120");
  assert.equal(root.style.getPropertyValue("--article-size"), "1.2");
  assert.equal(root.dataset.articleLines, "loose");
  assert.equal(root.dataset.articleMeasure, "narrow");
  assert.equal(root.dataset.articleSurface, "sepia");

  applyArticleReading(DEFAULT_ARTICLE_READING);
  assert.equal(root.dataset.articleFont, undefined);
  assert.equal(root.dataset.articleSize, undefined);
  assert.equal(root.style.getPropertyValue("--article-size"), "");
  assert.equal(root.dataset.articleLines, undefined);
  assert.equal(root.dataset.articleMeasure, undefined);
  assert.equal(root.dataset.articleSurface, undefined);
});

test("theme-init.ts restores article reading preferences before paint only on opted-in pages", async (t) => {
  const page = openPage(t, "");
  document.documentElement.dataset.theme = "dark";
  document.documentElement.dataset.defaultTheme = "dark";
  localStorage.setItem(
    ARTICLE_READING_KEY,
    JSON.stringify({ font: "opendyslexic", size: 140, lines: "tight", measure: "wide", surface: "contrast" }),
  );
  await page.run("theme-init.ts");
  assert.equal(document.documentElement.dataset.articleFont, undefined);

  document.documentElement.dataset.articleReading = "";
  await page.run("theme-init.ts");
  assert.equal(document.documentElement.dataset.articleFont, "opendyslexic");
  assert.equal(document.documentElement.dataset.articleSize, "140");
  assert.equal(document.documentElement.style.getPropertyValue("--article-size"), "1.4");
  assert.equal(document.documentElement.dataset.articleSurface, "contrast");
});

test("mountArticleOptions persists changes, syncs across tabs, and announces resets", async (t) => {
  openPage(t, ARTICLE_MARKUP);
  document.documentElement.dataset.articleReading = "";
  const form = find<HTMLFormElement>("form[data-article-reading-form]");
  const status = find("[data-article-status]");
  mountArticleOptions(form, status);

  const range = find<HTMLInputElement>("#article-reading-size", form);
  range.value = "130";
  range.dispatchEvent(new Event("input", { bubbles: true }));
  assert.equal(find('output[for="article-reading-size"]', form).textContent, "130 %");
  assert.equal(range.getAttribute("aria-valuetext"), "130 %");
  assert.equal(document.documentElement.dataset.articleSize, "130");

  const sepia = find<HTMLInputElement>('input[name="surface"][value="sepia"]', form);
  sepia.checked = true;
  sepia.dispatchEvent(new Event("input", { bubbles: true }));
  assert.equal(document.documentElement.dataset.articleSurface, "sepia");
  assert.equal(readArticleReading().surface, "sepia");

  localStorage.setItem(
    ARTICLE_READING_KEY,
    JSON.stringify({ font: "serif", size: 110, lines: "loose", measure: "narrow", surface: "paper" }),
  );
  window.dispatchEvent(Object.assign(new Event("storage"), { key: ARTICLE_READING_KEY }));
  assert.equal(document.documentElement.dataset.articleFont, "serif");
  assert.equal(document.documentElement.dataset.articleSurface, "paper");
  assert.equal(find<HTMLInputElement>('input[name="font"][value="serif"]', form).checked, true);
  assert.equal(range.value, "110");

  form.dispatchEvent(new Event("reset", { bubbles: true }));
  await settle();
  assert.equal(document.documentElement.dataset.articleFont, undefined);
  assert.equal(document.documentElement.dataset.articleSize, undefined);
  assert.equal(document.documentElement.dataset.articleSurface, undefined);
  assert.equal(range.value, "100");
  assert.equal(status.textContent, "Reading options reset to default.");
});

test("mountArticleAloud marks opener unavailable when browser lacks Web Speech", (t) => {
  openPage(t, ARTICLE_MARKUP);
  const root = find("[data-article-reading-root]");
  const content = find(".post-content");
  const opener = find<HTMLButtonElement>("[data-article-aloud]", root);

  const handle = mountArticleAloud(root, content);
  assert.equal(handle, undefined);
  assert.equal(opener.hidden, true);
  assert.equal(opener.dataset.unavailable, "");
});

test("mountArticleAloud reads sentences with highlights, transport controls, voice changes, and errors", async (t) => {
  openPage(t, ARTICLE_MARKUP);
  t.mock.timers.reset();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const colored = addHighlights(t);
  const voices = [
    voiceCalled("Ada", "en-US", { default: true }),
    voiceCalled("Ben", "en-GB", { default: false }),
  ];
  const speech = addVoices(voices);
  const root = find("[data-article-reading-root]");
  const content = find(".post-content");
  const opener = find<HTMLButtonElement>("[data-article-aloud]", root);
  const row = find("[data-article-voice]", root);
  const play = find<HTMLButtonElement>("[data-article-play]", row);
  const back = find<HTMLButtonElement>("[data-article-sentence-back]", row);
  const next = find<HTMLButtonElement>("[data-article-sentence-next]", row);
  const stopBtn = find<HTMLButtonElement>("[data-article-stop]", row);
  const speed = find<HTMLSelectElement>("[data-reader-speed]", row);
  const voiceSelect = find<HTMLSelectElement>("[data-reader-voices]", row);
  const said = find("[data-article-said]", row);

  const aloud = mountArticleAloud(root, content, { title: "Test Article", authors: ["Jane Doe"] });
  assert.ok(aloud);
  assert.equal(opener.hidden, false);
  assert.equal(row.hidden, true);

  // Pagehide while inactive leaves controls untouched (bfcache safe).
  window.dispatchEvent(new Event("pagehide"));
  assert.equal(row.hidden, true);

  // Start reading: highlights first sentence and active word.
  click(opener);
  assert.equal(row.hidden, false);
  assert.equal(opener.getAttribute("aria-expanded"), "true");
  assert.equal(aloud.isActive(), true);
  assert.equal(play.getAttribute("aria-pressed"), "true");
  assert.equal(speech.said.at(-1)?.text, "First sentence.");
  assert.deepEqual(colored("article-spoken"), ["First sentence."]);

  speech.begin();
  speech.reach("sentence");
  assert.deepEqual(colored("article-spoken-word"), ["sentence"]);

  // Advance to second sentence, then pause and resume.
  speech.end();
  assert.equal(speech.said.at(-1)?.text, "Second sentence.");
  assert.deepEqual(colored("article-spoken"), ["Second sentence."]);

  click(play);
  assert.equal(aloud.isActive(), false);
  assert.equal(play.getAttribute("aria-pressed"), "false");
  assert.deepEqual(colored("article-spoken-word"), []);

  // Step backward while paused, then resume and change speed/voice.
  click(back);
  assert.deepEqual(colored("article-spoken"), ["First sentence."]);
  click(play);
  t.mock.timers.tick(100);
  assert.equal(speech.said.at(-1)?.text, "First sentence.");

  choose(speed, "1.5");
  t.mock.timers.tick(100);
  assert.equal(speech.said.at(-1)?.rate, 1.5);

  choose(voiceSelect, "voice:Ben");
  t.mock.timers.tick(100);
  assert.equal(speech.said.at(-1)?.voice?.name, "Ben");

  // Step forward skips folded details body and footnotes, reaching Final sentence.
  click(next);
  t.mock.timers.tick(100);
  assert.equal(speech.said.at(-1)?.text, "Second sentence.");
  speech.end();
  t.mock.timers.tick(100);
  assert.equal(speech.said.at(-1)?.text, "Hidden summary");
  speech.end();
  t.mock.timers.tick(100);
  assert.equal(speech.said.at(-1)?.text, "Final sentence.");

  // Failing voice reports broken voice vs missing voices.
  speech.fail("synthesis-failed");
  await settle();
  assert.equal(aloud.isActive(), false);
  assert.equal(said.textContent, "This voice does not work here.");

  speech.offer([]);
  click(play);
  t.mock.timers.tick(100);
  speech.fail("synthesis-failed");
  await settle();
  assert.match(said.textContent ?? "", /speech-dispatcher/);

  // Resume to end announces completion and clears highlights.
  speech.offer(voices);
  click(play);
  t.mock.timers.tick(100);
  speech.end();
  await settle();
  assert.equal(aloud.isActive(), false);
  assert.deepEqual(colored("article-spoken"), []);
  assert.equal(said.textContent, "Finished reading this article.");

  // Starting from a selection jumps directly to the selected sentence.
  const finalNode = find(".post-content > p:nth-of-type(2)").firstChild;
  assert.ok(finalNode);
  window.getSelection()?.setBaseAndExtent(finalNode, 0, finalNode, 5);
  click(play);
  t.mock.timers.tick(100);
  assert.equal(speech.said.at(-1)?.text, "Final sentence.");

  // Stop closes bar and returns focus to the opener button.
  stopBtn.focus();
  click(stopBtn);
  assert.equal(row.hidden, true);
  assert.equal(opener.getAttribute("aria-expanded"), "false");
  assert.deepEqual(colored("article-spoken"), []);
  expectElement(document.activeElement, opener);
});

test("article-reading.ts entry point mounts options and Read Aloud on opted-in pages", async (t) => {
  const page = openPage(t, ARTICLE_MARKUP);
  addVoices([voiceCalled("Ada", "en-US", { default: true })]);
  await page.run("article-reading.ts");

  const opener = find<HTMLButtonElement>("[data-article-aloud]");
  assert.equal(opener.hidden, false);

  const paper = find<HTMLInputElement>('input[name="surface"][value="paper"]');
  paper.checked = true;
  paper.dispatchEvent(new Event("input", { bubbles: true }));
  assert.equal(document.documentElement.dataset.articleSurface, "paper");
});
