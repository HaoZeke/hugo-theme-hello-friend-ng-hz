// DOIs, from the answers of Rogue Scholar and other archives to the data file of a site.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { readOptions, run } from "./fetch-dois.ts";
import { folderWith, runScript } from "./test-support/folder.ts";
import { answerFetches } from "./test-support/network.ts";

const SITE = "https://example.com/blog";
const BLOG = { slug: "ice", metadata: { website: `${SITE}/` } };
const ORCID = "0000-0002-1825-0097";

test("the command needs the address of the site, and the other options have defaults", () => {
  const service = "https://rogue-scholar.org";
  const defaults = { service, orcid: "", dataFile: "data/dois.json", timeoutMs: 60_000 };
  assert.deepEqual(readOptions([], { SITE_URL: `${SITE}/` }), { siteUrl: SITE, ...defaults });
  const options = ["--site-url", " https://ice.example ", "--data=dois.json", "--timeout-ms", "100"];
  const wanted = { siteUrl: "https://ice.example", dataFile: "dois.json", timeoutMs: 100 };
  assert.deepEqual(readOptions(options, { SITE_URL: SITE }), { ...defaults, ...wanted });
  const archive = ["--service=https://archive.example/", "--orcid", ` ${ORCID} `];
  assert.deepEqual(readOptions(archive, { SITE_URL: SITE }), {
    ...defaults,
    siteUrl: SITE,
    service: "https://archive.example",
    orcid: ORCID,
  });
  const refusals = {
    "--site-url=": /\(or SITE_URL\) is required\.$/,
    "--site-url=ice.example": /Invalid --site-url: ice\.example$/,
    "--service=archive.example": /Invalid --service: archive\.example$/,
    "--orcid=0000-0002-1825": /Invalid --orcid: 0000-0002-1825$/,
    "--data= ": /must not be empty$/,
    "--timeout-ms=99": /of at least 100$/,
    "--unknown": /Unknown option/,
  };
  for (const [option, reason] of Object.entries(refusals)) {
    assert.throws(() => readOptions([option], option.startsWith("--site-url") ? {} : { SITE_URL: SITE }), reason);
  }
});

test("the command shows its help", () => {
  const { status, stdout } = runScript("fetch-dois.ts", "--help");
  assert.equal(status, 0);
  assert.match(stdout, /^Usage: node scripts\/fetch-dois\.ts \[options\]\n/);
  assert.equal(readOptions(["-h"], {}), undefined);
});

/** An article as the service has it. It has a DOI for this version of the text, and one for all versions. */
const article = (number: number, ...addresses: string[]) => ({
  pids: { doi: { identifier: `10.59350/${number}` } },
  parent: { pids: { doi: { identifier: `10.59350/all-${number}` } } },
  metadata: {
    identifiers: [
      { scheme: "guid", identifier: `${SITE}/guid/${number}` },
      ...addresses.map((identifier) => ({ scheme: "url", identifier })),
    ],
  },
});

const list = (hits: unknown[]) => Response.json({ hits: { hits, total: hits.length } });

/** The service with these articles, the newest first, and a site with this data file. */
function serviceWith(t: TestContext, articles: unknown[], file?: string, blogs: unknown[] = [BLOG]) {
  const folder = folderWith(t, file === undefined ? {} : { "data/dois.json": file });
  const printed: Record<"log" | "error", string[]> = { log: [], error: [] };
  for (const method of ["log", "error"] as const) {
    t.mock.method(console, method, (line: string) => void printed[method].push(line));
  }
  const requests = answerFetches(t, ({ pathname, searchParams }) => {
    if (pathname === "/api/communities") return list(blogs);
    const [page, size] = ["page", "size"].map((name) => Number(searchParams.get(name)));
    if (!page || !size) return assert.fail("The service needs the number of a page");
    return list(articles.slice((page - 1) * size, page * size));
  });
  const path = join(folder, "data/dois.json");
  return {
    printed,
    requests,
    /** Asks the service, and returns the exit code. */
    update: (...options: string[]) => run(["--site-url", SITE, "--data", path, ...options], {}),
    /** The data file as text. Without a file it is nothing. */
    file: () => (existsSync(path) ? readFileSync(path, "utf8") : undefined),
    /** What the service was asked for since the last time. */
    asked: () => requests.splice(0).map(({ url }) => Object.fromEntries(new URL(url).searchParams)),
  };
}

