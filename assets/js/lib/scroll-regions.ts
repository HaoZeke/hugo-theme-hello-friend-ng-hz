// Wide tables and formulas scroll in a box of their own. The keyboard can only scroll a box
// that has the focus, so each is a stop for the Tab key while it has something to scroll.

const REGIONS = '.post-content .table-scroll, .content .table-scroll, .math-block, mjx-container[display="true"]';

function update(region: HTMLElement): void {
  const overflows = region.scrollWidth > region.clientWidth + 1;
  if (overflows) region.tabIndex = 0;
  else region.removeAttribute("tabindex");

  // A table with a caption has its name in the markup. Any other gets one while it is a stop.
  const { scrollLabel } = region.dataset;
  if (!scrollLabel || region.hasAttribute("aria-labelledby")) return;
  if (overflows) {
    region.setAttribute("role", "group");
    region.setAttribute("aria-label", scrollLabel);
  } else {
    region.removeAttribute("role");
    region.removeAttribute("aria-label");
  }
}

export function mountScrollRegions(): void {
  const regions = new Set<HTMLElement>();
  const sizes = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      const region = target.closest<HTMLElement>(REGIONS);
      if (region) update(region);
    }
  });
  const findNew = (): void => {
    for (const region of document.querySelectorAll<HTMLElement>(REGIONS)) {
      if (regions.has(region)) continue;
      regions.add(region);
      // Each is reported once at the start, and then whenever its size changes.
      sizes.observe(region);
      const table = region.querySelector("table");
      if (table) sizes.observe(table);
    }
  };

  findNew();
  const main = document.querySelector("main");
  if (main) new MutationObserver(findNew).observe(main, { childList: true, subtree: true });
  // A formula is drawn into a box that keeps its size.
  document.addEventListener("mathjax:typeset", () => regions.forEach(update));
}
