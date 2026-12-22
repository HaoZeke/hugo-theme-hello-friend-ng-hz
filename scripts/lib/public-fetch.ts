// Requests to addresses that other people chose. Each of them has to be on the public internet, and
// so has every address that a server redirects to.

import type { PinnedFetch } from "./pinned-fetch.ts";
import { type Lookup, codedError, publicAddress } from "./public-address.ts";

const MAX_REDIRECTS = 3;

export interface Network {
  fetch: PinnedFetch;
  lookup: Lookup;
  /** Waits until a host may get another request. */
  waitFor: (host: string) => Promise<void>;
  /** The signal that ends a request when it takes too long. */
  timeLimit: () => AbortSignal;
}

/**
 * Gets a page, or posts a form when there is one. `use` gets the answer and the address that it
 * came from. What it leaves unread is not downloaded.
 */
export async function fetchPublic<Result>(
  address: string,
  { headers, form }: { headers: Record<string, string>; form?: URLSearchParams },
  network: Network,
  use: (response: Response, address: string) => Result | Promise<Result>,
): Promise<Result> {
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
    const { url, addresses } = await publicAddress(address, network.lookup);
    await network.waitFor(url.hostname);
    const response = await network.fetch(url, {
      method: form ? "POST" : "GET",
      headers: form ? { ...headers, "Content-Type": "application/x-www-form-urlencoded" } : headers,
      body: form?.toString(),
      addresses,
      signal: network.timeLimit(),
    });
    try {
      const location = response.headers.get("location");
      // After a form, 303 leads to a page about the result. 301 and 302 would lose the form.
      const redirecting = form ? [303, 307, 308] : [301, 302, 303, 307, 308];
      if (!location || !redirecting.includes(response.status)) return await use(response, url.href);
      address = new URL(location, url).href;
      if (response.status === 303) form = undefined;
    } finally {
      // This fails for an answer that broke off.
      await response.body?.cancel().catch(() => {});
    }
  }
  throw codedError("ERR_TOO_MANY_REDIRECTS", "Too many redirects");
}
