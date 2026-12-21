(() => {
  window.antics = window.antics || { event: () => {} };
  document.addEventListener("click", event => {
    if (navigator.globalPrivacyControl === true || window.__anticsOptOut === true) return;
    const anchor = event.target && event.target.closest ? event.target.closest("a") : null;
    if (!anchor || !anchor.href) return;
    let url;
    try {
      url = new URL(anchor.href);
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
