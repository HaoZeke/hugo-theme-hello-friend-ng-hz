// Previews of the pages of other sites, from the links in a built site to the data file.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { fetchLinkPreviews, readOptions, report, run } from "./fetch-link-previews.ts";
import type { Lookup } from "./lib/public-address.ts";
import { folderWith, runScript } from "./test-support/folder.ts";
import { answerFetches } from "./test-support/network.ts";

const SITE = "https://example.org";
const NOW = Date.UTC(2026, 11, 23);
const DAY = 86_400_000;

test("the options have defaults, and the environment names the site", () => {
  assert.deepEqual(readOptions([], { SITE_URL: " https://example.org/ " }), {
    publicDir: "public",
    siteUrl: SITE,
    dataFile: "data/link_previews.json",
    skip: [],
    maxLinks: 100,
    hostDelayMs: 1000,
    maxDurationMs: 300_000,
    timeoutMs: 10_000,
  });
});

test("options come before the environment, and 0 stands for no limit", () => {
  const files = "--public-dir=dist --site-url https://example.org/blog/ --data=links.json --skip A.example,,b.example";
  const limits = "--max-links=0 --host-delay-ms 0 --max-duration-ms=0 --timeout-ms 5000";
  assert.deepEqual(readOptions(`${files} ${limits}`.split(" "), { SITE_URL: "https://other.example" }), {
    publicDir: "dist",
    siteUrl: "https://example.org/blog",
    dataFile: "links.json",
    skip: ["a.example", "b.example"],
    maxLinks: Infinity,
    hostDelayMs: 0,
    maxDurationMs: Infinity,
    timeoutMs: 5000,
  });
});

test("an option that is unknown or has an unusable value is refused", () => {
  const refusals = {
    "--site-url=example.org": /^Error: Invalid --site-url: example\.org$/,
    "--site-url= ": /--site-url \(or SITE_URL\) is required\.$/,
    "--public-dir= ": /--public-dir must not be empty$/,
    "--data= ": /--data must not be empty$/,
    "--max-links=-1": /--max-links must be a whole number of at least 0$/,
    "--host-delay-ms=0.5": /--host-delay-ms must be a whole number of at least 0$/,
    "--max-duration-ms=1e3": /--max-duration-ms must be a whole number of at least 0$/,
    "--timeout-ms=99": /--timeout-ms must be a whole number of at least 100$/,
    "--unknown": /Unknown option/,
  };
  for (const [option, reason] of Object.entries(refusals)) {
    assert.throws(() => readOptions([option], { SITE_URL: SITE }), reason, option);
  }
});

const publicDns: Lookup = async () => [{ address: "93.184.216.34", family: 4 }];

/** An answer with a page. */
const html = (content: string, status = 200) =>
  new Response(content, { status, headers: { "Content-Type": "text/html; charset=utf-8" } });

const redirect = (location: string) => new Response(null, { status: 301, headers: { Location: location } });

/** An article whose links can have a preview. */
const article = (content: string, lang = "en") =>
  `<html lang="${lang}"><script src="/js/link-previews.1a2b.js"></script><main class="post-content">${content}</main>`;

const linksTo = (...addresses: string[]) => addresses.map((address) => `<a href="${address}">Link</a>`).join(" ");

/** A built site with these pages, and what its data file already has. `answer` gets the address of each request. */
function siteWith(
  t: TestContext,
  pages: Record<string, string>,
  answer: (address: string) => Response,
  entries: Record<string, object> = {},
) {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const files = Object.entries(pages).map(([name, page]) => [`public/${name}/index.html`, page]);
  const folder = folderWith(t, { ...Object.fromEntries(files), "previews.json": JSON.stringify(entries) });
  const file = join(folder, "previews.json");
  const requests = answerFetches(t, ({ href }) => answer(href));
  const warn = t.mock.method(console, "warn", () => {});
  const defaults = ["--site-url", SITE, "--public-dir", join(folder, "public"), "--data", file, "--host-delay-ms", "0"];
  return {
    requests,
    asked: () => requests.map(({ url }) => url).sort(),
    warnings: () => warn.mock.calls.map((call) => String(call.arguments[0])).sort(),
    saved: (): Record<string, object> => JSON.parse(readFileSync(file, "utf8")),
    lines: () => readFileSync(file, "utf8").split("\n"),
    /** Asks about the links, and returns those parts of the summary that are not 0. */
    ask: async (options: string[] = [], services: Parameters<typeof fetchLinkPreviews>[1] = {}) => {
      const all = readOptions([...defaults, ...options], {}) ?? assert.fail();
      const summary = await fetchLinkPreviews(all, { fetch, lookup: publicDns, ...services });
      return Object.fromEntries(Object.entries(summary).filter(([, value]) => value && String(value)));
    },
  };
}

