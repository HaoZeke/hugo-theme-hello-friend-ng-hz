// The tracker counts a visit to the shelf. It ignores changes to the query string.
// Count an opened chapter by the published path of the post, also when the book resumes.

import { isPlainClick } from "./lib/dom.ts";
import type {} from "./antics-optout.ts";
import type {} from "./antics-outbound.ts";

const { chapterPaths = "", seriesPost = "" }: DOMStringMap = document.currentScript?.dataset ?? {};

function tell(kind: "Book" | "Switch" | "Return", post: string): void {
  if (window.__anticsOptOut || ("globalPrivacyControl" in navigator && navigator.globalPrivacyControl)) return;
  // A metric export gives counts by event name. It leaves out the properties of individual events.
  window.antics?.event?.(`${kind} ${post}`, { post });
}

/** Only a link from this site can be a change of format. A reload starts a new view. */
function source(): URL | null {
  if (!document.referrer) return null;
  const entry = performance.getEntriesByType?.("navigation")[0] as PerformanceNavigationTiming | undefined;
  if (entry?.type === "reload") return null;
  const from = new URL(document.referrer);
  return from.origin === location.origin ? from : null;
}

if (chapterPaths) {
  const paths = new Set(chapterPaths.split(" "));
  let current = "";
  let from = source();
  document.addEventListener("reader:chapter", (event) => {
    if (!(event.target instanceof Element)) return;
    const link = event.target.querySelector<HTMLAnchorElement>(".chapter-meta a[href]");
    if (!link || link.origin !== location.origin || !paths.has(link.pathname) || current === link.pathname) return;
    current = link.pathname;
    tell(from?.pathname === current ? "Switch" : "Book", current);
    from = null;
  });
}

if (seriesPost) {
  const links = [...document.querySelectorAll<HTMLAnchorElement>(".series-position__reader, .series-index a[href]")];
  const readers = links.filter((link) => link.origin === location.origin && new URL(link.href).searchParams.has("chapter"));
  const from = source();
  const matches = (link: HTMLAnchorElement): boolean => {
    if (!from) return false;
    const url = new URL(link.href);
    return url.pathname === from.pathname &&
      url.searchParams.get("book") === from.searchParams.get("book") &&
      url.searchParams.get("chapter") === from.searchParams.get("chapter");
  };
  if (readers.some(matches)) tell("Return", seriesPost);

  // On a trip back from the reader the browser may restore the post from memory.
  // Antics counts the restored page again. Keep just the outbound click in this document.
  let opened = false;
  document.addEventListener("click", (event) => {
    if (!isPlainClick(event)) return;
    const link = event.target instanceof Element ? event.target.closest("a") : null;
    opened = !!link && link.target !== "_blank" && readers.includes(link);
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted && opened) tell("Return", seriesPost);
    if (event.persisted) opened = false;
  });
}
