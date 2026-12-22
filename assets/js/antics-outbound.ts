// Tells Antics which links to other hosts are followed.

import { onOutboundLink } from "./lib/outbound-links.ts";

declare global {
  interface Window {
    /** There once the tracker has loaded. */
    antics?: { event?: (name: string, data: Record<string, string>) => void };
  }
}

onOutboundLink((url) => {
  if (!window.__anticsOptOut) window.antics?.event?.("Outbound Link", { url });
});
