// Webmentions, from the answers of webmention.io to the data files of a site.

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { readOptions, run } from "./fetch-webmentions.ts";
import { mergeMentions, slugOf } from "./lib/webmentions.ts";
import { folderWith, runScript } from "./test-support/folder.ts";
import { answerFetches } from "./test-support/network.ts";

const ENV = { WEBMENTIONS_DOMAIN: " Example.COM ", WEBMENTIONS_TOKEN: "tok-123", WEBMENTIONS_DIR: "custom/wm" };
const TOKEN = "a+b/c= d";
const PAGE = "https://example.com/posts/2026/11/demo/";
const FILE = "--posts--2026--11--demo.json";
const LIKE = { "wm-id": 101, "wm-property": "like-of", "wm-target": PAGE, "wm-received": "2026-11-16T09:00:00Z" };

test("the environment names the site, and the other options have defaults", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-31T12:00:00Z") });
  const site = { domain: "example.com", hosts: ["example.com", "www.example.com"], basePath: "" };
  const defaults = { since: "2026-12-01T12:00:00.000Z", perPage: 500, maxPages: 20, strict: false };
  assert.deepEqual(readOptions([], ENV), { ...site, token: "tok-123", dataDir: "custom/wm", ...defaults });
  assert.equal(readOptions([], {})?.dataDir, "data/webmentions");
});

test("options come before the environment, and later ones before earlier ones", () => {
  const line = "--domain=site.example --token secret-xyz --out data/wm --all --per-page=100 --max-pages 5";
  const options = `${line} --base-path /blog/ --no-www --strict`.split(" ");
  const site = { domain: "site.example", hosts: ["site.example"], basePath: "/blog" };
  const limits = { since: undefined, perPage: 100, maxPages: 5, strict: true };
  assert.deepEqual(readOptions(options, ENV), { ...site, token: "secret-xyz", dataDir: "data/wm", ...limits });
  assert.equal(readOptions(["--since", "2026-11-01"], {})?.since, "2026-11-01T00:00:00.000Z");
  assert.equal(readOptions(["--out", "a", "--data-dir=b"], {})?.dataDir, "b");
  assert.equal(readOptions(["--data-dir", "b", "--out=a"], {})?.dataDir, "a");
});

test("an option that is unknown or has an unusable value is refused", () => {
  const refusals = {
    "--domain=not a domain": /Invalid domain: not a domain$/,
    "--domain=localhost": /Invalid domain/,
    "--domain=a-.example": /Invalid domain/,
    "--per-page=1001": /between 1 and 1000$/,
    "--max-pages=999": /between 1 and 100$/,
    "--since-days=0": /of at least 1$/,
    "--since=not-a-date": /Invalid ISO timestamp for --since: not-a-date$/,
    "--out= ": /must not be empty$/,
    "--unknown": /Unknown option/,
  };
  for (const [option, reason] of Object.entries(refusals)) {
    assert.throws(() => readOptions([option], {}), reason, option);
  }
});

test("the command shows its help", () => {
  const { status, stdout } = runScript("fetch-webmentions.ts", "--help");
  assert.equal(status, 0);
  assert.match(stdout, /^Usage: node scripts\/fetch-webmentions\.ts \[options\]\n/);
  assert.equal(readOptions(["-h"], {}), undefined);
});

/** The slug of a mention of this address, when the command has these options. */
function slugFor(address: string, ...options: string[]): string | undefined {
  const site = readOptions(["--domain", "example.com", ...options], {}) ?? assert.fail();
  return slugOf({ "wm-id": 1, "wm-target": address }, site);
}

test("a mention belongs to the file of its page", () => {
  for (const address of [PAGE, "http://www.example.com/posts/2026/11/demo", ` ${PAGE}?from=/../#top `]) {
    assert.equal(slugFor(address), "--posts--2026--11--demo", address);
  }
  assert.equal(slugFor("https://example.com"), "index");
  assert.equal(slugFor("https://example.com/blog/posts/demo/", "--base-path", "/blog"), "--posts--demo");
  assert.equal(slugFor("https://example.com/my%20blog/", "--base-path", "/my blog/"), "index");
});

