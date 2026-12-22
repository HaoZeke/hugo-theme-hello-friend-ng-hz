import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  fetchAllWebmentions,
  mergeMentions,
  parseArgs,
  redactSecret,
  sanitizeMention,
  targetToSlug,
  writeMentionsBySlug,
} from "./fetch-webmentions.mjs";

test("parseArgs parses flags, env defaults, and validation errors", () => {
  const fromEnv = parseArgs([], {
    WEBMENTIONS_DOMAIN: "Example.COM",
    WEBMENTIONS_TOKEN: "tok-123",
    WEBMENTIONS_DIR: "custom/wm",
  });
  assert.equal(fromEnv.domain, "example.com");
  assert.equal(fromEnv.token, "tok-123");
  assert.equal(fromEnv.dataDir, "custom/wm");
  assert.equal(fromEnv.sinceDays, 30);
  assert.equal(fromEnv.perPage, 500);
  assert.equal(fromEnv.allowWww, true);

  const fromFlags = parseArgs(
    [
      "--domain=rgoswami.me",
      "--token",
      "secret-xyz",
      "--out",
      "data/wm",
      "--all",
      "--per-page=100",
      "--max-pages",
      "5",
      "--base-path",
      "/blog/",
      "--no-www",
      "--strict",
    ],
    {},
  );
  assert.equal(fromFlags.domain, "rgoswami.me");
  assert.equal(fromFlags.token, "secret-xyz");
  assert.equal(fromFlags.dataDir, "data/wm");
  assert.equal(fromFlags.all, true);
  assert.equal(fromFlags.perPage, 100);
  assert.equal(fromFlags.maxPages, 5);
  assert.equal(fromFlags.basePath, "/blog");
  assert.equal(fromFlags.allowWww, false);
  assert.equal(fromFlags.strict, true);

  assert.equal(parseArgs(["--help"], {}).help, true);
  assert.throws(() => parseArgs(["--domain", "not a domain"], {}), /Invalid domain/);
  assert.throws(() => parseArgs(["--per-page", "1001"], {}), /between 1 and 1000/);
  assert.throws(() => parseArgs(["--since", "not-a-date"], {}), /Invalid ISO timestamp/);
  assert.throws(() => parseArgs(["--unknown"], {}), /Unknown option/);
});

test("targetToSlug normalizes valid URLs and rejects unsafe or off-domain targets", () => {
  assert.equal(
    targetToSlug("https://example.com/posts/2026/11/demo/", "example.com"),
    "--posts--2026--11--demo",
  );
  assert.equal(
    targetToSlug("https://www.example.com/posts/2026/11/demo", "example.com"),
    "--posts--2026--11--demo",
  );
  assert.equal(
    targetToSlug("https://www.example.com/posts/demo/", "example.com", { allowWww: false }),
    null,
  );
  assert.equal(targetToSlug("https://example.com/", "example.com"), "index");
  assert.equal(
    targetToSlug("https://example.com/blog/posts/demo/", "example.com", { basePath: "/blog" }),
    "--posts--demo",
  );
  assert.equal(
    targetToSlug("https://example.com/blog/", "example.com", { basePath: "/blog/" }),
    "index",
  );
  assert.equal(
    targetToSlug("https://example.com/blogger/demo/", "example.com", { basePath: "/blog" }),
    null,
  );
  assert.equal(targetToSlug("https://evil.example.org/posts/demo/", "example.com"), null);
  assert.equal(targetToSlug("javascript:alert(1)", "example.com"), null);
  assert.equal(targetToSlug("https://user:pass@example.com/posts/demo/", "example.com"), null);
  assert.equal(targetToSlug("https://example.com/posts/%2e%2e/secret/", "example.com"), null);
  assert.equal(targetToSlug(" https://example.com/posts/../secret/", "example.com"), null);
  assert.equal(targetToSlug("https://example.com/posts/a%2fb/", "example.com"), null);
  assert.equal(targetToSlug("https://example.com/posts/demo%00/", "example.com"), null);
  assert.equal(targetToSlug(`https://example.com/posts/${"a".repeat(220)}/`, "example.com"), null);
});

test("sanitizeMention strips untrusted HTML, bad schemes, and unknown properties", () => {
  const cleaned = sanitizeMention({
    "wm-id": 42,
    "wm-property": "in-reply-to",
    "wm-target": "https://example.com/posts/demo/",
    url: "javascript:alert(1)",
    author: {
      name: "Alice\x00",
      url: "https://alice.example/",
      photo: "http://insecure.example/a.png",
    },
    content: {
      html: "<script>alert(1)</script><p>Hello <b>world</b></p>",
    },
    extraUntrusted: { nested: true },
  });
  assert.equal(cleaned["wm-id"], 42);
  assert.equal(cleaned.url, undefined);
  assert.equal(cleaned.author.name, "Alice");
  assert.equal(cleaned.author.url, "https://alice.example/");
  assert.equal(cleaned.author.photo, undefined);
  assert.deepEqual(cleaned.content, { text: "Hello world" });
  assert.equal(cleaned.extraUntrusted, undefined);

  assert.equal(sanitizeMention({ "wm-id": 43, "wm-property": "bogus" }), null);
  assert.equal(sanitizeMention({ "wm-id": 44, "wm-private": true }), null);
  assert.equal(
    redactSecret("err https://webmention.io/?token=a%2Bb%2Fc%3D", "a+b/c="),
    "err https://webmention.io/?token=[REDACTED]",
  );
});

