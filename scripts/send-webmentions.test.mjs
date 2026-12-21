import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  NO_ENDPOINT_COOLDOWN_DAYS,
  assertSafePublicUrl,
  collectArticlePages,
  discoverEndpointFromHtml,
  discoverWebmentionEndpoint,
  extractExternalTargets,
  isPublicIp,
  loadSentLog,
  parseArgs,
  parseIPv6ToWords,
  parseLinkHeaderEndpoint,
  readTextLimited,
  sendWebmentions,
} from "./send-webmentions.mjs";

function makeStreamResponse(chunks, { status = 200, headers = {} } = {}) {
  let cancelled = false;
  let idx = 0;
  const body = new ReadableStream({
    pull(controller) {
      if (idx < chunks.length) {
        const chunk = chunks[idx++];
        controller.enqueue(typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk);
      } else {
        controller.close();
      }
    },
    cancel() {
      cancelled = true;
    },
  });
  return {
    res: {
      status,
      ok: status >= 200 && status < 300,
      headers: new Headers(headers),
      body,
    },
    wasCancelled: () => cancelled,
  };
}

test("parseArgs validates flags, env defaults, rate-limit options, and invalid inputs", () => {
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
    "--max-per-host=3",
    "--host-delay-ms=0",
    "--max-duration-ms=60000",
    "--timeout-ms",
    "5000",
    "--dry-run",
  ], {});
  assert.equal(fromFlags.publicDir, "dist");
  assert.equal(fromFlags.siteUrl, "https://example.org/blog");
  assert.deepEqual(fromFlags.sections, ["posts", "notes"]);
  assert.equal(fromFlags.logFile, ".sent.log");
  assert.equal(fromFlags.maxTargets, 10);
  assert.equal(fromFlags.maxPerHost, 3);
  assert.equal(fromFlags.hostDelayMs, 0);
  assert.equal(fromFlags.maxDurationMs, 60000);
  assert.equal(fromFlags.timeoutMs, 5000);
  assert.equal(fromFlags.dryRun, true);

  assert.equal(parseArgs(["--help"], {}).help, true);
  assert.throws(() => parseArgs(["--site-url", "ftp://example.org"], {}), /Invalid --site-url/);
  assert.throws(() => parseArgs(["--site-url", "https://example.org/?a=1"], {}), /Invalid --site-url/);
  assert.throws(() => parseArgs(["--site-url", "https://example.org/#top"], {}), /Invalid --site-url/);
  assert.throws(() => parseArgs(["--site-url", "https://example.org/?"], {}), /Invalid --site-url/);
  assert.throws(() => parseArgs(["--max-targets", "0"], {}), /positive integer/);
  assert.throws(() => parseArgs(["--unknown"], {}), /Unknown option/);
});

test("parseIPv6ToWords parses 128-bit IPv6 variants and rejects malformed inputs", () => {
  assert.deepEqual([...parseIPv6ToWords("::1")], [0, 0, 0, 0, 0, 0, 0, 1]);
  assert.deepEqual([...parseIPv6ToWords("0:0:0:0:0:0:0:1")], [0, 0, 0, 0, 0, 0, 0, 1]);
  assert.deepEqual([...parseIPv6ToWords("::ffff:127.0.0.1")], [0, 0, 0, 0, 0, 0xffff, 0x7f00, 0x0001]);
  assert.deepEqual([...parseIPv6ToWords("::127.0.0.1")], [0, 0, 0, 0, 0, 0, 0x7f00, 0x0001]);
  assert.deepEqual([...parseIPv6ToWords("fe80::1%eth0")], [0xfe80, 0, 0, 0, 0, 0, 0, 1]);
  assert.equal(parseIPv6ToWords("1::2::3"), null);
  assert.equal(parseIPv6ToWords(":::"), null);
  assert.equal(parseIPv6ToWords("1:2:3:4:5:6:7::8"), null);
  assert.equal(parseIPv6ToWords("127.0.0.1"), null);
});

