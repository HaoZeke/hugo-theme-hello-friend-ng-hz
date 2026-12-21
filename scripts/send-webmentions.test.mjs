import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  assertSafePublicUrl,
  collectArticlePages,
  createSafeLookup,
  discoverEndpointFromHtml,
  extractExternalTargets,
  isPublicIp,
  loadSentLog,
  parseArgs,
  parseLinkHeaderEndpoint,
  safeRequestWithRedirects,
  sendWebmentions,
  stripBlock,
  stripHtmlBlocks,
  unescapeAttr,
} from "./send-webmentions.mjs";

test("parseArgs validates flags, env defaults, and invalid inputs", () => {
  const fromEnv = parseArgs([], { SITE_URL: "https://rgoswami.me/" });
  assert.equal(fromEnv.siteUrl, "https://rgoswami.me");
  assert.equal(fromEnv.publicDir, "public");
  assert.deepEqual(fromEnv.sections, ["posts", "snippets"]);
  assert.equal(fromEnv.dryRun, false);

  const fromFlags = parseArgs([
    "--public-dir=dist",
    "--site-url",
    "https://example.org/blog/",
    "--sections=posts,notes",
    "--log",
    ".sent.log",
    "--max-targets=10",
    "--timeout-ms",
    "5000",
    "--dry-run",
  ], {});
  assert.equal(fromFlags.publicDir, "dist");
  assert.equal(fromFlags.siteUrl, "https://example.org/blog");
  assert.deepEqual(fromFlags.sections, ["posts", "notes"]);
  assert.equal(fromFlags.logFile, ".sent.log");
  assert.equal(fromFlags.maxTargets, 10);
  assert.equal(fromFlags.timeoutMs, 5000);
  assert.equal(fromFlags.dryRun, true);

  assert.equal(parseArgs(["--help"], {}).help, true);
  assert.throws(() => parseArgs(["--site-url", "ftp://example.org"], {}), /Invalid --site-url/);
  assert.throws(() => parseArgs(["--max-targets", "0"], {}), /positive integer/);
  assert.throws(() => parseArgs(["--unknown"], {}), /Unknown option/);
});

test("isPublicIp and assertSafePublicUrl block private, NAT64, 6to4, Teredo, site-local, deprecated IPv4-compat, and zone-ID addresses", async () => {
  assert.equal(isPublicIp("93.184.216.34"), true);
  assert.equal(isPublicIp("2606:2800:220:1:248:1893:25c8:1946"), true);

  for (const blocked of [
    "0.0.0.0",
    "10.0.0.1",
    "100.64.0.1",
    "127.0.0.1",
    "169.254.169.254",
    "172.16.5.1",
    "192.0.0.1",
    "192.0.2.1",
    "192.88.99.1",
    "192.168.1.1",
    "198.18.0.1",
    "198.51.100.1",
    "203.0.113.1",
    "224.0.0.1",
    "240.0.0.1",
    "::",
    "::1",
    "::127.0.0.1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:93.184.216.34",
    "64:ff9b::127.0.0.1",
    "64:ff9b:1::1",
    "100::1",
    "2001::1",
    "2001:2::1",
    "2001:10::1",
    "2001:20::1",
    "2001:db8::1",
    "2002:7f00:0001::",
    "fc00::1",
    "fe80::1",
    "fe80::1%eth0",
    "fec0::1",
    "ff02::1",
    "not-an-ip",
    "",
  ]) {
    assert.equal(isPublicIp(blocked), false, `expected ${blocked} to be rejected`);
  }

  await assert.rejects(() => assertSafePublicUrl("http://localhost/wm"), /Blocked host/);
  await assert.rejects(() => assertSafePublicUrl("http://169.254.169.254/latest/meta-data/"), /non-public IP/);
  await assert.rejects(() => assertSafePublicUrl("https://user:pass@example.org/wm"), /credentials/);
  await assert.rejects(
    () => assertSafePublicUrl("https://rebind.example.org/wm", async () => [{ address: "10.0.0.5" }]),
    /non-public resolved IP/,
  );
  await assert.rejects(
    () => assertSafePublicUrl("https://mixed.example.org/wm", async () => [
      { address: "93.184.216.34", family: 4 },
      { address: "64:ff9b::127.0.0.1", family: 6 },
    ]),
    /non-public resolved IP/,
  );

  const ok = await assertSafePublicUrl("https://peer.example.org/wm", async () => [{ address: "93.184.216.34", family: 4 }]);
  assert.equal(ok.hostname, "peer.example.org");
});

