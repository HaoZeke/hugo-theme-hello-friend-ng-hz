// Rules for every script that a page can load.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const directory = new URL("../assets/js/", import.meta.url);
const scripts = readdirSync(directory, { recursive: true, encoding: "utf8" })
  .filter((name) => name.endsWith(".ts"))
  .map((name) => ({ name, source: readFileSync(new URL(name, directory), "utf8") }));

test("no script writes markup or loads anything from a public CDN", () => {
  assert.ok(scripts.some(({ name }) => name === "lib/dom.ts"));
  for (const { name, source } of scripts) {
    assert.doesNotMatch(source, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|cdn\.jsdelivr\.net/, name);
  }
});

test("no script imports from a folder named vendor, which Go leaves out of a Hugo Module", () => {
  for (const { name, source } of scripts) assert.doesNotMatch(source, /["'/]vendor\//, name);
});