test("isPublicIp and assertSafePublicUrl block private, special-purpose IPv6/IPv4, trailing-dot internal hosts, and non-80/443 ports", async () => {
  assert.equal(isPublicIp("93.184.216.34"), true);
  assert.equal(isPublicIp("2606:2800:220:1:248:1893:25c8:1946"), true);
  assert.equal(isPublicIp("3fff:1000::1"), true);
  assert.equal(isPublicIp("::ffff:93.184.216.34"), true);

  for (const blocked of [
    // Non-public IPv4
    "127.0.0.1",
    "10.0.0.1",
    "172.16.5.1",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "192.88.99.1",
    // Non-public / special-purpose IPv6 (compressed, expanded, embedded, NAT64, 6to4, Teredo, ORCHID, doc, site-local, zone)
    "::",
    "::1",
    "0:0:0:0:0:0:0:1",
    "::7f00:1",
    "::127.0.0.1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "0:0:0:0:0:ffff:127.0.0.1",
    "0000:0000:0000:0000:0000:ffff:a9fe:a9fe",
    "64:ff9b::127.0.0.1",
    "64:ff9b:1::10.0.0.1",
    "100::1",
    "2001:0000::1",
    "2001:2::1",
    "2001:10::1",
    "2001:20::1",
    "2001:db8::1",
    "2002:7f00:1::1",
    "3fff::1",
    "3fff:0fff::1",
    "fc00::1",
    "fd12:3456::1",
    "fe80::1",
    "fe80::1%eth0",
    "fec0::1",
    "ff02::1",
  ]) {
    assert.equal(isPublicIp(blocked), false, `expected ${blocked} to be rejected`);
  }

  await assert.rejects(() => assertSafePublicUrl("http://localhost/wm"), /Blocked host/);
  await assert.rejects(() => assertSafePublicUrl("http://localhost./wm"), /Blocked host/);
  await assert.rejects(() => assertSafePublicUrl("http://sub.localhost./wm"), /Blocked host/);
  await assert.rejects(() => assertSafePublicUrl("http://box.local./wm"), /Blocked host/);
  await assert.rejects(() => assertSafePublicUrl("http://metadata.internal./wm"), /Blocked host/);
  await assert.rejects(() => assertSafePublicUrl("http://169.254.169.254/latest/meta-data/"), /non-public IP/);
  await assert.rejects(() => assertSafePublicUrl("https://user:pass@example.org/wm"), /credentials/);
  await assert.rejects(() => assertSafePublicUrl("https://peer.example.org:8443/wm"), /non-standard port/);
  await assert.rejects(() => assertSafePublicUrl("http://peer.example.org:8080/wm"), /non-standard port/);
  await assert.rejects(() => assertSafePublicUrl("http://peer.example.org:22/wm"), /non-standard port/);
  await assert.rejects(
    () => assertSafePublicUrl("https://rebind.example.org/wm", async () => [{ address: "10.0.0.5" }]),
    /non-public resolved IP/,
  );
  await assert.rejects(
    () =>
      assertSafePublicUrl("https://mixed.example.org/wm", async () => [
        { address: "93.184.216.34" },
        { address: "64:ff9b::127.0.0.1" },
      ]),
    /non-public resolved IP/,
  );

  const ok = await assertSafePublicUrl("https://peer.example.org/wm", async () => [
    { address: "93.184.216.34" },
    { address: "2606:2800:220:1:248:1893:25c8:1946" },
  ]);
  assert.equal(ok.url.hostname, "peer.example.org");
  assert.deepEqual(ok.addresses, [
    { address: "93.184.216.34", family: 4 },
    { address: "2606:2800:220:1:248:1893:25c8:1946", family: 6 },
  ]);

  const okLiteral = await assertSafePublicUrl("https://93.184.216.34:443/wm");
  assert.deepEqual(okLiteral.addresses, [{ address: "93.184.216.34", family: 4 }]);
});

