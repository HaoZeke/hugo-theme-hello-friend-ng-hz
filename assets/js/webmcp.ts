// WebMCP tool registration for browser-hosted AI agents.
// Registers read-only site discovery, search, Markdown retrieval, and citation tools
// on page load when window.toolManager, document.modelContext, or navigator.modelContext
// is exposed by the browser. Performs zero network requests until a tool is invoked.

import { type Entry, matchPages, prepare } from "./lib/local-search.ts";
import { once } from "./lib/once.ts";
import { openSearchIndex } from "./lib/search-index.ts";
import { sameOriginUrl } from "./lib/urls.ts";

interface JsonSchema {
  type: string;
  description?: string;
  properties?: Record<string, unknown>;
  required?: string[];
  items?: Record<string, unknown>;
  additionalProperties?: boolean;
}

interface ToolAnnotations {
  readOnlyHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

interface ToolSpec {
  name: string;
  title: string;
  description: string;
  inputSchema: JsonSchema;
  outputSchema: JsonSchema;
  annotations: ToolAnnotations;
  execute: (input: Record<string, unknown>) => Promise<unknown>;
}

interface ToolManagerHost {
  registerTool(
    definition: {
      name: string;
      title: string;
      naturalLanguageProperties: {
        description: string;
        inputSchema: JsonSchema;
        outputSchema: JsonSchema;
      };
      annotations: ToolAnnotations;
      execute: (input: Record<string, unknown>) => Promise<unknown>;
    },
    options?: { signal?: AbortSignal },
  ): void;
}

interface ModelContextHost {
  registerTool(
    definition: {
      name: string;
      title: string;
      description: string;
      inputSchema: JsonSchema;
      annotations: ToolAnnotations;
      execute: (input: Record<string, unknown>) => Promise<unknown>;
    },
    options?: { signal?: AbortSignal },
  ): void;
}

type WebMcpWindow = Window & {
  toolManager?: ToolManagerHost;
};

type WebMcpDocument = Document & {
  modelContext?: ModelContextHost;
};

type WebMcpNavigator = Navigator & {
  modelContext?: ModelContextHost;
};

const SEARCH_WEIGHTS = { title: 4, topics: 2, text: 1, phrase: 3 };
const DEFAULT_LIMIT = 8;
const MAX_LIMIT = 25;

function textOf(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function limitOf(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_LIMIT;
  return Math.max(1, Math.min(MAX_LIMIT, Math.trunc(value)));
}

function markdownTargetOf(rawPath: string, doc: Document, markdownIndexPath: string): string {
  if (!rawPath) {
    const alternate = doc.querySelector<HTMLLinkElement>('link[rel="alternate"][type="text/markdown"]')?.getAttribute("href");
    if (alternate) {
      const same = sameOriginUrl(alternate);
      if (same) return same;
    }
    const indexTarget = sameOriginUrl(markdownIndexPath);
    if (indexTarget) return indexTarget;
    return sameOriginUrl("/llms.txt");
  }

  const resolved = sameOriginUrl(rawPath);
  if (!resolved) {
    throw new Error("Path must be a same-origin URL on this site.");
  }
  const url = new URL(resolved);
  if (url.pathname === "/" || url.pathname === "") {
    return sameOriginUrl(markdownIndexPath) || `${url.origin}/llms.txt`;
  }
  if (url.pathname.endsWith(".md") || url.pathname.endsWith(".txt")) {
    return url.href;
  }
  if (url.pathname.endsWith("/index.html")) {
    url.pathname = url.pathname.replace(/\/index\.html$/, "/index.md");
    return url.href;
  }
  if (url.pathname.endsWith(".html")) {
    url.pathname = url.pathname.replace(/\.html$/, ".md");
    return url.href;
  }
  url.pathname = `${url.pathname.replace(/\/+$/, "")}/index.md`;
  return url.href;
}

function metadataTargetOf(rawPath: string): string {
  const resolved = sameOriginUrl(rawPath);
  if (!resolved) {
    throw new Error("Path must be a same-origin URL on this site.");
  }
  const url = new URL(resolved);
  if (url.pathname.endsWith(".json")) return url.href;
  if (url.pathname.endsWith("/index.html")) {
    url.pathname = url.pathname.replace(/\/index\.html$/, "/metadata.json");
    return url.href;
  }
  if (url.pathname.endsWith(".html")) {
    url.pathname = url.pathname.replace(/\.html$/, ".metadata.json");
    return url.href;
  }
  url.pathname = `${url.pathname.replace(/\/+$/, "")}/metadata.json`;
  return url.href;
}

function metaValues(doc: Document, name: string): string[] {
  const out: string[] = [];
  for (const tag of doc.querySelectorAll<HTMLMetaElement>(`meta[name="${name}"]`)) {
    const content = tag.getAttribute("content")?.trim();
    if (content) out.push(content);
  }
  return out;
}

function decodeDataHref(href: string | null): string | undefined {
  if (!href || !href.startsWith("data:")) return undefined;
  const comma = href.indexOf(",");
  if (comma < 0) return undefined;
  try {
    return decodeURIComponent(href.slice(comma + 1));
  } catch {
    return undefined;
  }
}

function citationFromDocument(doc: Document): Record<string, unknown> {
  const canonical =
    doc.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.getAttribute("href") || location.href;
  const citeAs = doc.querySelector<HTMLLinkElement>('link[rel="cite-as"]')?.getAttribute("href") || canonical;
  const license = doc.querySelector<HTMLLinkElement>('link[rel="license"]')?.getAttribute("href") || undefined;
  const doi = metaValues(doc, "citation_doi")[0] || undefined;
  const title = metaValues(doc, "citation_title")[0] || doc.title;
  const citationAuthors = metaValues(doc, "citation_author");
  const authors = citationAuthors.length
    ? citationAuthors
    : metaValues(doc, "author")
        .flatMap((line) => line.split(","))
        .map((name) => name.trim())
        .filter(Boolean);
  const date = metaValues(doc, "citation_publication_date")[0] || undefined;
  const abstract = metaValues(doc, "citation_abstract")[0] || metaValues(doc, "description")[0] || undefined;
  const keywords = metaValues(doc, "citation_keywords")[0]
    ?.split(";")
    .map((word) => word.trim())
    .filter(Boolean);
  const itemType =
    doc.querySelector<HTMLMetaElement>('meta[property="zotero:itemType"]')?.getAttribute("content")?.trim() ||
    undefined;
  const bibtex = decodeDataHref(
    doc.querySelector<HTMLAnchorElement>('a.cite-this-page__file[download$=".bib"]')?.getAttribute("href") ?? null,
  );
  const jsonLdScript = doc.querySelector<HTMLScriptElement>('script[type="application/ld+json"]')?.textContent?.trim();
  let jsonLd: unknown;
  if (jsonLdScript) {
    try {
      jsonLd = JSON.parse(jsonLdScript);
    } catch {
      jsonLd = undefined;
    }
  }
  return {
    title,
    authors,
    url: canonical,
    citeAs,
    ...(date ? { date } : {}),
    ...(doi ? { doi } : {}),
    ...(license ? { license } : {}),
    ...(abstract ? { abstract } : {}),
    ...(keywords?.length ? { keywords } : {}),
    ...(itemType ? { itemType } : {}),
    ...(bibtex ? { bibtex } : {}),
    ...(jsonLd !== undefined ? { jsonLd } : {}),
  };
}

function buildTools(doc: Document, dataset: DOMStringMap): ToolSpec[] {
  const hasIndex = Boolean(dataset.index || dataset.indexReader);
  const loadEntries = hasIndex
    ? once<Entry[]>(async () => prepare(await openSearchIndex(dataset).pagesWithText()))
    : undefined;
  const agentSearchEndpoint = textOf(dataset.agentSearch);
  const markdownIndexPath = textOf(dataset.markdownIndex) || "/llms.txt";
  const siteTitle = textOf(dataset.siteTitle) || doc.title || "this site";
  const readOnly: ToolAnnotations = { readOnlyHint: true, idempotentHint: true, openWorldHint: false };

  const tools: ToolSpec[] = [
    {
      name: "search_site",
      title: `Search ${siteTitle}`,
      description: `Search articles, notes, and snippets published on ${siteTitle} by keywords and optional section filter.`,
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Keywords or natural-language search query." },
          section: { type: "string", description: "Optional section name to restrict results (for example, posts or snippets)." },
          limit: { type: "integer", description: "Maximum number of results to return (1-25, default 8)." },
        },
        required: ["query"],
        additionalProperties: false,
      },
      outputSchema: {
        type: "object",
        properties: {
          query: { type: "string" },
          total: { type: "integer" },
          results: { type: "array", items: { type: "object" } },
          markdown: { type: "string" },
        },
      },
      annotations: readOnly,
      execute: async (input) => {
        const query = textOf(input.query);
        if (!query) throw new Error("A non-empty query string is required.");
        const section = textOf(input.section).toLowerCase();
        const limit = limitOf(input.limit);

        if (loadEntries) {
          const entries = await loadEntries();
          const filtered = section
            ? entries.filter(({ page }) => page.section.toLowerCase() === section)
            : entries;
          const matches = matchPages(filtered, query, SEARCH_WEIGHTS);
          return {
            query,
            total: matches.length,
            results: matches.slice(0, limit).map(({ page, score }) => ({
              title: page.title,
              url: sameOriginUrl(page.link) || page.link,
              date: page.isoDate || page.date,
              section: page.section,
              tags: page.tags,
              categories: page.categories,
              snippet: page.snippet,
              score,
            })),
          };
        }

        if (agentSearchEndpoint) {
          const target = sameOriginUrl(agentSearchEndpoint.replace("{query}", encodeURIComponent(query)));
          if (!target) throw new Error("Search endpoint must be on this origin.");
          const response = await fetch(target, { headers: { Accept: "text/markdown, text/plain;q=0.9" } });
          if (!response.ok) throw new Error(`Search request failed with HTTP ${response.status}.`);
          return { query, markdown: await response.text() };
        }

        throw new Error("No site search index is configured on this page.");
      },
    },
    {
      name: "get_article_markdown",
      title: `Read Markdown from ${siteTitle}`,
      description: `Fetch clean Markdown with YAML frontmatter for the current page, a given same-origin article path, or the site index (${markdownIndexPath}).`,
      inputSchema: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Optional same-origin path or URL (for example, /posts/my-article/). Omit to fetch the current page or site index.",
          },
        },
        additionalProperties: false,
      },
      outputSchema: {
        type: "object",
        properties: {
          url: { type: "string" },
          markdown: { type: "string" },
          tokensApprox: { type: "integer" },
        },
      },
      annotations: readOnly,
      execute: async (input) => {
        const target = markdownTargetOf(textOf(input.path), doc, markdownIndexPath);
        if (!target) throw new Error("No Markdown copy is available for this path.");
        const response = await fetch(target, { headers: { Accept: "text/markdown, text/plain;q=0.9" } });
        if (!response.ok) throw new Error(`Markdown copy unavailable (HTTP ${response.status}).`);
        const markdown = await response.text();
        return {
          url: target,
          markdown,
          tokensApprox: Math.max(1, Math.ceil(markdown.length / 4)),
        };
      },
    },
    {
      name: "get_article_citation",
      title: `Get Citation Metadata from ${siteTitle}`,
      description: `Return structured citation metadata (title, authors, DOI, cite-as URL, license, BibTeX, and Schema.org JSON-LD) for the current page or a same-origin article path.`,
      inputSchema: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Optional same-origin article path to fetch metadata.json for. Omit to inspect the current page.",
          },
        },
        additionalProperties: false,
      },
      outputSchema: {
        type: "object",
        properties: {
          title: { type: "string" },
          url: { type: "string" },
          citeAs: { type: "string" },
          authors: { type: "array", items: { type: "string" } },
          doi: { type: "string" },
          license: { type: "string" },
        },
      },
      annotations: readOnly,
      execute: async (input) => {
        const rawPath = textOf(input.path);
        if (!rawPath) return citationFromDocument(doc);
        const target = metadataTargetOf(rawPath);
        const response = await fetch(target, { headers: { Accept: "application/ld+json, application/json;q=0.9" } });
        if (!response.ok) throw new Error(`Metadata document unavailable (HTTP ${response.status}).`);
        return { url: target, jsonLd: (await response.json()) as unknown };
      },
    },
  ];

  return tools;
}