test("each link to another site is asked once, when it can have a preview", async (t) => {
  const pages = {
    "posts/ice": article(`
      <a href="https://a.example/ice?x=1&amp;y=2#melting">Ice</a> <a href="https://a.example/ice?x=1&amp;y=2">Again</a>
      <a href=" HTTP://B.example/Snow ">Snow</a> <a href="//example.org/about/">This site</a> <a href="/a/">Here</a>
      <a href="https://example.org/about/">This site</a> <a href="#part">This page</a> <a href="https://[">Broken</a>
      <a href="mailto:me@c.example">Mail</a> <a href="https://me@c.example/">With a name</a> <a>None</a>
      <a href="https://c.example/picture"><img src="/a.png" alt="A picture"></a>
      <pre><a href="https://c.example/code">Code</a></pre>
      <p data-no-preview><a href="https://c.example/none">Without a preview</a></p>
      <a href="https://www.skipped.example/">Skipped</a> <a href="https://notskipped.example/">Not skipped</a>`),
    "posts/bundled": `<html lang="en"><script defer src="/js/article-defer-a1b2c3d4e5f6.9999.js" data-link-previews></script><main class="post-content"><a href="https://d.example/bundled">Bundled</a></main>`,
    "posts/off": `<main class="post-content">${linksTo("https://c.example/off")}</main>`,
    tags: `<script src="/js/link-previews.1a2b.js"></script><nav>${linksTo("https://c.example/menu")}</nav>`,
  };
  const { ask, asked, saved } = siteWith(t, pages, () => html("<title>Water</title>"));
  assert.deepEqual(await ask(["--skip", "skipped.example"]), { links: 4, asked: 4, withPreview: 4 });
  assert.deepEqual(asked(), [
    "http://b.example/Snow",
    "https://a.example/ice?x=1&y=2",
    "https://d.example/bundled",
    "https://notskipped.example/",
  ]);
  // The template looks for the addresses as the page has them.
  const addresses = [
    "HTTP://B.example/Snow",
    "https://a.example/ice?x=1&y=2",
    "https://d.example/bundled",
    "https://notskipped.example/",
  ];
  assert.deepEqual(Object.keys(saved()), addresses);
});

test("each answer has a line of its own in the data file, and what is there stays", async (t) => {
  const pages = { "posts/a": article(linksTo("https://b.example/", "https://a.example/")) };
  const entries = { "https://c.example/": { title: "Of an old link" }, "https://a.example/": { title: "By hand" } };
  const page = '<html lang="de"><title>Eis</title><meta name="description" content="Alles über Eis.">';
  const { ask, asked, lines } = siteWith(t, pages, () => html(page), entries);
  assert.deepEqual(await ask(), { links: 2, asked: 1, withPreview: 1 });
  assert.deepEqual(asked(), ["https://b.example/"]);
  assert.deepEqual(lines(), [
    "{",
    '  "https://a.example/": {"title":"By hand"},',
    '  "https://b.example/": {"title":"Eis","text":"Alles über Eis.","lang":"de","asked":"2026-12-23"},',
    '  "https://c.example/": {"title":"Of an old link"}',
    "}",
    "",
  ]);
  assert.deepEqual(await ask(), { links: 2 });
});

