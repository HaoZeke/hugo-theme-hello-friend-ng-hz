// Sending webmentions, from the links in a built site to the requests, the log and the summary.

import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { type TestContext, test } from "node:test";
import { type Lookup, codedError } from "./lib/public-address.ts";
import { articlesIn, readOptions, report, run, sendWebmentions } from "./send-webmentions.ts";
import { folderWith, runScript } from "./test-support/folder.ts";
import { type Fetched, answerFetches } from "./test-support/network.ts";

const SITE = "https://example.org";
const NOW = Date.UTC(2026, 11, 21);
const DAY = 86_400_000;

test("the options have defaults, and the environment names the site", () => {
  assert.deepEqual(readOptions([], { SITE_URL: " https://example.org/ " }), {
    publicDir: "public",
    siteUrl: SITE,
    sections: ["posts", "snippets"],
    logFile: ".sent_webmentions.log",
    maxTargets: 50,
    maxPerHost: 10,
    hostDelayMs: 250,
    maxDurationMs: 300_000,
    timeoutMs: 10_000,
    dryRun: false,
  });
});

test("options come before the environment", () => {
  const folders = "--public-dir=dist --site-url https://example.org/blog/ --sections=posts,/notes/ --log .sent.log";
  const limits = "--max-targets=10 --max-per-host 3 --host-delay-ms=0 --max-duration-ms=60000 --timeout-ms 5000";
  assert.deepEqual(readOptions(`${folders} ${limits} --dry-run`.split(" "), { SITE_URL: "https://other.example" }), {
    publicDir: "dist",
    siteUrl: "https://example.org/blog",
    sections: ["posts", "notes"],
    logFile: ".sent.log",
    maxTargets: 10,
    maxPerHost: 3,
    hostDelayMs: 0,
    maxDurationMs: 60_000,
    timeoutMs: 5000,
    dryRun: true,
  });
});

test("an option that is unknown or has an unusable value is refused", () => {
  const refusals = {
    "--site-url=ftp://example.org": /^Error: Invalid --site-url: ftp:\/\/example\.org$/,
    "--site-url=example.org": /Invalid --site-url/,
    "--site-url=https://me@example.org": /Invalid --site-url/,
    "--site-url=https://example.org/?a=1": /Invalid --site-url/,
    "--site-url=https://example.org/#top": /Invalid --site-url/,
    "--site-url=https://example.org/?": /Invalid --site-url/,
    "--site-url= ": /--site-url \(or SITE_URL\) is required\.$/,
    "--public-dir= ": /--public-dir must not be empty$/,
    "--sections=/,": /--sections must contain at least one section$/,
    "--log= ": /--log must not be empty$/,
    "--max-targets=0": /--max-targets must be a whole number of at least 1$/,
    "--max-per-host=-1": /--max-per-host must be a whole number of at least 0$/,
    "--host-delay-ms=0.5": /--host-delay-ms must be a whole number of at least 0$/,
    "--max-duration-ms=1e3": /--max-duration-ms must be a whole number of at least 0$/,
    "--timeout-ms=99": /--timeout-ms must be a whole number of at least 100$/,
    "--unknown": /Unknown option/,
  };
  for (const [option, reason] of Object.entries(refusals)) {
    assert.throws(() => readOptions([option], { SITE_URL: SITE }), reason, option);
  }
});

test("the command shows its help, and fails without the address of the site", async (t) => {
  const { status, stdout } = runScript("send-webmentions.ts", "--help");
  assert.equal(status, 0);
  assert.match(stdout, /^Usage: node scripts\/send-webmentions\.ts \[options\]\n/);
  assert.equal(readOptions(["-h"], {}), undefined);
  t.mock.method(console, "error", () => {});
  assert.equal(await run([], {}), 1);
});

/** The articles in the posts of a site. Each page has the name of its folder. */
function articlesOf(t: TestContext, pages: Record<string, string>, siteUrl = SITE) {
  const files = Object.entries(pages).map(([folder, html]) => [`${folder}/index.html`, html]);
  return articlesIn(folderWith(t, Object.fromEntries(files)), siteUrl, ["posts"]);
}

