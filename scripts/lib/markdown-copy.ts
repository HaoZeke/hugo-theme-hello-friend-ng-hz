// The copy of an article in Markdown, for people and programs that want its text without the page around it.

import { createHash } from "node:crypto";
import {
  type Element,
  attribute,
  elementsIn,
  labelOf,
  linksIn,
  mediaType,
  textOf,
  valuesOf,
  withClass,
  withRelation,
  withTag,
  wordsOf,
} from "./elements.ts";
import type { Parser } from "./html.ts";
import { callout, joined, oneLine } from "./markdown-text.ts";
import { blocksIn, lineOf, readArticle } from "./markdown.ts";

export interface Copy {
  /** The day the article is from, such as "2026-12-23", or "" when it has none. */
  date: string;
  text: string;
}

/** The copy of a page. Undefined when the page has no link to one. */
export function copyOf(html: string, parser: Parser): Copy | undefined {
  const elements = elementsIn(parser.parse(html));
  const isCopy = (link: Element): boolean => mediaType(link) === "text/markdown";
  if (!withRelation(elements, "alternate").some(isCopy)) return undefined;

  const parts = withTag(elements, "article").slice(0, 1).flatMap((part) => elementsIn(part));
  const [heading] = withTag(parts, "h1");
  const [content] = withClass(parts, "post-content");
  const [address] = valuesOf(withRelation(elements, "canonical"), "href");
  if (!heading || !content || !address) throw new Error("It has no article with a title and an address");

  const article = readArticle(parts, address);
  const isTag = (link: Element): boolean => wordsOf(link, "rel").includes("tag"); // The others are categories.
  const [title = heading] = linksIn(heading); // The one to the article itself.
  const date = dayOf(withClass(parts, "dt-published"));
  const text = joined([
    factsWith({
      title: labelOf(title),
      author: authorsOf(elements, parts),
      date,
      lastmod: dayOf(withClass(parts, "dt-updated")),
      tags: withClass(parts, "article-terms").flatMap(linksIn).filter(isTag).map(labelOf),
      url: address,
      doi: metaIn(elements, "citation_doi")[0] ?? "",
      license: valuesOf(withRelation(elements, "license"), "href")[0] ?? "",
    }),
    `# ${oneLine(lineOf(title, article))}`,
    ...withClass(parts, "post-freshness").map((notice) => callout("IMPORTANT", blocksIn(notice, article))),
    ...blocksIn(content, article),
  ]);
  return { date, text: `${text}\n` };
}

export const AGENTSKILLS_SCHEMA = "https://schemas.agentskills.io/discovery/0.2.0/schema.json";

/**
 * Extracts the JSON-LD metadata graph of an article when the page links to a
 * FAIR Signposting Level 2 metadata document via <link rel="describedby" type="application/ld+json">.
 */
export function metadataOf(html: string, parser: Parser): string | undefined {
  const elements = elementsIn(parser.parse(html));
  const isMetadata = (link: Element): boolean => mediaType(link) === "application/ld+json";
  if (!withRelation(elements, "describedby").some(isMetadata)) return undefined;
  const scripts = withTag(elements, "script").filter((script) => mediaType(script) === "application/ld+json");
  for (const script of scripts) {
    const raw = textOf(script).trim();
    if (!raw) continue;
    const parsed: unknown = JSON.parse(raw);
    return `${JSON.stringify(parsed, null, 2)}\n`;
  }
  return undefined;
}

/**
 * The text of all articles, the newest one first. It starts with what the index of the site has
 * above its first list of links.
 */
