// A Copy button on every block of code, and the ones that a post has for its commands and its citation.

import { copyFor } from "./clipboard.ts";
import { t } from "./i18n.ts";
import { codeIn, textOf } from "./listing.ts";
import { addStatus } from "./status.ts";

/** Adds the buttons to a text. What they announce goes into a box, which can hold the text itself. */
export function mountCopyButtons(text: ParentNode, box: ParentNode): void {
  let status: HTMLElement | undefined;
  const mount = (button: HTMLElement, code: Element): void => {
    const region = (status ??= addStatus(box));
    button.addEventListener("click", () => copyCode(button, code, region));
  };

  for (const block of text.querySelectorAll(".highlight")) {
    // A block with a header bar keeps its button there; any other block holds it itself.
    const header = block.parentElement?.querySelector(":scope > .code-block__header");
    const code = codeIn(block);
    if (!code || (header ?? block).querySelector(":scope > .copy-code-button")) continue;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "copy-code-button";
    button.textContent = t("copy", "Copy");
    button.setAttribute("aria-label", t("copyCodeLabel", "Copy code to clipboard"));
    if (header) header.append(button);
    else block.prepend(button);
    mount(button, code);
  }

  for (const element of text.querySelectorAll(".post-code, .cite-this-page")) {
    const code = element.querySelector("[data-code-checkout], .cite-this-page__bibtex");
    const button = element.querySelector<HTMLElement>(".post-code__copy, .cite-this-page__copy");
    if (!code || !button) continue;
    button.hidden = false;
    mount(button, code);
  }
}

function copyCode(button: HTMLElement, code: Element, status: HTMLElement): Promise<void> {
  return copyFor(button, {
    text: textOf(code),
    status,
    copied: t("copiedToClipboard", "Copied to clipboard"),
    refused: () => {
      // The reader cannot copy lines that are folded away. They come into view as for the browser's search.
      const folded = code.querySelector(".code-below")?.shadowRoot?.firstElementChild;
      folded?.dispatchEvent(new Event("beforematch"));
      getSelection()?.selectAllChildren(code);
      return {
        label: t("copyManually", "Copy manually"),
        message: t("textSelectedCopyManually", "Text selected; copy manually"),
      };
    },
  });
}
