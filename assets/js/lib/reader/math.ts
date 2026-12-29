// Draws the formulas of a chapter with MathJax, which loads when a chapter has some.

import type {} from "../../mathjax-config.ts";
import { once } from "../once.ts";

/** Draws the formulas in a chapter that is on the page, unless the signal comes first. */
export type Typeset = (chapter: Element, signal: AbortSignal) => Promise<void>;

/** Font properties copied into the flat off-flow sandbox so MathJax measures exact em/ex metrics. */
const FONT_METRICS = ["fontFamily", "fontSize", "fontStyle", "fontWeight", "letterSpacing", "lineHeight"] as const;
type FontMetric = (typeof FONT_METRICS)[number];

/** The template holds the scripts of MathJax. Without one, or without MathJax, the TeX stays as it is. */
export function typesetter(template: HTMLTemplateElement | null): Typeset {
  if (!template) return async () => {};
  const load = once(async () => {
    const scripts = document.importNode(template.content, true).querySelectorAll("script");
    await Promise.all(Array.from(scripts, addToPage));
    await window.MathJax?.startup.promise;
  });

  let last: Promise<void> = Promise.resolve();
  return (chapter, signal) => {
    const formulas = [...chapter.querySelectorAll(".reader-tex")];
    if (!formulas.length || signal.aborted || !chapter.isConnected) return last;
    const draw = async (): Promise<void> => {
      await load();
      if (signal.aborted || !chapter.isConnected) return;
      await window.MathJax?.startup.recoverDynamicFiles?.().catch(() => {});
      if (signal.aborted || !chapter.isConnected) return;
      // The numbers of the equations start anew in every chapter, as they do in every post.
      window.MathJax?.typesetClear?.();
      window.MathJax?.texReset?.();
      const pagedBox = pagedColumnBox(chapter);
      if (pagedBox) {
        const done = await typesetInSandbox(pagedBox, formulas, signal);
        if (!done || signal.aborted || !chapter.isConnected) return;
      } else {
        await window.MathJax?.typesetPromise?.(formulas);
        if (signal.aborted || !chapter.isConnected) return;
        for (const formula of formulas) markDisplay(formula);
      }
      document.dispatchEvent(new CustomEvent("mathjax:typeset"));
    };
    // MathJax can only work on one chapter at a time.
    last = last.then(draw).catch(() => {});
    return last;
  };
}

/** Returns the live paged multi-column container when the chapter is laid out in CSS columns. */
function pagedColumnBox(chapter: Element): HTMLElement | null {
  const box = chapter.closest<HTMLElement>('[data-reader][data-flow="pages"] [data-reader-text]');
  if (!box) return null;
  const { width } = box.getBoundingClientRect();
  return width > 0 ? box : null;
}

/** Marks a .reader-tex wrapper when MathJax rendered a display equation inside it. */
function markDisplay(formula: Element): void {
  if (formula.querySelector(':scope > mjx-container[display="true"]')) {
    formula.setAttribute("data-display", "true");
  }
}

/**
 * Typesets formulas inside a flat single-column off-flow sandbox (contain: strict) outside <main>,
 * then moves the rendered nodes into the live .reader-tex wrappers in one synchronous batch.
 * This avoids repeated multi-column relayouts while MathJax measures and inserts each formula.
 */
async function typesetInSandbox(
  pagedBox: HTMLElement,
  formulas: readonly Element[],
  signal: AbortSignal,
): Promise<boolean> {
  const boxStyle = getComputedStyle(pagedBox);
  const perPage = Number.parseInt(boxStyle.columnCount, 10) || 1;
  const gap = Number.parseFloat(boxStyle.columnGap) || 0;
  const columnWidth = Math.max(1, (pagedBox.getBoundingClientRect().width - (perPage - 1) * gap) / perPage);

  // Batch all computed style reads before creating or mutating DOM.
  const baseFont: Record<FontMetric, string> = {
    fontFamily: boxStyle.fontFamily,
    fontSize: boxStyle.fontSize,
    fontStyle: boxStyle.fontStyle,
    fontWeight: boxStyle.fontWeight,
    letterSpacing: boxStyle.letterSpacing,
    lineHeight: boxStyle.lineHeight,
  };
  const overrides = formulas.map((formula) => {
    const computed = getComputedStyle(formula);
    const diff: Partial<Record<FontMetric, string>> = {};
    for (const key of FONT_METRICS) {
      if (computed[key] && computed[key] !== baseFont[key]) diff[key] = computed[key];
    }
    return diff;
  });

  const sandbox = document.createElement("div");
  sandbox.setAttribute("aria-hidden", "true");
  sandbox.style.cssText =
    `position:fixed;inset-block-start:0;inset-inline-start:0;z-index:-1;` +
    `inline-size:${columnWidth}px;block-size:100vh;overflow:hidden;` +
    `visibility:hidden;pointer-events:none;contain:strict;box-sizing:border-box;`;
  for (const key of FONT_METRICS) {
    if (baseFont[key]) sandbox.style[key] = baseFont[key];
  }

  const clones: HTMLSpanElement[] = [];
  for (let index = 0; index < formulas.length; index += 1) {
    const formula = formulas[index];
    const diff = overrides[index];
    if (!formula) continue;
    const hostTag = formula.closest("aside, article")?.localName ?? "div";
    const slot = document.createElement(hostTag);
    slot.style.cssText = "display:block;margin:0;padding:0;border:0;inline-size:100%;";
    if (diff) {
      for (const key of FONT_METRICS) {
        const value = diff[key];
        if (value) slot.style[key] = value;
      }
    }
    const clone = document.createElement("span");
    clone.textContent = formula.textContent;
    slot.append(clone);
    sandbox.append(slot);
    clones.push(clone);
  }

  document.body.append(sandbox);
  try {
    await window.MathJax?.typesetPromise?.(clones);
    if (signal.aborted || !pagedBox.isConnected) return false;
    for (let index = 0; index < formulas.length; index += 1) {
      const target = formulas[index];
      const clone = clones[index];
      if (!target || !clone) continue;
      if (clone.firstElementChild) target.replaceChildren(...clone.childNodes);
      markDisplay(target);
    }
    return true;
  } finally {
    sandbox.remove();
  }
}

/** The scripts run in their order, whichever comes first. */
function addToPage(script: HTMLScriptElement): Promise<void> {
  return new Promise((resolve, reject) => {
    script.async = false;
    script.addEventListener("load", () => resolve());
    script.addEventListener("error", () => {
      script.remove();
      reject(new Error(`Could not load ${script.src}`));
    });
    document.head.append(script);
  });
}