test("an article links to the pages of other sites, each of them once", (t) => {
  const page = `
    <header><a href="https://header.example/">Header</a></header>
    <article class="h-entry">
      <a class="u-in-reply-to" title="a > b" href="https://peer.example/note?x=1&amp;y=2#part">Reply</a>
      <a href="https://peer.example/note?x=1&amp;y=2">The same page</a>
      <article><a href="//inside.example">In an article inside this one</a></article>
      <a href=" HTTP://After.example/post ">After it</a>
      <textarea><a href="https://textarea.example/">Text</a></textarea>
      <template><a href="https://template.example/">Template</a></template>
      <a href="/posts/b/">This site</a><a href="https://example.org/about/">This site</a><a href="#part">This page</a>
      <a href="mailto:me@peer.example">Mail</a><a href="https://me@peer.example/">With a name</a>
      <a href="https://[">Broken</a><a href=" ">Empty</a><a>None</a>
      <a class="u-syndication" href="https://social.example/@me/1">Copy</a>
      <div class="article-fact article-follow"><div>Follow</div>
        <ul><li><a href="https://social.example/@me">An account of this site</a></ul></div>
      <a href="https://last.example/">After the ways to follow</a>
    </article>
    <section><article><a href="https://reply.example/">A webmention that this page got</a></article></section>
    <footer><a href="https://footer.example/">Footer</a></footer>
  `;
  const pages: Record<string, string[]> = {
    [page]: [
      "https://peer.example/note?x=1&y=2",
      "https://inside.example/",
      "http://after.example/post",
      "https://social.example/@me/1",
      "https://last.example/",
    ],
    '<nav><a href="https://menu.example/">A page without an article</a></nav>': [],
    '</article><article><a href="https://a.example/">After a stray tag</a>': ["https://a.example/"],
    '<base href="https://base.example/a/"><article><a href="b">1</a><a href="#c">2</a>': ["https://base.example/a/b"],
  };
  for (const [html, links] of Object.entries(pages)) {
    assert.deepEqual(articlesOf(t, { "posts/a": html }).map((article) => article.links), [links], html);
  }
});

test("the newest articles come first, and those without a date last", (t) => {
  const published = (date: string) => `<meta property="article:published_time" content="${date}">`;
  const pages = {
    "posts/new": published("2026-12-20T00:00:00Z"),
    "posts/2026/name": '<time datetime="2027-01-01"></time><META name="Article:Published_Time" content=" 2026-12-19 ">',
    "posts/time": `${published("soon")}<time></time><time datetime="2026-12-18"></time><time datetime="2027-01-01">`,
    "posts/old": published("2025-01-01T00:00:00Z"),
    "posts/undated-b": "",
    "posts/undated-a": "<title>No date</title>",
  };
  const expected = Object.keys(pages).map((folder) => `${SITE}/${folder}/`);
  const others = { posts: "", "posts/page/2": "", "posts/sub/page/3": "", about: "" };
  assert.deepEqual(articlesOf(t, { ...others, ...pages }).map(({ url }) => url), expected);
});

test("an article has the address that Hugo gives it", (t) => {
  const names = { "100%": "100%25", "a+b": "a+b", "c#": "c%23", "café notes": "caf%C3%A9%20notes", "what?": "what%3F" };
  const pages = Object.keys(names).map((name) => [`posts/2026/${name}`, ""]);
  const articles = articlesOf(t, Object.fromEntries(pages), "https://example.org/blog");
  const expected = Object.values(names).map((name) => `https://example.org/blog/posts/2026/${name}/`);
  assert.deepEqual(articles.map(({ url }) => url).sort(), expected);
});

const publicDns: Lookup = async () => [{ address: "93.184.216.34", family: 4 }];

const takesWebmentions = () => new Response(null, { headers: { Link: "</wm>; rel=webmention" } });

