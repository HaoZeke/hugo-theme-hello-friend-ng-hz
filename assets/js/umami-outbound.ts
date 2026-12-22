// Tells Umami which links to other hosts are followed.

import { onOutboundLink } from "./lib/outbound-links.ts";

declare global {
  interface Window {
    __umamiOptOut?: boolean;
    /** Belongs to the tracker, which leaves the name alone when something else has it already. */
    umami?: { track?: (name: string, data: Record<string, string>) => void };
  }
}

onOutboundLink((url) => {
  if (!window.__umamiOptOut) window.umami?.track?.("Outbound Link", { url });
});
