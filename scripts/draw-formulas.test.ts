// The formulas that draw-formulas puts into the pages of a built site, with MathJax itself.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { folderWith, runScript } from "./test-support/folder.ts";

const { raw } = String;

/** The settings of the theme, much as they are in the file that Hugo makes of them. */
const SETTINGS = stripTypeScriptTypes(
  readFileSync(new URL("../assets/js/mathjax-config.ts", import.meta.url), "utf8"),
).replace("export {};", "");

/** Where the fonts are when a site has its own copy of MathJax. */
const OWN_FONTS = "[mathjax]/%%FONT%%-font";
const HEAD = "<!doctype html><html><head><title>Ice</title><link rel=stylesheet href=/css/main.css>";

/** A page with the scripts that the layout puts at its end when it has TeX. */
const page = (content: string, end = scripts()): string =>
  `${HEAD}</head><body><main>${content}</main>${end}</body></html>`;

const scripts = (root = "/", fonts = OWN_FONTS): string =>
  `<script src="${root}js/settings.js" data-mathjax-fonts="${fonts}" defer></script>` +
  `<script id=MathJax-script src="${root}mathjax/abc/tex-chtml.js" defer></script>`;

/** Runs the command on a site with these files. */
function draw(t: TestContext, files: Record<string, string>) {
  const site = folderWith(t, { "js/settings.js": SETTINGS, "mathjax/abc/tex-chtml.js": "", ...files });
  const { status, stdout, stderr } = runScript("draw-formulas.ts", site);
  return { site, status, stdout, stderr, read: (path: string) => readFileSync(join(site, path), "utf8") };
}

/** Shows each formula as its TeX in brackets. That is in it once. A formula on a line of its own has two of them. */
const outline = (html: string): string =>
  html.replace(/<mjx-container.*?<\/mjx-container>/gs, (formula) => {
    const [tex, ...others] = [...formula.matchAll(/ data-latex="([^"]*)"/g)].map((match) => match[1]);
    assert.deepEqual(others, []);
    return / display="true"/.test(formula) ? `[[${tex}]]` : `[${tex}]`;
  });

/** The links to the fonts of the formulas and to their styles. */
const linksIn = (html: string): string =>
  /(?:<link rel="preload"[^>]*>)*<link id="formula-styles"[^>]*>/.exec(html)?.[0] ?? "";
const textOf = (html: string): string => html.replace(/<[^>]*>/g, "");

test("a formula takes the place of its TeX, and every other byte of the page stays", (t) => {
  const before = raw`<p>A &amp; \(x_1\)&hellip; <em>\(y\)</em>: \[z^2\]` + "\r\n$$a<br>+ b$$</p>";
  const after = "<p>A &amp; [x_1]&hellip; <em>[y]</em>: [[z^2]]\r\n[[a\n+ b]]</p>";
  const code = raw`<pre>\(a\)</pre> <code>\(b\)</code> <img alt="\(c\)"> <template>\(d\)</template>`;
  const ignored = raw`<p class=mathjax_ignore>\(e\) <b class=mathjax_process>\(f\)</b><p>It costs \$5.`;
  const { site, status, stdout, stderr, read } = draw(t, {
    "index.html": page(before + code + ignored),
    "code/index.html": page(code),
    "other/index.html": page(before, ""),
    "read/index.html": page("", `<template data-reader-math>${scripts()}</template>`),
  });
  assert.deepEqual({ status, stderr }, { status: 0, stderr: "" });
  assert.equal(stdout, "Drew 5 formulas on 2 pages\n");

  const drawn = read("index.html");
  const links = linksIn(drawn);
  assert.ok(links && drawn.startsWith(HEAD + links));
  const processed = ignored.replace(raw`\(f\)`, "[f]").replace(raw`\$`, "<span>$</span>");
  assert.equal(outline(drawn.replace(links, "")), page(after + code + processed, ""));
  assert.equal(read("code/index.html"), page(code, "")); // It needs no styles and no fonts.
  assert.equal(read("other/index.html"), page(before, ""));
  assert.match(read("read/index.html"), /<template data-reader-math><script/);

  assert.equal(runScript("draw-formulas.ts", site).stdout, "Drew 0 formulas on 0 pages\n");
  assert.equal(read("index.html"), drawn);
});

