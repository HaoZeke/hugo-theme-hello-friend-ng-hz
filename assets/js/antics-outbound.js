// Outbound-link events for Antics. Sends only the origin and path of the target.
(() => {
  function linkHref(anchor) {
    const { href } = anchor;
    if (typeof href === "string") return href;
    // SVG links expose href as an SVGAnimatedString.
    return href && typeof href.baseVal === "string" ? href.baseVal : "";
  }

  function trackOutbound(event) {
    if (event.defaultPrevented) return;
    // Middle clicks arrive as auxclick with button 1. Other extra buttons do not navigate.
    if (event.type === "auxclick" ? event.button !== 1 : event.button > 0) return;
    if (navigator.globalPrivacyControl === true || window.__anticsOptOut === true) return;
    const target = event.target;
    const el = target && !target.closest ? target.parentElement : target;
    const anchor = el ? el.closest("a[href]") : null;
    const href = anchor ? linkHref(anchor) : "";
    if (!href) return;
    let url;
    try {
      url = new URL(href, location.href);
    } catch {
      return;
    }
    if (!/^https?:$/.test(url.protocol) || !url.hostname || !location.hostname) return;
    if (url.hostname === location.hostname) return;
    if (window.antics && typeof window.antics.event === "function") {
      window.antics.event("Outbound Link", { url: url.origin + url.pathname });
    }
  }

  document.addEventListener("click", trackOutbound);
  document.addEventListener("auxclick", trackOutbound);
})();