/** Lets time pass before each answer. */
const takesWebmentionsAfter = (t: TestContext, ms: number) => () => {
  t.mock.timers.setTime(Date.now() + ms);
  return takesWebmentions();
};

/** Requests in short, such as "GET https://peer.example/". */
const linesOf = (requests: Fetched[]) => requests.map(({ url, init }) => `${init.method} ${url}`);

/** A site whose articles have these links. `answer` gets each request in short. */
function siteWith(t: TestContext, articles: Record<string, string[]>, answer: (request: string) => Response) {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const files = Object.entries(articles).map(([name, links]) => {
    const anchors = links.map((link) => `<a href="${link}">Link</a>`);
    return [`public/posts/${name}/index.html`, `<article>${anchors.join("")}</article>`];
  });
  const folder = folderWith(t, Object.fromEntries(files));
  const log = join(folder, "logs/sent.log");
  const requests = answerFetches(t, ({ href }, { method }) => answer(`${method} ${href}`));
  const warnings = t.mock.method(console, "warn", () => {});
  /** The latest warnings, in their order. */
  const warned = (count: number) => warnings.mock.calls.slice(-count).map((call) => String(call.arguments[0]));
  const defaults = ["--site-url", SITE, "--public-dir", join(folder, "public"), "--log", log, "--host-delay-ms", "0"];

  /** Sends what is new, and returns those parts of the summary that are not 0. */
  const send = async (options: string[] = [], services: Parameters<typeof sendWebmentions>[1] = {}) => {
    const all = readOptions([...defaults, ...options], {}) ?? assert.fail();
    const summary = await sendWebmentions(all, { fetch, lookup: publicDns, ...services });
    return Object.fromEntries(Object.entries(summary).filter(([, value]) => value));
  };
  return { log, requests, send, warned };
}

test("a webmention is a form with the two addresses", async (t) => {
  const { requests, send } = siteWith(t, { "2026/demo": ["https://peer.example/a?b=1&amp;c=2"] }, takesWebmentions);
  assert.deepEqual(await send(), { scannedPages: 1, pairsChecked: 1, sent: 1 });
  assert.deepEqual(linesOf(requests), ["GET https://peer.example/a?b=1&c=2", "POST https://peer.example/wm"]);
  const { body, headers } = requests[1]?.init ?? {};
  const form = { source: "https://example.org/posts/2026/demo/", target: "https://peer.example/a?b=1&c=2" };
  assert.equal(body, String(new URLSearchParams(form)));
  assert.deepEqual(headers, {
    "User-Agent": "hello-friend-ng-hz-webmention-sender/1.0",
    "Content-Type": "application/x-www-form-urlencoded",
  });
});