function registerHost(win: WebMcpWindow, doc: WebMcpDocument, nav: WebMcpNavigator, tools: ToolSpec[]): AbortController | undefined {
  const controller = new AbortController();
  const { signal } = controller;

  if (win.toolManager && typeof win.toolManager.registerTool === "function") {
    for (const tool of tools) {
      win.toolManager.registerTool(
        {
          name: tool.name,
          title: tool.title,
          naturalLanguageProperties: {
            description: tool.description,
            inputSchema: tool.inputSchema,
            outputSchema: tool.outputSchema,
          },
          annotations: tool.annotations,
          execute: tool.execute,
        },
        { signal },
      );
    }
    win.addEventListener("pagehide", () => controller.abort(), { once: true });
    return controller;
  }

  const context =
    (doc.modelContext && typeof doc.modelContext.registerTool === "function" ? doc.modelContext : undefined) ??
    (nav.modelContext && typeof nav.modelContext.registerTool === "function" ? nav.modelContext : undefined);
  if (!context) return undefined;

  for (const tool of tools) {
    context.registerTool(
      {
        name: tool.name,
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema,
        annotations: tool.annotations,
        execute: tool.execute,
      },
      { signal },
    );
  }
  win.addEventListener("pagehide", () => controller.abort(), { once: true });
  return controller;
}

