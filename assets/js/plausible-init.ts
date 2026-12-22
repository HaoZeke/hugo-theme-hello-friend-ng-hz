// Holds the events that are sent before Plausible's own script has loaded. Plausible
// documents this as an inline script, which a strict Content-Security-Policy refuses.

declare global {
  interface Window {
    plausible?: ((...event: unknown[]) => void) & { q?: unknown[][] };
  }
}

const queue: unknown[][] = [];
window.plausible ??= Object.assign((...event: unknown[]) => void queue.push(event), { q: queue });

export {};
