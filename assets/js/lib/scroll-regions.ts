// Wide tables, formulas and code scroll in a box of their own. The keyboard can only scroll a box
// that has the focus, so each is a stop for the Tab key while it has something to scroll.

import { fontWaiter } from "./fonts.ts";

const REGIONS = '.post-content .table-scroll, .content .table-scroll, .math-block, mjx-container[display="true"]';
/** Code that is only indented in the source. Hugo has made every other block a stop already. */
const PLAIN_CODE = ".post-content pre:not([tabindex]), .content pre:not([tabindex])";
const FORMULAS = ".post-content mjx-container, .post-content .katex";
const INLINE_PARENTS = new Set([
  "a", "abbr", "b", "bdi", "bdo", "cite", "code", "data", "del", "dfn", "em", "i",
  "ins", "kbd", "label", "mark", "q", "s", "samp", "small", "span", "strong", "sub",
  "sup", "time", "u", "var",
]);

interface BlockMetrics {
  width: number;
  fontSize: number;
}

const isTooNarrow = (box: HTMLElement): boolean => box.scrollWidth > box.clientWidth + 1;

function enclosingBlock(element: HTMLElement): HTMLElement | null {
  let parent = element.parentElement;
  while (parent && (INLINE_PARENTS.has(parent.localName) || parent.localName.startsWith("mjx-"))) {
    parent = parent.parentElement;
  }
  return parent;
}

function isClearlyNarrow(formula: HTMLElement, metrics: Map<HTMLElement, BlockMetrics>): boolean {
  if (formula.classList.contains("is-wide")) return false;
  const block = enclosingBlock(formula);
  if (!block) return false;
  let info = metrics.get(block);
  if (!info) {
    const style = getComputedStyle(block);
    const padding = (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0);
    info = {
      width: block.clientWidth - padding,
      fontSize: Number.parseFloat(style.fontSize) || 16,
    };
    metrics.set(block, info);
  }
  const margin = formula.closest(".formula-tie") ? 5 * info.fontSize : 2 * info.fontSize;
  const limit = info.width - margin;
  if (limit <= 0) return false;
  const rects = formula.getClientRects();
  if (rects.length !== 1) return false;
  const width = rects[0]?.width ?? 0;
  return width > 0 && Math.max(width, formula.scrollWidth) < limit;
}

function update(region: HTMLElement): void {
  const overflows = isTooNarrow(region);
  if (overflows) region.tabIndex = 0;
  else region.removeAttribute("tabindex");

  // A table with a caption has its name in the markup. Any other gets one while it is a stop.
  const { scrollLabel } = region.dataset;
  if (!scrollLabel || region.hasAttribute("aria-labelledby")) return;
  if (overflows) {
    region.setAttribute("role", "group");
    region.setAttribute("aria-label", scrollLabel);
  } else {
    region.removeAttribute("role");
    region.removeAttribute("aria-label");
  }
}

/**
 * A formula in the text has no line breaks. It is such a box only while it is wider than its line. That
 * can change with the length of the line and with the letters, and this has to run again then.
 */
export function updateFormulas(): void {
  const formulas = [...document.querySelectorAll<HTMLElement>(FORMULAS)].filter((formula) => !formula.closest(REGIONS));
  if (!formulas.length) return;
  const metrics = new Map<HTMLElement, BlockMetrics>();
  const candidates: HTMLElement[] = [];
  const narrow: HTMLElement[] = [];
  for (const formula of formulas) {
    if (isClearlyNarrow(formula, metrics)) narrow.push(formula);
    else candidates.push(formula);
  }
  for (const formula of narrow) {
    if (window.MathJax && formula.matches("mjx-container")) continue;
    if (formula.hasAttribute("tabindex")) formula.removeAttribute("tabindex");
  }
  if (!candidates.length) return;
  for (const { classList } of candidates) classList.add("is-wide"); // Only a box can say that it is too narrow.
  const wide = new Set(candidates.filter(isTooNarrow));
  for (const formula of candidates) {
    formula.classList.toggle("is-wide", wide.has(formula));
    if (window.MathJax && formula.matches("mjx-container")) continue; // MathJax makes it a stop, for its menu.
    if (wide.has(formula)) formula.tabIndex = 0;
    else if (formula.hasAttribute("tabindex")) formula.removeAttribute("tabindex");
  }
}

export function mountScrollRegions(): void {
  const regions = new Set<HTMLElement>();
  const dropDisconnected = (): void => {
    for (const region of regions) {
      if (region.isConnected) continue;
      sizes.unobserve(region);
      const table = region.querySelector("table");
      if (table) sizes.unobserve(table);
      regions.delete(region);
    }
  };
  const updateAll = (): void => {
    dropDisconnected();
    regions.forEach(update);
    updateFormulas();
    awaitFonts();
  };
  // A formula is drawn into a box that keeps its size, and with other letters until its font has come.
  const awaitFonts = fontWaiter(updateAll);
  const sizes = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      const box = target as HTMLElement;
      const region = regions.has(box) ? box : box.closest<HTMLElement>(REGIONS);
      if (region?.isConnected) update(region);
    }
    awaitFonts();
  });
  const findNew = (): void => {
    dropDisconnected();
    for (const region of document.querySelectorAll<HTMLElement>(`${REGIONS}, ${PLAIN_CODE}`)) {
      if (regions.has(region)) continue;
      regions.add(region);
      // Each is reported once at the start, and then whenever its size changes.
      sizes.observe(region);
      const table = region.querySelector("table");
      if (table) sizes.observe(table);
    }
  };

  findNew();
  const main = document.querySelector("main");
  if (main) {
    let scanQueued = false;
    new MutationObserver((records) => {
      if (scanQueued) return;
      if (!records.some(({ addedNodes }) => Array.from(addedNodes).some((node) => node.nodeType === Node.ELEMENT_NODE))) {
        return;
      }
      scanQueued = true;
      queueMicrotask(() => {
        scanQueued = false;
        findNew();
      });
    }).observe(main, { childList: true, subtree: true });
  }
  updateFormulas();
  awaitFonts();
  window.addEventListener("resize", updateFormulas);
  document.addEventListener("mathjax:typeset", updateAll);
  // What is folded away has no size in some browsers. Its formulas are measured when the fold opens.
  const followFold = ({ target }: Event): void => {
    if ((target as Element).querySelector("mjx-container, .katex")) updateAll();
  };
  document.addEventListener("toggle", followFold, { capture: true });
}
