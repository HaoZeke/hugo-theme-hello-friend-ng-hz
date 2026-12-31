// Code that readers can run, with R itself. The unit tests have a stand-in for it. Only here is R
// under the policy of the site, and takes its files and packages from there.

import assert from "node:assert/strict";
import { type TestContext, after, test } from "node:test";
import type { RIndex } from "../../assets/js/lib/r-files.ts";
import { type Tab, startChrome } from "./chrome.ts";
import { openSite, skip } from "./site.ts";

const site = await openSite();
const chrome = await startChrome(site.origin);
after(async () => {
  await chrome.close();
  site.close();
});

const FOLDER = `${site.origin}/webr/`;
const article = await site.postWith(/data-run="?r\b/);

/** Opens an article, and writes other code into its first listing. No other one has to run before that. */
async function openEditor(t: TestContext, code: string): Promise<Tab> {
  const tab = await chrome.openTab();
  t.after(() => tab.close());
  await tab.go(article);
  await tab.click('[aria-label="Edit block 1"]');
  await write(tab, code);
  return tab;
}

async function write(tab: Tab, code: string): Promise<void> {
  await tab.run(() => document.querySelector<HTMLTextAreaElement>(".code-block__editor")?.select());
  await tab.type(code);
}

const start = (tab: Tab): Promise<void> => tab.press("Enter", { ctrlKey: true });

/** Waits until the listing does not run any more. Returns the kind and the text of each part of its result. */
async function readResult(tab: Tab): Promise<string[][]> {
  await tab.until(() => document.querySelector('[aria-label="Run block 1"]') !== null);
  return tab.run(() =>
    [...document.querySelectorAll('[aria-label="Result of block 1"] .code-result__content > *')].map((part) => [
      part.className.split(/__|--/).at(-1) ?? "",
      part.textContent || (part.getAttribute("aria-label") ?? ""),
    ]),
  );
}

/** The smallest package of the site that needs no other one. */
async function findPackage(): Promise<string> {
  const { packages } = (await (await fetch(`${FOLDER}index.json`)).json()) as RIndex;
  const alone = Object.entries(packages).filter(([, { needs }]) => !needs.length);
  const [smallest] = alone.sort(([, first], [, second]) => first.size - second.size);
  return smallest?.[0] ?? assert.fail("Each package of the site needs another one");
}

test("R runs the code of a reader, with a package that the site has for it", async (t) => {
  if (!article) return skip(t, "code that readers can run");
  const name = await findPackage();
  const tab = await openEditor(
    t,
    `suppressPackageStartupMessages(library(${name}))
"package:${name}" %in% search()
message("A message")
plot(1, pch = 19)
stop("An error")
"What comes after an error"`,
  );
  assert.deepEqual(
    tab.requests.filter((address) => address.startsWith(FOLDER)),
    [],
  );
  await start(tab);
  assert.deepEqual(await readResult(tab), [
    ["output", "[1] TRUE"],
    ["message", "A message"],
    ["error", "Error: An error"],
    ["plot", "Plot 1 of block 1"],
  ]);
  const isBlackOnWhite = await tab.run(() => {
    const plot = document.querySelector<HTMLCanvasElement>(".code-result__plot");
    const colors = plot?.getContext("2d")?.getImageData(0, 0, plot.width, plot.height).data;
    return colors?.includes(0) === true && colors.includes(255);
  });
  assert.ok(isBlackOnWhite, "Nothing is drawn on the plot");
  assert.deepEqual(tab.problems, []);
});

test("Stop ends code that goes on for ever, and R can start again", async (t) => {
  if (!article) return skip(t, "code that readers can run");
  const tab = await openEditor(t, "repeat {}");
  await start(tab);
  await tab.until(() => document.querySelector(".code-result__progress")?.textContent === "Running");
  await tab.click('[aria-label="Stop block 1"]');
  assert.deepEqual(await readResult(tab), [["note", "Stopped. The next run starts R again."]]);
  await write(tab, "1 + 1");
  await start(tab);
  assert.deepEqual(await readResult(tab), [["output", "[1] 2"]]);
});

test("reproducible export bar downloads valid .ipynb and .R reflecting live edits with zero runtime fetches", async (t) => {
  if (!article) return skip(t, "code that readers can run");
  const tab = await openEditor(t, "x <- 41 + 1\nprint(x)");
  assert.deepEqual(
    tab.requests.filter((address) => address.startsWith(FOLDER)),
    [],
  );

  await tab.run(() => {
    const captured: Array<{ name: string; text: string }> = [];
    const blobs = new Map<string, Blob>();
    Object.assign(window, { __exports: captured });
    const origCreate = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (blob: Blob | MediaSource): string => {
      const href = origCreate(blob);
      if (blob instanceof Blob) blobs.set(href, blob);
      return href;
    };
    HTMLAnchorElement.prototype.click = function click(this: HTMLAnchorElement): void {
      const blob = blobs.get(this.href);
      if (blob) void blob.text().then((text) => captured.push({ name: this.download, text }));
    };
  });

  await tab.click('[data-run-export="ipynb-r"]');
  await tab.until(() => ((window as unknown as { __exports?: unknown[] }).__exports?.length ?? 0) === 1);
  await tab.click('[data-run-export="r"]');
  await tab.until(() => ((window as unknown as { __exports?: unknown[] }).__exports?.length ?? 0) === 2);

  const exports = await tab.run(
    () => (window as unknown as { __exports: Array<{ name: string; text: string }> }).__exports,
  );
  assert.match(exports[0]?.name ?? "", /\.ipynb$/);
  const nb = JSON.parse(exports[0]?.text ?? "{}") as {
    nbformat: number;
    nbformat_minor: number;
    metadata: { kernelspec: { name: string } };
    cells: { source: string[] }[];
  };
  assert.equal(nb.nbformat, 4);
  assert.equal(nb.nbformat_minor, 5);
  assert.equal(nb.metadata.kernelspec.name, "ir");
  assert.match(nb.cells.map((c) => c.source.join("")).join("\n"), /x <- 41 \+ 1/);

  assert.match(exports[1]?.name ?? "", /\.R$/);
  assert.match(exports[1]?.text ?? "", /x <- 41 \+ 1/);
  assert.deepEqual(
    tab.requests.filter((address) => address.startsWith(FOLDER)),
    [],
  );
  assert.deepEqual(tab.problems, []);
});
