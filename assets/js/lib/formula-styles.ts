// The styles of formulas that were drawn when the site was built. Only a page with such formulas has them.

import { fileLoader } from "./load-file.ts";
import { webUrl } from "./urls.ts";

/** The ID of the link to the styles. */
export const FORMULA_STYLES = "formula-styles";

/**
 * Adds the styles that another page has for its formulas. False when they do not load. There is
 * nothing to do when that page has none, or when this one has the same.
 */
export async function addFormulaStyles(page: Document, address: string): Promise<boolean> {
  const link = page.getElementById(FORMULA_STYLES);
  if (!link) return true;
  const styles = webUrl(link.getAttribute("href"), address);
  if ([...document.styleSheets].some(({ href }) => href === styles)) return true;
  const load = fileLoader("link", styles, link.getAttribute("integrity") ?? "");
  if (!load) return false;
  return load().then(
    () => true,
    () => false,
  );
}
