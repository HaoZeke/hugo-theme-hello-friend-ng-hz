// The copy of an article in Markdown, for people and programs that want its text without the page around it.

import { createHash } from "node:crypto";
import {
  type Element,
  attribute,
  elementsIn,
  labelOf,
  linksIn,
  mediaType,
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
 * The text of all articles, the newest one first. It starts with what the index of the site has
 * above its first list of links.
 */
export function fullText(index: string, copies: Copy[]): string {
  const [introduction = ""] = index.split(/^## /m);
  const articles = [...copies].sort((a, b) => b.date.localeCompare(a.date)).map(({ text }) => text);
  return [introduction, ...articles].map((text) => `${text.trim()}\n`).join("\n");
}

/**
 * Resolves the site base URL from the home link in the index or from the canonical URL of the
 * first article copy, falling back to "/".
 */
export function siteBaseUrl(index: string, copies: Copy[]): string {
  const homeMatch = index.match(/^- \[Home\]\((https?:\/\/[^)\s]+)\)/m);
  if (homeMatch?.[1]) return homeMatch[1].endsWith("/") ? homeMatch[1] : `${homeMatch[1]}/`;
  for (const copy of copies) {
    const urlMatch = copy.text.match(/^url: "(https?:\/\/[^"]+)"/m);
    if (urlMatch?.[1]) return `${new URL(urlMatch[1]).origin}/`;
  }
  return "/";
}

/**
 * Builds the /.well-known/agent-skills/index.json document referencing the site index and full
 * Markdown archive with exact SHA-256 content digests.
 */
export function agentSkillsIndex(
  indexText: string,
  fullArchiveText: string,
  baseUrl: string,
  indexFile = "llms.txt",
  fullArchiveFile = "llms-full.txt",
): string {
  const title = indexText.match(/^#\s+(.+)$/m)?.[1]?.trim() || "Site";
  const summary = indexText.match(/^>\s+(.+)$/m)?.[1]?.trim() || "";
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "site";
  const normalizedBase = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  const resolveUrl = (file: string): string =>
    normalizedBase.startsWith("http://") || normalizedBase.startsWith("https://")
      ? new URL(file, normalizedBase).href
      : `/${file}`;
  const digestOf = (content: string): string =>
    `sha256:${createHash("sha256").update(content, "utf8").digest("hex")}`;

  return `${JSON.stringify(
    {
      $schema: AGENTSKILLS_SCHEMA,
      skills: [
        {
          name: `${slug}-guide`,
          type: "guide",
          description: summary ? `${title} site index: ${summary}` : `Structured Markdown navigation index for ${title}.`,
          url: resolveUrl(indexFile),
          digest: digestOf(indexText),
        },
        {
          name: `${slug}-full-archive`,
          type: "guide",
          description: `Complete Markdown text archive of articles published on ${title}.`,
          url: resolveUrl(fullArchiveFile),
          digest: digestOf(fullArchiveText),
        },
      ],
    },
    null,
    2,
  )}\n`;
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
