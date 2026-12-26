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
