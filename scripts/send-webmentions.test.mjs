import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  assertSafePublicUrl,
  discoverEndpointFromHtml,
  extractExternalTargets,
  isPublicIp,
  parseArgs,
  parseLinkHeaderEndpoint,
  sendWebmentions,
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

test("isPublicIp and assertSafePublicUrl block loopback, private, metadata, and internal hosts", async () => {
  assert.equal(isPublicIp("93.184.216.34"), true);
  assert.equal(isPublicIp("2606:2800:220:1:248:1893:25c8:1946"), true);

  for (const blocked of [
    "127.0.0.1",
    "10.0.0.1",
    "172.16.5.1",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "::1",
    "fc00::1",
    "fe80::1",
    "::ffff:127.0.0.1",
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

  const ok = await assertSafePublicUrl("https://peer.example.org/wm", async () => [{ address: "93.184.216.34" }]);
  assert.equal(ok.hostname, "peer.example.org");
});

test("extractExternalTargets scans article scope and deduplicates external URLs", () => {
  const html = `
    <header><a href="https://nav-only.example.org/">Nav</a></header>
    <article class="h-entry">
      <a class="u-in-reply-to" href="https://peer.example.org/note#frag">Reply</a>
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
    "https://mathstodon.xyz/@rgoswami/123",
  ]);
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

test("sendWebmentions discovers endpoints, sends POSTs, respects dry-run, and persists idempotent log", async () => {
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
    const fakeLookup = async () => [{ address: "93.184.216.34" }];
    const fakeFetch = async (url, init = {}) => {
      if ((init.method || "GET") === "POST") {
        posts.push({ url, body: init.body });
        if (url.includes("peer3")) return { status: 500, ok: false, headers: new Headers() };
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
      return { status: 404, ok: false, headers: new Headers(), async text() { return ""; } };
    };

    const dry = await sendWebmentions({
      publicDir,
      siteUrl: "https://rgoswami.me",
      logFile,
      dryRun: true,
      fetchImpl: fakeFetch,
      lookupImpl: fakeLookup,
    });
    assert.equal(dry.scannedPages, 1);
    assert.equal(dry.sent, 2);
    assert.equal(dry.noEndpoint, 1);
    assert.equal(posts.length, 0);

    const first = await sendWebmentions({
      publicDir,
      siteUrl: "https://rgoswami.me",
      logFile,
      fetchImpl: fakeFetch,
      lookupImpl: fakeLookup,
    });
    assert.equal(first.sent, 1);
    assert.equal(first.noEndpoint, 1);
    assert.equal(first.failed, 1);
    assert.equal(posts.length, 2);
    assert.equal(posts[0].url, "https://peer1.example.org/webmention");
    assert.match(posts[0].body, /source=https%3A%2F%2Frgoswami\.me%2Fposts%2F2026%2F12%2Fdemo%2F/);

    const logContent = await readFile(logFile, "utf8");
    assert.equal(
      logContent.trim(),
      "https://rgoswami.me/posts/2026/12/demo/\thttps://peer1.example.org/post",
    );

    const second = await sendWebmentions({
      publicDir,
      siteUrl: "https://rgoswami.me",
      logFile,
      fetchImpl: fakeFetch,
      lookupImpl: fakeLookup,
    });
    assert.equal(second.skippedExisting, 1);
    assert.equal(second.sent, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
