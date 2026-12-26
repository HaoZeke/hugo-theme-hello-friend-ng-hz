// The page that lists the articles and books in the store of the browser. The service worker also shows it
// in place of a page that cannot be loaded, and at the address of that page.

import { append, onReturn } from "./lib/dom.ts";
import { canForget } from "./lib/keeping.ts";
import { type KeptPage, readKept, storeName } from "./lib/offline-store.ts";

const settings = document.currentScript?.dataset ?? {};
const worker = new URL(settings.worker ?? "", location.href).href;

const part = (name: string): HTMLElement | null => document.querySelector(`[data-offline="${name}"]`);

function linkTo({ address, title, language, book }: KeptPage): HTMLElement {
  const item = document.createElement("li");
  item.className = "directory-item";
  const link = append(item, "a", "directory-item__title", title);
  link.href = address;
  if (language !== document.documentElement.lang) link.lang = link.hreflang = language;
  if (book) {
    item.append(" ");
    append(item, "span", "directory-item__meta", part("pages")?.dataset.book);
  }
  return item;
}

async function show(): Promise<void> {
  // A browser can forbid the store, for example in a private window.
  const { pages } = await readKept(worker).catch(() => ({ pages: [] }));
  part("pages")?.replaceChildren(...pages.map(linkTo));
  part("list")?.toggleAttribute("hidden", !pages.length);
  part("empty")?.toggleAttribute("hidden", pages.length > 0);
  if (pages.length) part("passing")?.toggleAttribute("hidden", !(await canForget()));
}

part("remove")?.addEventListener("click", async () => {
  await caches.delete(storeName(worker));
  await show();
  // The button is gone now, and the focus with it.
  document.getElementById("main-content")?.focus();
});

if (location.pathname !== settings.listPage) {
  const reload = (): void => location.reload();
  part("notice")?.removeAttribute("hidden");
  part("retry")?.addEventListener("click", reload);
  window.addEventListener("online", reload);
}

onReturn(() => void show());
void show();
