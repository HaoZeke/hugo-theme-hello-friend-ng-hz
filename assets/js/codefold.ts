// Folds long blocks of code. A button below each one opens and closes it.

import { byId, scrollBehavior } from "./lib/dom.ts";

const MAX_HEIGHT = 23; // In rem. A folded block has 21, so there is always something to unfold.
const MAX_LINES = 17; // For a block in a closed tab or box, which has no height yet.

const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
let number = 0;

function isLong(block: HTMLElement): boolean {
  if (block.scrollHeight) return block.scrollHeight > MAX_HEIGHT * rem;
  // Line numbers in a table come first, as a code element of their own.
  const code = [...block.querySelectorAll("pre code")].at(-1) ?? block.querySelector("pre");
  const text = code?.textContent?.replace(/\n$/, "") ?? "";
  return text.split("\n").length > MAX_LINES;
}

function mountFold(block: HTMLElement): void {
  number += 1;
  while (byId(`code-example-${number}`)) number += 1;
  const name = `code example ${number}`;
  block.id ||= `code-example-${number}`;

  const wrapper = block.closest(".highlight-wrapper"); // It also holds the header bar.
  const parts = block.querySelectorAll<HTMLElement>(":scope > :not(.copy-code-button)");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "button fold";
  button.setAttribute("aria-controls", block.id);

  const show = (open: boolean): void => {
    const action = open ? "Collapse code" : "Expand code";
    block.toggleAttribute("data-folded", !open);
    for (const part of parts) part.inert = !open;
    button.textContent = action;
    button.setAttribute("aria-expanded", String(open));
    button.setAttribute("aria-label", `${action}, ${name}`);
  };
  button.addEventListener("click", () => {
    const open = block.hasAttribute("data-folded");
    show(open);
    if (!open) (wrapper ?? block).scrollIntoView({ behavior: scrollBehavior(), block: "nearest" });
  });

  show(false);
  if (wrapper) wrapper.append(button);
  else block.after(button);
}

// Measured first, because every fold changes the layout.
[...document.querySelectorAll<HTMLElement>(".highlight")].filter(isLong).forEach(mountFold);
