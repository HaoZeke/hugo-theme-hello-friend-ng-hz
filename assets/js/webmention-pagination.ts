// Splits a long conversation of webmentions into pages. Without this script, all of them are
// shown one after another.

import { append, byId } from "./lib/dom.ts";
import { t } from "./lib/i18n.ts";
import { announce } from "./lib/status.ts";

const DEFAULT_PER_PAGE = 5;

const conversation = byId("webmentions");
if (conversation) mountPages(conversation);

function mountPages(conversation: HTMLElement): void {
  const mentions = conversation.querySelectorAll<HTMLElement>(".webmentions__conversation .webmention");
  const controls = conversation.querySelector<HTMLElement>(".webmentions__pagination");
  const status = conversation.querySelector("[data-webmentions-status]");
  const perPage = Number(conversation.dataset.perPage) || DEFAULT_PER_PAGE;
  const last = Math.ceil(mentions.length / perPage);
  if (!controls || !status || last < 2) return;
  let current = 1;

  const addButton = (parent: HTMLElement, text: string, label: string, pageOf: () => number): HTMLButtonElement => {
    const button = append(parent, "button", "button", text);
    button.type = "button";
    button.setAttribute("aria-label", label);
    button.addEventListener("click", () => {
      current = pageOf();
      paint();
      announce(
        status,
        t("webmentionsShowingPage", "Showing webmentions page {current} of {total}", { current, total: last }),
      );
    });
    return button;
  };
  const newer = addButton(
    controls,
    t("webmentionsNewer", "← Newer"),
    t("webmentionsNewerLabel", "Newer webmentions"),
    () => current - 1,
  );
  const pages = append(controls, "div", "webmentions__pagination__pages");
  const older = addButton(
    controls,
    t("webmentionsOlder", "Older →"),
    t("webmentionsOlderLabel", "Older webmentions"),
    () => current + 1,
  );

  const paint = (): void => {
    mentions.forEach((mention, at) => {
      mention.hidden = Math.floor(at / perPage) !== current - 1;
    });

    const focused = document.activeElement;
    newer.disabled = current === 1;
    older.disabled = current === last;
    const losesFocus = pages.contains(focused) || [newer, older].some((button) => button === focused && button.disabled);
    pages.replaceChildren();
    for (const page of pagesToOffer(current, last)) {
      if (!page) {
        append(pages, "span", "webmentions__pagination__ellipsis", "…").setAttribute("aria-hidden", "true");
        continue;
      }
      const button = addButton(pages, `${page}`, t("webmentionsPageLabel", "Page {page}", { page }), () => page);
      if (page !== current) continue;
      button.classList.add("button--active");
      button.setAttribute("aria-current", "page");
      if (losesFocus) button.focus();
    }
  };
  paint();
  controls.hidden = false;
}

/** The first page, the last one, and those around the current one. A 0 stands for pages that are left out. */
function pagesToOffer(current: number, last: number): number[] {
  if (last <= 7) return Array.from({ length: last }, (_, at) => at + 1);
  const from = Math.min(Math.max(current - 1, 2), last - 3);
  const to = from + 2;
  return [1, from > 2 ? 0 : [], from, from + 1, to, to < last - 1 ? 0 : [], last].flat();
}
