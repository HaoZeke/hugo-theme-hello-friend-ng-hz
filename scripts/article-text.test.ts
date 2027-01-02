// The text of an article, which notes and comments on a quote share.

import assert from "node:assert/strict";
import { test } from "node:test";
import { articleText, whenDrawn } from "../assets/js/lib/article-text.ts";
import { rangeOf } from "../assets/js/lib/reader/text.ts";
import { find, openPage, settle } from "./test-support/page.ts";

test("everyone gets one reading, and a place is found again when a script has divided its node", async (t) => {
  openPage(t, '<div class="post-content"><p>Ice floats. Salt water sinks.</p></div>');
  const content = find(".post-content");
  const text = articleText(content);
  assert.equal(articleText(content), text);
  const from = text.text.indexOf("water");
  const words = (): string => String(rangeOf(text, from, from + 5));
  assert.equal(words(), "water");

  const first = find("p").firstChild as Text;
  first.splitText(first.data.indexOf("Salt")).before(document.createElement("span"));
  await settle();
  assert.equal(words(), "water");
});

test("what comes into the text later moves no place", async (t) => {
  openPage(t, '<div class="post-content"><p id="first">Ice floats.</p><p>Salt water sinks.</p></div>');
  const text = articleText(find(".post-content"));
  const from = text.text.indexOf("water");
  find("#first").append("Output of a program");
  (find("#first").firstChild as Text).splitText(4);
  await settle();
  assert.equal(String(rangeOf(text, from, from + 5)), "water");
});

test("notes and comments wait for the drawings of MathJax, and do not need them", async (t) => {
  openPage(t, "<p>Ice</p>");
  const order: string[] = [];
  whenDrawn(() => order.push("no formulas"));
  assert.deepEqual(order, ["no formulas"]);

  let finish = (): void => {};
  const promise = new Promise<void>((resolve) => {
    finish = resolve;
  });
  Object.assign(window, { MathJax: { startup: { promise } } });
  whenDrawn(() => order.push("drawn"));
  await settle();
  order.push("waited");
  finish();
  await settle();

  Object.assign(window, { MathJax: { startup: { promise: Promise.reject(new Error("no font")) } } });
  whenDrawn(() => order.push("failed"));
  await settle();
  assert.deepEqual(order, ["no formulas", "waited", "drawn", "failed"]);
});