test("a mention of another site, or of an address that is not safe, belongs to no file", () => {
  assert.equal(slugFor("https://www.example.com/posts/demo/", "--no-www"), undefined);
  assert.equal(slugFor("https://example.com/blogger/demo/", "--base-path", "/blog"), undefined);
  const others = ["https://evil.example.org/posts/", "https://user:pass@example.com/posts/", "javascript:alert(1)"];
  const names = ["%2e%2E/a", "../a", "..", "a\\..\\b", "a%2fb", "a%5Cb", "a%00", "100%", "caf\u00E9", "a".repeat(220)];
  for (const address of [...others, ...names.map((name) => ` https://example.com/posts/${name}`)]) {
    assert.equal(slugFor(address), undefined, address);
  }
});

/** What a file keeps of a mention with these fields. */
const clean = (fields: Record<string, unknown>) => mergeMentions([], [{ "wm-id": 42, ...fields }])[0];

test("an address that is not safe in a page is left out, and so is a photo without HTTPS", () => {
  const others = ["javascript:alert(1)", "/posts/", "https://user@alice.example/"];
  const names = ["a b", '"', "'", "`", "<b>", "a\\b", "a\nb", "a".repeat(2048)];
  for (const url of [...others, ...names.map((name) => `https://alice.example/${name}`)]) {
    const mention = clean({ url, "wm-target": url, author: { url, photo: url } });
    assert.equal(JSON.stringify(mention), '{"wm-id":42,"wm-property":"mention-of"}', url);
  }
  const author = { name: "Alice", url: "http://alice.example/", photo: "http://alice.example/a.png" };
  assert.deepEqual(clean({ author })?.author, { ...author, photo: undefined });
});

test("a text loses its control characters, and what is over the limit", () => {
  const long = "word\0 ".repeat(1000);
  const mention = clean({ published: long, "wm-received": long, author: { name: long }, content: { text: long } });
  const texts = [mention?.published, mention?.["wm-received"], mention?.author?.name, mention?.content?.text];
  assert.deepEqual(texts, [64, 64, 199, 3999].map((length) => "word ".repeat(1000).slice(0, length)));
});

test("the text of a mention comes from its HTML, with a space between two blocks", () => {
  const texts = {
    "<script>alert(1)</script><p>Hello <b>w</b>orld</p>": "Hello world",
    "<h2>Setup</h2><p>One<br>two</p><ul><li>three</li><li>four</li></ul>": "Setup One two three four",
    "<p>A&nbsp;&amp;&nbsp;B: &lt;code&gt; &quot;hi&quot; &apos;ok&apos; &#39;s&#39;</p>": `A & B: <code> "hi" 'ok' 's'`,
    "&#65; &#x62; &#x1F422; &amp;lt;safe&amp;gt; &#99999999; &#xD800;": "A b \u{1F422} &lt;safe&gt;",
  };
  for (const [html, text] of Object.entries(texts)) assert.equal(clean({ content: { html } })?.content?.text, text);
  const image = "<img src=a.png>";
  assert.equal(clean({ content: { text: "SetupOne", html: "<h2>Setup</h2><p>One</p>" } })?.content?.text, "Setup One");
  assert.equal(clean({ content: { text: "Plain", html: image } })?.content?.text, "Plain");
  assert.equal(clean({ content: { html: image } })?.content, undefined);
});

test("a mention keeps the title of its page on one line", () => {
  assert.equal(clean({ name: " Notes on\n  a demo\0 " })?.name, "Notes on a demo");
  assert.equal(clean({ name: "word ".repeat(100) })?.name, "word ".repeat(60).trim());
  for (const name of [null, " ", ["Notes"], { text: "Notes" }]) assert.equal(clean({ name })?.name, undefined);
});

test("only an RSVP has an answer to an invitation, and only one that exists", () => {
  assert.equal(clean({ "wm-property": "rsvp", rsvp: " Interested" })?.rsvp, "interested");
  assert.equal(clean({ "wm-property": "rsvp", rsvp: "perhaps" })?.rsvp, undefined);
  assert.equal(clean({ "wm-property": "in-reply-to", rsvp: "yes" })?.rsvp, undefined);
});

