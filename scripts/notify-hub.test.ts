// Feeds that have changed, from the files of a built site to the requests to their hub.

import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { readOptions, run } from "./notify-hub.ts";
import { folderWith, runScript } from "./test-support/folder.ts";
import { type Fetched, answerFetches } from "./test-support/network.ts";

const SITE = "https://example.com/blog";
const HUB = "https://hub.example/";

test("the options have defaults", () => {
  const defaults = { publicDir: "public", logFile: ".notified_feeds.json", timeoutMs: 30_000, dryRun: false };
  assert.deepEqual(readOptions([]), defaults);
  const options = ["--public-dir", " dist ", "--log=feeds.json", "--timeout-ms", "100", "--dry-run"];
  assert.deepEqual(readOptions(options), { publicDir: "dist", logFile: "feeds.json", timeoutMs: 100, dryRun: true });
  const refusals = {
    "--public-dir=": /^Error: --public-dir must not be empty$/,
    "--log= ": /^Error: --log must not be empty$/,
    "--timeout-ms=99": /of at least 100$/,
    "--unknown": /Unknown option/,
  };
  for (const [option, reason] of Object.entries(refusals)) assert.throws(() => readOptions([option]), reason);
});

test("the command shows its help", () => {
  const { status, stdout } = runScript("notify-hub.ts", "--help");
  assert.equal(status, 0);
  assert.match(stdout, /^Usage: node scripts\/notify-hub\.ts \[options\]\n/);
  assert.equal(readOptions(["-h"]), undefined);
});

/** An RSS feed with this address. An entry quotes another feed, with a hub of its own. */
const rss = (path: string, text = "", hub = `<atom:link href="${HUB}" rel="hub" />`): string =>
  `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0"><channel><title>Ice</title><link>${SITE}/</link>
<atom:link href="${SITE}${path}" rel="self" type="application/rss+xml" />${hub}
<item><title>Feeds</title><content:encoded><![CDATA[${text}
<atom:link href="https://other.example/index.xml" rel="self"/><atom:link href="https://other.example/hub" rel="hub"/>
]]></content:encoded></item></channel></rss>`;

const atom = (path: string, text = "", hub = `<link href="${HUB}" rel="hub"/>`): string =>
  `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom"><title>Ice</title><id>${SITE}/</id>
<link href="${SITE}${path}" rel="self" type="application/atom+xml"/>${hub}
<entry><title>Feeds</title><id>${SITE}/post/</id><content type="html"><![CDATA[${text}
<link href="https://other.example/atom.xml" rel="self"/><link href="https://other.example/hub" rel="hub"/>
]]></content></entry></feed>`;

const json = (path: string, hubs?: unknown): string =>
  JSON.stringify({ version: "https://jsonfeed.org/version/1.1", feed_url: SITE + path, hubs, items: [] });

const taken = (): Response => new Response(null, { status: 204 });

/** A built site with these files, and hubs that give these answers. */
function siteWith(t: TestContext, files: Record<string, string>, answer: (hub: URL) => Response = taken) {
  const folder = folderWith(t, files);
  const printed: Record<"log" | "error", string[]> = { log: [], error: [] };
  for (const method of ["log", "error"] as const) {
    t.mock.method(console, method, (line: string) => void printed[method].push(line));
  }
  const requests = answerFetches(t, answer);
  const log = join(folder, "cache/feeds.json");
  return {
    folder,
    printed,
    /** Runs the command, and returns its exit code. */
    notify: (...options: string[]) => run(["--public-dir", folder, "--log", log, ...options]),
    /** The feeds in the log. Without a log it is nothing. */
    logged: () => (existsSync(log) ? Object.keys(JSON.parse(readFileSync(log, "utf8"))) : undefined),
    /** What the hub was asked for since the last time. */
    asked: () => requests.splice(0),
  };
}

/** The addresses of the feeds in the requests to a hub, without the address of the site. */
const pathsIn = (requests: Fetched[]): string[] =>
  requests
    .flatMap(({ init }) => new URLSearchParams(String(init.body)).getAll("hub.url"))
    .map((address) => address.replace(SITE, ""))
    .sort();

