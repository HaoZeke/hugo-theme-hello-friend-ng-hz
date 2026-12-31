// The copies in Markdown that write-markdown puts beside the articles of a built site.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { loadParser } from "./lib/html.ts";
import { AGENTSKILLS_SCHEMA, copyOf, fullText } from "./lib/markdown-copy.ts";
import { folderWith, runScript } from "./test-support/folder.ts";
import { run } from "./write-markdown.ts";

const parser = await loadParser();

/** The page of an article with a link to a copy of itself. `parts` are what it has around its content. */
function pageOf(path: string, title: string, parts = "", head = ""): string {
  return `<!doctype html><title>Ice</title>${head}
    <link rel="canonical" href="https://site.example${path}">
    <link rel="alternate" type="text/markdown" href="https://site.example${path}index.md">
    <main><article><h1><a href="${path}">${title}</a></h1>${parts}
    <div class="post-content"><p>It <a href="/water/">melts</a>.</p></div></article></main>`;
}

const published = (day: string): string => `<time class="dt-published" datetime="${day}T00:00:00Z">A day</time>`;
const textOf = (html: string): string | undefined => copyOf(html, parser)?.text;

test("a copy has the facts about its article in front of its text", () => {
  const parts = `${published("1935-12-01")}<time class="dt-updated" datetime="1936-01-02">Later</time>
    <span class="p-author">L. Pauling</span><p class="post-freshness" role="note">It is <b>old</b>.</p>
    <nav class="article-terms"><a href="/categories/physics/">Physics</a><a rel="tag" href="/tags/ice/">ice</a></nav>`;
  const text = `---
title: "How \\"ice\\" melts"
author: "L. Pauling"
date: "1935-12-01"
lastmod: "1936-01-02"
tags: ["ice"]
url: "https://site.example/posts/ice/"
doi: "10.1021/ja01315a102"
license: "https://creativecommons.org/licenses/by/4.0/"
---

# How "ice" *melts*

> [!IMPORTANT]
> It is **old**.

It [melts](https://site.example/water/).
`;
  const head = `<meta name="citation_doi" content="10.1021/ja01315a102">
    <link rel="license" href="https://creativecommons.org/licenses/by/4.0/">`;
  const page = pageOf("/posts/ice/", "How &quot;ice&quot;\n <em>melts</em>", parts, head);
  assert.deepEqual(copyOf(page, parser), { date: "1935-12-01", text });
});

test("facts that an article does not have are left out", () => {
  const start = '---\ntitle: "Ice"\nurl: "https://site.example/ice/"\n---\n\n# Ice\n\nIt [melts]';
  assert.ok(textOf(pageOf("/ice/", "Ice"))?.startsWith(start));
});

test("the authors are those of the article, or else the one in the head of the page", () => {
  const head = '<meta name="author" content="The Site">';
  const authors = '<a class="p-author">L. Pauling</a> and <a class="p-author">J. D. Bernal</a>';
  assert.match(textOf(pageOf("/ice/", "Ice", authors, head)) ?? "", /^author: \["L\. Pauling","J\. D\. Bernal"\]$/m);
  assert.match(textOf(pageOf("/ice/", "Ice", "", head)) ?? "", /^author: "The Site"$/m);
});

test("only a page that links to a copy has one, and it needs an article", () => {
  const page = pageOf("/ice/", "Ice");
  assert.equal(copyOf(page.replace("text/markdown", "application/rss+xml"), parser), undefined);
  for (const part of ["h1", "post-content", "canonical"]) {
    assert.throws(() => copyOf(page.replaceAll(part, "x-x"), parser), /^Error: It has no article/, part);
  }
});

test("the full text starts like the index, and has the newest article first", () => {
  const index = "# The Site\n\n> About ice.\n\n## Navigation\n\n- [Home](/)\n";
  const copies = [
    { date: "", text: "None\n" },
    { date: "1935-12-01", text: "Old\n" },
    { date: "1936-01-02", text: "New\n" },
  ];
  assert.equal(fullText(index, copies), "# The Site\n\n> About ice.\n\nNew\n\nOld\n\nNone\n");
});