test("createSafeLookup resolves once, rejects private IPs, and supports all/single callback shapes", async () => {
  let calls = 0;
  const publicLookup = createSafeLookup(async () => {
    calls++;
    return [{ address: "93.184.216.34", family: 4 }];
  });

  const single = await new Promise((resolve, reject) => {
    publicLookup("peer.example.org", {}, (err, addr, family) => {
      if (err) reject(err);
      else resolve({ addr, family });
    });
  });
  assert.deepEqual(single, { addr: "93.184.216.34", family: 4 });
  assert.equal(calls, 1);

  const all = await new Promise((resolve, reject) => {
    publicLookup("peer.example.org", { all: true }, (err, records) => {
      if (err) reject(err);
      else resolve(records);
    });
  });
  assert.deepEqual(all, [{ address: "93.184.216.34", family: 4 }]);

  const blockedLookup = createSafeLookup(async () => [{ address: "127.0.0.1", family: 4 }]);
  await assert.rejects(
    () => new Promise((resolve, reject) => {
      blockedLookup("rebind.example.org", { all: true }, (err, records) => {
        if (err) reject(err);
        else resolve(records);
      });
    }),
    /non-public resolved IP/,
  );
});

test("stripBlock and stripHtmlBlocks run in linear time on huge unclosed comments and scripts", () => {
  const prefix = '<link rel="webmention" href="https://peer.example/wm">';
  const hugeComments = prefix + "<!--".repeat(250_000);
  const t0 = performance.now();
  const cleanedComments = stripBlock(hugeComments, "<!--", "-->");
  const elapsedComments = performance.now() - t0;
  assert.equal(cleanedComments, prefix);
  assert.ok(elapsedComments < 500, `expected linear comment strip, took ${elapsedComments}ms`);

  const hugeScripts = prefix + "<script>".repeat(150_000);
  const t1 = performance.now();
  const cleanedScripts = stripHtmlBlocks(hugeScripts);
  const elapsedScripts = performance.now() - t1;
  assert.equal(cleanedScripts, prefix);
  assert.ok(elapsedScripts < 500, `expected linear script strip, took ${elapsedScripts}ms`);

  assert.equal(
    discoverEndpointFromHtml('<script><link rel="webmention" href="https://fake.example/wm"></script><link rel="webmention" href="/real">', "https://peer.example/post"),
    "https://peer.example/real",
  );
});

test("unescapeAttr performs single-pass entity decoding without double-unescaping", () => {
  assert.equal(unescapeAttr("&amp;lt;script&amp;gt;"), "&lt;script&gt;");
  assert.equal(unescapeAttr("https://example.org/?a=1&amp;b=2"), "https://example.org/?a=1&b=2");
  assert.equal(unescapeAttr("&quot;hello&#39;s&#x27;&quot;"), "\"hello's'\"");
});

test("extractExternalTargets scans up to the last </article> and deduplicates external URLs", () => {
  const html = `
    <header><a href="https://nav-only.example.org/">Nav</a></header>
    <article class="h-entry">
      <a class="u-in-reply-to" href="https://peer.example.org/note#frag">Reply</a>
      <article class="embedded-card"><a href="https://nested.example.org/card">Nested</a></article>
      <a href="https://peer.example.org/note">Duplicate without frag</a>
      <a href="/posts/internal/">Internal</a>
      <a href="https://rgoswami.me/about/">Same origin</a>
      <a href="mailto:test@example.org">Mail</a>
      <a class="u-syndication" href="https://mathstodon.xyz/@rgoswami/123">Mastodon</a>
    </article>
    <footer><a href="https://footer-only.example.org/">Footer</a></footer>
  `;
  const targets = extractExternalTargets(html, "https://rgoswami.me/posts/2026/12/demo/", "https://rgoswami.me");
  assert.deepEqual(targets, [
    "https://peer.example.org/note",
    "https://nested.example.org/card",
    "https://mathstodon.xyz/@rgoswami/123",
  ]);
});

