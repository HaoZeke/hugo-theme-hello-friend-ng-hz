// Loads Microsoft Clarity. It documents this as an inline script, which a strict
// Content-Security-Policy refuses.

import { addScript } from "./lib/load-file.ts";
import { serviceId } from "./lib/urls.ts";

declare global {
  interface Window {
    clarity?: ((...call: unknown[]) => void) & { q?: unknown[][] };
  }
}

const id = serviceId(document.currentScript?.dataset.clarityId);
if (id) {
  // Holds the calls that are made before its script has loaded.
  const queue: unknown[][] = [];
  window.clarity ??= Object.assign((...call: unknown[]) => void queue.push(call), { q: queue });
  addScript(`https://www.clarity.ms/tag/${id}`, "", "strict-origin-when-cross-origin");
}
