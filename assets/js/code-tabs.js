// Accessible ARIA code-tabs controller with localStorage-synced language groups.
(() => {
  const groups = [...document.querySelectorAll("[data-code-tabs]")];
  if (!groups.length) return;

  const STORAGE_PREFIX = "hf-code-tabs:";

  function readPref(group) {
    try {
      return localStorage.getItem(STORAGE_PREFIX + group);
    } catch {
      return null;
    }
  }

  function writePref(group, key) {
    try {
      localStorage.setItem(STORAGE_PREFIX + group, key);
    } catch {
      // Ignore storage quota or private-mode restrictions.
    }
  }

  function activateInContainer(container, key, moveFocus) {
    const tabs = [...container.querySelectorAll(':scope > .code-tabs__list [role="tab"]')];
    const panels = [...container.querySelectorAll(':scope > [role="tabpanel"]')];
    const target = tabs.find(t => t.dataset.tabKey === key);
    if (!target) return false;
    for (const tab of tabs) {
      const selected = tab === target;
      tab.setAttribute("aria-selected", String(selected));
      tab.classList.toggle("is-active", selected);
      tab.tabIndex = selected ? 0 : -1;
    }
    for (const panel of panels) {
      panel.hidden = panel.dataset.tabKey !== key;
    }
    if (moveFocus) target.focus();
    return true;
  }

  function syncGroup(groupName, key, anchor) {
    const beforeTop = anchor ? anchor.getBoundingClientRect().top : null;
    writePref(groupName, key);
    for (const container of groups) {
      if ((container.dataset.tabGroup || "default") !== groupName) continue;
      activateInContainer(container, key, container === anchor);
    }
    if (anchor && beforeTop !== null) {
      const delta = anchor.getBoundingClientRect().top - beforeTop;
      if (Math.abs(delta) > 1) window.scrollBy(0, delta);
    }
  }

  for (const container of groups) {
    const groupName = container.dataset.tabGroup || "default";
    const tabs = [...container.querySelectorAll(':scope > .code-tabs__list [role="tab"]')];
    if (!tabs.length) continue;

    for (const panel of container.querySelectorAll(':scope > [role="tabpanel"]')) {
      const hasFocusable = panel.querySelector(
        'a[href], button, input, select, textarea, pre[tabindex], [tabindex]:not([tabindex="-1"])',
      );
      if (!hasFocusable && !panel.hasAttribute("tabindex")) {
        panel.setAttribute("tabindex", "0");
      } else if (hasFocusable && panel.getAttribute("tabindex") === "0") {
        panel.removeAttribute("tabindex");
      }
    }

    const saved = readPref(groupName);
    if (!saved || !activateInContainer(container, saved, false)) {
      const initial = tabs.find(t => t.getAttribute("aria-selected") === "true") || tabs[0];
      activateInContainer(container, initial.dataset.tabKey, false);
    }

    tabs.forEach((tab, index) => {
      tab.addEventListener("click", () => {
        syncGroup(groupName, tab.dataset.tabKey || "", container);
      });
      tab.addEventListener("keydown", event => {
        let next = null;
        if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
        else if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
        else if (event.key === "Home") next = 0;
        else if (event.key === "End") next = tabs.length - 1;
        if (next === null) return;
        event.preventDefault();
        const nextTab = tabs[next];
        syncGroup(groupName, nextTab.dataset.tabKey || "", container);
      });
    });
  }
})();
