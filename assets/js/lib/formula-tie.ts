// A line can end on both sides of a formula, in Safari also before a comma. One element around the formula
// and what belongs to it prevents that, with a rule in _typography.scss.

import { isText } from "./dom.ts";

const FORMULAS = '.post-content mjx-container:not([display="true"]), .post-content .katex';
/** What opens something, and spaces that keep words together. */
const BEFORE = /[\p{Ps}\p{Pi}\p{Pf}"'¿¡\u00a0\u202f]+$/u;
/** The end of a word such as "nth", marks, and the same spaces. */
const AFTER = /^(?:['’]?[a-z]{1,2}\b)?[\p{Pe}\p{Pi}\p{Pf}\p{Pd}\p{Po}\u00a0\u202f]*/u;

/** Puts a formula in the text into one element with the marks beside it, or with the number of a footnote. */
export function tieFormula(formula: Element): void {
  const { parentElement: parent, previousSibling: before, nextSibling: after } = formula;
  if (parent?.matches(".formula-tie")) return;
  const parts: ChildNode[] = [formula];
  if (before && isText(before)) {
    const start = before.data.search(BEFORE);
    if (start >= 0) parts.unshift(start ? before.splitText(start) : before);
  }
  if (after && isText(after)) {
    const end = AFTER.exec(after.data)?.[0].length ?? 0;
    if (end && end < after.length) after.splitText(end);
    if (end) parts.push(after);
  } else if (after instanceof Element && after.matches(".footnote-tie")) {
    parts.push(after);
  }
  if (parts.length === 1) return;
  const tie = formula.ownerDocument.createElement("span");
  tie.className = "formula-tie";
  formula.before(tie);
  tie.append(...parts);
}

/** Does that for every formula in an article, also for those that MathJax draws later. */
export function mountFormulaTies(): void {
  const tieAll = (): void => {
    for (const formula of document.querySelectorAll(FORMULAS)) tieFormula(formula);
  };
  tieAll();
  document.addEventListener("mathjax:typeset", tieAll);
}
