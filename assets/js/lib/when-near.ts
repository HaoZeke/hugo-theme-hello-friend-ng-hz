// Parts of a page that come when the reader has almost reached them, because much comes with them.

/** Runs once, when the reader is no further than this from a place in the page. */
export function whenNear(place: Element, distance: string, run: () => void): void {
  const observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
      observer.disconnect();
      run();
    },
    { rootMargin: `${distance} 0px` },
  );
  observer.observe(place);
}

/** Puts in place what a <template data-when-near> holds. A script in it starts then. */
export function mountNearParts(): void {
  for (const part of document.querySelectorAll<HTMLTemplateElement>("template[data-when-near]")) {
    // A template has no place of its own in the page, so its box stands for it.
    if (!part.parentElement) continue;
    whenNear(part.parentElement, "200%", () => part.replaceWith(document.importNode(part.content, true)));
  }
}