test("extractExternalTargets handles nested <article>, skips pages without <article>, quotes with >, and ignores secondary articles", () => {
  const html = `
    <header><a href="https://nav-only.example.org/">Nav</a></header>
    <article class="h-entry">
      <a class="u-in-reply-to" title="a > b" href="https://peer.example.org/note?x=1&amp;y=2#frag">Reply</a>
      <a href="https://peer.example.org/note?x=1&amp;y=2">Duplicate without frag</a>
      <article class="embedded-quote">
        <a href="https://nested.example.org/inside">Nested</a>
      </article>
      <a href="https://after-nested.example.org/post">After Nested</a>
      <textarea><a href="https://textarea-ignored.example.org/">Ignored</a></textarea>
      <template><a href="https://template-ignored.example.org/">Ignored</a></template>
      <a href="/posts/internal/">Internal</a>
      <a href="https://rgoswami.me/about/">Same origin</a>
      <a href="mailto:test@example.org">Mail</a>
      <a class="u-syndication" href="https://mathstodon.xyz/@rgoswami/123">Mastodon</a>
    </article>
    <section id="webmentions">
      <article class="webmention h-cite">
        <a href="https://incoming-reply.example.org/do-not-echo">Reply author</a>
      </article>
    </section>
    <footer><a href="https://footer-only.example.org/">Footer</a></footer>
  `;
  const targets = extractExternalTargets(html, "https://rgoswami.me/posts/2026/12/demo/", "https://rgoswami.me");
  assert.deepEqual(targets, [
    "https://peer.example.org/note?x=1&y=2",
    "https://nested.example.org/inside",
    "https://after-nested.example.org/post",
    "https://mathstodon.xyz/@rgoswami/123",
  ]);

  const noArticle = `<html><body><nav><a href="https://nav.example.org/">Nav</a></nav></body></html>`;
  assert.deepEqual(
    extractExternalTargets(noArticle, "https://rgoswami.me/about/", "https://rgoswami.me"),
    [],
  );
});

test("parseLinkHeaderEndpoint handles RFC 8288 quoting, escapes, duplicate rel, and spoofing attempts", () => {
  assert.equal(
    parseLinkHeaderEndpoint('<https://a.example/ping>; rel="pingback", </wm>; rel="other webmention"', "https://peer.example/post"),
    "https://peer.example/wm",
  );
  assert.equal(
    parseLinkHeaderEndpoint("<https://peer.example/wm>; rel=webmention", "https://peer.example/post"),
    "https://peer.example/wm",
  );
  assert.equal(
    parseLinkHeaderEndpoint('<https://peer.example/notwm>; rel="not-webmention"', "https://peer.example/post"),
    null,
  );
  // Quoted parameter containing "; rel=webmention" must NOT spoof a real rel parameter.
  assert.equal(
    parseLinkHeaderEndpoint('<https://evil.example/wm>; title="x; rel=webmention"', "https://peer.example/post"),
    null,
  );
  // Escaped quote inside title must NOT prematurely close the quoted string.
  assert.equal(
    parseLinkHeaderEndpoint('<https://evil.example/wm>; title="x\\"; rel=webmention"', "https://peer.example/post"),
    null,
  );
  // Escaped backslash right before closing quote MUST close the quoted string properly.
  assert.equal(
    parseLinkHeaderEndpoint('<https://ok.example/wm>; title="ends\\\\"; rel="webmention"', "https://peer.example/post"),
    "https://ok.example/wm",
  );
  // RFC 8288 §3.3: only the first rel parameter in a link-value is honored.
  assert.equal(
    parseLinkHeaderEndpoint('<https://evil.example/wm>; rel="alternate"; rel="webmention"', "https://peer.example/post"),
    null,
  );
  // Comma inside quoted string must not split entries; subsequent real entry must be found.
  assert.equal(
    parseLinkHeaderEndpoint(
      '<https://evil.example/wm>; title="a, </fake>; rel=webmention", </real>; REL = "WebMention"',
      "https://peer.example/post",
    ),
    "https://peer.example/real",
  );
});

test("discoverEndpointFromHtml honors <base href>, > inside quoted attrs, self-closing attrs, inert elements, and single-pass entities", () => {
  const html = `
    <!-- <link rel="webmention" href="https://ignored.example/wm"> -->
    <html><head>
      <title><link rel="webmention" href="/in-title"></title>
      <textarea><link rel="webmention" href="/in-textarea"></textarea>
      <template><link rel="webmention" href="/in-template"></template>
      <iframe srcdoc="x"><link rel="webmention" href="/in-iframe"></iframe>
      <link rel="alternate" href="/feed.xml">
      <link title="x > y" rel="webmention" href="/webmention/endpoint?a=1&amp;b=&amp;lt;2&amp;gt;">
    </head><body>
      <a rel="webmention" href="/later">Later</a>
    </body></html>
  `;
  assert.equal(
    discoverEndpointFromHtml(html, "https://peer.example/blog/post/"),
    "https://peer.example/webmention/endpoint?a=1&b=&lt;2&gt;",
  );
  assert.equal(
    discoverEndpointFromHtml('<link rel="webmention" href="">', "https://peer.example/post"),
    "https://peer.example/post",
  );
  // Unquoted self-closing attribute
  assert.equal(
    discoverEndpointFromHtml("<link href=/wm rel=webmention/>", "https://peer.example/post"),
    "https://peer.example/wm",
  );
  // <base href> resolved against finalUrl
  assert.equal(
    discoverEndpointFromHtml(
      '<html><head><base href="/sub/"><link rel="webmention" href="wm"></head></html>',
      "https://peer.example/blog/post/",
    ),
    "https://peer.example/sub/wm",
  );
  assert.equal(
    discoverEndpointFromHtml(
      '<html><head><base href="https://wm.peer.example/v2/"><link rel="webmention" href="inbox"></head></html>',
      "https://peer.example/blog/post/",
    ),
    "https://wm.peer.example/v2/inbox",
  );
});

