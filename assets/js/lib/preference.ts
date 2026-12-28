// A choice that the reader makes once for the whole site, such as the theme.

import { onReturn } from "./dom.ts";
import { isRecord } from "./json.ts";

/** What the browser has refused to keep. */
const unsaved = new Map<string, string>();

export function readPreference(name: string): string | null {
  try {
    return unsaved.get(name) ?? localStorage.getItem(name);
  } catch {
    return null; // Storage can be blocked.
  }
}

/** Returns false when the browser refuses to keep the choice. It then holds for this page only. */
export function savePreference(name: string, value: string): boolean {
  try {
    localStorage.setItem(name, value);
    unsaved.delete(name);
    if (typeof window !== "undefined" && /^hf-(marks|cards|book):/.test(name)) {
      window.dispatchEvent(new Event("hf-reading-change"));
    }
    return true;
  } catch {
    unsaved.set(name, value);
    return false;
  }
}

/** A choice that has several parts, and is kept as JSON. It has none when the reader has not made it yet. */
export function readRecord(name: string): Record<string, unknown> {
  try {
    const kept: unknown = JSON.parse(readPreference(name) ?? "{}");
    return isRecord(kept) ? kept : {};
  } catch {
    return {}; // Something else has written there.
  }
}

/** Runs when the choice was made on another page: in another tab, or before the reader came back to this one. */
export function onPreferenceChange(name: string, run: () => void): void {
  window.addEventListener("storage", ({ key }) => {
    if (key === name || key === null) run(); // Without a key, everything was cleared.
  });
  onReturn(run);
}
