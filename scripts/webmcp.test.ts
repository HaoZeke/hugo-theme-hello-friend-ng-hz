// WebMCP tool registration on page load: window.toolManager, document.modelContext, and navigator.modelContext.

import assert from "node:assert/strict";
import { test } from "node:test";
import { answerFetches } from "./test-support/network.ts";
import { openPage } from "./test-support/page.ts";

interface RegisteredTool {
  name: string;
  title?: string;
  description?: string;
  naturalLanguageProperties?: {
    description: string;
    inputSchema: Record<string, unknown>;
    outputSchema?: Record<string, unknown>;
  };
  inputSchema?: Record<string, unknown>;
  annotations?: Record<string, unknown>;
  execute: (input: Record<string, unknown>) => Promise<unknown>;
  signal?: AbortSignal;
}

const INDEX_DATA = [
  {
    title: "NEB Path Projections",
    tags: ["chemistry", "neb"],
    categories: ["research"],
    contents: "Minimum energy path diagnostics with RMSD coordinates.",
    snippet: "Minimum energy path diagnostics.",
    link: "/posts/neb-rmsd-projection/",
    section: "posts",
    date: "Dec 26, 2026",
    isoDate: "2026-12-26",
    readingTime: 6,
  },
  {
    title: "Quick Nix Snippet",
    tags: ["nix"],
    categories: ["tools"],
    contents: "Flake helper for reproducible builds.",
    snippet: "Flake helper.",
    link: "/snippets/nix-flake/",
    section: "snippets",
    date: "Dec 20, 2026",
    isoDate: "2026-12-20",
    readingTime: 2,
  },
];

function pageMarkup(): string {
  return `
    <link rel="canonical" href="https://example.com/posts/neb-rmsd-projection/">
    <link rel="cite-as" href="https://doi.org/10.59350/example">
    <link rel="license" href="https://creativecommons.org/licenses/by/4.0/">
    <link rel="alternate" type="text/markdown" href="https://example.com/posts/neb-rmsd-projection/index.md">
    <meta name="citation_title" content="NEB Path Projections">
    <meta name="citation_author" content="Jane Doe">
    <meta name="citation_doi" content="10.59350/example">
    <meta name="citation_publication_date" content="2026/12/26">
    <meta property="zotero:itemType" content="blogPost">
    <script type="application/ld+json">{"@context":"https://schema.org","@type":"BlogPosting","headline":"NEB Path Projections"}</script>
    <a class="cite-this-page__file" download="neb.bib" href="data:application/x-bibtex;charset=utf-8,%40article%7Bneb%7D">BibTeX</a>
    <form role="search" class="search-container" hidden>
      <input type="search" id="search-query" name="q" />
      <select id="search-sort" name="sort"><option value="relevance">Relevance</option></select>
    </form>
    <script data-webmcp data-index="/index.json" data-markdown-index="/llms.txt" data-site-title="Example Blog"></script>
  `;
}