test("the styles are in one file, and each page asks first for the fonts that it needs", (t) => {
  const { site, read, stderr } = draw(t, {
    "a/index.html": page(raw`<p>\(x\)</p>`),
    "b/index.html": page(raw`<p>\(\mathbb{R}\)</p>`, scripts("/blog/")),
    "c/d/index.html": page(raw`<p>\(\sqrt{x} = y\)</p>`, scripts("../../")),
    "e/index.html": page(raw`<p>\[\int x\]</p>`, scripts("https://example.com/blog/")),
  });
  assert.equal(stderr, "");
  const [name = "", ...others] = readdirSync(join(site, "css"));
  assert.deepEqual(others, []);
  const css = read(`css/${name}`);
  const digest = createHash("sha256").update(css).digest();
  assert.equal(name, `formulas.${digest.toString("hex")}.css`);
  const folder = "mathjax/abc/mathjax-newcm-font/chtml/woff2";
  const links = (root: string, ...fonts: string[]): string =>
    fonts
      .map((font) => `${root}${folder}/mjx-ncm-${font}.woff2`)
      .map((font) => `<link rel="preload" as="font" type="font/woff2" crossorigin href="${font}">`)
      .join("") +
    `<link id="formula-styles" rel="stylesheet" href="${root}css/${name}" ` +
    `integrity="sha256-${digest.toString("base64")}">`;
  assert.equal(linksIn(read("a/index.html")), links("/", "zero", "n"));
  assert.equal(linksIn(read("b/index.html")), links("/blog/", "zero", "n", "ds"));
  assert.equal(linksIn(read("c/d/index.html")), links("../../", "zero", "brk", "n"));
  assert.equal(linksIn(read("e/index.html")), links("https://example.com/blog/", "zero", "n", "lo"));

  assert.match(css, /^mjx-container\[jax="CHTML"\] \{\n {2}font-size: 2\.\d+ex;\n\}\n/);
  for (const part of ["mjx-msqrt", "mjx-c211D", "NCM-LO"]) assert.ok(css.includes(part), part);
  assert.doesNotMatch(css, /file:/);
  const fonts = new Set([...css.matchAll(/url\("([^"]*)\/[^/"]+\.woff2"\)/g)].map((match) => match[1]));
  assert.deepEqual([...fonts], [`../${folder}`]);
});

test("equations have numbers and references, and each page has its own", (t) => {
  const { status, stderr, read } = draw(t, {
    "a.html": page(
      raw`<p>See \eqref{eq:ice}: \begin{equation}\label{eq:ice} a = b \end{equation}` +
        raw`\(\newcommand{\ice}{x^2} \ice \cancel{y}\)</p>`,
    ),
    "b.html": page(raw`<p>\begin{align} c &amp;= d \\ e &amp;= f \end{align} \(\cancel{y}\) \(\ice\)</p>`),
  });
  assert.deepEqual({ status, stderr }, { status: 0, stderr: "" });
  const [a, b] = [read("a.html"), read("b.html")];
  assert.match(a, /<a href="#mjx-eqn%3Aeq%3Aice"/);
  assert.match(a, /id="mjx-eqn:eq:ice"/);
  assert.match(textOf(a), /^IceSee \(1\)/);
  assert.match(b, /<mtext>1<\/mtext>[^]*<mtext>2<\/mtext>/);
  for (const html of [a, b]) {
    assert.match(html, /<menclose notation="updiagonalstrike"/); // This part of MathJax loads on demand.
    assert.doesNotMatch(html, /NaN/);
  }
  assert.doesNotMatch(textOf(a), /\\ice/);
  assert.match(textOf(b), /\\ice/); // What MathJax does not know stands there in red.
});

