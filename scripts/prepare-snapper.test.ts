// The marks that prepare-snapper puts into the pages of a built site.

import assert from "node:assert/strict";
import { readFileSync, readdirSync, symlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import { type TestContext, test } from "node:test";
import { fileURLToPath } from "node:url";
import { formattedStarts } from "../assets/js/lib/line-breaks.ts";
import { loadParser } from "./lib/html.ts";
import { markSentences } from "./lib/sentence-marks.ts";
import { readOptions, run } from "./prepare-snapper.ts";
import { folderWith, runScript } from "./test-support/folder.ts";

const MARK = '<span class="snapper-br"></span>';
const SNAPPER = fileURLToPath(new URL("test-support/snapper", import.meta.url));

const parser = await loadParser();

/** Marks the sentences of an article, and shows each mark as "|". Every other change is an error. */
function mark(content: string, format = (text: string): string => text.replaceAll(". ", ".\n")): string {
  const source = `<!doctype html><article>${content}</article>`;
  const markPage = (page: string): string =>
    markSentences(page, parser, (text) => formattedStarts(text, format)).html;
  const html = markPage(source);
  assert.equal(html.replaceAll(MARK, "").replaceAll(" data-snapper-done", ""), source);
  assert.equal(markPage(html), html); // A second run changes nothing.
  return html.slice("<!doctype html><article>".length, -"</article>".length).replaceAll(MARK, "|");
}

test("options have defaults, and lists of abbreviations become one", () => {
  assert.deepEqual(readOptions([]), {
    folder: resolve("public"),
    wasm: resolve("public/snapper-wasm"),
    language: "",
    clauseBreaks: false,
    lowercaseStarts: false,
    maxWidth: 0,
    abbreviations: [],
  });
  const all = "site --wasm wasm --lang de --clause-breaks --no-lowercase-starts --max-width 72 --extra-abbr Abb.,,Nr.";
  assert.deepEqual(readOptions([...all.split(" "), "--extra-abbr", " Sec. , "]), {
    folder: resolve("site"),
    wasm: resolve("wasm"),
    language: "de",
    clauseBreaks: true,
    lowercaseStarts: false,
    maxWidth: 72,
    abbreviations: ["Abb.", "Nr.", "Sec."],
  });
  assert.equal(readOptions(["-h"]), undefined);
});

test("options that make no sense are refused", () => {
  for (const option of ["clause-breaks", "lowercase-starts"]) {
    assert.throws(() => readOptions([`--${option}`, `--no-${option}`]), /^Error: Cannot combine /);
  }
  for (const width of ["-5", "abc", ""]) assert.throws(() => readOptions([`--max-width=${width}`]), /--max-width must/);
  assert.throws(() => readOptions(["a", "b"]), /Unexpected positional argument: b/);
});

test("a mark goes in front of each sentence, and every other byte stays", () => {
  assert.equal(
    mark('<p class="x">A &amp; <a href="/">B</a>. Next!<p>One sentence.'),
    '<p data-snapper-done class="x">A &amp; <a href="/">B</a>. |Next!<p>One sentence.',
  );
  assert.equal(
    mark("<P>It&rsquo;s one.\r\n  Two&nbsp;&#x2026;. &quotThree&quot</P>"),
    "<P data-snapper-done>It&rsquo;s one.\r\n  |Two&nbsp;&#x2026;. |&quotThree&quot</P>",
  );
});

test("a mark comes behind the elements that end with the space", () => {
  assert.equal(
    mark("<p><b><em>One. </em></b>Two. <em>Three. Four.</em></p>"),
    "<p data-snapper-done><b><em>One. </em></b>|Two. |<em>Three. |Four.</em></p>",
  );
  const format = (text: string): string => text.replace(/。(?=.)/g, "。\n");
  assert.equal(mark("<p><em>句子。</em>下一句</p>", format), "<p data-snapper-done><em>句子。</em>|下一句</p>");
});

test("code and mathematics count as one character, and their periods end nothing", () => {
  const seen: string[] = [];
  const format = (text: string): string => {
    seen.push(text);
    return text.replaceAll(". ", ".\n");
  };
  assert.equal(
    mark("<p>See <code>a. b.</code>. Yes. <math><mi>x. y</mi></math></p>", format),
    "<p data-snapper-done>See <code>a. b.</code>. |Yes. |<math><mi>x. y</mi></math></p>",
  );
  assert.equal(
    mark(String.raw`<p>For \(x. y\), use $$z. &lt; 1$$. Another \[a. b\].</p>`, format),
    String.raw`<p data-snapper-done>For \(x. y\), use $$z. &lt; 1$$. |Another \[a. b\].</p>`,
  );
  assert.deepEqual(seen, ["See \ufffc. Yes. \ufffc", "For \ufffc, use \ufffc. Another \ufffc."]);
  const equations = String.raw`<p>\begin{align*} f(x) &amp;= 1. \\ f(y) &amp;= 2. \end{align*}</p>`;
  assert.equal(mark(equations, assert.fail), equations);
});

test("the number of a footnote stays with its sentence", () => {
  const number = '<sup id="fnref:1"><a href="#fn:1" class="footnote-ref" role="doc-noteref">1</a></sup>';
  const seen: string[] = [];
  const format = (text: string): string => {
    seen.push(text);
    return text.replaceAll(". ", ".\n").replaceAll("。", "。\n");
  };
  assert.equal(mark(`<p>One.${number} Two.</p>`, format), `<p data-snapper-done>One.${number} |Two.</p>`);
  assert.equal(mark(`<p>一。${number}二</p>`, format), `<p data-snapper-done>一。${number}|二</p>`);
  const tied = (text: string): string => `<span class="footnote-tie">${number}${text}</span>`;
  assert.equal(mark(`<p>One${tied(".")} Two.</p>`, format), `<p data-snapper-done>One${tied(".")} |Two.</p>`);
  assert.equal(mark(`<p>一${tied("。")}二</p>`, format), `<p data-snapper-done>一${tied("。")}|二</p>`);
  assert.deepEqual(seen, ["One. Two.", "一。二", "One. Two.", "一。二"]);
  const back = '<p>A note.&#160;<a href="#fnref:1" class="footnote-backref">&#x21a9;&#xfe0e;</a></p>';
  assert.equal(mark(back), back.replace("<p>", "<p data-snapper-done>"));
});

test("a line that has ended gets no second end", () => {
  assert.equal(mark("<p>One.<br>\nTwo. Three.</p>"), "<p data-snapper-done>One.<br>\nTwo. |Three.</p>");
});

test("only text for reading gets marks", () => {
  for (const part of [
    "<dialog><p>A. B.</p></dialog>",
    "<figure><p>A. B.</figure>",
    "<table><td><p>A. B.</table>",
    "<template><p>A. B.</p></template>",
    '<div class="post-code"><p>A. B.</p></div>',
    '<div class="wide no-sembr"><p>A. B.</p></div>',
    '<div id="search-results"><p>A. B.</p></div>',
    "<ul><li>A. B.</ul>",
  ]) {
    assert.equal(mark(part, assert.fail), part);
  }
  const page = '<nav><p>A. B.</nav><div class="yue"><p>A. B.</div><main id="content"><p>A. B.</main>';
  const { html, paragraphs } = markSentences(page, parser, () => [3]);
  assert.equal(paragraphs, 1);
  assert.equal(html, page.replace('yue"><p>A. ', `yue"><p data-snapper-done>A. ${MARK}`));
});

test("text that the parser had to repair is left to the page itself", () => {
  const page = "<p>One.</b> Two. Three.</p>";
  assert.equal(mark(page), page);
});

test("a paragraph without a second sentence needs marks only when long lines end", () => {
  const page = "<article><p>alpha beta gamma</p></article>";
  assert.equal(markSentences(page, parser, assert.fail).paragraphs, 0);
  const { html } = markSentences(page, parser, () => [6, 11], true);
  assert.equal(html, `<article><p data-snapper-done>alpha ${MARK}beta ${MARK}gamma</p></article>`);
});

/** A page whose script reads the marks. */
const page = (text: string): string => `<html data-sembr-default="off"><article><p>${text}</p></article></html>`;

/** Runs the command in this process, without the lines that it prints. */
function silentRun(t: TestContext, ...options: string[]): Promise<number> {
  t.mock.method(console, "log", () => {});
  return run(options);
}

test("the command prepares the pages of a site that have the script, and nothing outside", (t) => {
  const site = folderWith(t, {
    "index.html": page("One. Two."),
    "..posts/index.html": page("One. Two. Three."),
    "list/index.html": "<html><article><p>One. Two.</p></article></html>",
    "feed.xml": page("One. Two."),
  });
  const other = folderWith(t, { "other.html": page("One. Two.") });
  symlinkSync(join(other, "other.html"), join(site, "linked.html"));

  const { status, stdout, stderr } = runScript("prepare-snapper.ts", site, "--wasm", SNAPPER);
  assert.deepEqual({ status, stderr }, { status: 0, stderr: "" });
  assert.equal(stdout, "Snapper prepared 2 paragraphs across 2 pages\n");
  const read = (path: string): string => readFileSync(path, "utf8").replaceAll(MARK, "|");
  assert.match(read(join(site, "index.html")), /<p data-snapper-done>One\. \|Two\.<\/p>/);
  assert.match(read(join(site, "..posts/index.html")), /One\. \|Two\. \|Three\./);
  for (const path of [join(site, "list/index.html"), join(site, "feed.xml"), join(other, "other.html")]) {
    assert.doesNotMatch(read(path), /data-snapper-done/);
  }
  assert.deepEqual(readdirSync(site).sort(), ["..posts", "feed.xml", "index.html", "linked.html", "list"]);
});

test("the command says what it lacks", (t) => {
  const site = folderWith(t, { "index.html": page("One. Two."), "links/index.html": "" });
  for (const file of ["snapper_fmt.js", "snapper_fmt_bg.wasm"]) symlinkSync(join(SNAPPER, file), join(site, "links", file));
  const fails = (options: string[], message: RegExp): void => {
    const { status, stderr } = runScript("prepare-snapper.ts", ...options);
    assert.match(stderr, message);
    assert.doesNotMatch(stderr, /\n +at /); // The place in the code helps nobody here.
    assert.equal(status, 1);
  };
  fails([join(site, "missing"), "--wasm", SNAPPER], /^Found no site in .*missing/);
  fails([site], /^Snapper WASM bundle not found as regular files in .*snapper-wasm\. Place/);
  fails([site, "--wasm", join(site, "links")], /^Snapper WASM bundle not found/);
});

test("the command stops when this version of Snapper lacks an option, or a page cannot be read", async (t) => {
  const site = folderWith(t, { "index.html": page("One. Two.") });
  const options = [site, "--wasm", SNAPPER];
  await assert.rejects(silentRun(t, ...options, "--clause-breaks"), /has no set_clause_breaks/);
  await assert.rejects(silentRun(t, ...options, "--lowercase-starts"), /has no set_lowercase_starts/);
  assert.equal(await silentRun(t, ...options, "--no-clause-breaks", "--no-lowercase-starts"), 0);

  const broken = folderWith(t, {
    "snapper_fmt.js": readFileSync(join(SNAPPER, "snapper_fmt.js"), "utf8").replace("return text", "throw text"),
    "snapper_fmt_bg.wasm": "\0asm\x01\0\0\0",
  });
  const other = folderWith(t, { "index.html": page("One. Two.") });
  await assert.rejects(silentRun(t, other, "--wasm", broken), /^Error: Failed to prepare .*index\.html: One\.\nTwo\./);
  assert.equal(readFileSync(join(other, "index.html"), "utf8"), page("One. Two."));
});
