(() => {
  const STORAGE_KEY = "hf-shortcuts";
  const dialog = document.getElementById("keyboard-shortcuts-dialog");
  const toggleInput = document.getElementById("shortcuts-enabled");
  let lastTrigger = null;
  let backdropDown = false;

  function isSingleKeyEnabled() {
    try {
      return localStorage.getItem(STORAGE_KEY) !== "off";
    } catch {
      return document.documentElement.dataset.singleKeyShortcuts !== "off";
    }
  }

  function syncSingleKeyPreference(enabled, persist) {
    const val = enabled ? "on" : "off";
    document.documentElement.dataset.singleKeyShortcuts = val;
    if (toggleInput) toggleInput.checked = enabled;
    if (persist) {
      try {
        localStorage.setItem(STORAGE_KEY, val);
      } catch {
        // Keep in-page preference active even when storage is unavailable.
      }
    }
  }

  syncSingleKeyPreference(isSingleKeyEnabled(), false);

  if (toggleInput) {
    toggleInput.addEventListener("change", () => {
      syncSingleKeyPreference(toggleInput.checked, true);
    });
  }

  window.addEventListener("storage", event => {
    if (event.key === STORAGE_KEY || event.key === null) {
      syncSingleKeyPreference(isSingleKeyEnabled(), false);
    }
  });

  function isEditableTarget(el) {
    if (!el) return false;
    if (el.isContentEditable) return true;
    return Boolean(
      el.closest &&
      el.closest("input, textarea, select, [contenteditable], [role=textbox], [role=searchbox], [role=combobox]")
    );
  }

  const MODAL_SELECTOR =
    'dialog[open], [aria-modal="true"], .DocSearch-Modal, [data-search-modal][open], .pagefind-ui__search-input:focus';

  function hasOtherOpenModal() {
    if (document.body && document.body.hasAttribute("data-search-open")) {
      const val = (document.body.dataset.searchOpen || "").trim().toLowerCase();
      if (val !== "false" && val !== "0") return true;
    }
    return Boolean(document.querySelector(MODAL_SELECTOR));
  }

  function openDialog() {
    if (!dialog || typeof dialog.showModal !== "function" || dialog.open) return;
    syncSingleKeyPreference(isSingleKeyEnabled(), false);
    lastTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.showModal();
  }

  function closeDialog() {
    if (dialog && dialog.open) dialog.close();
  }

  if (dialog && typeof dialog.showModal === "function") {
    for (const trigger of document.querySelectorAll("[data-shortcuts-open]")) {
      trigger.hidden = false;
      trigger.addEventListener("click", openDialog);
    }
    for (const btn of dialog.querySelectorAll("[data-dialog-close]")) {
      btn.addEventListener("click", closeDialog);
    }
    // Close only when the press also started on the backdrop, so a drag out of the panel keeps it open.
    dialog.addEventListener("pointerdown", event => {
      backdropDown = event.target === dialog;
    });
    dialog.addEventListener("click", event => {
      if (event.target === dialog && backdropDown) closeDialog();
      backdropDown = false;
    });
    // Search shortcuts must not open a second modal on top of this dialog.
    window.addEventListener("keydown", event => {
      if (!dialog.open) return;
      const plain = !event.ctrlKey && !event.metaKey && !event.altKey;
      const key = String(event.key || "").toLowerCase();
      if ((key === "k" && (event.ctrlKey || event.metaKey)) || (key === "/" && plain)) {
        event.preventDefault();
        event.stopPropagation();
      }
    }, true);
    dialog.addEventListener("close", () => {
      if (lastTrigger && lastTrigger.isConnected) {
        lastTrigger.focus({ preventScroll: true });
      }
      lastTrigger = null;
    });
    document.addEventListener("shortcuts:open", openDialog);
  }

  document.addEventListener("keydown", event => {
    if (event.defaultPrevented || event.isComposing || event.repeat) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (isEditableTarget(event.target)) return;
    if (!isSingleKeyEnabled()) return;

    if (event.key === "?") {
      if (dialog && dialog.open) {
        event.preventDefault();
        closeDialog();
        return;
      }
      if (hasOtherOpenModal()) return;
      if (dialog && typeof dialog.showModal === "function") {
        event.preventDefault();
        openDialog();
      }
      return;
    }

    if (hasOtherOpenModal()) return;

    if (event.key === "t" && !event.shiftKey) {
      const themeBtn = document.getElementById("toggleTheme");
      if (themeBtn) {
        event.preventDefault();
        themeBtn.click();
      }
    } else if (event.key === "s" && !event.shiftKey) {
      const sembrBtn = document.querySelector(".sembr-toggle, [data-sembr-toggle]");
      if (sembrBtn) {
        event.preventDefault();
        sembrBtn.click();
      } else if (typeof window.toggleSembr === "function") {
        event.preventDefault();
        window.toggleSembr();
      }
    }
  });
})();
