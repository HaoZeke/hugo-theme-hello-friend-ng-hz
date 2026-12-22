// Babbler, a search service hosted outside this site, for the search page and the command palette.

import { isRecord, records } from "./json.ts";
import type { BackendFactory, SearchResult } from "./search-results.ts";
import { fetchJson } from "./service.ts";
import { clip, headingText, plainText } from "./text.ts";
import { localizedUrl, serviceId, serviceUrl, trustedOrigins } from "./urls.ts";

const TIMEOUT = 6000;
const PER_PAGE = 20;
const SNIPPET_LENGTH = 240;
const MAX_TOPICS = 8;
const COMMENTS_ANCHOR = "#ttech-comments";
const DOWN = ["unavailable", "unconfigured"];

type Hit = Record<string, unknown>;

export interface HostedQuery {
  query: string;
  perPage: number;
  timeout: number;
  signal: AbortSignal;
  comments: boolean;
  /** Limits the reply to one section. */
  section?: string;
}

/** Sends one query. Throws when the service is not configured, not reachable or not ready. */
export async function askBabbler(
  settings: DOMStringMap,
  { query, perPage, timeout, signal, comments, section }: HostedQuery,
): Promise<{ hits: Hit[]; comments: Hit[] }> {
  const site = serviceId(settings.babblerSite);
  const url = serviceUrl(settings.babblerHost, `api/sites/${site}/search`);
  if (!site || !url) throw new Error("Babbler is not configured");
  if (!navigator.onLine) throw new Error("Offline");
  url.searchParams.set("q", query);
  url.searchParams.set("per_page", String(perPage));
  url.searchParams.set("include_comments", String(comments));
  if (section) url.searchParams.set("section", section);

  const reply = await fetchJson(url, { headers: { Accept: "application/json" }, signal, timeout });
  if (!isRecord(reply) || !Array.isArray(reply.hits) || DOWN.includes(String(reply.engine))) {
    throw new Error("Babbler has no answer");
  }
  return {
    hits: records(reply.hits),
    comments: isRecord(reply.comments) ? records(reply.comments.hits) : [],
  };
}

/** The pages among the hits that are on this site, each one once. */
export function hostedPages(settings: DOMStringMap, hits: Hit[]): SearchResult[] {
  const origins = trustedOrigins(settings.babblerOrigin);
  const pages = new Map<string, SearchResult>();
  for (const hit of hits) {
    const link = localizedUrl(hit.url, origins);
    if (!link || pages.has(pageKey(link))) continue;
    const highlights = isRecord(hit.highlights) ? hit.highlights : {};
    pages.set(pageKey(link), {
      title: titleText(hit.title) || titleText(highlights.title) || link.pathname,
      link: link.href,
      snippet: clip(plainText(highlights.content) || plainText(hit.snippet), SNIPPET_LENGTH),
      section: plainText(hit.section),
      date: firstDay(hit.date, hit.published_at, hit.created_at, hit.updated_at, hit.lastmod),
      topics: topicsOf(hit),
    });
  }
  return [...pages.values()];
}

export const babblerSearch: BackendFactory = (settings) => async (request) => {
  const { query, sections, allSections, comments, signal } = request;
  const reply = await askBabbler(settings, {
    query,
    comments,
    section: sections.length === 1 ? sections[0] : undefined,
    perPage: PER_PAGE,
    timeout: TIMEOUT,
    signal,
  });
  const pages = hostedPages(settings, reply.hits);
  const results =
    sections.length < allSections.length
      ? pages.filter(({ section = "" }) => sections.includes(section))
      : [...pages];
  if (comments) results.push(...hostedComments(settings, reply.comments, pages));
  return { results, total: results.length };
};

function hostedComments(settings: DOMStringMap, hits: Hit[], pages: SearchResult[]): SearchResult[] {
  const origins = trustedOrigins(settings.babblerOrigin);
  const titles = new Map(pages.map((page) => [pageKey(new URL(page.link)), page.title]));
  return hits.flatMap((hit) => {
    const link = localizedUrl(hit.page_url, origins);
    if (!link) return [];
    link.hash = COMMENTS_ANCHOR;
    return {
      title: `Comment on ${titles.get(pageKey(link)) ?? link.pathname}`,
      link: link.href,
      snippet: clip(plainText(hit.text_orig), SNIPPET_LENGTH),
      date: firstDay(hit.created_at),
      commentBy: plainText(hit.user_name) || "Anonymous",
    };
  });
}

function titleText(value: unknown): string {
  return headingText(plainText(value));
}

function pageKey(url: URL): string {
  return url.pathname.replace(/\/+$/, "").toLowerCase();
}

function topicsOf(hit: Hit): { title: string }[] {
  const names = hit.tags ?? hit.terms;
  const topics = new Map<string, { title: string }>();
  for (const name of Array.isArray(names) ? names : []) {
    const title = plainText(name);
    if (title && !topics.has(title.toLowerCase())) topics.set(title.toLowerCase(), { title });
  }
  return [...topics.values()].slice(0, MAX_TOPICS);
}

/** The first of the values that is a date, as YYYY-MM-DD. */
function firstDay(...values: unknown[]): string {
  for (const value of values) {
    const day = isoDay(value);
    if (day) return day;
  }
  return "";
}

function isoDay(value: unknown): string {
  const text = value == null ? "" : String(value).trim();
  const iso = /^\d{4}-\d{2}-\d{2}(?=$|[T\s])/.exec(text);
  if (iso) return iso[0];
  // A Unix time. In seconds, 1e12 is the year 33658, so a larger one is in milliseconds.
  const time = Number(text);
  if (time <= 0) return "";
  const date = new Date(Number.isNaN(time) ? text : time > 1e12 ? time : time * 1000);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
}
