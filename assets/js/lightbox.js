(() => {
  const scope = document.querySelector(".post-content") || document.querySelector("main article");
  if (!scope) return;

  const IMAGE_EXT_RE = /\.(?:avif|bmp|gif|jpe?g|png|svg|webp)(?:[?#].*)?$/i;
  const EXCLUDE_ANCESTOR =
    ".no-lightbox, [data-no-lightbox], .author__bio, .sharing-icons, .webmentions-container, .ookcite-card, .packages-catalog, .footer, header, nav";

  function safeUrl(raw) {
    if (typeof raw !== "string" || !raw.trim()) return "";
    try {
      const u = new URL(raw.trim(), document.baseURI);
      if (/^https?:$/.test(u.protocol) && !u.username && !u.password) return u.href;
    } catch {
      return "";
    }
    return "";
  }

  function hasAnyClass(elements, className) {
    return elements.some(el => el && el.classList.contains(className));
  }

  function detectPresentation(img) {
    const els = [img, img.closest("picture"), img.closest("figure")];
    const noInvert = hasAnyClass(els, "no-invert");
    let kind = "photo";
    if (hasAnyClass(els, "plot")) kind = "plot";
    else if (hasAnyClass(els, "drawing")) kind = "drawing";
    else if (hasAnyClass(els, "diagram")) kind = "diagram";
    return { kind, noInvert };
  }

  function getCaption(img) {
    const fig = img.closest("figure");
    const cap = fig ? fig.querySelector("figcaption") : null;
    const capText = cap ? (cap.textContent || "").replace(/\s+/g, " ").trim() : "";
    if (capText) return capText;
    return (img.getAttribute("alt") || img.getAttribute("title") || "").trim();
  }

  function parseSrcset(raw) {
    if (!raw || typeof raw !== "string") return [];
    const normalized = raw.trim().replace(/(\s\d+(?:\.\d+)?[wx]),(?=\S)/gi, "$1, ");
    const tokens = normalized.split(/\s+/);
    const entries = [];
    let i = 0;
    while (i < tokens.length) {
      let urlToken = tokens[i++];
      if (!urlToken) continue;
      let desc = "";
      if (urlToken.endsWith(",")) {
        urlToken = urlToken.slice(0, -1);
      } else if (i < tokens.length && /^\d+(?:\.\d+)?[wx],?$/i.test(tokens[i])) {
        desc = tokens[i++].replace(/,$/, "");
      }
      const url = safeUrl(urlToken);
      if (!url) continue;
      let width = 0;
      let density = 1;
      if (/^\d+w$/i.test(desc)) width = parseInt(desc, 10);
      else if (/^\d+(?:\.\d+)?x$/i.test(desc)) density = parseFloat(desc);
      entries.push({ url, width, density });
    }
    return entries;
  }

  function pickLargestCandidate(entries) {
    let best = null;
    for (const entry of entries) {
      if (!best) {
        best = entry;
        continue;
      }
      if (entry.width > 0 || best.width > 0) {
        if (entry.width > best.width) best = entry;
      } else if (entry.density > best.density) {
        best = entry;
      }
    }
    return best;
  }

  function parsePositiveInt(val) {
    const n = parseInt(val || "", 10);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  function getExplicitLightboxSrc(img, anchor) {
    const picture = img.closest("picture");
    const figure = img.closest("figure");
    return safeUrl(
      img.dataset.lightboxSrc ||
      (picture && picture.dataset.lightboxSrc) ||
      (figure && figure.dataset.lightboxSrc) ||
      (anchor && anchor.dataset.lightboxSrc)
    );
  }

  function resolveImageSrc(img) {
    const explicit = getExplicitLightboxSrc(img, null);
    if (explicit) return explicit;

    const picture = img.closest("picture");
    const srcAttr = safeUrl(img.getAttribute("src"));
    const currentSrc = safeUrl(img.currentSrc);
    const intrinsicWidth = parsePositiveInt(img.getAttribute("width"));

    const imgSrcset = parseSrcset(img.getAttribute("srcset"));
    if (imgSrcset.length) {
      const largest = pickLargestCandidate(imgSrcset);
      if (largest) {
        if (!srcAttr) return largest.url;
        const srcEntry = imgSrcset.find(e => e.url === srcAttr);
        if (srcEntry && (largest.width > srcEntry.width || largest.density > srcEntry.density)) {
          return largest.url;
        }
        if (intrinsicWidth > 0 && largest.width > intrinsicWidth) {
          return largest.url;
        }
      }
    }

    if (picture) {
      for (const source of picture.querySelectorAll("source[srcset]")) {
        const media = (source.getAttribute("media") || "").trim();
        if (media && typeof window.matchMedia === "function" && !window.matchMedia(media).matches) {
          continue;
        }
        const candidates = parseSrcset(source.getAttribute("srcset"));
        if (!candidates.length) continue;

        const type = (source.getAttribute("type") || "").trim();
        const browserChoseThis = Boolean(currentSrc && candidates.some(c => c.url === currentSrc));
        if (type && !browserChoseThis) continue;

        const largest = pickLargestCandidate(candidates);
        if (!largest) continue;

        // Art-directed <source media="..."> intentionally selects a distinct asset.
        if (media) return largest.url;

        if (!srcAttr) return largest.url;
        const srcEntry = candidates.find(c => c.url === srcAttr);
        if (srcEntry && (largest.width > srcEntry.width || largest.density > srcEntry.density)) {
          return largest.url;
        }
        if (intrinsicWidth > 0 && largest.width > intrinsicWidth) {
          return largest.url;
        }
        // Prefer full-resolution <img src> original over downscaled responsive srcset thumbnails.
        return srcAttr;
      }
    }

    return srcAttr || currentSrc || safeUrl(img.src);
  }

  function resolveItemSrc(img, anchor) {
    const explicit = getExplicitLightboxSrc(img, anchor);
    if (explicit) return explicit;
    if (anchor) {
      const href = safeUrl(anchor.getAttribute("href"));
      if (href) return href;
    }
    return resolveImageSrc(img);
  }

  const items = [];
  const boundTriggers = new WeakSet();

  for (const img of scope.querySelectorAll("img")) {
    if (img.getAttribute("aria-hidden") === "true") continue;
    const role = (img.getAttribute("role") || "").toLowerCase();
    if (role === "presentation" || role === "none") continue;
    if (img.closest(EXCLUDE_ANCESTOR)) continue;

    const caption = getCaption(img);
    if (img.hasAttribute("alt") && img.getAttribute("alt").trim() === "" && !caption) continue;

    const anchor = img.closest("a[href]");
    if (!anchor && img.closest("button")) continue;

    const imgSrc = resolveImageSrc(img);
    const srcAttr = safeUrl(img.getAttribute("src"));
    const currentSrc = safeUrl(img.currentSrc);

    if (anchor) {
      if (boundTriggers.has(anchor)) continue;
      const href = safeUrl(anchor.getAttribute("href"));
      if (!href) continue;
      const matchesImageSrc = href === imgSrc || (srcAttr && href === srcAttr) || (currentSrc && href === currentSrc);
      // Preserve normal navigation when the image (or <picture>) links to a page rather than an image asset.
      if (!IMAGE_EXT_RE.test(href) && !matchesImageSrc) continue;
    }

    const initialSrc = resolveItemSrc(img, anchor);
    if (!initialSrc) continue;

    const { kind, noInvert } = detectPresentation(img);
    const alt = (img.getAttribute("alt") || "").trim();
    const index = items.length;
    let trigger = anchor;

    if (!anchor) {
      const wrapTarget = img.closest("picture") || img;
      if (!wrapTarget.parentNode || boundTriggers.has(wrapTarget)) continue;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "lightbox__trigger";
      btn.setAttribute("aria-haspopup", "dialog");
      const label = alt || caption;
      btn.setAttribute("aria-label", label ? "Enlarge image: " + label : "Enlarge image");
      wrapTarget.parentNode.insertBefore(btn, wrapTarget);
      btn.appendChild(wrapTarget);
      boundTriggers.add(wrapTarget);
      trigger = btn;
    } else {
      trigger.setAttribute("aria-haspopup", "dialog");
    }

    boundTriggers.add(trigger);

    items.push({
      img,
      anchor,
      trigger,
      alt,
      caption,
      kind,
      noInvert
    });

    img.dataset.lightboxReady = "true";

    trigger.addEventListener("click", event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
      event.preventDefault();
      openAt(index, trigger);
    });
  }

  if (!items.length) return;

  function singleKeyShortcutsEnabled() {
    // keyboard-shortcuts.js mirrors the preference on <html>, which also covers blocked storage.
    if (document.documentElement.dataset.singleKeyShortcuts === "off") return false;
    try {
      return localStorage.getItem("hf-shortcuts") !== "off";
    } catch {
      return true;
    }
  }

  function isDarkModeActive() {
    if (typeof window.matchMedia === "function" && window.matchMedia("(forced-colors: active)").matches) {
      return false;
    }
    const theme = document.documentElement.dataset.theme;
    if (theme === "dark" || (document.body && document.body.classList.contains("dark-theme"))) {
      return true;
    }
    if (theme === "auto" && typeof window.matchMedia === "function") {
      return window.matchMedia("(prefers-color-scheme: dark)").matches;
    }
    return false;
  }

  function isSvgUrl(url) {
    try {
      const u = new URL(url, document.baseURI);
      return /\.svgz?$/i.test(u.pathname);
    } catch {
      return false;
    }
  }

  let dialog = null;
  let imgEl = null;
  let figureEl = null;
  let captionEl = null;
  let counterEl = null;
  let statusEl = null;
  let rawBtn = null;
  let openLink = null;
  let closeBtn = null;
  let prevBtn = null;
  let nextBtn = null;
  let current = 0;
  let rawColors = false;
  let lastTrigger = null;
  let backdropDown = false;

  function ensureDialog() {
    if (dialog) return dialog;
    dialog = document.createElement("dialog");
    dialog.id = "article-lightbox";
    dialog.className = "lightbox";
    dialog.setAttribute("aria-label", "Image viewer");

    const panel = document.createElement("div");
    panel.className = "lightbox__panel";

    const bar = document.createElement("div");
    bar.className = "lightbox__toolbar";

    counterEl = document.createElement("span");
    counterEl.className = "lightbox__counter";
    counterEl.setAttribute("aria-hidden", "true");
    bar.appendChild(counterEl);

    statusEl = document.createElement("span");
    statusEl.className = "screen-reader-text lightbox__status";
    statusEl.setAttribute("role", "status");
    statusEl.setAttribute("aria-live", "polite");
    statusEl.setAttribute("aria-atomic", "true");
    bar.appendChild(statusEl);

    const actions = document.createElement("div");
    actions.className = "lightbox__actions";

    rawBtn = document.createElement("button");
    rawBtn.type = "button";
    rawBtn.className = "lightbox__btn lightbox__toggle";
    rawBtn.setAttribute("aria-pressed", "false");
    rawBtn.textContent = "Original colors";
    rawBtn.hidden = true;
    rawBtn.addEventListener("click", () => {
      rawColors = !rawColors;
      syncRawColors();
    });
    actions.appendChild(rawBtn);

    openLink = document.createElement("a");
    openLink.className = "lightbox__btn lightbox__open";
    openLink.target = "_blank";
    openLink.rel = "noopener noreferrer";
    openLink.textContent = "Open original";
    actions.appendChild(openLink);

    closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "lightbox__btn lightbox__close";
    closeBtn.autofocus = true;
    closeBtn.setAttribute("aria-label", "Close image viewer");
    closeBtn.textContent = "\u00d7";
    closeBtn.addEventListener("click", () => dialog.close());
    actions.appendChild(closeBtn);

    bar.appendChild(actions);
    panel.appendChild(bar);

    const stage = document.createElement("div");
    stage.className = "lightbox__stage";

    prevBtn = document.createElement("button");
    prevBtn.type = "button";
    prevBtn.className = "lightbox__nav lightbox__nav--prev";
    prevBtn.setAttribute("aria-label", "Previous image");
    prevBtn.textContent = "\u2039";
    prevBtn.addEventListener("click", () => show(current - 1));
    stage.appendChild(prevBtn);

    figureEl = document.createElement("figure");
    figureEl.className = "lightbox__figure";

    imgEl = document.createElement("img");
    imgEl.className = "lightbox__img";
    imgEl.decoding = "async";
    figureEl.appendChild(imgEl);

    captionEl = document.createElement("figcaption");
    captionEl.className = "lightbox__caption";
    figureEl.appendChild(captionEl);

    stage.appendChild(figureEl);

    nextBtn = document.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "lightbox__nav lightbox__nav--next";
    nextBtn.setAttribute("aria-label", "Next image");
    nextBtn.textContent = "\u203a";
    nextBtn.addEventListener("click", () => show(current + 1));
    stage.appendChild(nextBtn);

    panel.appendChild(stage);
    dialog.appendChild(panel);

    // Close only when the press also started on the backdrop, so a drag out of the panel keeps it open.
    dialog.addEventListener("pointerdown", event => {
      backdropDown = event.target === dialog;
    });
    dialog.addEventListener("click", event => {
      if (event.target === dialog && backdropDown) dialog.close();
      backdropDown = false;
    });

    // Search shortcuts must not open a second modal on top of the viewer.
    window.addEventListener("keydown", event => {
      if (!dialog.open) return;
      const plain = !event.ctrlKey && !event.metaKey && !event.altKey;
      const key = String(event.key || "").toLowerCase();
      if ((key === "k" && (event.ctrlKey || event.metaKey)) || (key === "/" && plain)) {
        event.preventDefault();
        event.stopPropagation();
      }
    }, true);

    dialog.addEventListener("keydown", event => {
      if (event.key === "ArrowLeft" && items.length > 1) {
        event.preventDefault();
        show(current - 1);
      } else if (event.key === "ArrowRight" && items.length > 1) {
        event.preventDefault();
        show(current + 1);
      } else if (
        event.key === "c" &&
        !event.shiftKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !rawBtn.hidden &&
        singleKeyShortcutsEnabled()
      ) {
        event.preventDefault();
        rawColors = !rawColors;
        syncRawColors();
      }
    });

    dialog.addEventListener("close", () => {
      if (statusEl) statusEl.textContent = "";
      const restoreTarget = lastTrigger;
      lastTrigger = null;
      if (restoreTarget && restoreTarget.isConnected) {
        restoreTarget.focus({ preventScroll: true });
      }
    });

    document.body.appendChild(dialog);
    return dialog;
  }

  function syncRawColors() {
    if (!figureEl || !rawBtn) return;
    figureEl.dataset.rawColors = rawColors ? "true" : "false";
    rawBtn.setAttribute("aria-pressed", rawColors ? "true" : "false");
  }

  function show(nextIndex) {
    const idx = ((nextIndex % items.length) + items.length) % items.length;
    const item = items[idx];
    const src = resolveItemSrc(item.img, item.anchor);
    if (!src) return false;

    current = idx;
    rawColors = false;

    imgEl.src = src;
    imgEl.alt = item.alt || item.caption || "";
    openLink.href = src;
    if (isSvgUrl(src)) {
      openLink.setAttribute("download", "");
    } else {
      openLink.removeAttribute("download");
    }

    const applyPlot = item.kind === "plot" && !item.noInvert;
    const applyDrawing = item.kind === "drawing" && !item.noInvert;
    const applyDiagram = item.kind === "diagram" && !item.noInvert;

    figureEl.classList.toggle("is-plot", applyPlot);
    figureEl.classList.toggle("is-drawing", applyDrawing);
    figureEl.classList.toggle("is-diagram", applyDiagram);
    figureEl.classList.toggle("no-invert", item.noInvert);

    const invertible = applyPlot || applyDrawing;
    const showRaw = invertible && isDarkModeActive();
    if (!showRaw && document.activeElement === rawBtn && closeBtn) {
      closeBtn.focus({ preventScroll: true });
    }
    rawBtn.hidden = !showRaw;
    syncRawColors();

    if (item.caption) {
      captionEl.textContent = item.caption;
      captionEl.hidden = false;
    } else {
      captionEl.textContent = "";
      captionEl.hidden = true;
    }

    const multi = items.length > 1;
    const counterText = multi ? (current + 1) + " / " + items.length : "";
    counterEl.textContent = counterText;
    const announcement = item.caption || item.alt || "";
    const statusParts = [];
    if (counterText) statusParts.push(counterText);
    if (announcement) statusParts.push(announcement);
    statusEl.textContent = statusParts.join(": ") || "Image";
    prevBtn.hidden = !multi;
    nextBtn.hidden = !multi;
    return true;
  }

  function openAt(index, trigger) {
    const dlg = ensureDialog();
    if (typeof dlg.showModal !== "function") {
      const item = items[index];
      const fallbackSrc = resolveItemSrc(item.img, item.anchor);
      if (fallbackSrc) window.open(fallbackSrc, "_blank", "noopener,noreferrer");
      return;
    }
    lastTrigger = trigger instanceof HTMLElement ? trigger : null;
    if (!show(index)) return;
    if (!dlg.open) dlg.showModal();
    if (closeBtn) closeBtn.focus({ preventScroll: true });
  }
})();