function enhanceSearchForm(doc: Document): void {
  const form = doc.querySelector<HTMLFormElement>('form.search-container[role="search"]');
  if (!form || form.hasAttribute("toolname")) return;
  form.setAttribute("toolname", "search_site");
  form.setAttribute("tooldescription", "Search articles and snippets by keyword, section, or sort order.");
  const input = form.querySelector<HTMLInputElement>("#search-query");
  if (input && !input.hasAttribute("toolparamdescription")) {
    input.setAttribute("toolparamdescription", "Keywords or phrase to search for.");
  }
  const sort = form.querySelector<HTMLSelectElement>("#search-sort");
  if (sort && !sort.hasAttribute("toolparamdescription")) {
    sort.setAttribute("toolparamdescription", "Sort order for matching results: relevance, newest, or oldest.");
  }
}

export function mountWebMcp(doc: Document = document, win: Window = window, nav: Navigator = navigator): AbortController | undefined {
  enhanceSearchForm(doc);
  const script = doc.querySelector<HTMLScriptElement>("script[data-webmcp]");
  const tools = buildTools(doc, script?.dataset ?? ({} as DOMStringMap));
  return registerHost(win as WebMcpWindow, doc as WebMcpDocument, nav as WebMcpNavigator, tools);
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
  mountWebMcp(document, window, navigator);
}
