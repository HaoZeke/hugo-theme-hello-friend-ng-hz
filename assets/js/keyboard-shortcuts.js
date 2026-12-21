(() => {
  const dialog = document.getElementById("keyboard-shortcuts-dialog");
  const toggle = document.getElementById("shortcuts-enabled");
  const STORAGE_KEY = "hf-shortcuts";
  let lastTrigger = null;
  let backdropDown = false;

  function singleKeyShortcutsEnabled() {
    try {
      return typeof localStorage === "undefined" || localStorage.getItem(STORAGE_KEY) !== "off";
    } catch {
      return true;
    }
  }

  function syncToggle() {
    if (toggle) toggle.checked = singleKeyShortcutsEnabled();
  }

  function isEditableTarget(el) {
    if (!el) return false;
    if (el.isContentEditable) return true;
    return Boolean(
      el.closest &&
      el.closest("input, textarea, select, [contenteditable], [role=textbox], [role=searchbox], [role=combobox]")
    );
  }

  function openDialog() {
    if (!dialog || typeof dialog.showModal !== "function" || dialog.open) return;
    syncToggle();
    lastTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.showModal();
  }

  function closeDialog() {
    if (dialog && dialog.open) dialog.close();
  }

  syncToggle();

  if (toggle) {
    toggle.addEventListener("change", () => {
      try {
        localStorage.setItem(STORAGE_KEY, toggle.checked ? "on" : "off");
      } catch {
        // Ignore storage quota or private-mode restrictions.
      }
    });
  }

  if (dialog) {
    for (const btn of document.querySelectorAll("[data-shortcuts-open]")) {
      btn.hidden = false;
      btn.addEventListener("click", event => {
        event.preventDefault();
        openDialog();
      });
    }

    for (const btn of dialog.querySelectorAll("[data-dialog-close]")) {
      btn.addEventListener("click", closeDialog);
    }

    dialog.addEventListener("pointerdown", event => {
      backdropDown = event.target === dialog;
    });

    dialog.addEventListener("click", event => {
      if (event.target === dialog && backdropDown) closeDialog();
      backdropDown = false;
    });

    dialog.addEventListener("keydown", event => {
      const isCtrlCmdK = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k";
      const isSlash = event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey;
      if (isCtrlCmdK) {
        event.preventDefault();
        event.stopPropagation();
      } else if (isSlash) {
        if (!isEditableTarget(event.target)) event.preventDefault();
        event.stopPropagation();
      }
    });

    window.addEventListener("keydown", event => {
      if (!dialog.open) return;
      const isCtrlCmdK = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k";
      const isSlash = event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey;
      if (isCtrlCmdK || (isSlash && !isEditableTarget(event.target))) {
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
    if (!singleKeyShortcutsEnabled()) return;

    if (event.key === "?") {
      if (dialog && dialog.open) {
        event.preventDefault();
        closeDialog();
        return;
      }
      if (document.querySelector("dialog[open], .DocSearch-Modal")) return;
      if (dialog && typeof dialog.showModal === "function") {
        event.preventDefault();
        openDialog();
      }
      return;
    }

    if (document.querySelector("dialog[open], .DocSearch-Modal")) return;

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
