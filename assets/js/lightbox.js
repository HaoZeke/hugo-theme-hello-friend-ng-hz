(() => {
  const scope = document.querySelector(".post-content") || document.querySelector("main article");
  if (!scope) return;

  const IMAGE_EXT_RE = /\.(?:avif|bmp|gif|jpe?g|png|svg|webp)(?:[?#].*)?$/i;
  const EXCLUDE_ANCESTOR =
    ".no-lightbox, [data-no-lightbox], .author__bio, .sharing-icons, .webmentions-container, .ookcite-card, .packages-catalog, .footer, header, nav";

  function singleKeyShortcutsEnabled() {
    try {
      return typeof localStorage === "undefined" || localStorage.getItem("hf-shortcuts") !== "off";
    } catch {
      return true;
    }
  }

  function isEditableTarget(el) {
    if (!el) return false;
    if (el.isContentEditable) return true;
    return Boolean(
      el.closest &&
      el.closest("input, textarea, select, [contenteditable], [role=textbox], [role=searchbox], [role=combobox]")
    );
  }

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

  function detectKind(img) {
    const fig = img.closest("figure");
    if (img.classList.contains("plot") || (fig && fig.classList.contains("plot"))) return "plot";
    if (img.classList.contains("drawing") || (fig && fig.classList.contains("drawing"))) return "drawing";
    if (img.classList.contains("diagram") || (fig && fig.classList.contains("diagram"))) return "diagram";
    return "photo";
  }

  function getCaption(img) {
    const fig = img.closest("figure");
    const cap = fig ? fig.querySelector("figcaption") : null;
    const capText = cap ? (cap.textContent || "").replace(/\s+/g, " ").trim() : "";
    if (capText) return capText;
    return (img.getAttribute("alt") || img.getAttribute("title") || "").trim();
  }

  function resolveLiveSrc(item) {
    return (
      safeUrl(item.anchorHref) ||
      safeUrl(item.img.currentSrc) ||
      safeUrl(item.img.getAttribute("src")) ||
      safeUrl(item.img.src)
    );
  }

  const items = [];
  for (const img of scope.querySelectorAll("img")) {
    if (img.getAttribute("aria-hidden") === "true") continue;
    const role = (img.getAttribute("role") || "").toLowerCase();
    if (role === "presentation" || role === "none") continue;
    if (img.closest(EXCLUDE_ANCESTOR)) continue;

    const anchor = img.closest("a[href]");
    const baseSrc = safeUrl(img.getAttribute("src")) || safeUrl(img.currentSrc) || safeUrl(img.src);
    const hasSources = Boolean(
      img.getAttribute("srcset") ||
      (img.closest("picture") && img.closest("picture").querySelector("source[srcset]"))
    );

    let anchorHref = "";
    if (anchor) {
      const href = safeUrl(anchor.getAttribute("href"));
      if (!href) continue;
      // Preserve normal navigation when the image links to another page instead of an image asset.
      if (!IMAGE_EXT_RE.test(href) && href !== baseSrc) continue;
      anchorHref = href;
    }
    if (!anchorHref && !baseSrc && !hasSources) continue;

    const index = items.length;
    const trigger = anchor || img;
    items.push({
      img,
      trigger,
      anchorHref,
      caption: getCaption(img),
      kind: detectKind(img)
    });

    img.dataset.lightboxReady = "true";
    trigger.setAttribute("aria-haspopup", "dialog");
    if (!anchor) {
      img.setAttribute("tabindex", "0");
      img.setAttribute("role", "button");
      const label = (img.getAttribute("alt") || "").trim();
      img.setAttribute("aria-label", label ? "Enlarge image: " + label : "Enlarge image");
    }

    trigger.addEventListener("click", event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
      event.preventDefault();
      openAt(index, trigger);
    });

    if (!anchor) {
      img.addEventListener("keydown", event => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          openAt(index, img);
        }
      });
    }
  }

  if (!items.length) return;

  let dialog = null;
  let pictureEl = null;
  let imgEl = null;
  let figureEl = null;
  let captionEl = null;
  let counterEl = null;
  let rawBtn = null;
  let openLink = null;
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
    counterEl.setAttribute("aria-live", "polite");
    bar.appendChild(counterEl);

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

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "lightbox__btn lightbox__close";
    closeBtn.autofocus = true;
    closeBtn.setAttribute("aria-label", "Close image viewer");
    closeBtn.textContent = "×";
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
    prevBtn.textContent = "‹";
    prevBtn.addEventListener("click", () => show(current - 1));
    stage.appendChild(prevBtn);

    figureEl = document.createElement("figure");
    figureEl.className = "lightbox__figure";

    pictureEl = document.createElement("picture");
    pictureEl.className = "lightbox__picture";

    imgEl = document.createElement("img");
    imgEl.className = "lightbox__img";
    imgEl.decoding = "async";
    pictureEl.appendChild(imgEl);
    figureEl.appendChild(pictureEl);

    captionEl = document.createElement("figcaption");
    captionEl.className = "lightbox__caption";
    figureEl.appendChild(captionEl);

    stage.appendChild(figureEl);

    nextBtn = document.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "lightbox__nav lightbox__nav--next";
    nextBtn.setAttribute("aria-label", "Next image");
    nextBtn.textContent = "›";
    nextBtn.addEventListener("click", () => show(current + 1));
    stage.appendChild(nextBtn);

    panel.appendChild(stage);
    dialog.appendChild(panel);

    dialog.addEventListener("pointerdown", event => {
      backdropDown = event.target === dialog;
    });

    dialog.addEventListener("click", event => {
      if (event.target === dialog && backdropDown) dialog.close();
      backdropDown = false;
    });

    dialog.addEventListener("keydown", event => {
      const isCtrlCmdK = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k";
      const isSlash = event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey;
      if (isCtrlCmdK || (isSlash && !isEditableTarget(event.target))) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (event.key === "ArrowLeft" && items.length > 1) {
        event.preventDefault();
        show(current - 1);
      } else if (event.key === "ArrowRight" && items.length > 1) {
        event.preventDefault();
        show(current + 1);
      } else if (
        event.key === "c" &&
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

    document.body.appendChild(dialog);
    return dialog;
  }

  function syncRawColors() {
    if (!figureEl || !rawBtn) return;
    figureEl.dataset.rawColors = rawColors ? "true" : "false";
    rawBtn.setAttribute("aria-pressed", rawColors ? "true" : "false");
  }

  function show(nextIndex) {
    current = ((nextIndex % items.length) + items.length) % items.length;
    const item = items[current];
    rawColors = false;

    for (const oldSource of pictureEl.querySelectorAll("source")) {
      oldSource.remove();
    }

    const imgLiveSrc = safeUrl(item.img.currentSrc) || safeUrl(item.img.getAttribute("src")) || safeUrl(item.img.src);
    const explicitAnchor = Boolean(item.anchorHref && item.anchorHref !== imgLiveSrc && item.anchorHref !== safeUrl(item.img.getAttribute("src")));
    const finalSrc = resolveLiveSrc(item);

    if (!explicitAnchor) {
      const parentPicture = item.img.closest("picture");
      if (parentPicture) {
        for (const source of parentPicture.querySelectorAll("source")) {
          const srcset = (source.getAttribute("srcset") || "").trim();
          if (!srcset) continue;
          const cloned = document.createElement("source");
          const type = source.getAttribute("type");
          const media = source.getAttribute("media");
          if (type) cloned.type = type;
          if (media) cloned.media = media;
          cloned.srcset = srcset;
          cloned.sizes = "100vw";
          pictureEl.insertBefore(cloned, imgEl);
        }
      }
      const imgSrcset = (item.img.getAttribute("srcset") || "").trim();
      if (imgSrcset) {
        imgEl.setAttribute("srcset", imgSrcset);
        imgEl.setAttribute("sizes", "100vw");
      } else {
        imgEl.removeAttribute("srcset");
        imgEl.removeAttribute("sizes");
      }
    } else {
      imgEl.removeAttribute("srcset");
      imgEl.removeAttribute("sizes");
    }

    imgEl.src = finalSrc;
    imgEl.alt = (item.img.getAttribute("alt") || "").trim() || item.caption || "";
    openLink.href = finalSrc;

    figureEl.classList.toggle("is-plot", item.kind === "plot");
    figureEl.classList.toggle("is-drawing", item.kind === "drawing");
    figureEl.classList.toggle("is-diagram", item.kind === "diagram");

    const invertible = item.kind === "plot" || item.kind === "drawing";
    rawBtn.hidden = !invertible;
    syncRawColors();

    if (item.caption) {
      captionEl.textContent = item.caption;
      captionEl.hidden = false;
    } else {
      captionEl.textContent = "";
      captionEl.hidden = true;
    }

    const multi = items.length > 1;
    counterEl.textContent = multi ? (current + 1) + " / " + items.length : "";
    prevBtn.hidden = !multi;
    nextBtn.hidden = !multi;
  }

  function openAt(index, trigger) {
    const dlg = ensureDialog();
    if (typeof dlg.showModal !== "function") {
      const href = resolveLiveSrc(items[index]);
      if (href) window.open(href, "_blank", "noopener,noreferrer");
      return;
    }
    lastTrigger = trigger instanceof HTMLElement ? trigger : null;
    show(index);
    if (!dlg.open) dlg.showModal();
  }
})();
