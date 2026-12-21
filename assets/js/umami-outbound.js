// Externalized Umami outbound-link tracker for strict CSP.
(() => {
  if (navigator.globalPrivacyControl === true) return;
  document.addEventListener("click", event => {
    if (event.defaultPrevented) return;
    const el = event.target instanceof Element
      ? event.target
      : event.target && event.target.parentElement;
    const anchor = el && el.closest ? el.closest("a") : null;
    if (!anchor) return;
    const rawHref = typeof anchor.href === "string"
      ? anchor.href
      : anchor.href && typeof anchor.href.baseVal === "string"
        ? anchor.href.baseVal
        : "";
    if (!rawHref) return;
    let url;
    try {
      url = new URL(rawHref, location.href);
    } catch {
      return;
    }
    if (!/^https?:$/.test(url.protocol) || !url.hostname || url.hostname === location.hostname) {
      return;
    }
    if (window.umami && typeof window.umami.track === "function") {
      window.umami.track("Outbound Link", { url: url.origin + url.pathname });
    }
  });
})();
