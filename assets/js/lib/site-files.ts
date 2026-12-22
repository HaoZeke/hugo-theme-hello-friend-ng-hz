// The data files that a site publishes for its own scripts. Each is a JSON file, and a build
// can add a packed copy, which needs a reader script (see scripts/encode-site-data.ts).

import type * as SiteDataReader from "../site-data-reader.ts";
import { cacheMode, importModule } from "./once.ts";
import { requireSameOriginUrl } from "./urls.ts";

/**
 * Whether this browser can read packed files. When it can, the JSON does not stand in for one
 * that is missing or damaged, because that would hide a broken build.
 */
export function canUnpack(): boolean {
  // Safari before 16.4 and Firefox before 113 cannot.
  return typeof DecompressionStream !== "undefined";
}

export async function importReader(address: string, failures: number): Promise<typeof SiteDataReader> {
  const url = requireSameOriginUrl(address);
  try {
    return await importModule<typeof SiteDataReader>(url, failures);
  } catch (cause) {
    // A page can show this. The browser's own message is long, because it has the whole address.
    throw new Error("its script did not load", { cause });
  }
}

export async function fetchJsonFile(address: string | undefined, failures: number): Promise<unknown> {
  const response = await fetch(requireSameOriginUrl(address), { cache: cacheMode(failures) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}
