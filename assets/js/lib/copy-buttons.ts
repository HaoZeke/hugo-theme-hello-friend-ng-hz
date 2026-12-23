// A Copy button on every block of code, and the ones that a post has for its commands and its citation.

import { copyFor } from "./clipboard.ts";
import { addStatus } from "./status.ts";

// With inline styles (noClasses), line numbers have no class.
const LINE_NUMBERS = '.ln, .lnt, [style*="user-select:none"]';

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
    // Line numbers in a table come first, as a code element of their own.
    const code = [...block.querySelectorAll("pre code")].at(-1);
    if (!code || (header ?? block).querySelector(":scope > .copy-code-button")) continue;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "copy-code-button";
    button.textContent = "Copy";
    button.setAttribute("aria-label", "Copy code to clipboard");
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
    copied: "Copied to clipboard",
    refused: () => {
      // The reader cannot copy lines that are folded away. They come into view as for the browser's search.
      const folded = code.querySelector(".code-below")?.shadowRoot?.firstElementChild;
      folded?.dispatchEvent(new Event("beforematch"));
      getSelection()?.selectAllChildren(code);
      return { label: "Copy manually", message: "Text selected; copy manually" };
    },
  });
}

function textOf(code: Element): string {
  const copy = code.cloneNode(true) as Element;
  for (const number of copy.querySelectorAll(LINE_NUMBERS)) number.remove();
  return copy.textContent ?? "";
}