test("a page gets the DOI of its article, by the path of the page on the site", async (t) => {
  const { file, printed, requests, update } = serviceWith(t, [
    article(9, "https://other.example/blog/posts/d", "https://example.com/blogger/d", SITE, `${SITE}/?p=9`, "ice", ""),
    article(3, `${SITE}/posts/c`),
    article(2, "http://www.example.com/blog/posts/b/"),
    article(1, `${SITE}/posts/a`, `${SITE}/notes/caf\u00E9/`),
    { ...article(0, `${SITE}/posts/none`), pids: {} },
    { pids: article(0).pids },
    null,
  ]);
  assert.equal(await update(), 0);
  assert.deepEqual(printed, { log: ['Rogue Scholar has the blog as "ice": 4 new DOI(s), 0 known before.'], error: [] });
  assert.equal(
    file(),
    `{
  "/notes/caf%C3%A9": "10.59350/1",
  "/posts/a": "10.59350/1",
  "/posts/b": "10.59350/2",
  "/posts/c": "10.59350/3"
}
`,
  );
  const blogs = { q: String.raw`metadata.website:("${SITE}" OR https\:\/\/example.com\/blog\/*)` };
  const query = { q: 'parent.communities.entries.slug:("ice")', sort: "newest", page: "1", size: "25" };
  assert.deepEqual(
    requests.map(({ url, init }) => [url, init.redirect]),
    [
      [`communities?${new URLSearchParams(blogs)}`, "error"],
      [`records?${new URLSearchParams(query)}`, "error"],
    ].map(([address, redirect]) => [`https://rogue-scholar.org/api/${address}`, redirect]),
  );
});

test("a part of the site can be a blog there, such as a category", async (t) => {
  const blogs = [
    { slug: "other", metadata: { website: "https://example.com/blogger" } },
    { slug: "ice", metadata: { website: `${SITE}/categories/ice/` } },
    { slug: "snow", metadata: { website: `${SITE}/snow.html` } },
  ];
  const { asked, file, printed, update } = serviceWith(t, [article(1, `${SITE}/posts/a`)], undefined, blogs);
  assert.equal(await update(), 0);
  assert.equal(asked()[1]?.q, 'parent.communities.entries.slug:("ice" OR "snow")');
  const message = 'Rogue Scholar has the blog as "ice" and "snow": 1 new DOI(s), 0 known before.';
  assert.deepEqual(printed, { log: [message], error: [] });
  assert.deepEqual(JSON.parse(file() ?? ""), { "/posts/a": "10.59350/1" });
});

test("another archive is asked for the records of the author", async (t) => {
  const { file, printed, requests, update } = serviceWith(t, [
    article(3, "https://other.example/data"),
    article(2, `${SITE}/posts/b/`),
    article(1),
  ]);
  const options = ["--service=https://archive.example", "--orcid", ORCID];
  assert.equal(await update(...options), 0);
  const message = `archive.example has the records of ${ORCID}: 1 new DOI(s), 0 known before.`;
  assert.deepEqual(printed, { log: [message], error: [] });
  assert.deepEqual(JSON.parse(file() ?? ""), { "/posts/b": "10.59350/2" });
  const q = `metadata.creators.person_or_org.identifiers.identifier:"${ORCID}"`;
  const query = new URLSearchParams({ q, sort: "newest", page: "1", size: "25" });
  assert.deepEqual(requests.map(({ url }) => url), [`https://archive.example/api/records?${query}`]);
});