test("the later version of a mention stays, a private mention goes, and ids give the order", () => {
  const version = (id: number, day: string, text: string) => ({ "wm-id": id, "wm-received": day, content: { text } });
  const saved = [
    version(20, "2026-11-01", "old"),
    version(10, "2026-11-02", "keep"),
    version(15, "2026-11-01", "to-retract"),
  ];
  const received = [
    version(20, "2026-11-02", "updated"),
    version(10, "2026-11-01", "outdated"),
    { "wm-id": 15, "wm-private": true },
    { "wm-id": 30, "wm-private": true },
    version(5, "2026-11-01", "first"),
  ];
  for (const file of [saved, { type: "feed", children: saved }]) {
    const texts = mergeMentions(file, received).map((mention) => [mention["wm-id"], mention.content?.text]);
    assert.deepEqual(texts, [[5, "first"], [10, "keep"], [20, "updated"]]);
  }
});

const feed = (...mentions: unknown[]) => Response.json({ type: "feed", children: mentions });
const fileOf = (...mentions: object[]) => `${JSON.stringify(mentions, null, 2)}\n`;

/** A folder of data files, and the command that updates it. Each request gets the next answer. */
function siteWith(t: TestContext, answers: (Response | Error)[], files: Record<string, string> = {}) {
  const folder = folderWith(t, files);
  const printed: Record<"log" | "warn" | "error", string[]> = { log: [], warn: [], error: [] };
  for (const method of ["log", "warn", "error"] as const) {
    t.mock.method(console, method, (line: string) => void printed[method].push(line));
  }
  const requests = answerFetches(t, () => {
    const answer = answers.shift() ?? assert.fail("One request too many");
    if (answer instanceof Error) throw answer;
    return answer;
  });
  const update = (...options: string[]) =>
    run(["--domain", "example.com", "--token", TOKEN, "--out", folder, ...options], {});
  return { folder, printed, requests, update };
}

test("without a domain or a token nothing is fetched, which --strict makes an error", async (t) => {
  const { printed, requests } = siteWith(t, []);
  for (const options of [["--domain", "example.com"], ["--token", TOKEN]]) {
    assert.equal(await run(options, {}), 0);
    assert.equal(await run([...options, "--strict"], {}), 1);
  }
  assert.equal(printed.warn.length, 4);
  assert.match(printed.warn[0] ?? "", /^WEBMENTIONS_DOMAIN and WEBMENTIONS_TOKEN .* are required\. Skipping/);
  assert.deepEqual(requests, []);
});

test("the feed is fetched page by page until a page is not full", async (t) => {
  const { printed, requests, update } = siteWith(t, [feed({ "wm-id": 1 }, { "wm-id": 2 }), feed({ "wm-id": 3 })]);
  assert.equal(await update("--per-page", "2", "--since", "2026-11-01"), 0);
  const query = new URLSearchParams({ domain: "example.com", token: TOKEN, "per-page": "2" });
  const addresses = [0, 1].map((page) => `https://webmention.io/api/mentions.jf2?${query}&page=${page}`);
  const since = "2026-11-01T00:00:00.000Z";
  assert.deepEqual(
    requests.map(({ url, init }) => [url, init.redirect]),
    addresses.map((address) => [`${address}&since=${encodeURIComponent(since)}`, "error"]),
  );
  assert.deepEqual(printed.log, [
    `Fetching webmentions for example.com (since ${since})...`,
    "Processed 3 webmention(s) across 2 page(s): 0 updated, 0 unchanged, 3 skipped.",
  ]);
});

test("an empty feed makes no folder", async (t) => {
  const { folder, printed, requests, update } = siteWith(t, [feed()]);
  assert.equal(await update("--all", "--out", join(folder, "new")), 0);
  assert.ok(!requests[0]?.url.includes("since"));
  assert.deepEqual(printed.log, [
    "Fetching webmentions for example.com (full history)...",
    "No webmentions returned across 1 page(s).",
  ]);
  assert.deepEqual(readdirSync(folder), []);
});

test("a warning tells when the service can have more mentions", async (t) => {
  const { printed, update } = siteWith(t, [feed(LIKE), feed(...Array<object>(25_001).fill({ "wm-id": 1 }))]);
  assert.equal(await update("--per-page", "1", "--max-pages", "1"), 0);
  assert.equal(await update(), 0);
  const limits = printed.warn.map((line) => /hit pagination\/mention limit \((.*)\); results may be/.exec(line)?.[1]);
  assert.deepEqual(limits, ["1 page(s), 1 item(s)", "1 page(s), 25000 item(s)"]);
});