test("collectArticlePages percent-encodes non-ASCII slugs properly", async () => {
  const dir = await mkdtemp(join(tmpdir(), "collect-wm-test-"));
  const postDir = join(dir, "posts", "2026", "café notes");
  try {
    await mkdir(postDir, { recursive: true });
    await writeFile(join(postDir, "index.html"), "<article></article>", "utf8");
    const pages = await collectArticlePages(dir, "https://example.org/blog/");
    assert.equal(pages.length, 1);
    assert.equal(pages[0].sourceUrl, "https://example.org/blog/posts/2026/caf%C3%A9%20notes/");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("W3C endpoint discovery parses Link headers and HTML elements in order", () => {
  assert.equal(
    parseLinkHeaderEndpoint('<https://a.example/ping>; rel="pingback", </wm>; rel="other webmention"', "https://peer.example/post"),
    "https://peer.example/wm",
  );
  assert.equal(
    parseLinkHeaderEndpoint('<https://peer.example/wm>; rel=webmention', "https://peer.example/post"),
    "https://peer.example/wm",
  );
  assert.equal(
    parseLinkHeaderEndpoint('<https://peer.example/notwm>; rel="not-webmention"', "https://peer.example/post"),
    null,
  );

  const html = `
    <!-- <link rel="webmention" href="https://ignored.example/wm"> -->
    <html><head>
      <link rel="alternate" href="/feed.xml">
      <link rel="webmention" href="/webmention/endpoint">
    </head><body>
      <a rel="webmention" href="/later">Later</a>
    </body></html>
  `;
  assert.equal(discoverEndpointFromHtml(html, "https://peer.example/blog/post/"), "https://peer.example/webmention/endpoint");
  assert.equal(discoverEndpointFromHtml('<link rel="webmention" href="">', "https://peer.example/post"), "https://peer.example/post");
});

test("safeRequestWithRedirects converts POST + 303 See Other to GET without body or Content-Type", async () => {
  const seen = [];
  const fakeRequest = async (url, opts) => {
    seen.push({ url, method: opts.method, headers: { ...opts.headers }, body: opts.body });
    if (seen.length === 1) {
      return {
        status: 303,
        ok: false,
        headers: new Headers({ location: "https://peer.example.org/status/42" }),
        cancel() {},
        async readText() { return ""; },
      };
    }
    return {
      status: 200,
      ok: true,
      headers: new Headers({ "content-type": "text/plain" }),
      cancel() {},
      async readText() { return "accepted"; },
    };
  };

  const { res, finalUrl } = await safeRequestWithRedirects("https://peer.example.org/webmention", {
    requestImpl: fakeRequest,
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "Content-Length": "40",
      Authorization: "Bearer secret",
    },
    body: "source=https%3A%2F%2Fa.example&target=https%3A%2F%2Fb.example",
  });

  assert.equal(res.status, 200);
  assert.equal(finalUrl, "https://peer.example.org/status/42");
  assert.equal(seen.length, 2);
  assert.equal(seen[0].method, "POST");
  assert.equal(seen[1].method, "GET");
  assert.equal(seen[1].body, undefined);
  assert.equal(seen[1].headers["Content-Type"], undefined);
  assert.equal(seen[1].headers["Content-Length"], undefined);
});

test("sendWebmentions appends incrementally on each send and enforces 30-day negative-cache TTL", async () => {
  const dir = await mkdtemp(join(tmpdir(), "send-wm-test-"));
  const publicDir = join(dir, "public");
  const postDir = join(publicDir, "posts", "2026", "12", "demo");
  const logFile = join(dir, ".sent_webmentions.log");

  try {
    await mkdir(postDir, { recursive: true });
    await writeFile(
      join(postDir, "index.html"),
      `<article class="h-entry">
        <a href="https://peer1.example.org/post">Peer 1</a>
        <a href="https://peer2.example.org/no-wm">Peer 2</a>
        <a href="https://peer3.example.org/fail">Peer 3</a>
      </article>`,
      "utf8",
    );

    const posts = [];
    const fetchedTargets = [];
    let crashOnPeer3 = false;
    const fakeLookup = async () => [{ address: "93.184.216.34", family: 4 }];
    const fakeRequest = async (url, opts = {}) => {
      if ((opts.method || "GET") === "POST") {
        posts.push({ url, body: opts.body });
        if (url.includes("peer3")) {
          if (crashOnPeer3) throw new Error("simulated crash");
          return { status: 500, ok: false, headers: new Headers(), cancel() {}, async readText() { return ""; } };
        }
        return { status: 202, ok: true, headers: new Headers(), cancel() {}, async readText() { return ""; } };
      }
      fetchedTargets.push(url);
      if (url === "https://peer1.example.org/post") {
        return {
          status: 200,
          ok: true,
          headers: new Headers({
            "content-type": "text/html",
            link: '</webmention>; rel="webmention"',
          }),
          cancel() {},
          async readText() { return "<html></html>"; },
        };
      }
      if (url === "https://peer2.example.org/no-wm") {
        return {
          status: 200,
          ok: true,
          headers: new Headers({ "content-type": "text/html" }),
          cancel() {},
          async readText() { return "<html><body>No endpoint</body></html>"; },
        };
      }
      if (url === "https://peer3.example.org/fail") {
        return {
          status: 200,
          ok: true,
          headers: new Headers({ "content-type": "text/html" }),
          cancel() {},
          async readText() { return '<link rel="webmention" href="https://peer3.example.org/wm">'; },
        };
      }
      return { status: 404, ok: false, headers: new Headers(), cancel() {}, async readText() { return ""; } };
    };

    const day0 = 1_700_000_000_000;
    const dry = await sendWebmentions({
      publicDir,
      siteUrl: "https://rgoswami.me",
      logFile,
      dryRun: true,
      requestImpl: fakeRequest,
      lookupImpl: fakeLookup,
      now: () => day0,
    });
    assert.equal(dry.scannedPages, 1);
    assert.equal(dry.sent, 2);
    assert.equal(dry.noEndpoint, 1);
    assert.equal(posts.length, 0);

    // Run 1: crash on peer3 after peer1 was sent and peer2 was negative-cached.
    crashOnPeer3 = true;
    fetchedTargets.length = 0;
    const first = await sendWebmentions({
      publicDir,
      siteUrl: "https://rgoswami.me",
      logFile,
      requestImpl: fakeRequest,
      lookupImpl: fakeLookup,
      now: () => day0,
    });
    assert.equal(first.sent, 1);
    assert.equal(first.noEndpoint, 1);
    assert.equal(first.failed, 1);
    assert.equal(posts[0].url, "https://peer1.example.org/webmention");
    assert.match(posts[0].body, /source=https%3A%2F%2Frgoswami\.me%2Fposts%2F2026%2F12%2Fdemo%2F/);

    // Verify incremental persistence of both sent pair and NO_ENDPOINT entry.
    const logLines = (await readFile(logFile, "utf8")).trim().split("\n");
    assert.deepEqual(logLines, [
      "https://rgoswami.me/posts/2026/12/demo/\thttps://peer1.example.org/post",
      `NO_ENDPOINT\t${day0}\thttps://peer2.example.org/no-wm`,
    ]);

    // Run 2 (10 days later): peer1 skipped as sent, peer2 skipped by 30-day negative cache (not fetched!), only peer3 checked.
    crashOnPeer3 = false;
    fetchedTargets.length = 0;
    const day10 = day0 + 10 * 24 * 60 * 60 * 1000;
    const second = await sendWebmentions({
      publicDir,
      siteUrl: "https://rgoswami.me",
      logFile,
      requestImpl: fakeRequest,
      lookupImpl: fakeLookup,
      now: () => day10,
    });
    assert.equal(second.skippedExisting, 1);
    assert.equal(second.skippedNegative, 1);
    assert.equal(second.pairsChecked, 1);
    assert.deepEqual(fetchedTargets, ["https://peer3.example.org/fail"]);

    // Run 3 (31 days later): negative cache expired, so peer2 is re-checked.
    fetchedTargets.length = 0;
    const day31 = day0 + 31 * 24 * 60 * 60 * 1000;
    const loadedExpired = await loadSentLog(logFile, { now: day31 });
    assert.equal(loadedExpired.sent.size, 1);
    assert.equal(loadedExpired.negative.size, 0);

    const third = await sendWebmentions({
      publicDir,
      siteUrl: "https://rgoswami.me",
      logFile,
      requestImpl: fakeRequest,
      lookupImpl: fakeLookup,
      now: () => day31,
    });
    assert.equal(third.skippedExisting, 1);
    assert.equal(third.skippedNegative, 0);
    assert.equal(third.pairsChecked, 2);
    assert.deepEqual(fetchedTargets, [
      "https://peer2.example.org/no-wm",
      "https://peer3.example.org/fail",
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