export function fullText(index: string, copies: Copy[]): string {
  const [introduction = ""] = index.split(/^## /m);
  const articles = [...copies].sort((a, b) => b.date.localeCompare(a.date)).map(({ text }) => text);
  return [introduction, ...articles].map((text) => `${text.trim()}\n`).join("\n");
}

function normalizeSiteRoot(rawUrl: string): string {
  if (rawUrl.startsWith("http://") || rawUrl.startsWith("https://")) {
    const url = new URL(rawUrl);
    url.search = "";
    url.hash = "";
    if (/\/[^/]+\.[a-z0-9]+$/i.test(url.pathname)) {
      url.pathname = url.pathname.replace(/\/[^/]+$/, "/");
    } else if (!url.pathname.endsWith("/")) {
      url.pathname += "/";
    }
    return url.href;
  }
  return rawUrl.endsWith("/") ? rawUrl : `${rawUrl}/`;
}

/**
 * Resolves the site base URL from the home link in the index or from the canonical URL of the
 * first article copy, falling back to "/".
 */
export function siteBaseUrl(index: string, copies: Copy[]): string {
  const homeMatch = index.match(/^- \[Home\]\((https?:\/\/[^)\s]+)\)/m);
  if (homeMatch?.[1]) return normalizeSiteRoot(homeMatch[1]);
  for (const copy of copies) {
    const urlMatch = copy.text.match(/^url: "(https?:\/\/[^"]+)"/m);
    if (urlMatch?.[1]) return `${new URL(urlMatch[1]).origin}/`;
  }
  return "/";
}

export interface SkillArtifact {
  name: string;
  /** Path relative to the built site root, e.g. ".well-known/agent-skills/<name>/SKILL.md". */
  relPath: string;
  description: string;
  content: string;
  digest: string;
}

export interface AgentSkillsBundle {
  indexJson: string;
  skills: SkillArtifact[];
}

function skillNameOf(title: string, suffix: string): string {
  const base =
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "site";
  const maxBase = Math.max(1, 64 - suffix.length - 1);
  const trimmed = base.slice(0, maxBase).replace(/-+$/g, "") || "site";
  return `${trimmed}-${suffix}`;
}

function yamlQuoted(value: string): string {
  return JSON.stringify(value.replace(/[\r\n]+/g, " ").trim());
}

/**
 * Builds the Agent Skills Discovery RFC v0.2.0 bundle: individual SKILL.md documents
 * (type "skill-md") and /.well-known/agent-skills/index.json with exact SHA-256 digests.
 */
