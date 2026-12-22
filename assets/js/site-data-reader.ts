// Reads the packed data files of a site. This is a module of its own, so a page loads it
// only once a script needs one of them.

import { cacheMode, once } from "./lib/once.ts";
import type { SearchIndex } from "./lib/search-index.ts";
import { MAX_BYTES, decodePageList, decodePageText, decodeWriteAccess } from "./lib/site-data.ts";
import type { Organization } from "./lib/write-access.ts";

export function openPackedIndex(pagesUrl: string, textUrl: string): SearchIndex {
  const loadPages = async (cache: RequestCache) => decodePageList(await download(pagesUrl, cache));
  const loadText = async (cache: RequestCache) => decodePageText(await download(textUrl, cache));

  const pageList = once((failures) => loadPages(cacheMode(failures)));
  const withText = once(async (failures) => {
    let [list, text] = await Promise.all([pageList(), loadText(cacheMode(failures))]);
    if (list.revision !== text.revision) {
      // The site was deployed between the two downloads, or one came from the cache.
      [list, text] = await Promise.all([loadPages("reload"), loadText("reload")]);
    }
    if (list.revision !== text.revision || list.pages.length !== text.bodies.length) {
      throw new Error("The two parts of the search index do not belong together");
    }
    return list.pages.map((page, at) => ({ ...page, contents: text.bodies[at] ?? "" }));
  });

  return { pages: async () => (await pageList()).pages, pagesWithText: withText };
}

export async function fetchPackedWriteAccess(url: string, failures: number): Promise<Organization[]> {
  return decodeWriteAccess(await download(url, cacheMode(failures)));
}

async function download(url: string, cache: RequestCache): Promise<Uint8Array> {
  const response = await fetch(url, { cache });
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
  const bytes = await readAll(response.body);
  // Some servers send a .gz file already unpacked. What is inside starts with four zero bytes.
  const isGzip = bytes[0] === 0x1f && bytes[1] === 0x8b;
  return isGzip
    ? readAll(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")))
    : bytes;
}

async function readAll(stream: ReadableStream<Uint8Array>): Promise<Uint8Array<ArrayBuffer>> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    size += next.value.length;
    if (size > MAX_BYTES) {
      await reader.cancel();
      throw new Error("The file is too large");
    }
    chunks.push(next.value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  return bytes;
}