test("the registry of a DOI is asked about papers", async (t) => {
  const papers = {
    "https://doi.org/10.1021/ja01315a102": "https://doi.org/10.1021/ja01315a102",
    "http://dx.doi.org/10.1021/ja01315a103": "https://doi.org/10.1021/ja01315a103",
    "https://arxiv.org/abs/2001.00001v2": "https://doi.org/10.48550/arXiv.2001.00001",
    "https://www.arxiv.org/pdf/cond-mat/0001001.pdf": "https://doi.org/10.48550/arXiv.cond-mat/0001001",
  };
  const list = "https://arxiv.org/list/cond-mat/new";
  const work = { title: "The structure of ice", author: [{ given: "Linus", family: "Pauling" }] };
  const { ask, requests, saved } = siteWith(
    t,
    { "posts/a": article(linksTo(...Object.keys(papers), list)) },
    (address) => {
      if (address === list) return html("<title>New papers</title>");
      return Response.json(work, { headers: { "Content-Type": "application/vnd.citationstyles.csl+json" } });
    },
  );
  assert.deepEqual(await ask(), { links: 5, asked: 5, withPreview: 5 });
  const acceptedAt = (address: string) =>
    new Headers(requests.find(({ url }) => url === address)?.init.headers).get("Accept");
  for (const [link, address] of Object.entries(papers)) {
    assert.match(acceptedAt(address) ?? "", /^application\/vnd\.citationstyles\.csl\+json,/, address);
    assert.deepEqual(saved()[link], { title: work.title, details: "Linus Pauling", asked: "2026-12-23" });
  }
  assert.match(acceptedAt(list) ?? "", /^text\/html,/);
});

test("a site learns who asks, and in which language", async (t) => {
  const pages = {
    "a/ice": article(linksTo("https://a.example/")),
    "de/eis": article(linksTo("https://b.example/"), "de"),
    none: article(linksTo("https://c.example/"), ""),
  };
  const { ask, requests } = siteWith(t, pages, () => html("<title>Water</title>"));
  await ask();
  const languages = requests.map(({ url, init }) => [url, new Headers(init.headers).get("Accept-Language")]);
  assert.deepEqual(Object.fromEntries(languages), {
    "https://a.example/": "en, en;q=0.5",
    "https://b.example/": "de, en;q=0.5",
    "https://c.example/": "en;q=0.5",
  });
  const agent = new Headers(requests[0]?.init.headers).get("User-Agent");
  assert.equal(agent, "hello-friend-ng-hz-link-previews/1.0 (+https://example.org)");
});

test("a page that only leads to another one has the preview of that, when it is the last one", async (t) => {
  const leadTo = (address: string) => html(`<meta http-equiv="refresh" content="0; url=${address}">`);
  const { ask, asked, saved } = siteWith(
    t,
    { "posts/a": article(linksTo("https://old.example/", "https://loop.example/")) },
    (address) => {
      if (address === "https://new.example/") return html("<title>Water</title>");
      return leadTo(address === "https://old.example/" ? "https://new.example/" : address);
    },
  );
  assert.deepEqual(await ask(), { links: 2, asked: 2, withPreview: 1 });
  const times = (host: string): number => asked().filter((address) => address === `https://${host}.example/`).length;
  assert.deepEqual(["old", "new", "loop"].map(times), [1, 1, 2]);
  assert.deepEqual(saved(), {
    "https://loop.example/": { asked: "2026-12-23" },
    "https://old.example/": { title: "Water", asked: "2026-12-23" },
  });
});

test("a link leads nowhere when its page is missing, or is only the front page of its site", async (t) => {
  const answers: Record<string, () => Response> = {
    "https://a.example/missing": () => html("<title>Water</title>", 404),
    "https://b.example/gone": () => html("", 410),
    "https://c.example/named": () => html("<title>404 Not Found</title>"),
    "https://d.example/found": () => html("<title>Page not found · GitHub Pages</title>"),
    "https://e.example/old": () => redirect("https://www.e.example/"),
    "https://www.e.example/": () => html("<title>Water</title>"),
    "https://f.example/": () => redirect("https://www.f.example/"),
    "https://www.f.example/": () => html("<title>Water</title>"),
    "https://g.example/short": () => redirect("https://www.f.example/"),
  };
  const links = Object.keys(answers).filter((address) => !address.includes("www."));
  const { ask, saved } = siteWith(
    t,
    { "posts/a": article(linksTo(...links)) },
    (address) => answers[address]?.() ?? assert.fail(address),
  );
  const gone = links.slice(0, 5);
  const page = join("posts", "a", "index.html");
  const summary = { links: 7, asked: 7, withPreview: 2, gone: gone.map((link) => `${link} in ${page}`) };
  assert.deepEqual(await ask(), summary);
  const nowhere = Object.entries(saved()).filter(([, entry]) => "gone" in entry);
  assert.deepEqual(nowhere, gone.map((link) => [link, { gone: true, asked: "2026-12-23" }]));
  // The next run does not ask again, but still says so.
  assert.deepEqual(await ask(), { links: 7, gone: summary.gone });
});

