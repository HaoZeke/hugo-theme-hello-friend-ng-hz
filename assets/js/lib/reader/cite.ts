// The citation of the chapter on the page. It is the one of its post, and comes from there.

import { mountCopyButtons } from "../copy-buttons.ts";
import { mountDialog, openDialog } from "../dialog.ts";
import { append } from "../dom.ts";
import { t } from "../i18n.ts";
import { parseMarkup } from "../trusted-types.ts";
import { partOf } from "./parts.ts";

/** Lets the menu show the citation in a dialog. The page has neither when the site has no citations. */
export function mountCitation(frame: HTMLElement, articleOf: () => HTMLElement): void {
  const dialog = frame.querySelector<HTMLDialogElement>("[data-reader-cite]");
  if (!dialog) return;
  const box = partOf(dialog, "citation");
  const menu = frame.querySelector<HTMLElement>('[popovertarget="reader-menu"]') ?? undefined;
  /** The post whose citation is in the dialog, or on its way. */
  let shown = "";

  const show = async (post: string): Promise<void> => {
    if (post === shown) return;
    shown = post;
    box.textContent = t("readerLoadingCitation", "Loading the citation…");
    const citation = await fetchCitation(post).catch(() => undefined);
    if (post !== shown) return; // The reader has asked for another chapter since.
    box.replaceChildren();
    if (citation) {
      append(box, "div", "cite-this-page").append(...citation);
      mountCopyButtons(box, box); // The page behind an open dialog announces nothing.
      return;
    }
    shown = ""; // The next click tries again.
    const line = append(box, "p", "", `${t("readerCitationFailed", "The citation could not be loaded.")} `);
    append(line, "a", "", t("readerOpenPost", "Open the post")).href = post;
  };

  mountDialog(dialog);
  partOf(frame, "cite-open").addEventListener("click", () => {
    void show(articleOf().querySelector<HTMLAnchorElement>(".chapter-meta a")?.href ?? "");
    openDialog(dialog, menu); // This closes the menu.
  });
}

/** The parts of the citation on the page of a post. There they stand below a summary. */
async function fetchCitation(post: string): Promise<Element[] | undefined> {
  const response = await fetch(post);
  const page = parseMarkup(await response.text(), "text/html");
  const citation = page.querySelector(".cite-this-page");
  return citation ? [...citation.children].filter((part) => part.localName !== "summary") : undefined;
}
