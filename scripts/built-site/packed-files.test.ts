// Reads the packed files of a site that Hugo has built. The addresses and the script that
// reads the files come from its pages, so this also shows that the pages name the right ones.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { pathToFileURL } from "node:url";
import { openSearchIndex } from "../../assets/js/lib/search-index.ts";
import { pagesFromJson } from "../../assets/js/lib/search-page.ts";
import { fetchWriteAccess, organizationsFromJson } from "../../assets/js/lib/write-access.ts";
import { answerFetches, answerImports } from "../test-support/network.ts";
import { find, openPage } from "../test-support/page.ts";

const site = process.env.SITE ?? "exampleSite/public";

const fileOf = (address = ""): string => join(site, new URL(address, "https://example.com").pathname);
const jsonOf = (address?: string): unknown => JSON.parse(readFileSync(fileOf(address), "utf8"));

/** The data attributes of the first element on a page that has the one given. */
function settingsOn(t: TestContext, page: string, attribute: string): DOMStringMap {
  const html = readFileSync(fileOf(`${page}index.html`), "utf8");
  const [tag] = new RegExp(`<[^>]* ${attribute}=[^>]*>`).exec(html) ?? assert.fail(`${page} has no ${attribute}`);
  openPage(t, tag);
  return find(`[${attribute}]`).dataset;
}

/** Answers with the files of the site. Returns the paths of those that were fetched. */
async function serveSite(t: TestContext, reader?: string): Promise<() => string[]> {
  const script = await import(pathToFileURL(fileOf(reader)).href);
  answerImports(() => script);
  const requests = answerFetches(t, ({ href }) => new Response(readFileSync(fileOf(href))));
  return () => requests.map(({ url }) => new URL(url).pathname);
}

for (const page of ["/search/", "/fr/search/"]) {
  test(`the packed index of ${page} has the same pages as the JSON file`, async (t) => {
    const settings = settingsOn(t, page, "data-index-pages");
    const fetched = await serveSite(t, settings.indexReader);
    const pages = await openSearchIndex(settings).pagesWithText();
    assert.ok(pages.length);
    assert.deepEqual(pages, pagesFromJson(jsonOf(settings.index)));
    assert.deepEqual(fetched(), [settings.indexPages, settings.indexText]);
  });
}

test("the packed list of repositories has the same ones as the JSON file", async (t) => {
  const settings = settingsOn(t, "/packages/", "data-write-access-packed");
  const fetched = await serveSite(t, settings.writeAccessReader);
  const organizations = await fetchWriteAccess(settings, 0);
  assert.ok(organizations.length);
  assert.deepEqual(organizations, organizationsFromJson(jsonOf(settings.writeAccessSrc)));
  assert.deepEqual(fetched(), [settings.writeAccessPacked]);
});

test("the script that reads packed files cannot write them, which would make it larger", (t) => {
  const { indexReader } = settingsOn(t, "/search/", "data-index-reader");
  assert.ok(!readFileSync(fileOf(indexReader), "utf8").includes("initRoot"));
});