test("readTextLimited streams up to maxBytes without failing on Content-Length and slices oversized chunks", async () => {
  const largeFirst = '<link rel="webmention" href="/wm">' + "A".repeat(500);
  const { res, wasCancelled } = makeStreamResponse([largeFirst, "B".repeat(500)], {
    headers: { "content-length": "5000000", "content-type": "text/html" },
  });
  const text = await readTextLimited(res, 64);
  assert.equal(Buffer.byteLength(text, "utf8"), 64);
  assert.equal(text.startsWith('<link rel="webmention" href="/wm">'), true);
  assert.equal(wasCancelled(), true);

  const multi = makeStreamResponse(["hello ", "world and more"]);
  const sliced = await readTextLimited(multi.res, 11);
  assert.equal(sliced, "hello world");
  assert.equal(multi.wasCancelled(), true);
});

test("discoverWebmentionEndpoint blocks redirect-to-private-IP, enforces MAX_REDIRECTS, blocks private endpoints, and handles oversized Content-Length", async () => {
  const publicLookup = async () => [{ address: "93.184.216.34" }];

  // Redirect to private IP must be rejected and redirect body cancelled.
  const redir = makeStreamResponse(["redirecting"], {
    status: 302,
    headers: { location: "http://127.0.0.1/secret" },
  });
  await assert.rejects(
    () =>
      discoverWebmentionEndpoint("https://peer.example.org/start", {
        lookupImpl: publicLookup,
        fetchImpl: async () => redir.res,
      }),
    /non-public IP/,
  );
  assert.equal(redir.wasCancelled(), true);

  // MAX_REDIRECTS exhaustion (4 redirects > MAX_REDIRECTS=3).
  let hops = 0;
  await assert.rejects(
    () =>
      discoverWebmentionEndpoint("https://peer.example.org/hop0", {
        lookupImpl: publicLookup,
        fetchImpl: async () => {
          hops++;
          return makeStreamResponse(["hop"], {
            status: 302,
            headers: { location: `https://peer.example.org/hop${hops}` },
          }).res;
        },
      }),
    /Too many redirects/,
  );
  assert.equal(hops, 4);

  // Private endpoint in Link header must be rejected and response body cancelled.
  const linkPriv = makeStreamResponse(["<html></html>"], {
    status: 200,
    headers: {
      "content-type": "text/html",
      link: '<http://169.254.169.254/latest/meta-data/>; rel="webmention"',
    },
  });
  await assert.rejects(
    () =>
      discoverWebmentionEndpoint("https://peer.example.org/link-priv", {
        lookupImpl: publicLookup,
        fetchImpl: async () => linkPriv.res,
      }),
    /non-public IP/,
  );
  assert.equal(linkPriv.wasCancelled(), true);

  // Private endpoint in HTML <link> must be rejected.
  const htmlPriv = makeStreamResponse(['<link rel="webmention" href="http://127.0.0.1/wm">'], {
    status: 200,
    headers: { "content-type": "text/html" },
  });
  await assert.rejects(
    () =>
      discoverWebmentionEndpoint("https://peer.example.org/html-priv", {
        lookupImpl: publicLookup,
        fetchImpl: async () => htmlPriv.res,
      }),
    /non-public IP/,
  );

  // Large Content-Length page still discovers <link rel="webmention"> from streamed prefix
  // and cancels remaining unread chunks once maxBytes is reached.
  const bigPage = makeStreamResponse(
    [
      '<html><head><link rel="webmention" href="/wm"></head><body>' + "x".repeat(200),
      "y".repeat(2048),
      "z".repeat(2048),
    ],
    {
      status: 200,
      headers: { "content-type": "text/html", "content-length": "9999999" },
    },
  );
  const discovered = await discoverWebmentionEndpoint("https://peer.example.org/big", {
    lookupImpl: publicLookup,
    maxBytes: 128,
    fetchImpl: async () => bigPage.res,
  });
  assert.equal(discovered, "https://peer.example.org/wm");
  assert.equal(bigPage.wasCancelled(), true);
});

