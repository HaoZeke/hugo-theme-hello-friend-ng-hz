// The network for a command that asks many hosts: with time between two requests to the same host, and
// with an end of all requests at a deadline.

import { lookup as lookupHost } from "node:dns/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { pinnedFetch } from "./pinned-fetch.ts";
import type { Network } from "./public-fetch.ts";

/** What reaches out of this process. Tests have their own. */
export interface Services extends Pick<Network, "fetch" | "lookup"> {
  delay: (ms: number) => Promise<unknown>;
}

export interface Pace {
  /** The time from one request to the next one to the same host. */
  hostDelayMs: number;
  /** The time that a single request can take. */
  timeoutMs: number;
}

export function networkUntil(
  deadline: number,
  { hostDelayMs, timeoutMs }: Pace,
  { fetch = pinnedFetch, lookup = lookupHost, delay = sleep }: Partial<Services> = {},
): Network {
  /** When each host can get its next request. */
  const turns = new Map<string, number>();
  return {
    fetch,
    lookup,
    waitFor: async (host) => {
      const turn = Math.max(turns.get(host) ?? 0, Date.now());
      // Taken before the wait, so that no other request gets the same turn.
      turns.set(host, turn + hostDelayMs);
      if (turn > Date.now() && turn < deadline) await delay(turn - Date.now());
    },
    timeLimit: () => {
      const timeLeft = deadline - Date.now();
      if (timeLeft <= 0) throw new Error("The time of this run is over");
      return AbortSignal.timeout(Math.min(timeoutMs, timeLeft));
    },
  };
}
