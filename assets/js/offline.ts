// Lets the browser keep the articles that somebody opens, so that they open again without a connection.
// This script starts the service worker, and tells it about the page. The worker does the rest, see
// service-worker.ts.

import { tellWorker } from "./lib/offline-visit.ts";
import { trustedScriptURL } from "./lib/trusted-types.ts";

const settings = document.currentScript?.dataset ?? {};

async function start(): Promise<void> {
  if (!settings.worker) return;
  await navigator.serviceWorker.register(trustedScriptURL(settings.worker));
  await tellWorker(settings, { address: location.origin + location.pathname, title: settings.title });
}

// The page comes first. It works the same in a browser that does not allow this, or has no room.
window.addEventListener("load", () => void start().catch(() => {}), { once: true });
