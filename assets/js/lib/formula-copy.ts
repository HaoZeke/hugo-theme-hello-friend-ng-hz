// Copy-TeX controls on pre-rendered and live display formulas.

import { copyFor } from "./clipboard.ts";
import { t } from "./i18n.ts";
import { addStatus } from "./status.ts";

const mountedFormulas = new WeakSet<Element>();
const DISPLAY_FORMULAS = 'mjx-container[display="true"], .katex-display';
const SKIP_WITHIN = "pre, code, .link-preview";

/** Extracts the raw TeX source stored in a rendered formula's MathML or container metadata. */
export function texOf(formula: Element): string {
  const fromMath = formula.querySelector("math[data-latex]")?.getAttribute("data-latex");
  if (fromMath?.trim()) return fromMath.trim();
  const fromAnnotation = formula.querySelector('annotation[encoding="application/x-tex"]')?.textContent;
  if (fromAnnotation?.trim()) return fromAnnotation.trim();
  return formula.getAttribute("data-latex")?.trim() ?? "";
}

/** Adds Copy TeX buttons to display formulas inside article content. Announcements go into box. */
export function mountFormulaCopy(root: ParentNode, box: ParentNode): void {
  let status: HTMLElement | undefined;
  const getStatus = (): HTMLElement => (status ??= addStatus(box));

  const selector =
    root instanceof Element && root.matches(".post-content")
      ? DISPLAY_FORMULAS
      : '.post-content mjx-container[display="true"], .post-content .katex-display';

  for (const formula of root.querySelectorAll(selector)) {
    if (mountedFormulas.has(formula) || formula.closest(SKIP_WITHIN)) continue;
    const tex = texOf(formula);
    if (!tex) continue;
    mountedFormulas.add(formula);
    if (formula.querySelector(":scope > .copy-tex-button")) continue;

    const button = document.createElement("button");
    button.type = "button";
    button.className = "copy-tex-button";
    button.dataset.pagefindIgnore = "all";
    button.textContent = t("copyTex", "Copy TeX");
    button.setAttribute("aria-label", t("copyTexLabel", "Copy TeX source"));
    button.addEventListener("click", () => {
      void copyFor(button, {
        text: tex,
        status: getStatus(),
        copied: t("texCopiedToClipboard", "TeX copied to clipboard"),
        refused: () => ({
          label: t("copyManually", "Copy manually"),
          message: t("couldNotCopyTex", "Could not copy TeX"),
        }),
      });
    });
    formula.append(button);
  }
}