test("a dry run sends nothing, and a later run sends only what is new or has failed", async (t) => {
  const status = (code: number, location?: string) => () =>
    new Response(null, { status: code, headers: location ? { Location: location } : {} });
  const page = (html: string) => () => new Response(html, { headers: { "Content-Type": "text/html" } });
  const linked = page('<link rel="webmention" href="/wm">');
  let logBeforeLastRequest = "";
  const answers: Record<string, () => Response> = {
    "GET https://a.example/": takesWebmentions,
    "POST https://a.example/wm": status(202),
    "GET https://b.example/": page("No endpoint"),
    "GET https://c.example/": linked,
    "POST https://c.example/wm": status(500),
    "GET https://d.example/": linked,
    "POST https://d.example/wm": status(303, "/receipt"),
    "GET https://d.example/receipt": status(200),
    "GET https://e.example/": linked,
    "POST https://e.example/wm": status(308, "/new"),
    "POST https://e.example/new": status(201),
    "GET https://f.example/": linked,
    "POST https://f.example/wm": () => {
      logBeforeLastRequest = readFileSync(log, "utf8");
      return status(302, "/login")();
    },
  };
  const targets = ["a", "b", "c", "d", "e", "f"].map((name) => `https://${name}.example/`);
  const { log, requests, send, warned } = siteWith(
    t,
    { demo: targets },
    (request) => answers[request]?.() ?? assert.fail(),
  );

  assert.deepEqual(await send(["--dry-run"]), { scannedPages: 1, pairsChecked: 6, sent: 5, noEndpoint: 1 });
  assert.deepEqual(linesOf(requests), targets.map((target) => `GET ${target}`));
  assert.ok(!existsSync(log));

  requests.length = 0;
  assert.deepEqual(await send(), { scannedPages: 1, pairsChecked: 6, sent: 3, noEndpoint: 1, failed: 2 });
  assert.deepEqual(linesOf(requests), Object.keys(answers));
  const results = [
    "https://example.org/posts/demo/\thttps://a.example/",
    `NO_ENDPOINT\t${NOW}\thttps://b.example/`,
    `FAILED\t${NOW}\thttps://example.org/posts/demo/\thttps://c.example/`,
    "https://example.org/posts/demo/\thttps://d.example/",
    "https://example.org/posts/demo/\thttps://e.example/",
    `FAILED\t${NOW}\thttps://example.org/posts/demo/\thttps://f.example/`,
  ];
  assert.equal(readFileSync(log, "utf8"), `${results.join("\n")}\n`);
  const failure = "Webmention from https://example.org/posts/demo/ to";
  assert.deepEqual(warned(2), [
    `${failure} https://c.example/ failed: https://c.example/wm answered with status 500`,
    `${failure} https://f.example/ failed: https://f.example/wm answered with status 302`,
  ]);
  // A run that is stopped loses nothing, because each result is in the log before the next request.
  assert.equal(logBeforeLastRequest, `${results.slice(0, -1).join("\n")}\n`);

  t.mock.timers.setTime(NOW + 15 * DAY);
  const again = { scannedPages: 1, pairsChecked: 2, skippedExisting: 3, skippedNoEndpoint: 1, failed: 2 };
  assert.deepEqual(await send(), again);
});

test("the log can have comments, broken lines and results that are out of date", async (t) => {
  const lines = [
    "# Sent by hand:",
    "https://example.org/posts/demo/\thttps://sent.example/",
    `NO_ENDPOINT\t${NOW - 30 * DAY}\thttps://outdated.example/`,
    `NO_ENDPOINT\t${NOW - 40 * DAY}\thttps://asked-twice.example/`,
    `NO_ENDPOINT\t${NOW - 30 * DAY + 1}\thttps://asked-twice.example/`,
    "NO_ENDPOINT\tyesterday\thttps://broken.example/",
    "NO_ENDPOINT\t123",
    "FAILED\tyesterday\thttps://example.org/posts/demo/\thttps://broken.example/",
    "FAILED\t123",
    "https://broken.example/",
    "",
  ];
  const targets = ["sent", "outdated", "asked-twice", "broken"].map((name) => `https://${name}.example/`);
  const { requests, send } = siteWith(t, { demo: targets }, takesWebmentions);
  const log = join(folderWith(t, { "sent.log": lines.join("\r\n") }), "sent.log");
  const expected = { scannedPages: 1, pairsChecked: 2, sent: 2, skippedExisting: 1, skippedNoEndpoint: 1 };
  assert.deepEqual(await send(["--log", log]), expected);
  const pages = linesOf(requests).filter((request) => request.startsWith("GET"));
  assert.deepEqual(pages, ["GET https://outdated.example/", "GET https://broken.example/"]);
});