test("registers tools via window.toolManager with AbortSignal and executes them lazily", async (t) => {
  const page = openPage(t, pageMarkup(), "https://example.com/posts/neb-rmsd-projection/");
  const responses: Record<string, string> = {
    "https://example.com/index.json": JSON.stringify(INDEX_DATA),
    "https://example.com/posts/neb-rmsd-projection/index.md": "---\ntitle: NEB\n---\n\n# NEB\n",
    "https://example.com/posts/other/metadata.json": JSON.stringify({ headline: "Other" }),
  };
  const fetched = answerFetches(t, (url) => {
    const body = responses[url.href];
    if (body === undefined) return new Response("not found", { status: 404 });
    return new Response(body, { status: 200 });
  });

  const tools: RegisteredTool[] = [];
  Object.defineProperty(window, "toolManager", {
    configurable: true,
    value: {
      registerTool(def: RegisteredTool, opts?: { signal?: AbortSignal }) {
        tools.push({ ...def, signal: opts?.signal });
      },
    },
  });

  await page.run("webmcp.ts");
  assert.deepEqual(
    tools.map((tool) => tool.name),
    ["search_site", "get_article_markdown", "get_article_citation"],
  );
  // Progressive declarative WebMCP form attributes (kept out of static HTML for HTML5 validation).
  const searchForm = document.querySelector<HTMLFormElement>('form.search-container[role="search"]');
  assert.equal(searchForm?.getAttribute("toolname"), "search_site");
  assert.ok(searchForm?.getAttribute("tooldescription")?.includes("Search"));
  assert.ok(document.querySelector("#search-query")?.getAttribute("toolparamdescription")?.includes("Keywords"));
  assert.ok(document.querySelector("#search-sort")?.getAttribute("toolparamdescription")?.includes("Sort"));
  // Zero network requests on page load.
  assert.equal(fetched.length, 0);
  assert.ok(tools[0]?.naturalLanguageProperties?.description.includes("Example Blog"));
  assert.equal(tools[0]?.signal?.aborted, false);

  const searchResult = (await tools[0]!.execute({ query: "rmsd", section: "posts" })) as {
    total: number;
    results: Array<{ title: string; url: string }>;
  };
  assert.equal(searchResult.total, 1);
  assert.equal(searchResult.results[0]?.title, "NEB Path Projections");
  assert.equal(searchResult.results[0]?.url, "https://example.com/posts/neb-rmsd-projection/");

  const mdResult = (await tools[1]!.execute({})) as { url: string; markdown: string; tokensApprox: number };
  assert.equal(mdResult.url, "https://example.com/posts/neb-rmsd-projection/index.md");
  assert.match(mdResult.markdown, /# NEB/);
  assert.ok(mdResult.tokensApprox > 0);

  await assert.rejects(
    tools[1]!.execute({ path: "https://evil.example/secret.md" }),
    /same-origin/,
  );

  const citeCurrent = (await tools[2]!.execute({})) as {
    title: string;
    authors: string[];
    doi: string;
    itemType: string;
    bibtex: string;
  };
  assert.equal(citeCurrent.title, "NEB Path Projections");
  assert.deepEqual(citeCurrent.authors, ["Jane Doe"]);
  assert.equal(citeCurrent.doi, "10.59350/example");
  assert.equal(citeCurrent.itemType, "blogPost");
  assert.equal(citeCurrent.bibtex, "@article{neb}");

  const citeOther = (await tools[2]!.execute({ path: "/posts/other/" })) as {
    url: string;
    jsonLd: { headline: string };
  };
  assert.equal(citeOther.url, "https://example.com/posts/other/metadata.json");
  assert.equal(citeOther.jsonLd.headline, "Other");

  window.dispatchEvent(new Event("pagehide"));
  assert.equal(tools[0]?.signal?.aborted, true);
});

test("falls back to document.modelContext and navigator.modelContext, and is a safe no-op otherwise", async (t) => {
  const pageDoc = openPage(t, pageMarkup(), "https://example.com/");
  const docTools: RegisteredTool[] = [];
  Object.defineProperty(document, "modelContext", {
    configurable: true,
    value: {
      registerTool(def: RegisteredTool, opts?: { signal?: AbortSignal }) {
        docTools.push({ ...def, signal: opts?.signal });
      },
    },
  });
  await pageDoc.run("webmcp.ts");
  assert.equal(docTools.length, 3);
  assert.ok(docTools[0]?.description?.includes("Example Blog"));

  const pageNav = openPage(t, pageMarkup(), "https://example.com/");
  const navTools: RegisteredTool[] = [];
  Object.defineProperty(navigator, "modelContext", {
    configurable: true,
    value: {
      registerTool(def: RegisteredTool, opts?: { signal?: AbortSignal }) {
        navTools.push({ ...def, signal: opts?.signal });
      },
    },
  });
  await pageNav.run("webmcp.ts");
  assert.equal(navTools.length, 3);

  const pageNone = openPage(t, pageMarkup(), "https://example.com/");
  const fetched = answerFetches(t, () => new Response("unexpected", { status: 500 }));
  await pageNone.run("webmcp.ts");
  assert.equal(fetched.length, 0);
});