export function agentSkillsBundle(
  indexText: string,
  _fullArchiveText: string,
  baseUrl: string,
  indexFile = "llms.txt",
  fullArchiveFile = "llms-full.txt",
): AgentSkillsBundle {
  const title = indexText.match(/^#\s+(.+)$/m)?.[1]?.trim() || "Site";
  const summary = indexText.match(/^>\s+(.+)$/m)?.[1]?.trim() || "";
  const normalizedBase = normalizeSiteRoot(baseUrl);
  const resolveUrl = (file: string): string =>
    normalizedBase.startsWith("http://") || normalizedBase.startsWith("https://")
      ? new URL(file, normalizedBase).href
      : `/${file}`;
  const digestOf = (content: string): string =>
    `sha256:${createHash("sha256").update(content, "utf8").digest("hex")}`;

  const indexUrl = resolveUrl(indexFile);
  const fullArchiveUrl = resolveUrl(fullArchiveFile);
  const sitemapUrl = resolveUrl("sitemap.xml");
  const searchMatch = indexText.match(/\((https?:\/\/[^)\s]+\/\.well-known\/search[^)\s]*)\)/);
  const catalogMatch = indexText.match(/\((https?:\/\/[^)\s]+\/\.well-known\/api-catalog[^)\s]*)\)/);

  const guideName = skillNameOf(title, "site-guide");
  const guideDescription = summary
    ? `${title} site navigation guide: ${summary}`
    : `Structured Markdown navigation guide for ${title}.`;
  const guideExtraLines = [
    ...(searchMatch?.[1] ? [`- Search for Agents (Markdown): \`${searchMatch[1]}\``] : []),
    ...(catalogMatch?.[1] ? [`- API Catalog (RFC 9727 linkset): \`${catalogMatch[1]}\``] : []),
  ];
  const guideContent = [
    "---",
    `name: ${guideName}`,
    `description: ${yamlQuoted(guideDescription)}`,
    "---",
    "",
    `# ${title} Site Guide`,
    "",
    `Use this skill to navigate and retrieve content from ${title} in Markdown without scraping HTML.`,
    "",
    "## Entry points",
    "",
    `- Site index (Markdown): \`${indexUrl}\``,
    `- Complete Markdown archive: \`${fullArchiveUrl}\``,
    `- Sitemap: \`${sitemapUrl}\``,
    ...guideExtraLines,
    "",
    "## Workflow",
    "",
    `1. Fetch \`${indexUrl}\` for section structure, navigation links, recent articles, and licenses.`,
    "2. Request any article URL with `Accept: text/markdown` (or append `index.md` to its canonical URL) for clean Markdown with YAML frontmatter.",
    "3. When available, request `metadata.json` beside an article for its Schema.org JSON-LD graph.",
    "",
  ].join("\n");

  const archiveName = skillNameOf(title, "markdown-archive");
  const archiveDescription = `Read and synthesize the complete Markdown archive of articles published on ${title}.`;
  const archiveContent = [
    "---",
    `name: ${archiveName}`,
    `description: ${yamlQuoted(archiveDescription)}`,
    "---",
    "",
    `# ${title} Markdown Archive`,
    "",
    `Use this skill when answering cross-article questions across ${title}.`,
    "",
    "## Retrieval",
    "",
    `- Complete corpus (newest article first): \`${fullArchiveUrl}\``,
    `- Compact index for selective lookup: \`${indexUrl}\``,
    "",
    "## Attribution",
    "",
    "Preserve each article's canonical URL, author, publication date, DOI (when present), and license from its YAML frontmatter.",
    "",
  ].join("\n");

  const skills: SkillArtifact[] = [
    {
      name: guideName,
      relPath: `.well-known/agent-skills/${guideName}/SKILL.md`,
      description: guideDescription,
      content: guideContent,
      digest: digestOf(guideContent),
    },
    {
      name: archiveName,
      relPath: `.well-known/agent-skills/${archiveName}/SKILL.md`,
      description: archiveDescription,
      content: archiveContent,
      digest: digestOf(archiveContent),
    },
  ];

  const indexJson = `${JSON.stringify(
    {
      $schema: AGENTSKILLS_SCHEMA,
      skills: skills.map((skill) => ({
        name: skill.name,
        type: "skill-md",
        description: skill.description,
        url: resolveUrl(skill.relPath),
        digest: skill.digest,
      })),
    },
    null,
    2,
  )}\n`;

  return { indexJson, skills };
}

/**
 * Builds the /.well-known/agent-skills/index.json document referencing the site's SKILL.md
 * documents with exact SHA-256 content digests.
 */
export function agentSkillsIndex(
  indexText: string,
  fullArchiveText: string,
  baseUrl: string,
  indexFile = "llms.txt",
  fullArchiveFile = "llms-full.txt",
): string {
  return agentSkillsBundle(indexText, fullArchiveText, baseUrl, indexFile, fullArchiveFile).indexJson;
}

/** Facts in YAML, without those that an article does not have. YAML can have its texts and lists as in JSON. */
function factsWith(facts: Record<string, string | string[]>): string {
  const lines = Object.entries(facts)
    .filter(([, value]) => value.length)
    .map(([name, value]) => `${name}: ${JSON.stringify(value)}`);
  return ["---", ...lines, "---"].join("\n");
}

/** One name, or several of them. Pages outside the sections with articles have only one in their head. */
function authorsOf(elements: Element[], parts: Element[]): string | string[] {
  const names = withClass(parts, "p-author").map(labelOf);
  const [name = "", ...others] = names.length ? names : metaIn(elements, "author");
  return others.length ? names : name;
}

/** What the head of a page says under a name. */
function metaIn(elements: Element[], name: string): string[] {
  return valuesOf(withTag(elements, "meta").filter((meta) => attribute(meta, "name") === name), "content");
}

function dayOf(times: Element[]): string {
  return valuesOf(times, "datetime")[0]?.slice(0, 10) ?? "";
}
