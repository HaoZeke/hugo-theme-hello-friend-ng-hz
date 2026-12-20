// Keep the ordinary search link available if the widget or its stylesheet fails.
(() => {
  const container = document.getElementById("docsearch-footer");
  if (!container) return;
  const fallback = container.querySelector("a");
  if (!fallback) return;
  let pending;

  function load(tag, attrs) {
    return new Promise((resolve, reject) => {
      const resource = Object.assign(document.createElement(tag), attrs);
      resource.onload = resolve;
      resource.onerror = reject;
      document.head.appendChild(resource);
    });
  }

  function openSearch() {
    if (pending) return;
    container.setAttribute("aria-busy", "true");
    pending = Promise.all([
      load("link", {rel: "stylesheet", href: "https://cdn.jsdelivr.net/npm/@docsearch/css@3"}),
      load("script", {src: "https://cdn.jsdelivr.net/npm/@docsearch/js@3"})
    ]).then(() => {
      window.docsearch({
        container: "#docsearch-footer",
        appId: container.dataset.application,
        indexName: container.dataset.index,
        apiKey: container.dataset.key
      });
      const button = container.querySelector(".DocSearch-Button");
      button.setAttribute("aria-label", "Search");
      button.setAttribute("aria-keyshortcuts", "Control+k Meta+k");
      button.focus({preventScroll:true});
      button.click();
    }).catch(() => {
      window.location.assign(fallback.href);
    }).finally(() => container.removeAttribute("aria-busy"));
  }

  fallback.addEventListener("click", event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    openSearch();
  });

  document.addEventListener("keydown", event => {
    if (event.defaultPrevented || event.isComposing || event.repeat || event.altKey) return;
    const el = event.target;
    if (el.isContentEditable || el.closest("input, textarea, select, [role=textbox]")) return;
    const shortcut = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k";
    if (!shortcut && (event.key !== "/" || event.ctrlKey || event.metaKey)) return;
    const search = document.getElementById("search-query");
    const button = container.querySelector(".DocSearch-Button");
    if (button && shortcut) return; // The loaded widget handles this key.
    event.preventDefault();
    if (search) search.focus();
    else if (button) button.click();
    else openSearch();
  });
})();