test("collectArticlePages sorts newest-first and skips nested pagination directories", async () => {
  const dir = await mkdtemp(join(tmpdir(), "collect-wm-test-"));
  const publicDir = join(dir, "public");
  try {
    await mkdir(join(publicDir, "posts", "alpha"), { recursive: true });
    await mkdir(join(publicDir, "posts", "zeta"), { recursive: true });
    await mkdir(join(publicDir, "posts", "page", "2"), { recursive: true });
    await mkdir(join(publicDir, "posts", "sub", "page", "3"), { recursive: true });

    await writeFile(
      join(publicDir, "posts", "alpha", "index.html"),
      '<html><head><meta property="article:published_time" content="2026-12-20T00:00:00Z"></head><article></article></html>',
      "utf8",
    );
    await writeFile(
      join(publicDir, "posts", "zeta", "index.html"),
      '<html><head><meta property="article:published_time" content="2025-01-01T00:00:00Z"></head><article></article></html>',
      "utf8",
    );
    await writeFile(join(publicDir, "posts", "page", "2", "index.html"), "<article></article>", "utf8");
    await writeFile(join(publicDir, "posts", "sub", "page", "3", "index.html"), "<article></article>", "utf8");

    const pages = await collectArticlePages(publicDir, "https://rgoswami.me", ["posts"]);
    assert.deepEqual(
      pages.map(p => p.sourceUrl),
      [
        "https://rgoswami.me/posts/alpha/",
        "https://rgoswami.me/posts/zeta/",
      ],
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("sendWebmentions discovers endpoints, sends POSTs, handles POST 303/308, respects dry-run, and persists idempotent log with no_endpoint cooldown", async () => {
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
        <a href="https://peer4.example.org/see-other">Peer 4</a>
        <a href="https://peer5.example.org/perm-redir">Peer 5</a>
      </article>`,
      "utf8",
    );

    const posts = [];
    const cancelledBodies = [];
    const fakeLookup = async () => [{ address: "93.184.216.34" }];
    const fakeFetch = async (url, init = {}) => {
      const method = init.method || "GET";
      if (method === "POST") {
        posts.push({ url, body: init.body });
        if (url.includes("peer3")) return { status: 500, ok: false, headers: new Headers() };
        if (url.includes("peer4")) {
          const r = makeStreamResponse(["see other"], {
            status: 303,
            headers: { location: "https://peer4.example.org/receipt" },
          });
          cancelledBodies.push(r.wasCancelled);
          return r.res;
        }
        if (url === "https://peer5.example.org/wm-old") {
          const r = makeStreamResponse(["moved"], {
            status: 308,
            headers: { location: "https://peer5.example.org/wm-new" },
          });
          cancelledBodies.push(r.wasCancelled);
          return r.res;
        }
        return { status: 202, ok: true, headers: new Headers() };
      }
      if (url === "https://peer1.example.org/post") {
        return {
          status: 200,
          ok: true,
          headers: new Headers({
            "content-type": "text/html",
            link: '</webmention>; rel="webmention"',
          }),
          async text() {
            return "<html></html>";
          },
        };
      }
      if (url === "https://peer2.example.org/no-wm") {
        return {
          status: 200,
          ok: true,
          headers: new Headers({ "content-type": "text/html" }),
          async text() {
            return "<html><body>No endpoint</body></html>";
          },
        };
      }
      if (url === "https://peer3.example.org/fail") {
        return {
          status: 200,
          ok: true,
          headers: new Headers({ "content-type": "text/html" }),
          async text() {
            return '<link rel="webmention" href="https://peer3.example.org/wm">';
          },
        };
      }
      if (url === "https://peer4.example.org/see-other") {
        return {
          status: 200,
          ok: true,
          headers: new Headers({ "content-type": "text/html" }),
          async text() {
            return '<link rel="webmention" href="https://peer4.example.org/wm">';
          },
        };
      }
      if (url === "https://peer5.example.org/perm-redir") {
        return {
          status: 200,
          ok: true,
          headers: new Headers({ "content-type": "text/html" }),
          async text() {
            return '<link rel="webmention" href="https://peer5.example.org/wm-old">';
          },
        };
      }
      return { status: 404, ok: false, headers: new Headers(), async text() { return ""; } };
    };

    const runDate = new Date("2026-12-21T00:00:00Z");

    const dry = await sendWebmentions({
      publicDir,
      siteUrl: "https://rgoswami.me",
      logFile,
      dryRun: true,
      hostDelayMs: 0,
      now: runDate,
      fetchImpl: fakeFetch,
      lookupImpl: fakeLookup,
    });
    assert.equal(dry.scannedPages, 1);
    assert.equal(dry.sent, 4);
    assert.equal(dry.noEndpoint, 1);
    assert.equal(posts.length, 0);

    const first = await sendWebmentions({
      publicDir,
      siteUrl: "https://rgoswami.me",
      logFile,
      hostDelayMs: 0,
      now: runDate,
      fetchImpl: fakeFetch,
      lookupImpl: fakeLookup,
    });
    assert.equal(first.sent, 2); // peer1 + peer5 (via 308)
    assert.equal(first.noEndpoint, 1); // peer2
    assert.equal(first.failed, 2); // peer3 (500) + peer4 (303 not treated as delivered)
    assert.equal(posts.some(p => p.url === "https://peer4.example.org/receipt"), false);
    assert.equal(posts.some(p => p.url === "https://peer5.example.org/wm-new"), true);
    assert.equal(cancelledBodies.every(fn => fn()), true);
    assert.equal(posts[0].url, "https://peer1.example.org/webmention");
    assert.match(posts[0].body, /source=https%3A%2F%2Frgoswami\.me%2Fposts%2F2026%2F12%2Fdemo%2F/);

    const logLines = (await readFile(logFile, "utf8")).trim().split("\n");
    assert.deepEqual(logLines, [
      "https://rgoswami.me/posts/2026/12/demo/\thttps://peer1.example.org/post",
      "https://rgoswami.me/posts/2026/12/demo/\thttps://peer2.example.org/no-wm\tno_endpoint\t2026-12-21",
      "https://rgoswami.me/posts/2026/12/demo/\thttps://peer5.example.org/perm-redir",
    ]);

    // Second run within 30-day cooldown skips sent (peer1, peer5) AND no_endpoint (peer2).
    const second = await sendWebmentions({
      publicDir,
      siteUrl: "https://rgoswami.me",
      logFile,
      hostDelayMs: 0,
      now: new Date("2027-01-05T00:00:00Z"),
      fetchImpl: fakeFetch,
      lookupImpl: fakeLookup,
    });
    assert.equal(second.skippedExisting, 3);
    assert.equal(second.pairsChecked, 2); // only peer3 + peer4 retried
    assert.equal(second.sent, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("no_endpoint cooldown prevents maxTargets starvation and expires after 30 days", async () => {
  const dir = await mkdtemp(join(tmpdir(), "starve-wm-test-"));
  const publicDir = join(dir, "public");
  const logFile = join(dir, ".sent_webmentions.log");

  try {
    const newDir = join(publicDir, "posts", "2026", "12", "new-post");
    const oldDir = join(publicDir, "posts", "2024", "01", "old-post");
    await mkdir(newDir, { recursive: true });
    await mkdir(oldDir, { recursive: true });

    await writeFile(
      join(newDir, "index.html"),
      `<article>
        <a href="https://no-wm-1.example.org/a">No WM 1</a>
        <a href="https://no-wm-2.example.org/b">No WM 2</a>
      </article>`,
      "utf8",
    );
    await writeFile(
      join(oldDir, "index.html"),
      `<article>
        <a href="https://valid.example.org/target">Valid Target</a>
      </article>`,
      "utf8",
    );

    const fetched = [];
    const fakeLookup = async () => [{ address: "93.184.216.34" }];
    const fakeFetch = async (url, init = {}) => {
      fetched.push(`${init.method || "GET"} ${url}`);
      if ((init.method || "GET") === "POST") {
        return { status: 202, ok: true, headers: new Headers() };
      }
      if (url === "https://valid.example.org/target") {
        return {
          status: 200,
          ok: true,
          headers: new Headers({ "content-type": "text/html", link: '</wm>; rel="webmention"' }),
          async text() {
            return "<html></html>";
          },
        };
      }
      return {
        status: 200,
        ok: true,
        headers: new Headers({ "content-type": "text/html" }),
        async text() {
          return "<html><body>No webmention</body></html>";
        },
      };
    };

    const day0 = new Date("2026-12-21T00:00:00Z");
    // Run 1: maxTargets=2 checks the newest post's two no_endpoint links first and persists them.
    const run1 = await sendWebmentions({
      publicDir,
      siteUrl: "https://rgoswami.me",
      logFile,
      maxTargets: 2,
      hostDelayMs: 0,
      now: day0,
      fetchImpl: fakeFetch,
      lookupImpl: fakeLookup,
    });
    assert.equal(run1.pairsChecked, 2);
    assert.equal(run1.noEndpoint, 2);
    assert.equal(run1.sent, 0);

    // Run 2 (1 day later): skips the two cached no_endpoint links and reaches the older post's valid target!
    const run2 = await sendWebmentions({
      publicDir,
      siteUrl: "https://rgoswami.me",
      logFile,
      maxTargets: 2,
      hostDelayMs: 0,
      now: new Date("2026-12-22T00:00:00Z"),
      fetchImpl: fakeFetch,
      lookupImpl: fakeLookup,
    });
    assert.equal(run2.skippedExisting, 2);
    assert.equal(run2.pairsChecked, 1);
    assert.equal(run2.sent, 1);

    // After 30+ days, no_endpoint entries expire while sent entries stay permanent.
    const expiredDate = new Date(day0.getTime() + (NO_ENDPOINT_COOLDOWN_DAYS + 1) * 86_400_000);
    const loaded = await loadSentLog(logFile, { now: expiredDate });
    assert.equal(loaded.has("https://rgoswami.me/posts/2024/01/old-post/\thttps://valid.example.org/target"), true);
    assert.equal(loaded.has("https://rgoswami.me/posts/2026/12/new-post/\thttps://no-wm-1.example.org/a"), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("sendWebmentions enforces maxPerHost, per-host delay, and rejects siteUrl with query/hash", async () => {
  await assert.rejects(
    () => sendWebmentions({ siteUrl: "https://rgoswami.me/?x=1", fetchImpl: async () => ({}) }),
    /Invalid siteUrl/,
  );
  await assert.rejects(
    () => sendWebmentions({ siteUrl: "https://rgoswami.me/#frag", fetchImpl: async () => ({}) }),
    /Invalid siteUrl/,
  );

  const dir = await mkdtemp(join(tmpdir(), "rate-wm-test-"));
  const publicDir = join(dir, "public");
  const postDir = join(publicDir, "posts", "2026", "12", "many");
  const logFile = join(dir, ".sent_webmentions.log");

  try {
    await mkdir(postDir, { recursive: true });
    await writeFile(
      join(postDir, "index.html"),
      `<article>
        <a href="https://busy.example.org/1">B1</a>
        <a href="https://busy.example.org/2">B2</a>
        <a href="https://busy.example.org/3">B3</a>
        <a href="https://other.example.org/1">O1</a>
      </article>`,
      "utf8",
    );

    const delays = [];
    const fakeLookup = async () => [{ address: "93.184.216.34" }];
    const fakeFetch = async (_url, init = {}) => {
      if ((init.method || "GET") === "POST") {
        return { status: 202, ok: true, headers: new Headers() };
      }
      return {
        status: 200,
        ok: true,
        headers: new Headers({ "content-type": "text/html", link: '</wm>; rel="webmention"' }),
        async text() {
          return "<html></html>";
        },
      };
    };

    const res = await sendWebmentions({
      publicDir,
      siteUrl: "https://rgoswami.me",
      logFile,
      maxPerHost: 2,
      hostDelayMs: 50,
      delayImpl: async (ms) => {
        delays.push(ms);
      },
      fetchImpl: fakeFetch,
      lookupImpl: fakeLookup,
    });
    assert.equal(res.sent, 3); // 2 on busy.example.org + 1 on other.example.org
    assert.equal(res.skippedHostCap, 1); // 3rd link on busy.example.org skipped by cap
    assert.equal(delays.length > 0, true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
