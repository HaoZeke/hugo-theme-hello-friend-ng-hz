// The choice between paragraphs as usual and every sentence on a line of its own.

import { readPreference } from "./preference.ts";

export const SENTENCE_LINES = "sembr";

/** Does what the reader has chosen, or what the site does for readers who have not. */
export function applySentenceLines(usual: string | undefined): void {
  const choice = readPreference(SENTENCE_LINES);
  const isOn = (choice === "on" || choice === "off" ? choice : usual) === "on";
  document.documentElement.dataset.sembr = isOn ? "on" : "off";
}