test("a page that says nothing about itself is not asked again", async (t) => {
  const answers: Record<string, Response> = {
    "https://a.example/paper.pdf": new Response("%PDF", { headers: { "Content-Type": "application/pdf" } }),
    "https://b.example/file": new Response("file"),
    "https://c.example/private": html("<title>Sign in · A forge</title>"),
    "https://d.example/untitled": html("<p>Text</p>"),
  };
  const { ask, saved } = siteWith(
    t,
    { "posts/a": article(linksTo(...Object.keys(answers))) },
    (address) => answers[address] ?? assert.fail(address),
  );
  assert.deepEqual(await ask(), { links: 4, asked: 4 });
  assert.deepEqual(Object.values(saved()), Array(4).fill({ asked: "2026-12-23" }));
  t.mock.timers.setTime(NOW + 400 * DAY);
  assert.deepEqual(await ask(), { links: 4 });
});

test("a warning names each page that gave no answer", async (t) => {
  const links = ["down", "refuses", "private", "cut"].map((name) => `https://${name}.example/`);
  const { ask, saved, warnings } = siteWith(t, { "posts/a": article(linksTo(...links)) }, (address) => {
    if (address.includes("refuses")) return html("<title>Just a moment...</title>");
    if (address.includes("cut")) throw new Error("The connection was cut");
    return html("", 503);
  });
  const lookup: Lookup = async (host) => [
    { address: host === "private.example" ? "10.0.0.5" : "93.184.216.34", family: 4 },
  ];
  assert.deepEqual(await ask([], { lookup }), { links: 4, asked: 4, failed: 4 });
  assert.deepEqual(warnings(), [
    "No preview for https://cut.example/: The connection was cut",
    "No preview for https://down.example/: https://down.example/ answered with status 503",
    "No preview for https://private.example/: Blocked non-public resolved IP for private.example: 10.0.0.5",
    'No preview for https://refuses.example/: https://refuses.example/ answered with "just a moment..."',
  ]);
  assert.deepEqual(Object.values(saved()), Array(4).fill({ asked: "2026-12-23", failed: 1 }));
});

test("a host with too many requests gets no more of them in the same run", async (t) => {
  const links = ["https://busy.example/1", "https://busy.example/2", "https://busy.example/3", "https://a.example/"];
  const { ask, asked, warnings } = siteWith(t, { "posts/a": article(linksTo(...links)) }, (address) => {
    return address.includes("busy") ? html("", 429) : html("<title>Water</title>");
  });
  assert.deepEqual(await ask(), { links: 4, asked: 4, withPreview: 1, failed: 3 });
  assert.deepEqual(asked(), ["https://a.example/", "https://busy.example/1"]);
  assert.equal(warnings()[1], "No preview for https://busy.example/2: busy.example has had too many requests");
  t.mock.timers.setTime(NOW + DAY);
  await ask();
  assert.deepEqual(asked(), ["https://a.example/", "https://busy.example/1", "https://busy.example/1"]);
});

test("a page without an answer waits longer each time, and a missing one for a month", async (t) => {
  const { ask } = siteWith(
    t,
    { "posts/a": article(linksTo("https://down.example/", "https://missing.example/")) },
    (address) => html("", address.includes("down") ? 503 : 404),
  );
  const days: Record<"failed" | "gone", number[]> = { failed: [], gone: [] };
  for (let day = 0; day < 100; day += 0.5) {
    t.mock.timers.setTime(NOW + day * DAY);
    const { asked = 0, failed = 0 } = await ask();
    if (failed) days.failed.push(day);
    if (Number(asked) > Number(failed)) days.gone.push(day);
  }
  assert.deepEqual(days, { failed: [0, 1, 3, 7, 15, 31, 61, 91], gone: [0, 30, 60, 90] });
});

