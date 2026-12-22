// Tabs with the same example for different tools. A choice counts for every box of the group, and
// the next page starts with it.

import { isPlainKey, placeAfterKey } from "./lib/dom.ts";
import { readPreference, savePreference } from "./lib/preference.ts";

const CAN_HAVE_FOCUS = 'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])';

interface Box {
  root: HTMLElement;
  /** The choice that it shares with the other boxes of its group. */
  choice: string;
  tabs: NodeListOf<HTMLElement>;
  panels: NodeListOf<HTMLElement>;
}

const boxes = Array.from(document.querySelectorAll<HTMLElement>("[data-code-tabs]"), (root): Box => ({
  root,
  choice: `hf-code-tabs:${root.dataset.tabGroup || "default"}`,
  tabs: root.querySelectorAll(':scope > .code-tabs__list [role="tab"]'),
  panels: root.querySelectorAll(':scope > [role="tabpanel"]'),
}));

/** Changes nothing in a box that has no tab for this key. */
function show({ tabs, panels }: Box, key: string | undefined): void {
  if (![...tabs].some((tab) => tab.dataset.tabKey === key)) return;
  for (const tab of tabs) {
    const isShown = tab.dataset.tabKey === key;
    tab.setAttribute("aria-selected", String(isShown));
    tab.tabIndex = isShown ? 0 : -1;
  }
  for (const panel of panels) panel.hidden = panel.dataset.tabKey !== key;
}

function choose(tab: HTMLElement, { root, choice }: Box): void {
  const key = tab.dataset.tabKey ?? "";
  const place = root.getBoundingClientRect().top;
  savePreference(choice, key);
  for (const box of boxes) if (box.choice === choice) show(box, key);
  tab.focus({ preventScroll: true });
  // Boxes above this one can have a new height, but the reader is looking at this one.
  window.scrollBy({ top: root.getBoundingClientRect().top - place, behavior: "instant" });
}

for (const box of boxes) {
  const saved = readPreference(box.choice);
  if (saved) show(box, saved); // Otherwise the page itself has marked the first tab.

  box.tabs.forEach((tab, at) => {
    tab.addEventListener("click", () => choose(tab, box));
    tab.addEventListener("keydown", (event) => {
      const next = placeAfterKey(event.key, at, box.tabs.length, ["ArrowRight", "ArrowLeft"]);
      const target = next === undefined ? undefined : box.tabs[next];
      if (!target || !isPlainKey(event)) return;
      event.preventDefault();
      choose(target, box);
    });
  });
  // The Tab key leads from the tabs into the panel, so there has to be something to stop at.
  for (const panel of box.panels) if (!panel.querySelector(CAN_HAVE_FOCUS)) panel.tabIndex = 0;
}
