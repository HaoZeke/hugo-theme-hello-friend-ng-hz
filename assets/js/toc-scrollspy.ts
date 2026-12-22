// The table of contents marks the section that the reader is in.

import { openBesideText } from "./lib/beside-text.ts";
import { byId, fragmentTarget, isShown, scrollBehavior } from "./lib/dom.ts";

/** A section has begun when its heading is in this part of the window. */
const UPPER_PART = 0.3;
/** What stays free above and below a link that the table scrolls to. */
const SPACE = 16;

const contents = byId<HTMLDetailsElement>("toc");
if (contents) {
  openBesideText([contents]);
  followReader(contents);
}

function followReader(contents: HTMLElement): void {
  const links = new Map<HTMLElement, HTMLElement>();
  for (const link of contents.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')) {
    const heading = fragmentTarget(link.hash);
    if (heading) links.set(heading, link);
  }
  let marked: HTMLElement | undefined;

  const update = (): void => {
    const heading = currentHeading([...links.keys()].filter(isShown));
    const link = heading && links.get(heading);
    if (link === marked) return;
    marked?.removeAttribute("aria-current");
    link?.setAttribute("aria-current", "location");
    marked = link;
    if (link) reveal(link, contents);
  };
  update();
  document.addEventListener("scroll", update, { passive: true });
  // A link to a section on the last screen does not have to scroll the page.
  window.addEventListener("hashchange", update);
  // Headings also move when the window gets another size, or when an image above them gets one.
  // The mark can break a link into two lines, so it waits until the page has been measured.
  window.addEventListener("resize", update);
  new ResizeObserver(() => requestAnimationFrame(update)).observe(document.body);
}

/** The first heading in the upper part of the window, or else the last one above it. */
function currentHeading(headings: readonly HTMLElement[]): HTMLElement | undefined {
  const { scrollTop, scrollHeight } = document.documentElement;
  const height = window.innerHeight;
  if (scrollTop + height >= scrollHeight - 1) {
    // The headings on the last screen do not come any higher, so the reader's choice counts.
    const chosen = headings.find((heading) => heading === fragmentTarget(location.hash));
    const top = chosen?.getBoundingClientRect().top ?? -1;
    if (top >= 0 && top < height) return chosen;
  }
  let current: HTMLElement | undefined;
  for (const heading of headings) {
    const { top } = heading.getBoundingClientRect();
    if (top < height * UPPER_PART) current = heading;
    if (top >= 0) break;
  }
  return current;
}

/** Scrolls the table, and not the page, until a link is well inside it. */
function reveal(link: HTMLElement, contents: HTMLElement): void {
  const box = contents.getBoundingClientRect();
  const { top, bottom } = link.getBoundingClientRect();
  const above = top - SPACE - box.top;
  const below = bottom + SPACE - box.bottom;
  const distance = above < 0 ? above : Math.max(below, 0);
  if (distance) contents.scrollBy({ top: distance, behavior: scrollBehavior() });
}