test("the service is asked for older articles as long as there is something new", async (t) => {
  const articles = Array.from({ length: 60 }, (_, index) => article(60 - index, `${SITE}/posts/${60 - index}`));
  const { asked, file, printed, update } = serviceWith(t, articles);
  const pages = async () => {
    assert.equal(await update(), 0);
    return asked().flatMap(({ page }) => page ?? []);
  };
  assert.deepEqual(await pages(), ["1", "2", "3"]);
  assert.equal(Object.keys(JSON.parse(file() ?? "")).length, 60);

  articles.unshift(article(61, `${SITE}/posts/61`));
  assert.deepEqual(await pages(), ["1", "2"]);
  assert.equal(JSON.parse(file() ?? "")["/posts/61"], "10.59350/61");
  assert.deepEqual(await pages(), ["1"]);
  assert.deepEqual(
    printed.log.map((line) => line.split(": ")[1]),
    ["60 new DOI(s), 0 known before.", "1 new DOI(s), 60 known before.", "0 new DOI(s), 61 known before."],
  );
});

test("an article with several versions has the DOI of the newest one", async (t) => {
  const { file, update } = serviceWith(t, [article(2, `${SITE}/posts/a`), article(1, `${SITE}/posts/a/`)]);
  for (let run = 1; run <= 2; run += 1) {
    assert.equal(await update(), 0);
    assert.deepEqual(JSON.parse(file() ?? ""), { "/posts/a": "10.59350/2" });
  }
});

test("the file is written only when there is something new, and keeps what it has", async (t) => {
  const articles = [article(1, `${SITE}/posts/a`)];
  const before = '{ "/posts/gone": "10.59350/0", "/posts/a": "10.59350/1" }';
  const { file, update } = serviceWith(t, articles, before);
  assert.equal(await update(), 0);
  assert.equal(file(), before);
  articles.unshift(article(2, `${SITE}/posts/b`));
  assert.equal(await update(), 0);
  const added = { "/posts/b": "10.59350/2" };
  assert.deepEqual(JSON.parse(file() ?? ""), { ...JSON.parse(before), ...added });
});

test("a blog that is not registered gets no file", async (t) => {
  const others = [{ slug: "snow", metadata: { website: "https://example.com/blogger" } }, { slug: "rain" }];
  const { file, printed, requests, update } = serviceWith(t, [article(1, `${SITE}/posts/a`)], undefined, others);
  assert.equal(await update(), 0);
  const message = `Rogue Scholar has no blog on ${SITE}, so there are no DOIs to fetch.`;
  assert.deepEqual(printed, { log: [message], error: [] });
  assert.equal(requests.length, 1);
  assert.equal(file(), undefined);
});

test("when the service fails, the command says why, and the file stays", async (t) => {
  const failures: [Response | Error, RegExp][] = [
    [new Response("", { status: 503 }), /^DOI fetch failed: rogue-scholar\.org returned HTTP 503$/],
    [new Response("<html>"), /^DOI fetch failed: .*JSON/],
    [Response.json({ hits: {} }), /^DOI fetch failed: the answer of rogue-scholar\.org has no list in it$/],
    [new Response(new Uint8Array(50 * 1024 * 1024 + 1)), /^DOI fetch failed: the answer .* is too long$/],
    [new Error("No route"), /^DOI fetch failed: No route$/],
  ];
  const { file, printed, update } = serviceWith(t, [], "{}");
  for (const [answer, message] of failures) {
    // The blog is found, and then its articles are not.
    answerFetches(t, ({ pathname }) => {
      if (pathname === "/api/communities") return list([BLOG]);
      if (answer instanceof Error) throw answer;
      return answer;
    });
    assert.equal(await update(), 1);
    assert.match(printed.error.at(-1) ?? "", message);
    assert.equal(file(), "{}");
  }
});

test("a data file with something else in it stays as it is", async (t) => {
  const { file, printed, requests, update } = serviceWith(t, [article(1, `${SITE}/posts/a`)], "[]");
  assert.equal(await update(), 1);
  assert.match(printed.error[0] ?? "", /dois\.json must have an object in it$/);
  assert.deepEqual([file(), requests.length], ["[]", 0]);
});
