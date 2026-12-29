// Draws the formulas of a chapter with MathJax, which loads when a chapter has some.

import type {} from "../../mathjax-config.ts";
import { once } from "../once.ts";

/** Draws the formulas in a chapter that is on the page, unless the signal comes first. */
export type Typeset = (chapter: Element, signal: AbortSignal) => Promise<void>;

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
      await window.MathJax?.typesetPromise?.(formulas);
      if (signal.aborted || !chapter.isConnected) return;
      for (const formula of formulas) {
        if (formula.querySelector(':scope > mjx-container[display="true"]')) {
          formula.setAttribute("data-display", "true");
        }
      }
      document.dispatchEvent(new CustomEvent("mathjax:typeset"));
    };
    // MathJax can only work on one chapter at a time.
    last = last.then(draw).catch(() => {});
    return last;
  };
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
