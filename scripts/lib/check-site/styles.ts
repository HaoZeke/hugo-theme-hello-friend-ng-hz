// Styles without !important, so that a site can override the theme with rules of its own.

import type { Site } from "./site.ts";

export function usesImportant(css: string): boolean {
  const rules = css
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""');
  return /!\s*important\b/i.test(rules);
}

export function checkStylesheets(paths: Iterable<string>, { files, options, report }: Site): void {
  for (const path of paths) {
    if (options.ignoreCss?.test(path) || !files.exists(path)) continue;
    if (usesImportant(files.read(path))) report(path, "CSS bundle contains !important");
  }
}
