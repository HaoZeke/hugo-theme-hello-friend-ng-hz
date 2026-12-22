// The button that copies the address of a post.

import { copyFor } from "./clipboard.ts";

export function mountShareButtons(): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>("button[data-share-copy]")) {
    const label = button.querySelector(".sharing-icons__text");
    const status = button.closest(".sharing-icons")?.querySelector("[data-share-status]");
    button.hidden = false;
    button.addEventListener("click", () =>
      copyFor(button, {
        text: button.dataset.url || location.href,
        label,
        status,
        copied: "Link copied to clipboard",
        refused: () => ({ message: "Could not copy link" }),
      }),
    );
  }
}
