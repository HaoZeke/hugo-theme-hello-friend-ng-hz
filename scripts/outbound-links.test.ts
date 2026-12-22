// What Antics and Umami are told when a reader follows a link to another host.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import type {} from "../assets/js/antics-optout.ts";
import type {} from "../assets/js/antics-outbound.ts";
import type {} from "../assets/js/umami-outbound.ts";
import { click, find, openPage } from "./test-support/page.ts";

const LINKS = `
  <a href="https://arxiv.org/abs/2601.12345?secret=token#abstract">A <b id="paper">paper</b></a>
  <a id="code" href="//github.com/HaoZeke/repo?tab=readme#top">Code</a>
  <svg><a href="https://graphviz.org/doc/#dot"><text id="drawing">Drawing</text></a></svg>
  <a id="about" href="https://EXAMPLE.com/about/">About</a>
  <a id="next" href="/posts/">Posts</a>
  <a id="mail" href="mailto:test@example.net">Mail</a>
  <a id="script" href="javascript:void(0)">Script</a>
  <a id="broken" href="https://[">Broken</a>
  <a id="menu" href="https://example.net/">Menu</a>
  <p id="text">Text</p>`;

const TRACKERS = [
  { script: "antics-outbound.ts", optOut: "__anticsOptOut" },
  { script: "umami-outbound.ts", optOut: "__umamiOptOut" },
] as const;

/** Opens a page with these links. Returns what the tracker is told, which fills up as links are followed. */
async function openLinks(t: TestContext, script: string): Promise<unknown[][]> {
  const { run } = openPage(t, LINKS);
  const events: unknown[][] = [];
  const record = (...event: unknown[]): void => void events.push(event);
  window.antics = { event: record };
  window.umami = { track: record };
  find("#menu").addEventListener("click", (event) => event.preventDefault());
  await run(script);
  return events;
}

/** Presses a button of the mouse other than the first. */
function auxClick(target: EventTarget, button: number): void {
  target.dispatchEvent(new MouseEvent("auxclick", { button, bubbles: true, cancelable: true }));
}

for (const { script, optOut } of TRACKERS) {
  test(`${script} counts links to other hosts, without what follows the path`, async (t) => {
    const events = await openLinks(t, script);
    click(find("#paper"));
    auxClick(find("#code"), 1);
    click(document.querySelector("#drawing")!);
    assert.deepEqual(events, [
      ["Outbound Link", { url: "https://arxiv.org/abs/2601.12345" }],
      ["Outbound Link", { url: "https://github.com/HaoZeke/repo" }],
      ["Outbound Link", { url: "https://graphviz.org/doc/" }],
    ]);
  });

  test(`${script} counts nothing else`, async (t) => {
    const events = await openLinks(t, script);
    for (const id of ["about", "next", "mail", "script", "broken", "text"]) click(find(`#${id}`));
    click(find("#menu")); // The page does something else with this one.
    auxClick(find("#code"), 2);
    click(document);
    assert.deepEqual(events, []);
  });

  test(`${script} leaves readers alone who do not want to be counted`, async (t) => {
    const events = await openLinks(t, script);
    window[optOut] = true;
    click(find("#code"));
    window[optOut] = false;
    Object.defineProperty(navigator, "globalPrivacyControl", { value: true });
    click(find("#code"));
    assert.deepEqual(events, []);
  });

  test(`${script} does nothing while the tracker is not there`, async (t) => {
    const events = await openLinks(t, script);
    delete window.antics;
    delete window.umami;
    assert.doesNotThrow(() => click(find("#code")));
    assert.deepEqual(events, []);
  });
}
