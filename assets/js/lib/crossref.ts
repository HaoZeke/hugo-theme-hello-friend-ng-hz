// Shared scholarly cross-reference classification for both standalone blog articles and the EPUB reader.
// Identifies bibliography entries, figures, tables, display equations (including MathJax \eqref targets),
// and theorems/callouts while leaving ordinary section headings and plain prose anchors untouched.

import { t } from "./i18n.ts";

export const BIB_CONTAINER = "#refs, .references, .csl-bib-body, [role='doc-bibliography']";
export const DISPLAY_MATH = '.reader-tex[data-tex], .math-block, math[display="block"], mjx-container[display="true"]';
export const THEOREM_SELECTOR =
  ".alert, .theorem, .lemma, .proposition, .corollary, .definition, .remark, .example, .proof, .callout, .admonition, [data-theorem]";

const REF_ID = /^(?:ref|bib|cite)[-_.:]/i;
const FIG_ID = /^(?:fig|figure)[-_.:]/i;
const TBL_ID = /^(?:tbl|tab|table)[-_.:]/i;
const EQ_ID = /^(?:eq|eqn|equation|mjx-eqn)[-_.:]/i;
const THM_ID =
  /^(?:thm|theorem|lem|lemma|prop|proposition|cor|corollary|def|defn|definition|rem|remark|ex|example|ax|axiom|conj|conjecture|callout|alert)[-_.:]/i;

const ENCLOSING_MATH = 'mjx-container[display="true"], .math-block, div.equation, span.equation';
const VISIBLE_MEDIA = "img, svg, picture, math, table, mjx-container";

export type CrossrefKind = "reference" | "figure" | "table" | "equation" | "theorem";

export interface CrossrefMatch {
  kind: CrossrefKind;
  source: HTMLElement;
}

/** Returns the enclosing display-math container when an anchor (such as MathJax #mjx-eqn:1) lives inside one. */
export function isDisplayMathTarget(element: Element): HTMLElement | null {
  return element.closest<HTMLElement>(ENCLOSING_MATH);
}

/** Localized preview heading for a scholarly cross-reference kind. */
export function crossrefTitle(kind: CrossrefKind): string {
  switch (kind) {
    case "reference":
      return t("readerCrossrefReference", "Reference preview");
    case "figure":
      return t("readerCrossrefFigure", "Figure preview");
    case "table":
      return t("readerCrossrefTable", "Table preview");
    case "equation":
      return t("readerCrossrefEquation", "Equation preview");
    case "theorem":
      return t("readerCrossrefTheorem", "Theorem preview");
  }
}

/** Classifies a fragment target as a previewable scholarly cross-reference, or null for ordinary anchors. */
export function classifyCrossref(id: string, element: HTMLElement): CrossrefMatch | null {
  if (element.matches(BIB_CONTAINER) || element.matches(".footnotes")) return null;

  const isBibEntry =
    REF_ID.test(id) || element.matches(".csl-entry") || element.closest(BIB_CONTAINER) !== null;
  if (isBibEntry) {
    const source = resolvePreviewSource(element, ".csl-entry, li, p");
    return source ? { kind: "reference", source } : null;
  }

  const isTableElement =
    element.localName === "table" ||
    element.matches(".table-caption") ||
    (element.localName === "figure" &&
      Boolean(element.querySelector("table")) &&
      !element.querySelector("img, svg, picture"));
  if (isTableElement || TBL_ID.test(id)) {
    const source = resolvePreviewSource(element, "figure, table, .table-scroll");
    return source ? { kind: "table", source } : null;
  }

  if (element.localName === "figure" || FIG_ID.test(id)) {
    const source = resolvePreviewSource(element, "figure");
    return source ? { kind: "figure", source } : null;
  }

  const mathTarget = isDisplayMathTarget(element);
  const isEquationElement =
    EQ_ID.test(id) ||
    element.matches(DISPLAY_MATH) ||
    mathTarget !== null ||
    (element.matches("p, div.equation, div.math-block, span.equation") &&
      element.querySelector(DISPLAY_MATH) !== null);
  if (isEquationElement) {
    if (mathTarget) {
      const container = mathTarget.closest<HTMLElement>(".math-block, div.equation") ?? mathTarget;
      return { kind: "equation", source: container };
    }
    const source = resolvePreviewSource(element, ENCLOSING_MATH + ", p");
    return source ? { kind: "equation", source } : null;
  }

  const theoremTarget = element.matches(THEOREM_SELECTOR)
    ? element
    : element.closest<HTMLElement>(THEOREM_SELECTOR);
  if (theoremTarget || THM_ID.test(id)) {
    if (theoremTarget) return { kind: "theorem", source: theoremTarget };
    const source = resolvePreviewSource(element, THEOREM_SELECTOR);
    return source ? { kind: "theorem", source } : null;
  }

  return null;
}

/** Resolves an empty anchor span/link (common in Org/Pandoc output) to its enclosing or following preview block. */
function resolvePreviewSource(element: HTMLElement, enclosingSelector: string): HTMLElement | null {
  const hasVisibleContent = (node: Element): boolean =>
    Boolean(node.textContent?.trim() || node.querySelector(VISIBLE_MEDIA));

  if (hasVisibleContent(element)) {
    if (element.matches("figcaption, caption")) {
      const parent = element.closest<HTMLElement>("figure, table");
      if (parent) return parent;
    }
    return element;
  }
  const enclosing = element.closest<HTMLElement>(enclosingSelector);
  if (enclosing && hasVisibleContent(enclosing)) return enclosing;
  const next = element.nextElementSibling;
  if (next instanceof HTMLElement && hasVisibleContent(next)) return next;
  const parent = element.parentElement;
  if (parent && !hasVisibleContent(parent)) {
    const afterParent = parent.nextElementSibling;
    if (afterParent instanceof HTMLElement && hasVisibleContent(afterParent)) return afterParent;
  }
  return null;
}
