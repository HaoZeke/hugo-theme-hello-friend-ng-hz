// Shortcuts that are a single letter or sign. They can get in the way of speech input and of other
// tools, so the reader can turn them off.

import { readPreference } from "./preference.ts";

export function singleKeyShortcutsEnabled(): boolean {
  // The page knows the choice too, for a browser that does not keep it.
  const choice = document.documentElement.dataset.singleKeyShortcuts ?? readPreference("hf-shortcuts");
  return choice !== "off";
}
