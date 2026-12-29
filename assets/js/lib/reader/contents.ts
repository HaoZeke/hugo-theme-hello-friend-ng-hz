// The contents of a book as links, alongside tabs for figures, tables, code listings, and display equations.

import { append, isPlainKey, isShown, revealIn } from "../dom.ts";
import { t } from "../i18n.ts";
import { writeAddress } from "./address.ts";
import type { Book, Entry } from "./book.ts";
import { groupByChapter } from "./by-chapter.ts";
import { partOf } from "./parts.ts";
import type { OpenChapter } from "./stage.ts";
import { elementIn, offsetOf } from "./text.ts";

export interface Contents {
  /** Another chapter is on the page now. */
  open(chapter: OpenChapter): void;
  /** The reader is at this place in it. */
  follow(place: number): void;
}

type AssetKind = "figures" | "tables" | "code" | "equations";

interface Asset {
  chapter: number;
  target: string;
  label: string;
}

const MAX_LABEL = 90;
const IN_LINE_TEX = /^\\(?:\(|(?:eq)?ref)/;

function truncate(text: string): string {
  return text.length > MAX_LABEL ? `${text.slice(0, MAX_LABEL - 3).trimEnd()}...` : text;
}

function clean(raw: string | null | undefined): string {
  const normalized = (raw ?? "").replace(/\s+/g, " ").trim();
  return normalized ? truncate(normalized) : "";
}

function isDisplayTex(tex: string): boolean {
  const trimmed = tex.trim();
  return Boolean(trimmed) && !IN_LINE_TEX.test(trimmed) && !(trimmed.startsWith("$") && !trimmed.startsWith("$$"));
}

function cleanTex(tex: string): string {
  const tagMatch = /\\tag\{([^{}]+)\}/.exec(tex);
  const tag = tagMatch?.[1]?.replace(/\s+/g, " ").trim() ?? "";
  let body = tex.trim();
  body = body.replace(/^\\\[/, "").replace(/\\\]$/, "");
  body = body.replace(/^\$\$/, "").replace(/\$\$$/, "");
  body = body.replace(/^\\begin\{[^{}]+\}/, "").replace(/\\end\{[^{}]+\}$/, "");
  body = body.replace(/\\(?:label|tag)\{[^{}]*\}/g, "");
  body = body.replace(/\s+/g, " ").trim();
  if (tag && body) return truncate(`(${tag}) ${body}`);
  if (tag) return truncate(`(${tag})`);
  return body ? truncate(body) : "";
}

function firstCodeLine(root: Element): string {
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let buffer = "";
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (node.parentElement?.closest(".ln, .lnt")) continue;
    buffer += node.data;
    if (buffer.includes("\n")) {
      for (const line of buffer.split("\n")) {
        const trimmed = line.replace(/\s+/g, " ").trim();
        if (trimmed) return trimmed;
      }
      buffer = "";
    }
  }
  return buffer.replace(/\s+/g, " ").trim();
}

function figureLabel(figure: Element, number: number): string {
  const caption = clean(figure.querySelector("figcaption")?.textContent);
  if (caption) return caption;
  const alt = clean(figure.querySelector("img")?.getAttribute("alt"));
  if (alt) return alt;
  const svg = figure.querySelector("svg");
  const svgLabel = clean(svg?.getAttribute("aria-label") ?? svg?.querySelector(":scope > title")?.textContent);
  if (svgLabel) return svgLabel;
  const aria = clean(figure.getAttribute("aria-label"));
  if (aria) return aria;
  return t("readerFigureFallback", "Figure {number}", { number });
}

