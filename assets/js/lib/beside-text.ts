// Boxes that stand beside the text in a wide window: margin notes and the table of contents.

/**
 * Keeps these boxes open while the window is wide, and as they were written while it is not.
 * One that the reader has opened or closed stays that way. On paper, all of them are open.
 */
export function openBesideText(boxes: Iterable<HTMLDetailsElement>): void {
  const wide = matchMedia("(min-width: 75rem)");
  const all = [...boxes];
  /** The boxes that the reader has not changed, and whether they were written open. */
  const untouched = new Map(all.map((box) => [box, box.open] as const));
  /** The boxes that are open for the printer only. */
  let onPaper: HTMLDetailsElement[] | null = null;

  const update = (): void => {
    if (onPaper) return; // For a media query, a sheet of paper is a narrow window.
    for (const [box, isUsuallyOpen] of untouched) box.open = wide.matches || isUsuallyOpen;
  };
  update();
  wide.addEventListener("change", update);
  for (const box of all) {
    box.querySelector("summary")?.addEventListener("click", () => untouched.delete(box));
  }

  window.addEventListener("beforeprint", () => {
    onPaper ??= all.filter((box) => !box.open); // Some browsers send the event twice.
    for (const box of onPaper) box.open = true;
  });
  window.addEventListener("afterprint", () => {
    for (const box of onPaper ?? []) box.open = false;
    onPaper = null;
  });
}
