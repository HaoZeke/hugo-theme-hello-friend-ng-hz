(() => {
  document.addEventListener("click", event => {
    if (event.defaultPrevented) return;
    if (navigator.globalPrivacyControl === true || window.__anticsOptOut === true) return;
    const el = event.target instanceof Element ? event.target : event.target?.parentElement;
    const anchor = el ? el.closest("a[href]") : null;
    if (!anchor) return;
    const rawHref = typeof anchor.href === "string"
      ? anchor.href
      : anchor.href && typeof anchor.href.baseVal === "string"
        ? anchor.href.baseVal
        : anchor.getAttribute("href") || "";
    if (!rawHref) return;
    let url;
    try {
      url = new URL(rawHref, location.href);
    } catch {
      return;
    }
    if (!/^https?:$/.test(url.protocol) || !url.hostname) return;
    if (url.hostname !== location.hostname) {
      if (window.antics && typeof window.antics.event === "function") {
        window.antics.event("Outbound Link", { url: url.origin + url.pathname });
      }
    }
  });
})();