function tableLabel(table: Element, number: number): string {
  const caption = clean(table.querySelector("caption")?.textContent);
  if (caption) return caption;
  const prev = table.previousElementSibling?.matches(".table-caption")
    ? table.previousElementSibling
    : table.parentElement?.matches(".table-scroll") &&
        table.parentElement.previousElementSibling?.matches(".table-caption")
      ? table.parentElement.previousElementSibling
      : null;
  const outside = clean(prev?.textContent);
  if (outside) return outside;
  const aria = clean(table.getAttribute("aria-label"));
  if (aria) return aria;
  const headerRow = table.querySelector("thead tr") ?? table.querySelector("tr");
  const headers = [...(headerRow?.querySelectorAll("th") ?? [])]
    .map((cell) => (cell.textContent ?? "").replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .slice(0, 4)
    .join(" / ");
  if (headers) return truncate(headers);
  return t("readerTableFallback", "Table {number}", { number });
}

function codeLabel(block: Element, number: number): string {
  const title = clean(block.querySelector(".code-block__title")?.textContent);
  if (title) return title;
  const tabLabel = clean(
    block.closest(".code-tabs__panel")?.getAttribute("data-tab-label") ??
      (block.previousElementSibling?.matches(".code-tabs__label") ? block.previousElementSibling.textContent : ""),
  );
  if (tabLabel) return tabLabel;
  const lang = clean(block.querySelector(".code-block__lang")?.textContent ?? block.getAttribute("data-lang"));
  const codeRoot = block.querySelector("pre code") ?? block.querySelector("pre") ?? block;
  const line = firstCodeLine(codeRoot);
  if (lang && line) return truncate(`${lang}: ${line}`);
  if (line) return truncate(line);
  if (lang) return `${t("readerCodeFallback", "Listing {number}", { number })} (${lang})`;
  return t("readerCodeFallback", "Listing {number}", { number });
}

function equationLabel(node: Element, number: number): string {
  const tex = node.getAttribute("data-tex");
  if (tex !== null) {
    const body = cleanTex(tex);
    if (body) return body;
  }
  const alt = clean(node.getAttribute("alttext") ?? node.getAttribute("aria-label") ?? node.textContent);
  if (alt) return alt;
  return t("readerEquationFallback", "Equation {number}", { number });
}

function collectAssets(chapters: Book["chapters"]): Record<AssetKind, Asset[]> {
  const assets: Record<AssetKind, Asset[]> = { figures: [], tables: [], code: [], equations: [] };

  const push = (kind: AssetKind, prefix: string, chapter: number, element: Element, label: string): void => {
    const target = `${prefix}-${assets[kind].length + 1}`;
    element.setAttribute("data-reader-target", target);
    assets[kind].push({ chapter, target, label });
  };

  for (const [chapter, { content }] of chapters.entries()) {
    for (const figure of content.querySelectorAll("figure:not(.series-cover)")) {
      push("figures", "figure", chapter, figure, figureLabel(figure, assets.figures.length + 1));
    }
    for (const table of content.querySelectorAll("table:not(.lntable)")) {
      push("tables", "table", chapter, table, tableLabel(table, assets.tables.length + 1));
    }
    for (const block of content.querySelectorAll(".code-block, .lntable, pre")) {
      if (block.localName === "pre" && block.closest(".code-block, .lntable")) continue;
      if (block.classList.contains("lntable") && block.closest(".code-block")) continue;
      push("code", "code", chapter, block, codeLabel(block, assets.code.length + 1));
    }
    for (const node of content.querySelectorAll(
      '.reader-tex[data-tex], math[display="block"], mjx-container[display="true"]',
    )) {
      const tex = node.getAttribute("data-tex");
      if (tex !== null) {
        if (!isDisplayTex(tex)) continue;
      } else if (node.closest(".reader-tex") || (node.localName === "math" && node.closest("mjx-container"))) {
        continue;
      }
      push("equations", "equation", chapter, node, equationLabel(node, assets.equations.length + 1));
    }
  }

  return assets;
}

/** Writes the contents of a book into a panel, with tabs for any figures, tables, code, and display equations. */
export function mountContents(
  panel: HTMLElement,
  name: string,
  { chapters, contents }: Book,
  onJump?: (chapter: number, target: string) => void,
): Contents {
  const box = partOf(panel, "entries");
  const tabsBar = panel.querySelector<HTMLElement>("[data-reader-contents-tabs]");
  box.replaceChildren();
  delete box.dataset.readerAssetTab;
  tabsBar?.replaceChildren();

  const lines: { entry: Entry; link: HTMLAnchorElement }[] = [];
  const write = (parent: ParentNode, entries: readonly Entry[]): void => {
    if (!entries.length) return;
    const list = append(parent, "ol", "reader__contents");
    for (const entry of entries) {
      const item = append(list, "li");
      const link = append(item, "a", "", entry.title);
      link.href = writeAddress({ book: name, chapter: chapters[entry.chapter]?.name ?? "", id: entry.id });
      lines.push({ entry, link });
      write(item, entry.entries);
    }
  };

  const assets = collectAssets(chapters);
  const allGroups: { kind: AssetKind; label: string; items: Asset[] }[] = [
    { kind: "figures", label: t("readerTabFigures", "Figures"), items: assets.figures },
    { kind: "tables", label: t("readerTabTables", "Tables"), items: assets.tables },
    { kind: "code", label: t("readerTabCode", "Code"), items: assets.code },
    { kind: "equations", label: t("readerTabEquations", "Equations"), items: assets.equations },
  ];
  const assetGroups = allGroups.filter((group) => group.items.length > 0);

  if (!tabsBar || assetGroups.length === 0) {
    if (tabsBar) tabsBar.hidden = true;
    write(box, contents);
  } else {
    tabsBar.hidden = false;
    const tabs: HTMLButtonElement[] = [];
    const tabPanels: HTMLElement[] = [];

    const activate = (index: number, moveFocus: boolean): void => {
      const targetIndex = (index + tabs.length) % tabs.length;
      for (const [at, tab] of tabs.entries()) {
        const active = at === targetIndex;
        tab.setAttribute("aria-selected", String(active));
        tab.tabIndex = active ? 0 : -1;
        const pane = tabPanels[at];
        if (pane) pane.hidden = !active;
      }
      if (targetIndex > 0) box.dataset.readerAssetTab = "on";
      else delete box.dataset.readerAssetTab;
      box.scrollTop = 0;
      if (moveFocus) tabs[targetIndex]?.focus();
    };

    const addTab = (idSuffix: string, label: string, count: number | null, active: boolean): HTMLElement => {
      const tabIndex = tabs.length;
      const tab = append(tabsBar, "button", "reader__tab", label);
      tab.type = "button";
      tab.id = `reader-contents-tab-${idSuffix}`;
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-controls", `reader-contents-panel-${idSuffix}`);
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
      if (count !== null) append(tab, "span", "reader__tab-count", ` (${count})`);
      tab.addEventListener("click", () => activate(tabIndex, false));

      const pane = append(box, "div", "reader__tabpanel");
      pane.id = `reader-contents-panel-${idSuffix}`;
      pane.setAttribute("role", "tabpanel");
      pane.setAttribute("aria-labelledby", tab.id);
      pane.hidden = !active;

      tabs.push(tab);
      tabPanels.push(pane);
      return pane;
    };

    const tocPane = addTab("toc", t("readerContents", "Contents"), null, true);
    write(tocPane, contents);

    for (const { kind, label, items } of assetGroups) {
      const pane = addTab(kind, label, items.length, false);
      const list = append(pane, "ol", "reader__assets");
      list.setAttribute("role", "list");
      const groupFor = groupByChapter(list, (chapter) => chapters[chapter]?.title ?? "");
      let activeButton: HTMLButtonElement | undefined;
      for (const item of items) {
        const button = append(append(groupFor(item.chapter), "li"), "button", "reader__asset", item.label);
        button.type = "button";
        button.dataset.readerAssetTarget = item.target;
        button.addEventListener("click", () => {
          activeButton?.removeAttribute("aria-current");
          button.setAttribute("aria-current", "true");
          activeButton = button;
          onJump?.(item.chapter, item.target);
        });
      }
    }

    tabsBar.addEventListener("keydown", (event) => {
      if (!isPlainKey(event)) return;
      const current = tabs.findIndex((tab) => tab === document.activeElement);
      if (current < 0) return;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        activate(current + 1, true);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        activate(current - 1, true);
      } else if (event.key === "Home") {
        event.preventDefault();
        activate(0, true);
      } else if (event.key === "End") {
        event.preventDefault();
        activate(tabs.length - 1, true);
      }
    });
  }

  /** The lines of the chapter on the page, with the places where they begin. */
  let places: { link: HTMLAnchorElement; place: number }[] = [];
  let marked: HTMLAnchorElement | undefined;

  return {
    open({ index, article, text }) {
      places = lines
        .filter(({ entry }) => entry.chapter === index)
        .map(({ entry, link }) => {
          const heading = entry.id && elementIn(article, entry.id);
          return { link, place: heading ? offsetOf(text, heading) : 0 };
        });
    },
    follow(place) {
      let link: HTMLAnchorElement | undefined;
      for (let index = places.length - 1; index >= 0; index -= 1) {
        const line = places[index];
        if (line && line.place <= place) {
          link = line.link;
          break;
        }
      }
      if (link === marked) return;
      marked?.removeAttribute("aria-current");
      link?.setAttribute("aria-current", "location");
      marked = link;
      if (link && !panel.hidden && isShown(link)) revealIn(panel, link);
    },
  };
}