test("the settings of a site and the fonts of another host count as they do in a browser", (t) => {
  const fonts = "https://unpkg.com/@mathjax/%%FONT%%-font@%%VERSION%%";
  const { site, status, stderr, read } = draw(t, {
    "js/settings.js": raw`window.MathJax = {
      tex: { inlineMath: [["$", "$"]], macros: { ice: "x^{2}" } },
      output: { scale: 1.5 },
      chtml: { matchFontHeight: false },
      startup: { ready: () => { throw new Error("Only a browser runs this"); } },
    };`,
    "index.html": page(raw`<p>$\ice$ \(x\)</p>`, scripts("/", fonts)),
  });
  assert.deepEqual({ status, stderr }, { status: 0, stderr: "" });
  const html = read("index.html");
  const links = linksIn(html);
  assert.equal(outline(html.replace(links, "")), page(raw`<p>[\ice] \(x\)</p>`, ""));
  assert.match(links, /^<link rel="preload"[^>]* crossorigin href="https:\/\/unpkg\.com\/@mathjax\/[^"]*zero\.woff2">/);
  assert.match(html, /<mn>2<\/mn>/);
  const css = read(`css/${readdirSync(join(site, "css"))[0]}`);
  assert.ok(css.startsWith('mjx-container[jax="CHTML"] {\n  font-size: 1.5em;\n}\n'));
  assert.match(css, /url\("https:\/\/unpkg\.com\/@mathjax\/mathjax-newcm-font@4\.\d+\.\d+\/chtml\/woff2\/mjx-/);
});

test("a page that only a browser can read keeps MathJax, and the command says why", (t) => {
  const formula = raw`<p>\(x\)</p>`;
  const kept = {
    "b.html": page(formula, scripts().replace(/ data-mathjax-fonts="[^"]*"/, "")),
    "c.html": page(formula, scripts("/missing/").replace("js/settings", "js/other")),
    "d.html": page(formula, scripts("/", "/fonts/%%FONT%%")),
    "e.html": page(raw`<p>\(a</i> + b\)</p>`),
  };
  const { status, stdout, stderr, read } = draw(t, { "a.html": page(formula), ...kept });
  assert.equal(status, 0);
  assert.equal(stdout, "Drew 1 formulas on 1 pages\n");
  assert.deepEqual(stderr.trim().split("\n"), [
    "b.html keeps MathJax: no script has data-mathjax-fonts",
    "c.html keeps MathJax: the site has no file /missing/js/other.js",
    "d.html keeps MathJax: other pages have other settings",
    "e.html keeps MathJax: there is a mistake in the HTML around a + b",
  ]);
  for (const [path, html] of Object.entries(kept)) assert.equal(read(path), html);
});

test("a mistake in the TeX is in the page as MathJax shows it, and the command fails", (t) => {
  const { status, stdout, stderr, read } = draw(t, { "a/index.html": page(raw`<p>\(\frac{1}\) \(x\)</p>`) });
  assert.equal(status, 1);
  assert.equal(stderr, `${join("a", "index.html")}: Missing argument for \\frac: \\frac{1}\n`);
  assert.equal(stdout, "Drew 2 formulas on 1 pages\n");
  assert.match(read("a/index.html"), /<mjx-merror data-mjx-error="Missing argument for \\frac"/);
});

test("the command stops when MathJax does not start, and leaves the pages as they are", (t) => {
  const html = page(raw`<p>\(x\)</p>`);
  const fails = (settings: string, message: RegExp): void => {
    const { site, status, stderr, read } = draw(t, { "js/settings.js": settings, "index.html": html });
    assert.equal(status, 1);
    assert.match(stderr, message);
    assert.equal(read("index.html"), html);
    assert.ok(!existsSync(join(site, "css")));
  };
  fails("window.MathJax = { loader: { load: ['[tex]/ice'] } };", /Failed to draw the formulas of .*index\.html: .*ice/);
  fails("MathJax.tex = {};", /Failed to draw the formulas of .*index\.html: MathJax is not defined/);
  fails("", /The script with the settings of MathJax leaves none in window\.MathJax/);
});
