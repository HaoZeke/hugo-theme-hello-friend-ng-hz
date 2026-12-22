// Zero-CDN native HTML Popover API footnotes.
// Keeps <sup id="fnref:..."> intact in place for Snapper parity and backref anchors.
(() => {
  if (!("popover" in HTMLElement.prototype)) return;

  const HOVER_SHOW_MS = 220;
  const HOVER_HIDE_MS = 280;
  const EDGE_PAD = 12;
  const GAP = 10;

  function resolveFootnoteItem(link) {
    const href = link.getAttribute("href") || "";
    if (!href.startsWith("#")) return null;
    let targetId;
    try {
      targetId = decodeURIComponent(href.slice(1));
    } catch {
      return null;
    }
    if (!targetId) return null;
    return document.getElementById(targetId);
  }

  function cloneFootnoteContent(item) {
    const frag = document.createDocumentFragment();
    for (const child of item.childNodes) {
      const clone = child.cloneNode(true);
      if (clone.nodeType === 1) {
        for (const backref of clone.querySelectorAll(".footnote-backref, a[role='doc-backlink']")) {
          backref.remove();
        }
        if (clone.matches(".footnote-backref, a[role='doc-backlink']")) continue;
        clone.removeAttribute("id");
        for (const withId of clone.querySelectorAll("[id]")) {
          withId.removeAttribute("id");
        }
      }
      frag.appendChild(clone);
    }
    return frag;
  }

  function positionPopover(popover, trigger) {
    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const popRect = popover.getBoundingClientRect();
    const width = popRect.width || Math.min(360, vw - EDGE_PAD * 2);
    const height = popRect.height || 120;

    let left = rect.left + rect.width / 2 - width / 2;
    left = Math.max(EDGE_PAD, Math.min(left, vw - width - EDGE_PAD));

    const spaceAbove = rect.top - EDGE_PAD;
    const spaceBelow = vh - rect.bottom - EDGE_PAD;
    let top;
    if (spaceAbove >= height + GAP || spaceAbove >= spaceBelow) {
      top = Math.max(EDGE_PAD, rect.top - height - GAP);
    } else {
      top = Math.min(vh - height - EDGE_PAD, rect.bottom + GAP);
    }

    popover.style.setProperty("--fn-left", Math.round(left) + "px");
    popover.style.setProperty("--fn-top", Math.round(top) + "px");
  }

  function init() {
    const refs = document.querySelectorAll("a.footnote-ref[href^='#']");
    if (!refs.length) return;

    let activePopover = null;
    let activeTrigger = null;
    let repositionFrame = 0;

    function scheduleReposition() {
      if (!activePopover || !activeTrigger || repositionFrame) return;
      repositionFrame = requestAnimationFrame(() => {
        repositionFrame = 0;
        if (activePopover && activeTrigger && activePopover.matches(":popover-open")) {
          positionPopover(activePopover, activeTrigger);
        }
      });
    }

    window.addEventListener("scroll", scheduleReposition, { passive: true });
    window.addEventListener("resize", scheduleReposition, { passive: true });

    let index = 0;
    for (const link of refs) {
      if (link.dataset.fnPopoverBound === "1") continue;
      const item = resolveFootnoteItem(link);
      if (!item) continue;
      link.dataset.fnPopoverBound = "1";

      index += 1;
      const label = (link.textContent || String(index)).trim();
      const popId = "fn-popover-" + index;

      const popover = document.createElement("aside");
      popover.id = popId;
      popover.className = "footnote-popover";
      popover.tabIndex = -1;
      popover.setAttribute("popover", "auto");
      popover.setAttribute("role", "note");
      popover.setAttribute("aria-label", "Footnote " + label);

      const head = document.createElement("div");
      head.className = "footnote-popover__head";

      const title = document.createElement("span");
      title.className = "footnote-popover__title";
      title.textContent = "Footnote " + label;

      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "footnote-popover__close";
      closeBtn.setAttribute("popovertarget", popId);
      closeBtn.setAttribute("popovertargetaction", "hide");
      closeBtn.setAttribute("aria-label", "Close footnote " + label);
      closeBtn.textContent = "\u00d7";

      head.append(title, closeBtn);

      const body = document.createElement("div");
      body.className = "footnote-popover__body";
      body.appendChild(cloneFootnoteContent(item));

      popover.append(head, body);
      document.body.appendChild(popover);

      const button = document.createElement("button");
      button.type = "button";
      button.className = "footnote-popover__btn";
      button.setAttribute("popovertarget", popId);
      button.setAttribute("aria-label", "Footnote " + label);
      button.setAttribute("aria-expanded", "false");
      button.textContent = label;

      link.replaceWith(button);

      let pinned = false;
      let hoverShowTimer = 0;
      let hoverHideTimer = 0;

      const clearTimers = () => {
        clearTimeout(hoverShowTimer);
        clearTimeout(hoverHideTimer);
        hoverShowTimer = 0;
        hoverHideTimer = 0;
      };

      button.addEventListener("click", () => {
        clearTimers();
        pinned = !popover.matches(":popover-open");
      });

      button.addEventListener("pointerenter", event => {
        if (event.pointerType !== "mouse") return;
        clearTimers();
        if (popover.matches(":popover-open")) return;
        hoverShowTimer = setTimeout(() => {
          pinned = false;
          try { popover.showPopover(); } catch (_) {}
        }, HOVER_SHOW_MS);
      });

      const scheduleHoverHide = event => {
        if (event.pointerType !== "mouse" || pinned) return;
        clearTimers();
        hoverHideTimer = setTimeout(() => {
          if (!pinned && popover.matches(":popover-open")) {
            try { popover.hidePopover(); } catch (_) {}
          }
        }, HOVER_HIDE_MS);
      };

      button.addEventListener("pointerleave", scheduleHoverHide);
      popover.addEventListener("pointerenter", event => {
        if (event.pointerType !== "mouse") return;
        clearTimers();
      });
      popover.addEventListener("pointerleave", scheduleHoverHide);

      let hadFocusOnClose = false;

      popover.addEventListener("beforetoggle", event => {
        if (event.newState === "closed") {
          hadFocusOnClose = popover.contains(document.activeElement);
        } else {
          hadFocusOnClose = false;
        }
      });

      popover.addEventListener("toggle", event => {
        const isOpen = event.newState === "open";
        button.setAttribute("aria-expanded", String(isOpen));
        button.classList.toggle("is-active", isOpen);
        if (isOpen) {
          hadFocusOnClose = false;
          activePopover = popover;
          activeTrigger = button;
          positionPopover(popover, button);
          if (pinned) popover.focus({ preventScroll: true });
        } else {
          const shouldRestore =
            hadFocusOnClose || popover.contains(document.activeElement);
          hadFocusOnClose = false;
          pinned = false;
          if (activePopover === popover) {
            activePopover = null;
            activeTrigger = null;
          }
          if (
            shouldRestore &&
            (!document.activeElement ||
              document.activeElement === document.body ||
              popover.contains(document.activeElement)) &&
            typeof button.focus === "function"
          ) {
            button.focus();
          }
        }
      });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
