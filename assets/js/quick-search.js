// Keep the ordinary search link available if the widget or its stylesheet fails.
(() => {
  const container = document.getElementById("docsearch-footer");
  if (!container) return;
  const fallback = container.querySelector("a");
  if (!fallback) return;
  let pending = null;

  function load(tag, attrs) {
    const key = attrs.href ? `link[href="${attrs.href}"]` : attrs.src ? `script[src="${attrs.src}"]` : "";
    const existing = key ? document.head.querySelector(key) : null;
    if (existing && existing.dataset.loaded === "true") return Promise.resolve();
    if (existing) existing.remove();
    return new Promise((resolve, reject) => {
      const resource = Object.assign(document.createElement(tag), attrs);
      resource.onload = () => { resource.dataset.loaded = "true"; resolve(); };
      resource.onerror = err => { resource.remove(); reject(err); };
      if (tag === "link") document.head.prepend(resource);
      else document.head.appendChild(resource);
    });
  }

  function openSearch() {
    if (pending) return;
    container.setAttribute("aria-busy", "true");
    pending = Promise.all([
      load("link", { rel: "stylesheet", href: "https://cdn.jsdelivr.net/npm/@docsearch/css@3" }),
      load("script", { src: "https://cdn.jsdelivr.net/npm/@docsearch/js@3" })
    ]).then(() => {
      window.docsearch({
        container: "#docsearch-footer",
        appId: container.dataset.application,
        indexName: container.dataset.index,
        apiKey: container.dataset.key
      });
      const button = container.querySelector(".DocSearch-Button");
      if (!button) return;
      button.setAttribute("aria-label", "Search");
      button.setAttribute("aria-keyshortcuts", "Control+k Meta+k");
      button.focus({ preventScroll: true });
      button.click();
    }).catch(() => {
      pending = null;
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
    if (document.querySelector("dialog[open]")) return;
    const el = event.target;
    if (el && (el.isContentEditable || (el.closest && el.closest("input, textarea, select, [role=textbox], [role=searchbox], [role=combobox]")))) return;
    const shortcut = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k";
    if (!shortcut) return;
    const search = document.getElementById("search-query");
    const button = container.querySelector(".DocSearch-Button");
    if (button && shortcut) return; // The loaded widget handles this key.
    event.preventDefault();
    if (search) search.focus();
    else openSearch();
  });
})();
