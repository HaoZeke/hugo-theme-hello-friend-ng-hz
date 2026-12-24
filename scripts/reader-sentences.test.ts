// What a voice reads aloud in a chapter: its sentences, and a few words for a formula.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { sayFormula } from "../assets/js/lib/reader/formula.ts";
import { type Sentence, sentencesOf } from "../assets/js/lib/reader/sentences.ts";
import { readText } from "../assets/js/lib/reader/text.ts";
import { find, openPage } from "./test-support/page.ts";

/** The sentences of a chapter, and a function that gives the text at a place of it. */
function readAloud(
  t: TestContext,
  markup: string,
): { sentences: Sentence[]; said: string[]; textAt: (part: { from: number; to: number }) => string } {
  openPage(t, `<article>${markup}</article>`);
  const chapter = readText(find("article"));
  const sentences = sentencesOf(chapter, "en-US");
  return {
    sentences,
    said: sentences.map(({ words }) => words),
    textAt: ({ from, to }) => chapter.text.slice(from, to),
  };
}

test("a chapter is said sentence by sentence, and each one leads back to its place", (t) => {
  const { sentences, said, textAt } = readAloud(
    t,
    `<h1>Heat</h1><p>Dr. Example measured <em>3.5 degrees</em>. It was   warm,
      e.g. in July! Was it? </p>`,
  );
  assert.deepEqual(said, ["Heat", "Dr. Example measured 3.5 degrees.", "It was warm, e.g. in July!", "Was it?"]);
  assert.deepEqual(
    sentences.map(textAt),
    ["Heat", "Dr. Example measured 3.5 degrees.", "It was   warm,\n      e.g. in July!", "Was it?"],
  );
});

test("a word that a voice has reached leads back to its place", (t) => {
  const { sentences, textAt } = readAloud(
    t,
    `<p>One.  The sun   is <a href="/">warm</a>, see https://www.example.com/a/b?c=d. If <span data-tex="\\(x^2\\)">x</span> is so.</p>`,
  );
  const textFor = (word: string): string[] =>
    sentences
      .filter(({ words }) => words.includes(word))
      .map(({ words, partAt }) => textAt(partAt(words.indexOf(word), word.length)));
  assert.deepEqual(textFor("The"), ["The"]);
  assert.deepEqual(textFor("warm"), ["warm"]);
  assert.deepEqual(textFor("example.com"), ["example.com/a/b?c=d"]);
  assert.deepEqual(textFor("squared"), ["\\(x^2\\)"], "each word of a formula stands for all of it");
  const [first] = sentences;
  assert.equal(first && textAt(first.partAt(100, 4)), "", "what is not in the text has no place in it");
});

test("a voice says every block for itself, and a line of a table with a pause between the cells", (t) => {
  const { said } = readAloud(
    t,
    `<ul><li>One<ul><li>Two</li></ul>Three</li></ul><p>Four<br>five <b>s</b>ix</p>
     <table><tr><th>Name</th><th>Size</th></tr>
     <tr><td><p>Sun</p></td>
     <td>large</td></tr></table>`,
  );
  assert.deepEqual(said, ["One", "Two", "Three", "Four five six", "Name, Size", "Sun, large"]);
});

test("what nobody can follow by ear is left out", (t) => {
  const { said } = readAloud(
    t,
    `<p>Before</p><p class="code-tabs__label">R</p><div class="highlight"><pre><code>x &lt;- 1</code></pre></div>
     <p><img src="a.png" alt="A"></p><p>* * *</p><p>Inline <code>code</code> stays</p>`,
  );
  assert.deepEqual(said, ["Before", "Inline code stays"]);
});

test("of an address, a voice says the name of the server", (t) => {
  const { said } = readAloud(t, "<p>See https://www.example.com/a_b/?c=d, and (http://example.org). Or https://example.net.</p>");
  assert.deepEqual(said, ["See example.com, and (example.org).", "Or example.net."]);
});

test("footnotes and references are known as such", (t) => {
  const { sentences } = readAloud(
    t,
    `<h2>Heat</h2><p>Text.</p>
     <div class="footnotes"><hr><ol><li id="fn:1"><p>A note.</p></li></ol></div>
     <h2>References</h2><div class="references csl-bib-body"><div class="csl-entry">Example, Ada.</div></div><p>End</p>`,
  );
  assert.deepEqual(
    sentences.map(({ words, isNote }) => (isNote ? `(${words})` : words)),
    ["Heat", "Text.", "(A note.)", "(References)", "(Example, Ada.)", "End"],
  );
});

test("a short formula is said in words", () => {
  const said: [tex: string, words: string][] = [
    ["\\(x\\)", "x"],
    ["\\(p < 0.5\\)", "p less than 0.5"],
    ["\\(\\mu_i=\\alpha+\\beta x_i\\)", "mu i equals alpha plus beta x i"],
    ["\\(X^{2}\\)", "X squared"],
    ["\\(r^3\\)", "r cubed"],
    ["\\(2^{20}\\)", "2 to the 20"],
    ["\\(10^{-16}\\)", "10 to the minus 16"],
    ["\\(\\hat{\\mu}\\)", "mu hat"],
    ["\\(\\bar x \\approx 1\\)", "x bar about 1"],
    ["\\(f(x)=x^2\\)", "f of x equals x squared"],
    ["\\(\\log(p) \\leq 0\\)", "log of p at most 0"],
    ["\\(A,B,C\\)", "A, B, C"],
    ["\\(6,651\\)", "6,651"],
    ["\\(70\\%\\)", "70 percent"],
    ["\\(X→Z→Y\\)", "X to Z to Y"],
    ["\\(\\mathrm{scale}=\\mu/\\phi\\)", "scale equals mu over phi"],
    ["$$x = 1$$", "x equals 1"],
    ["\\[ y = 2 x, \\]", "y equals 2 x,"],
  ];
  for (const [tex, words] of said) assert.equal(sayFormula(tex), words, tex);
});

test("a formula that is long or has a sign without a word is only named", () => {
  for (const tex of ["np(1-p)", "\\hat{\\mu_{med}}", "\\sqrt{X}", "\\s*", "\\begin{aligned}x\\end{aligned}"]) {
    assert.equal(sayFormula(`\\(${tex}\\)`), "formula", tex);
  }
  assert.equal(sayFormula("\\[\n  E = E_0 + a x^2 + b r^2.\n\\]"), "formula.", "the stop of the sentence stays");
});