test("the hub hears of each feed that is new or has changed", async (t) => {
  const hubs = [{ type: "WebSub", url: HUB }, { type: "rssCloud", url: "https://cloud.example/" }];
  const { asked, folder, logged, notify, printed } = siteWith(t, {
    "index.xml": rss("/index.xml"),
    "atom.xml": atom("/atom.xml"),
    "tags/snow/index.xml": rss("/tags/snow/index.xml"),
    "feed.json": json("/feed.json", hubs),
    // None of these is a feed with a hub and an address.
    "posts/index.xml": rss("/posts/index.xml", "", ""),
    "posts/atom.xml": atom("/posts/atom.xml", "", ""),
    "posts/feed.json": json("/posts/feed.json"),
    "tags/feed.json": json("/tags/feed.json", [{ type: "WebSub" }]).replace("feed_url", "url"),
    "sitemap.xml": `<urlset><url><loc>${SITE}/</loc></url></urlset>`,
    "index.json": "[]",
    "tsconfig.json": "{ // A comment\n}",
  });
  const feeds = ["/atom.xml", "/feed.json", "/index.xml", "/tags/snow/index.xml"];
  assert.equal(await notify(), 0);
  const requests = asked();
  assert.deepEqual(
    requests.map(({ url, init }) => [url, init.method, init.redirect]),
    [[HUB, "POST", "error"]],
  );
  assert.equal(new URLSearchParams(String(requests[0]?.init.body)).get("hub.mode"), "publish");
  assert.deepEqual(pathsIn(requests), feeds);
  assert.deepEqual(logged(), feeds.map((path) => SITE + path));

  assert.equal(await notify(), 0);
  assert.deepEqual(asked(), []);

  writeFileSync(join(folder, "index.xml"), rss("/index.xml", "A new article"));
  rmSync(join(folder, "tags/snow/index.xml"));
  assert.equal(await notify(), 0);
  assert.deepEqual(pathsIn(asked()), ["/index.xml"]);
  assert.deepEqual(logged(), [`${SITE}/atom.xml`, `${SITE}/feed.json`, `${SITE}/index.xml`]);
  assert.deepEqual(printed, {
    log: [
      "4 feed(s) name a hub, 4 of them are new or have changed.",
      `${HUB} took 4 feed(s).`,
      "4 feed(s) name a hub, 0 of them are new or have changed.",
      "3 feed(s) name a hub, 1 of them are new or have changed.",
      `${HUB} took 1 feed(s).`,
    ],
    error: [],
  });
});

test("a hub that refuses some feeds hears of them again in the next run", async (t) => {
  const numbers = Array.from({ length: 101 }, (_, index) => String(index).padStart(3, "0"));
  const files = Object.fromEntries(numbers.map((number) => [`${number}/index.xml`, rss(`/${number}/index.xml`)]));
  const answers = [taken(), new Response(" No such feed\n", { status: 400 }), taken()];
  const { asked, logged, notify, printed } = siteWith(t, files, () => answers.shift() ?? assert.fail());
  assert.equal(await notify(), 1);
  const requests = asked();
  assert.deepEqual(requests.map((request) => pathsIn([request]).length), [100, 1]);
  assert.deepEqual(printed.error, [`${HUB} did not take 1 feed(s): HTTP 400: No such feed`]);
  assert.equal(logged()?.length, 100);

  assert.equal(await notify(), 0);
  assert.deepEqual(pathsIn(asked()), pathsIn(requests.slice(1)));
  assert.equal(logged()?.length, 101);
});

test("a feed can have several hubs, and each of them has to take it", async (t) => {
  const hub = (address: string): string => `<atom:link href="${address}" rel="hub" />`;
  const files = { "a.xml": rss("/a.xml", "", hub(HUB) + hub("https://down.example/")), "b.xml": rss("/b.xml") };
  const { logged, notify, printed } = siteWith(t, files, ({ href }) => {
    return href === HUB ? taken() : new Response(null, { status: 503 });
  });
  assert.equal(await notify(), 1);
  assert.deepEqual(printed.error, ["https://down.example/ did not take 1 feed(s): HTTP 503"]);
  assert.deepEqual(logged(), [`${SITE}/b.xml`]);
});

test("a dry run only lists the feeds", async (t) => {
  const { asked, logged, notify, printed } = siteWith(t, { "index.xml": rss("/index.xml") });
  assert.equal(await notify("--dry-run"), 0);
  assert.deepEqual(printed.log, ["1 feed(s) name a hub, 1 of them are new or have changed.", `${SITE}/index.xml`]);
  assert.deepEqual([asked(), logged()], [[], undefined]);
});

test("a site without a hub gets no log", async (t) => {
  const { asked, logged, notify, printed } = siteWith(t, { "index.xml": rss("/index.xml", "", "") });
  assert.equal(await notify(), 0);
  assert.deepEqual(printed.log, ["0 feed(s) name a hub, 0 of them are new or have changed."]);
  assert.deepEqual([asked(), logged()], [[], undefined]);
});
