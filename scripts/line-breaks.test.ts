// Where the lines of a paragraph start when every sentence has its own.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  abbreviationsOf,
  formattedStarts,
  lineStarts,
  mayHaveSentences,
  replaceParts,
  simpleStarts,
} from "../assets/js/lib/line-breaks.ts";

/** Ends a line after every period, as a formatter does. */
const formatter = (text: string): string => text.replaceAll(". ", ".\n");

/** A text in the lines that it gets. */
function linesOf(text: string, sentenceStarts: (text: string) => number[]): string[] {
  const starts = [0, ...lineStarts(text, sentenceStarts)];
  return starts.map((start, index) => text.slice(start, starts[index + 1]).trim());
}

interface Settings {
  language?: string;
  others?: string[];
  clauseBreaks?: boolean;
  lowercaseStarts?: boolean;
}

/** The same without Snapper. */
function simpleLines(text: string, settings: Settings = {}): string[] {
  const { language = "", others = [], clauseBreaks = false, lowercaseStarts = false } = settings;
  const abbreviations = abbreviationsOf(language, others);
  return linesOf(text, (own) => simpleStarts(own, { clauseBreaks, lowercaseStarts, abbreviations }));
}

test("a sentence ends at a stop and a space, with whatever closes it", () => {
  assert.deepEqual(simpleLines('It works. Does it?  "Yes!" (Really.)\nThen go on'), [
    "It works.",
    "Does it?",
    '"Yes!"',
    "(Really.)",
    "Then go on",
  ]);
  assert.deepEqual(simpleLines("One sentence. "), ["One sentence."]);
});

test("a period can also be in a number or an ellipsis, or behind an abbreviation", () => {
  for (const text of ["See Fig. Three", "J. Smith et al. Then", "The U.S. Navy", "Wait... What", "3. 5", "It is. iOS"]) {
    assert.deepEqual(simpleLines(text), [text]);
  }
  assert.deepEqual(simpleLines("It is. iOS", { lowercaseStarts: true }), ["It is.", "iOS"]);
  assert.deepEqual(simpleLines("In 2024. Then"), ["In 2024.", "Then"]);
});

test("each language has its abbreviations, and a site can add more", () => {
  assert.deepEqual(simpleLines("Siehe Nr. Acht"), ["Siehe Nr.", "Acht"]);
  assert.deepEqual(simpleLines("Siehe Nr. Acht", { language: "de-AT" }), ["Siehe Nr. Acht"]);
  assert.deepEqual(simpleLines("Skv. Lög. Dr. Jón", { language: "xx", others: ["Skv", "lög."] }), ["Skv. Lög. Dr. Jón"]);
});

test("a clause gets a line only on request", () => {
  const text = "Two parts: one; two";
  assert.deepEqual(simpleLines(text), [text]);
  assert.deepEqual(simpleLines(text, { clauseBreaks: true }), ["Two parts:", "one;", "two"]);
});

test("an ideographic stop needs no space, and what closes the sentence stays with it", () => {
  assert.deepEqual(simpleLines("句子结束。下一句！？「好。」"), ["句子结束。", "下一句！？", "「好。」"]);
  assert.deepEqual(simpleLines("「好。」下一句。 Then"), ["「好。」", "下一句。", "Then"]);
});

test("the lines of the author stay when each of them ends a sentence", () => {
  const none = (): number[] => [];
  assert.deepEqual(linesOf("\nFirst one,\u00a0etc.\n  second one:\nthird.\n", none), [
    "First one,\u00a0etc.",
    "second one:",
    "third.",
  ]);
  assert.deepEqual(linesOf("A long\nline. Another.", none), ["A long\nline. Another."]);
  const found = linesOf("A.\nB. C.", (text) => formattedStarts(text, formatter));
  assert.deepEqual(found, ["A.", "B.", "C."]);
});

test("no line starts after one that has ended, or behind a space that keeps words together", () => {
  assert.deepEqual(simpleLines("First.\u2028Second. Third.\u00a0↩"), ["First.\u2028Second.", "Third.\u00a0↩"]);
});

test("the places of a formatter's lines are found in the text as it is", () => {
  const seen: string[] = [];
  const text = " 𝛽.\u00a0 I.\n  II. ";
  const starts = formattedStarts(text, (plain) => {
    seen.push(plain);
    return formatter(plain);
  });
  assert.deepEqual(seen, ["𝛽. I. II."]);
  assert.deepEqual(starts.map((start) => text.slice(start)), ["I.\n  II. ", "II. "]);
  assert.deepEqual(formattedStarts("句子。下一句", (plain) => plain.replace("。", "。\n")), [3]);
  assert.deepEqual(formattedStarts(" ", formatter), []);
});

test("nothing is marked when a formatter has changed a word", () => {
  const changes = ["One. Two. X", "One.", "One. Tow.", "On\ne. Two.", "One.Two.", "O ne. Two.", ""];
  for (const output of changes) assert.deepEqual(formattedStarts("One. Two.", () => output), [], output);
});

test("a paragraph with one sentence is not looked at", () => {
  for (const text of ["One sentence.", "One: two", "e.g. this", "(One.) Two", "好。下"]) {
    assert.equal(mayHaveSentences(text), text !== "One sentence.", text);
  }
  assert.equal(mayHaveSentences(" 好。 "), false);
  assert.equal(mayHaveSentences("v3.1 of a.b"), false);
});

test("a place in a text leads to the place before its parts were replaced", () => {
  const source = "a &amp; b &lt; c";
  const { result, placeOf } = replaceParts(source, /&\w+;/g, (part) => (part === "&amp;" ? "&" : "<"));
  assert.equal(result, "a & b < c");
  for (const part of ["a", " b", "b", "c"]) {
    assert.equal(placeOf(result.indexOf(part)), source.indexOf(part), part);
  }
  assert.equal(placeOf(result.indexOf("&")), source.indexOf("&"));
});
