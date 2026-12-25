// Algolia as a last resort for the search page, for when the site's own index does not load.

import { isRecord, records, text } from "./json.ts";
import type { BackendFactory, SearchResult } from "./search-results.ts";
import { fetchJson } from "./service.ts";
import { clip } from "./text.ts";
import { sameOriginUrl } from "./urls.ts";

const TIMEOUT = 8000;
const SNIPPET_LENGTH = 205;
const APPLICATION_ID = /^[A-Za-z0-9_-]+$/;

/** The server that answers the searches of an application, or "" if its ID cannot be right. */
export function algoliaServer(applicationId = ""): string {
  return APPLICATION_ID.test(applicationId) ? `https://${applicationId}-dsn.algolia.net` : "";
}

export const algoliaSearch: BackendFactory = (settings) => async ({ query, sections, signal }) => {
  const { app = "", key = "", name = "" } = settings;
  const server = algoliaServer(app);
  if (!server || !key || !name) throw new Error("Algolia is not configured");
  const url = new URL(`${server}/1/indexes/${encodeURIComponent(name)}/query`);
  const reply = await fetchJson(url, {
    method: "POST",
    referrerPolicy: "no-referrer",
    headers: {
      "Content-Type": "application/json",
      "X-Algolia-Application-Id": app,
      "X-Algolia-API-Key": key,
    },
    body: JSON.stringify({
      query,
      hitsPerPage: 50,
      attributesToRetrieve: ["url", "url_without_anchor", "hierarchy", "content"],
    }),
    signal,
    timeout: TIMEOUT,
  });

  // DocSearch keeps a record for each heading, so one page can come back many times.
  const pages = new Map<string, SearchResult>();
  for (const hit of records(isRecord(reply) && reply.hits)) {
    const link = sameOriginUrl(hit.url_without_anchor || hit.url);
    if (!link) continue;
    const { pathname } = new URL(link);
    const folders = pathname.split("/").filter(Boolean);
    const section = folders.find((folder) => sections.includes(folder));
    if (!section || pages.has(pathname)) continue;
    const headings = isRecord(hit.hierarchy) ? hit.hierarchy : {};
    pages.set(pathname, {
      title: text(headings.lvl1) || text(headings.lvl0) || pathname,
      link,
      snippet: clip(text(hit.content), SNIPPET_LENGTH),
      section,
    });
  }
  return { results: [...pages.values()], total: pages.size };
};
