// What the search index and the JSON feed have in common. Both are JSON files with an entry for
// each article of a language.

import { isRecord } from "../../../assets/js/lib/json.ts";
import { follow, linkedPath, pathBelow } from "./addresses.ts";
import type { Page } from "./page.ts";
import type { Presence, Site } from "./site.ts";
import type { Language } from "./sitemap.ts";

/** The content of a file, or undefined when there is nothing to check in it. */
export function readListing(path: string, presence: Presence, { files, report }: Site): unknown {
  const name = path.slice(1);
  if (presence === "skip") return undefined;
  if (!files.exists(path)) {
    if (presence === "require") report(name, `missing ${path}`);
    return undefined;
  }
  const json = files.read(path);
  try {
    return JSON.parse(json);
  } catch {
    report(name, "invalid JSON");
    return undefined;
  }
}

/** The fields of an object. Anything else has none. */
export function fieldsOf(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

/** The article that an entry links to. */
export function articleAt(link: unknown, { articles }: Language, site: Site): Page | undefined {
  return articles.get(linkedPath(String(link), "/", site) ?? "");
}

/** How a message names an entry: by the path in its link, or by the link when it has none. */
export function entryName(link: unknown, site: Site): string {
  const url = follow(String(link), "/", site);
  return (url && pathBelow(site.basePath, url)) ?? String(link);
}
