// Rules for every script, and the small ones that prepare a page for a third-party service.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import type {} from "../assets/js/antics-optout.ts";
import type {} from "../assets/js/clicky-init.ts";
import type {} from "../assets/js/plausible-init.ts";
import { find, openPage } from "./test-support/page.ts";

test("no script writes markup or loads anything from a public CDN", () => {
  const directory = new URL("../assets/js/", import.meta.url);
  const scripts = readdirSync(directory, { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".ts"));
  assert.ok(scripts.includes("lib/dom.ts"));
  for (const name of scripts) {
    const source = readFileSync(new URL(name, directory), "utf8");
    assert.doesNotMatch(source, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|cdn\.jsdelivr\.net/, name);
  }
});

test("Antics finds the opt-out when it loads", async (t) => {
  const { run } = openPage(t, "");
  await run("antics-optout.ts");
  assert.equal(window.__anticsOptOut, true);
});

test("events for Plausible wait until its script has loaded", async (t) => {
  const { run } = openPage(t, "");
  await run("plausible-init.ts");
  const { plausible } = window;
  assert.ok(plausible);
  plausible("signup", { props: { plan: "free" } });
  plausible("download");
  assert.deepEqual(plausible.q, [["signup", { props: { plan: "free" } }], ["download"]]);

  await run("plausible-init.ts");
  assert.equal(window.plausible, plausible);
});

test("Clicky gets a site ID that is a number", async (t) => {
  for (const [id, siteIds] of [
    [" 100123 ", [100123]],
    ["100123x", undefined],
    ["", undefined],
  ] as const) {
    const { run } = openPage(t, `<script data-clicky-id="${id}"></script>`);
    Object.defineProperty(document, "currentScript", { value: find("script") });
    await run("clicky-init.ts");
    assert.deepEqual(window.clicky_site_ids, siteIds);
  }
});