test("pages without an endpoint do not keep older articles from their turn", async (t) => {
  const articles = {
    "2026/new": ["https://a.example/", "https://b.example/"],
    "2024/old": ["https://valid.example/"],
  };
  const { send } = siteWith(t, articles, (request) => {
    return request.includes("valid") ? takesWebmentions() : new Response();
  });
  const limit = ["--max-targets", "2"];
  assert.deepEqual(await send(limit), { scannedPages: 2, pairsChecked: 2, noEndpoint: 2 });
  t.mock.timers.setTime(NOW + DAY);
  assert.deepEqual(await send(limit), { scannedPages: 2, pairsChecked: 1, sent: 1, skippedNoEndpoint: 2 });
  t.mock.timers.setTime(NOW + 31 * DAY);
  assert.deepEqual(await send(limit), { scannedPages: 2, pairsChecked: 2, noEndpoint: 2, skippedExisting: 1 });
});

test("a webmention that fails waits longer each time, and keeps no older article from its turn", async (t) => {
  const articles = { "2026/new": ["https://down.example/"], "2024/old": ["https://valid.example/"] };
  const { send } = siteWith(t, articles, (request) => {
    return request.includes("valid") ? takesWebmentions() : new Response(null, { status: 503 });
  });
  assert.deepEqual(await send(["--max-targets", "1"]), { scannedPages: 2, pairsChecked: 1, failed: 1 });
  assert.deepEqual(await send(), { scannedPages: 2, pairsChecked: 1, sent: 1, skippedFailed: 1 });
  const tries: number[] = [];
  for (let day = 0.5; day < 100; day += 0.5) {
    t.mock.timers.setTime(NOW + day * DAY);
    if ((await send()).failed) tries.push(day);
  }
  assert.deepEqual(tries, [1, 3, 7, 15, 31, 61, 91]);
});

test("a page is asked only once in a run, and in the next run only when its problem can be over", async (t) => {
  const final = ["gone", "private", "loop", "missing"].map((name) => `https://${name}.example/`);
  const targets = [...final, "https://flaky.example/", "https://busy.example/"];
  const { log, requests, send, warned } = siteWith(t, { one: targets, two: targets }, (request) => {
    if (request.includes("loop")) return new Response(null, { status: 302, headers: { Location: "/" } });
    return new Response(null, { status: request.includes("busy") ? 503 : 404 });
  });
  const lookup: Lookup = async (host) => {
    if (host === "gone.example") throw codedError("ENOTFOUND", "No such host");
    if (host === "flaky.example") throw codedError("EAI_AGAIN", "No answer");
    return [{ address: host === "private.example" ? "10.0.0.5" : "93.184.216.34", family: 4 }];
  };
  const summary = await send([], { lookup });
  assert.deepEqual(summary, { scannedPages: 2, pairsChecked: 8, noEndpoint: 4, skippedNoEndpoint: 4, failed: 4 });
  const asked = ["loop", "loop", "loop", "loop", "missing", "busy"];
  assert.deepEqual(linesOf(requests), asked.map((name) => `GET https://${name}.example/`));
  const reasons = ["No answer", "https://busy.example/ answered with status 503"];
  assert.deepEqual(warned(4).map((line) => line.split(" failed: ")[1]), [...reasons, ...reasons]);
  const lines = readFileSync(log, "utf8").split("\n").filter((line) => !line.startsWith("FAILED"));
  assert.deepEqual(lines, [...final.map((target) => `NO_ENDPOINT\t${NOW}\t${target}`), ""]);
});

test("a host gets a limited number of webmentions, with time between the requests", async (t) => {
  const targets = ["https://busy.example/1", "https://busy.example/2", "https://busy.example/3", "https://a.example/"];
  const { send } = siteWith(t, { demo: targets }, takesWebmentionsAfter(t, 20));
  const waits: number[] = [];
  const delay = async (ms: number) => {
    waits.push(ms);
    t.mock.timers.setTime(Date.now() + ms);
  };
  const summary = await send(["--max-per-host", "2", "--host-delay-ms", "50"], { delay });
  assert.deepEqual(summary, { scannedPages: 1, pairsChecked: 3, sent: 3, skippedHostCap: 1 });
  assert.deepEqual(waits, [30, 30, 30, 30]);
});

