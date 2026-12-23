// What links to other sites lead to. The machine that builds the site has asked them for it, so that no
// other site hears of a reader who only looks at a link.

import { isRecord, text } from "./json.ts";
import { once } from "./once.ts";
import { type Preview, type PreviewSource, paragraphOf, savesData } from "./preview-source.ts";
import { sameOriginUrl } from "./urls.ts";

const TIMEOUT = 8000;

/** Previews from a file of this site, which has an entry for each address. Without the file there are none. */
export function otherSites(file: unknown): PreviewSource {
  const address = sameOriginUrl(file);
  const load = once(async (): Promise<unknown> => {
    const response = await fetch(address, { signal: AbortSignal.timeout(TIMEOUT) });
    if (!response.ok) throw new Error(`${address} answered with status ${response.status}`);
    return response.json();
  });
  return {
    has: ({ protocol, origin }) =>
      address !== "" && /^https?:$/.test(protocol) && origin !== location.origin && !savesData(),
    async read(link) {
      const entries = await load();
      // The file has an address as the page has it, and so not always as the browser would write it.
      const key = (link.getAttribute("href") ?? "").trim().replace(/#.*$/s, "");
      const entry = isRecord(entries) ? entries[key] : undefined;
      return isRecord(entry) ? previewFrom(entry, link.hostname) : undefined;
    },
  };
}

function previewFrom(entry: Record<string, unknown>, host: string): Preview | undefined {
  const title = text(entry.title);
  if (!title) return undefined;
  const summary = paragraphOf(text(entry.text));
  return {
    place: host.replace(/^www\./, ""),
    title,
    details: text(entry.details),
    content: summary ? [summary] : [],
    lang: text(entry.lang),
  };
}
