(() => {
  window.antics = window.antics || { event: () => {} };

  function trackOutbound(event) {
    if (!event || event.defaultPrevented) return;
    if (event.type === "auxclick" && event.button !== 1) return;
    if (event.type === "click" && typeof event.button === "number" && event.button !== 0) return;
    if ((typeof navigator !== "undefined" && navigator.globalPrivacyControl === true) || window.__anticsOptOut === true) return;
    const anchor = event.target && event.target.closest ? event.target.closest("a[href]") : null;
    if (!anchor || !anchor.href) return;
    let url;
    try {
      url = new URL(anchor.href, location.href);
    } catch {
      return;
    }
    if (!/^https?:$/.test(url.protocol) || !url.hostname || !location.hostname) return;
    if (url.hostname.toLowerCase() !== location.hostname.toLowerCase()) {
      if (window.antics && typeof window.antics.event === "function") {
        window.antics.event("Outbound Link", { url: url.origin + url.pathname });
      }
    }
  }

  document.addEventListener("click", trackOutbound);
  document.addEventListener("auxclick", trackOutbound);
})();