test("a run ends at its deadline, and so does each of its requests", async (t) => {
  const targets = ["https://a.example/", "https://b.example/", "https://c.example/"];
  const { log, requests, send, warned } = siteWith(t, { demo: targets }, takesWebmentionsAfter(t, 400));
  const timeout = t.mock.method(AbortSignal, "timeout");
  const summary = await send(["--max-duration-ms", "1000", "--timeout-ms", "800"]);
  assert.deepEqual(summary, { scannedPages: 1, pairsChecked: 2, sent: 1, failed: 1, timedOut: true });
  assert.match(warned(1).join(), /to https:\/\/b\.example\/ failed: The time of this run is over$/);
  assert.equal(readFileSync(log, "utf8"), "https://example.org/posts/demo/\thttps://a.example/\n");
  const asked = ["GET https://a.example/", "POST https://a.example/wm", "GET https://b.example/"];
  assert.deepEqual(linesOf(requests), asked);
  assert.deepEqual(timeout.mock.calls.map((call) => call.arguments), [[800], [600], [200]]);
});

test("a request does not wait for its turn when that comes after the deadline", async (t) => {
  const { send } = siteWith(t, { demo: ["https://a.example/"] }, takesWebmentionsAfter(t, 50));
  const delay = t.mock.fn(async () => {});
  const summary = await send(["--max-duration-ms", "200", "--host-delay-ms", "250"], { delay });
  assert.deepEqual(summary, { scannedPages: 1, pairsChecked: 1, sent: 1 });
  assert.equal(delay.mock.callCount(), 0);
});

test("0 turns off the limit for a host and the deadline", async (t) => {
  const targets = Array.from({ length: 12 }, (_, index) => `https://a.example/${index}`);
  const { send } = siteWith(t, { demo: targets }, takesWebmentionsAfter(t, DAY));
  const summary = await send(["--max-per-host", "0", "--max-duration-ms", "0"]);
  assert.deepEqual(summary, { scannedPages: 1, pairsChecked: 12, sent: 12 });
});

test("a run stops when it cannot write its log", async (t) => {
  const { log, requests, send } = siteWith(t, { demo: ["https://a.example/", "https://b.example/"] }, (request) => {
    if (request.startsWith("POST")) rmSync(dirname(log), { recursive: true });
    return takesWebmentions();
  });
  // A file cannot have files in it.
  await assert.rejects(send(["--log", join(folderWith(t, { file: "" }), "file/sent.log")]), { code: "EEXIST" });
  assert.deepEqual(requests, []);
  await assert.rejects(send(), { code: "ENOENT" });
  assert.deepEqual(linesOf(requests), ["GET https://a.example/", "POST https://a.example/wm"]);
});

test("the address of the site cannot have a query or a fragment", async () => {
  const options = readOptions(["--site-url", SITE], {}) ?? assert.fail();
  for (const siteUrl of [`${SITE}/?x=1`, `${SITE}/#part`]) {
    await assert.rejects(sendWebmentions({ ...options, siteUrl }), /Invalid siteUrl/);
  }
});

test("the command says in one line what it did", async (t) => {
  const log = t.mock.method(console, "log", () => {});
  assert.equal(await run(["--public-dir", folderWith(t), "--dry-run"], { SITE_URL: SITE }), 0);
  const [line] = log.mock.calls[0]?.arguments ?? [];
  assert.match(String(line), /^Webmentions \(dry-run\): scanned 0 page\(s\), .*, 0 failed\.$/);

  const counts = { scannedPages: 1, pairsChecked: 2, sent: 3, skippedExisting: 4, skippedNoEndpoint: 5 };
  const summary = { ...counts, skippedFailed: 6, skippedHostCap: 7, noEndpoint: 8, failed: 9, timedOut: true };
  assert.equal(
    report(summary, false),
    "Webmentions: scanned 1 page(s), checked 2 new target(s), sent 3, skipped 4 already sent, " +
      "5 known to have no endpoint, 6 that failed lately and 7 over the per-host limit, " +
      "8 without endpoint, 9 failed. Stopped at the run deadline.",
  );
});