test("a run has a limited number of links, and the new ones come first", async (t) => {
  const links = ["https://failed.example/", "https://a.example/", "https://b.example/"];
  const entries = { "https://failed.example/": { asked: "2026-12-01", failed: 1 } };
  const { ask, asked } = siteWith(
    t,
    { "posts/a": article(linksTo(...links)) },
    () => html("<title>Water</title>"),
    entries,
  );
  assert.deepEqual(await ask(["--max-links", "2"]), { links: 3, asked: 2, withPreview: 2, waiting: 1 });
  assert.deepEqual(asked(), ["https://a.example/", "https://b.example/"]);
  assert.deepEqual(await ask(["--max-links", "2"]), { links: 3, asked: 1, withPreview: 1 });
});

test("a run ends at its deadline, and what it has not asked waits for the next one", async (t) => {
  const links = [1, 2, 3, 4].map((number) => `https://a.example/${number}`);
  const { ask, saved, warnings } = siteWith(t, { "posts/a": article(linksTo(...links)) }, (address) => {
    t.mock.timers.setTime(Date.now() + 400);
    return address.endsWith("3") ? html("", 503) : html("<title>Water</title>");
  });
  const summary = await ask(["--max-duration-ms", "1000"]);
  assert.deepEqual(summary, { links: 4, asked: 2, withPreview: 2, waiting: 2 });
  assert.deepEqual(Object.keys(saved()), links.slice(0, 2));
  assert.deepEqual(warnings(), []);
});

test("there is time between two requests to the same host", async (t) => {
  const waits: number[] = [];
  const delay = async (ms: number) => {
    waits.push(ms);
    t.mock.timers.setTime(Date.now() + ms);
  };
  const { ask } = siteWith(t, { "posts/a": article(linksTo("https://a.example/1", "https://a.example/2")) }, () => {
    t.mock.timers.setTime(Date.now() + 20);
    return html("<title>Water</title>");
  });
  await ask(["--host-delay-ms", "50"], { delay });
  assert.deepEqual(waits, [30]);
});

test("without new links no file is written, and without a place for the file nobody is asked", async (t) => {
  const { ask, asked } = siteWith(t, { "posts/a": article(linksTo("https://a.example/")) }, () => assert.fail());
  const folder = folderWith(t, { file: "", "list.json": "[]", "broken.json": "{" });
  await ask(["--public-dir", folder, "--data", join(folder, "data/previews.json")]);
  assert.ok(!existsSync(join(folder, "data/previews.json")));
  await assert.rejects(ask(["--data", join(folder, "file/previews.json")]), { code: "EEXIST" });
  await assert.rejects(ask(["--data", join(folder, "list.json")]), /list\.json must have an object in it$/);
  await assert.rejects(ask(["--data", join(folder, "broken.json")]), /JSON/);
  assert.deepEqual(asked(), []);
});

test("the command shows its help, and says what it did", async (t) => {
  const { status, stdout } = runScript("fetch-link-previews.ts", "--help");
  assert.equal(status, 0);
  assert.match(stdout, /^Usage: node scripts\/fetch-link-previews\.ts \[options\]\n/);
  assert.equal(readOptions(["-h"], {}), undefined);

  const log = t.mock.method(console, "log", () => {});
  const folder = folderWith(t);
  assert.equal(await run(["--public-dir", folder, "--data", join(folder, "a.json")], { SITE_URL: SITE }), 0);
  assert.match(String(log.mock.calls[0]?.arguments[0]), /^Link previews: 0 link\(s\) to other sites, asked about 0,/);
  const gone = ["https://a.example/ in posts/a/index.html"];
  assert.equal(
    report({ links: 1, asked: 2, withPreview: 3, failed: 4, waiting: 5, gone }),
    "Link previews: 1 link(s) to other sites, asked about 2, got a preview for 3 and no answer for 4; " +
      "5 wait for the next run.\nLeads nowhere: https://a.example/ in posts/a/index.html",
  );
});
