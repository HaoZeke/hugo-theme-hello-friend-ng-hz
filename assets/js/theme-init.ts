// Does what the reader has chosen before anything of the page is drawn. What answers to the
// buttons is in theme.ts and sembr.ts, which load later.

import { applyArticleReading, readArticleReading } from "./lib/article-reading-prefs.ts";
import { applyTheme, themeForReader } from "./lib/color-theme.ts";
import { applySentenceLines } from "./lib/sentence-lines.ts";
import { initTrustedTypes } from "./lib/trusted-types.ts";

initTrustedTypes();
applyTheme(themeForReader());

// Only a page with text that can have a line for each sentence says what is usual.
const { sembrDefault } = document.documentElement.dataset;
if (sembrDefault) applySentenceLines(sembrDefault);

if ("articleReading" in document.documentElement.dataset) {
  applyArticleReading(readArticleReading());
}