test("a failed fetch is an error, and its message does not show the token", async (t) => {
  const forms = [TOKEN, TOKEN, encodeURIComponent(TOKEN), new URLSearchParams({ token: TOKEN })];
  const failures: [Response | Error, string][] = [
    [new Response("", { status: 500 }), "webmention.io returned HTTP 500"],
    [new Response("<html>"), "Invalid webmention.io response: malformed JSON."],
    [Response.json({ type: "feed" }), "Invalid webmention.io response: missing 'children' array."],
    [new Response(new Uint8Array(10 * 1024 * 1024 + 1)), "webmention.io response exceeded size limit"],
    [new Error(forms.join("&")), "[REDACTED]&[REDACTED]&[REDACTED]&token=[REDACTED]"],
  ];
  const { printed, update } = siteWith(t, failures.map(([answer]) => answer));
  for (const [, message] of failures) {
    assert.equal(await update(), 1);
    assert.equal(printed.error.at(-1), `Webmention fetch failed: ${message}`);
  }
});

test("new mentions join the file of their page, which is only written when it changes", async (t) => {
  const reply = { ...LIKE, "wm-id": 103, "wm-property": "in-reply-to", content: { text: "Great write-up!" } };
  const unusable = [
    null,
    { ...LIKE, "wm-id": " " },
    { ...LIKE, "wm-property": "bogus" },
    { ...LIKE, "wm-property": ["like-of"] },
    { ...LIKE, "wm-target": "https://other.invalid/posts/demo/" },
  ];
  const { folder, printed, update } = siteWith(t, [feed(LIKE, ...unusable), feed(LIKE), feed(reply)]);
  const data = join(folder, "data/webmentions");
  for (const result of [
    "Processed 6 webmention(s) across 1 page(s): 1 updated, 0 unchanged, 5 skipped.",
    "Processed 1 webmention(s) across 1 page(s): 0 updated, 1 unchanged, 0 skipped.",
    "Processed 1 webmention(s) across 1 page(s): 1 updated, 0 unchanged, 0 skipped.",
  ]) {
    assert.equal(await update("--out", data), 0);
    assert.equal(printed.log.at(-1), result);
  }
  assert.deepEqual(readdirSync(data), [FILE]);
  assert.equal(readFileSync(join(data, FILE), "utf8"), fileOf(LIKE, reply));
});

test("a file has the known fields of a mention, always in the same order", async (t) => {
  const mention = {
    "wm-id": 42,
    "wm-property": "rsvp",
    "wm-target": PAGE,
    "wm-received": "2026-11-16T09:00:00Z",
    published: "2026-11-16T08:00:00Z",
    url: "https://alice.example/reply",
    name: "Notes on a demo",
    author: { name: "Alice", url: "https://alice.example/", photo: "https://alice.example/a.png" },
    content: { text: "Hello world" },
    rsvp: "yes",
  };
  const reversed = (fields: object) => Object.fromEntries(Object.entries({ type: "x", ...fields }).reverse());
  const { folder, update } = siteWith(t, [feed(reversed({ ...mention, author: reversed(mention.author) }))]);
  assert.equal(await update(), 0);
  assert.equal(readFileSync(join(folder, FILE), "utf8"), fileOf(mention));
});

test("a mention that became private leaves the file, and makes no new one", async (t) => {
  const retracted = { ...LIKE, "wm-private": true };
  const answer = feed(retracted, { ...retracted, "wm-target": "https://example.com/" });
  const { folder, printed, update } = siteWith(t, [answer], { [FILE]: fileOf(LIKE) });
  assert.equal(await update(), 0);
  assert.match(printed.log.at(-1) ?? "", /: 1 updated, 1 unchanged, 0 skipped\.$/);
  assert.deepEqual(readdirSync(folder), [FILE]);
  assert.equal(readFileSync(join(folder, FILE), "utf8"), fileOf());
});

test("a file that is not JSON stays as it is", async (t) => {
  const { folder, printed, update } = siteWith(t, [feed(LIKE)], { [FILE]: "[half" });
  assert.equal(await update(), 1);
  assert.match(printed.error[0] ?? "", /^Webmention fetch failed: .*JSON/);
  assert.equal(readFileSync(join(folder, FILE), "utf8"), "[half");
});