test("each copy is beside its page, and each index has the articles below it beside itself", (t) => {
  const site = folderWith(t, {
    "llms.txt": "# The Site\n\n## Navigation\n",
    "index.html": "<title>The Site</title>",
    "posts/ice/index.html": pageOf("/posts/ice/", "Ice", published("1935-12-01")),
    "posts/snow.html": pageOf("/posts/snow.html", "Snow", published("1936-01-02")),
    "fr/llms.txt": "# Le site\n\n## Navigation\n",
    "fr/posts/glace/index.html": pageOf("/fr/posts/glace/", "Glace"),
  });
  const { status, stdout, stderr } = runScript("write-markdown.ts", site);
  assert.deepEqual({ status, stdout, stderr }, { status: 0, stdout: "Wrote 3 articles in Markdown\n", stderr: "" });

  const headingsIn = (path: string): string[] => readFileSync(join(site, path), "utf8").match(/^# .*/gm) ?? [];
  assert.deepEqual(headingsIn("posts/ice/index.md"), ["# Ice"]);
  assert.deepEqual(headingsIn("posts/snow.md"), ["# Snow"]);
  assert.deepEqual(headingsIn("llms-full.txt"), ["# The Site", "# Snow", "# Ice"]);
  assert.deepEqual(headingsIn("fr/llms-full.txt"), ["# Le site", "# Glace"]);
  assert.equal(existsSync(join(site, "index.md")), false);

  const manifest = JSON.parse(readFileSync(join(site, ".well-known/agent-skills/index.json"), "utf8"));
  assert.equal(manifest.$schema, AGENTSKILLS_SCHEMA);
  assert.equal(manifest.skills.length, 2);
  const sha = (rel: string): string =>
    `sha256:${createHash("sha256").update(readFileSync(join(site, rel))).digest("hex")}`;
  assert.deepEqual(
    manifest.skills.map((s: { name: string; type: string; url: string; digest: string }) => [
      s.name,
      s.type,
      s.url,
      s.digest,
    ]),
    [
      [
        "the-site-site-guide",
        "skill-md",
        "https://site.example/.well-known/agent-skills/the-site-site-guide/SKILL.md",
        sha(".well-known/agent-skills/the-site-site-guide/SKILL.md"),
      ],
      [
        "the-site-markdown-archive",
        "skill-md",
        "https://site.example/.well-known/agent-skills/the-site-markdown-archive/SKILL.md",
        sha(".well-known/agent-skills/the-site-markdown-archive/SKILL.md"),
      ],
    ],
  );
  const guideSkill = readFileSync(join(site, ".well-known/agent-skills/the-site-site-guide/SKILL.md"), "utf8");
  assert.match(guideSkill, /^---\nname: the-site-site-guide\ndescription: /);
  assert.ok(guideSkill.includes("https://site.example/llms.txt"));
});

test("the discovery manifest resolves subpath home URLs from the root index", (t) => {
  const site = folderWith(t, {
    "llms.txt": "# Research Blog\n\n> Notes on physics.\n\n## Navigation\n\n- [Home](https://example.org/blog/)\n",
    "posts/ice/index.html": pageOf(
      "/blog/posts/ice/",
      "Ice",
      published("1935-12-01"),
      `<link rel="describedby" type="application/ld+json" href="https://example.org/blog/posts/ice/metadata.json">
      <script type="application/ld+json">{"@context":"https://schema.org","@type":"BlogPosting","headline":"Ice"}</script>`,
    ),
  });
  assert.equal(runScript("write-markdown.ts", site).status, 0);
  const manifest = JSON.parse(readFileSync(join(site, ".well-known/agent-skills/index.json"), "utf8"));
  assert.equal(
    manifest.skills[0].url,
    "https://example.org/blog/.well-known/agent-skills/research-blog-site-guide/SKILL.md",
  );
  assert.equal(
    manifest.skills[1].url,
    "https://example.org/blog/.well-known/agent-skills/research-blog-markdown-archive/SKILL.md",
  );
  assert.equal(manifest.skills[0].description, "Research Blog site navigation guide: Notes on physics.");
  const metadata = JSON.parse(readFileSync(join(site, "posts/ice/metadata.json"), "utf8"));
  assert.equal(metadata.headline, "Ice");
});

test("the discovery manifest normalizes uglyURLs home index.html links", (t) => {
  const site = folderWith(t, {
    "llms.txt": "# Ugly Blog\n\n## Navigation\n\n- [Home](https://example.org/blog/index.html)\n",
    "posts/ice.html": pageOf("/blog/posts/ice.html", "Ice", published("1935-12-01")),
  });
  assert.equal(runScript("write-markdown.ts", site).status, 0);
  const manifest = JSON.parse(readFileSync(join(site, ".well-known/agent-skills/index.json"), "utf8"));
  assert.equal(
    manifest.skills[0].url,
    "https://example.org/blog/.well-known/agent-skills/ugly-blog-site-guide/SKILL.md",
  );
  assert.ok(existsSync(join(site, ".well-known/agent-skills/ugly-blog-site-guide/SKILL.md")));
});

test("a site without an index has only the copies", (t) => {
  const site = folderWith(t, { "ice/index.html": pageOf("/ice/", "Ice") });
  assert.equal(runScript("write-markdown.ts", site).status, 0);
  assert.ok(existsSync(join(site, "ice/index.md")));
  assert.equal(existsSync(join(site, "llms-full.txt")), false);
  assert.equal(existsSync(join(site, ".well-known/agent-skills/index.json")), false);
});

test("the command says when no page has a copy, and which page it cannot read", async (t) => {
  const { status, stderr } = runScript("write-markdown.ts", folderWith(t, { "index.html": "<title>Ice</title>" }));
  assert.match(stderr, /^No page in .* links to a copy\. Set markdownCopy = true in \[params\]/);
  assert.equal(status, 1);
  const broken = folderWith(t, { "ice/index.html": '<link rel="alternate" type="text/markdown" href="/">' });
  await assert.rejects(run([broken]), /^Error: Failed to copy .*index\.html: It has no article/);
});
