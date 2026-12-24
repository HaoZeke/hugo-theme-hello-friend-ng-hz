// Takes the place of service-worker.ts when a site has turned reading without a connection off.
// It removes what is stored, and then itself. The browser finds it when somebody opens a page of the
// site, because it then asks whether there is a new version of the worker.

import { removeStores } from "./lib/offline-store.ts";
import type { WorkerScope } from "./lib/worker-events.ts";

declare const self: WorkerScope;

self.addEventListener("install", () => void self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(removeStores(location.href).finally(() => self.registration.unregister()));
});
