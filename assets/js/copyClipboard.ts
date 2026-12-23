// A Copy button on every block of code, and the ones that a post has for its commands and its citation.

import { copyFor } from "./lib/clipboard.ts";
import { addStatus } from "./lib/status.ts";

// With inline styles (noClasses), line numbers have no class.
const LINE_NUMBERS = '.ln, .lnt, [style*="user-select:none"]';

let status: HTMLElement | undefined;

function textOf(code: Element): string {
  const copy = code.cloneNode(true) as Element;
  for (const number of copy.querySelectorAll(LINE_NUMBERS)) number.remove();
  return copy.textContent ?? "";
}

function mountCopyButton(button: HTMLElement, code: Element): void {
  status ??= addStatus(document.body);
  button.addEventListener("click", () =>
    copyFor(button, {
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
    }),
  );
}

for (const block of document.querySelectorAll(".highlight")) {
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
  mountCopyButton(button, code);
}

for (const box of document.querySelectorAll(".post-code, .cite-this-page")) {
  const code = box.querySelector("[data-code-checkout], .cite-this-page__bibtex");
  const button = box.querySelector<HTMLElement>(".post-code__copy, .cite-this-page__copy");
  if (!code || !button) continue;
  button.hidden = false;
  mountCopyButton(button, code);
}