test("sanitizeMention decodes named and numeric HTML character references in stripped HTML", () => {
  const cleaned = sanitizeMention({
    "wm-id": 55,
    "wm-property": "in-reply-to",
    "wm-target": "https://example.com/posts/demo/",
    content: {
      html: "<p>A&nbsp;&amp;&nbsp;B: &lt;code&gt; &quot;hi&quot; &apos;ok&apos; &#39;s&#39; &#65; &#x62; &#x1F422; &amp;lt;safe&amp;gt; &#99999999; &#xD800;</p>",
    },
  });
  assert.deepEqual(cleaned.content, {
    text: `A & B: <code> "hi" 'ok' 's' A b \u{1F422} &lt;safe&gt;`,
  });
});

test("fetchAllWebmentions rejects non-webmention.io endpoints and caps pagination", async () => {
  await assert.rejects(
    () =>
      fetchAllWebmentions({
        domain: "example.com",
        token: "tok",
        endpoint: "https://evil.example/api",
        fetchImpl: async () => {
          throw new Error("should not call fetch");
        },
      }),
    /Refusing unexpected webmention API host/,
  );
  assert.throws(() => parseArgs(["--max-pages", "999"], {}), /between 1 and 100/);
});

test("mergeMentions deduplicates by wm-id, drops wm-private, and sorts deterministically", () => {
  const existing = [
    { "wm-id": 20, "wm-received": "2026-11-01T10:00:00Z", content: { text: "old" } },
    { "wm-id": 10, "wm-received": "2026-11-01T08:00:00Z", content: { text: "keep" } },
    { "wm-id": 15, "wm-received": "2026-11-01T09:00:00Z", content: { text: "to-retract" } },
  ];
  const incoming = [
    { "wm-id": 20, "wm-received": "2026-11-02T10:00:00Z", content: { text: "updated" } },
    { "wm-id": 15, "wm-received": "2026-11-02T09:00:00Z", "wm-private": true },
    { "wm-id": 30, "wm-received": "2026-11-03T09:00:00Z", "wm-private": true },
    { "wm-id": 5, "wm-received": "2026-11-01T07:00:00Z", content: { text: "first" } },
  ];
  const merged = mergeMentions(existing, incoming);
  assert.deepEqual(
    merged.map((m) => [m["wm-id"], m.content.text]),
    [
      [5, "first"],
      [10, "keep"],
      [20, "updated"],
    ],
  );
});

test("fetchAllWebmentions paginates until short page and redacts token on failure", async () => {
  const seenUrls = [];
  const pages = [
    [{ "wm-id": 1 }, { "wm-id": 2 }],
    [{ "wm-id": 3 }],
  ];
  const fakeFetch = async (url) => {
    seenUrls.push(url);
    const u = new URL(url);
    const page = Number(u.searchParams.get("page"));
    return {
      ok: true,
      status: 200,
      headers: new Headers(),
      async text() {
        return JSON.stringify({ type: "feed", children: pages[page] || [] });
      },
    };
  };

  const result = await fetchAllWebmentions({
    domain: "example.com",
    token: "super-secret-token",
    perPage: 2,
    maxPages: 5,
    fetchImpl: fakeFetch,
  });
  assert.equal(result.pagesFetched, 2);
  assert.equal(result.mentions.length, 3);
  assert.equal(seenUrls.length, 2);

  await assert.rejects(
    () =>
      fetchAllWebmentions({
        domain: "example.com",
        token: "super-secret-token",
        fetchImpl: async () => {
          throw new Error("failed requesting ?token=super-secret-token");
        },
      }),
    (err) => {
      assert.ok(!err.message.includes("super-secret-token"));
      assert.ok(err.message.includes("[REDACTED]"));
      return true;
    },
  );

  assert.equal(redactSecret("tok=abc&x=abc", "abc"), "tok=[REDACTED]&x=[REDACTED]");

  await assert.rejects(
    () =>
      fetchAllWebmentions({
        domain: "example.com",
        token: "tok",
        maxResponseBytes: 16,
        fetchImpl: async () => ({
          ok: true,
          status: 200,
          headers: new Headers({ "content-length": "999" }),
          async text() {
            return "{}";
          },
        }),
      }),
    /exceeded size limit/,
  );
});

test("writeMentionsBySlug writes atomically, merges incrementally, and skips unchanged files", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wm-test-"));
  try {
    const batch1 = [
      {
        "wm-id": 101,
        "wm-target": "https://example.com/posts/2026/11/demo/",
        "wm-property": "like-of",
        "wm-received": "2026-11-16T09:00:00Z",
      },
      {
        "wm-id": 102,
        "wm-target": "https://other.invalid/posts/demo/",
        "wm-property": "like-of",
      },
    ];
    const r1 = await writeMentionsBySlug(batch1, { domain: "example.com", dataDir: dir });
    assert.equal(r1.filesWritten, 1);
    assert.equal(r1.filesUnchanged, 0);
    assert.equal(r1.skipped, 1);

    const r2 = await writeMentionsBySlug(batch1, { domain: "example.com", dataDir: dir });
    assert.equal(r2.filesWritten, 0);
    assert.equal(r2.filesUnchanged, 1);

    const batch2 = [
      {
        "wm-id": 103,
        "wm-target": "https://example.com/posts/2026/11/demo/",
        "wm-property": "in-reply-to",
        "wm-received": "2026-11-17T10:00:00Z",
        content: { text: "Great write-up!" },
      },
    ];
    const r3 = await writeMentionsBySlug(batch2, { domain: "example.com", dataDir: dir });
    assert.equal(r3.filesWritten, 1);
    assert.equal(r3.mentionsSaved, 2);

    const saved = JSON.parse(await readFile(join(dir, "--posts--2026--11--demo.json"), "utf8"));
    assert.deepEqual(
      saved.map((m) => m["wm-id"]),
      [101, 103],
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
