// A reading list that OokCite's own element gets and shows. The element draws everything anew after
// every change, so nothing that is added to one of its buttons would last. One listener on the
// root of the element does their work instead.

import { copyFor } from "./clipboard.ts";
import { currentTheme } from "./color-theme.ts";
import { t } from "./i18n.ts";
import { fileLoader } from "./load-file.ts";
import { once, withTimeout } from "./once.ts";
import { addStatus, announce } from "./status.ts";
import { serviceUrl } from "./urls.ts";

/** Where the element and its lists come from, unless a page names another host. */
export const OOKCITE = "https://ookcite-api.turtletech.us";

const ELEMENT = "ookcite-collection";
const TOKEN = /^[\w-]{6,64}$/;
const PATIENCE = 15_000;

const BOOLEAN = /^(?:true|false)$/;
/** Attributes of the element: the setting that each comes from, the values it can have, and what is usual here. */
const ATTRIBUTES: [name: string, setting: string, values: RegExp, usual?: string][] = [
  ["group-by", "ookGroupBy", /^(?:year|none)$/, "none"],
  ["compact", "ookCompact", BOOLEAN, "true"],
  ["hide-header", "ookHideHeader", BOOLEAN, "true"],
  ["searchable", "ookSearchable", BOOLEAN],
  ["show-bibtex", "ookShowBibtex", BOOLEAN],
  ["show-abstract", "ookShowAbstract", BOOLEAN],
  ["show-pdf", "ookShowPdf", BOOLEAN],
  ["show-export", "ookShowExport", BOOLEAN],
  ["limit", "ookLimit", /^[1-9]\d*$/],
];
const ADDRESSES = [
  ["site-base", "ookSiteBase"],
  ["api-base", "ookApiBase"],
] as const;

const STYLES = `
  .cite a, .foot a { text-decoration: underline; text-underline-offset: .15em; }
  .chip { min-block-size: var(--touch-target, 44px); overflow-wrap: anywhere; }
  .search { min-inline-size: 0; }
`;

/** Returns a function that shows the list in its place. When that has failed, another call tries again. */
export function readingList(reader: HTMLElement): () => Promise<void> {
  const { token = "" } = reader.dataset;
  const loadElement = elementLoader(reader.dataset);
  const waiting = reader.querySelector('[role="status"]') ?? addStatus(reader, "");
  const isKnown = (): boolean => window.customElements.get(ELEMENT) !== undefined;

  const show = once(async () => {
    if (!loadElement || !TOKEN.test(token)) throw new Error("The settings of this list cannot be right");
    if (!isKnown()) await withTimeout(loadElement(), PATIENCE);
    if (!isKnown()) throw new Error(`The script has not defined ${ELEMENT}`);
    const list = buildList(reader.dataset);
    reader.replaceChildren(list);
    if (list.shadowRoot) mountButtons(list.shadowRoot, addStatus(reader));
    // The element asks for its list when it comes into the page, and again for every new token.
    list.setAttribute("token", token);
  });
  return () =>
    show().catch(() =>
      announce(
        waiting,
        t("ookciteUnavailable", "The embedded list is unavailable. Use the link above to open it in OokCite."),
      ),
    );
}

/** Loads the script that defines the element. One from another host has to have a checksum. */
function elementLoader({ apiHost, integrity = "" }: DOMStringMap): (() => Promise<void>) | null {
  const file = serviceUrl(apiHost || OOKCITE, "api/v1/embed/collection.js");
  if (!file || (file.origin !== OOKCITE && !integrity.trim())) return null;
  return fileLoader("script", file.href, integrity);
}

function buildList(settings: DOMStringMap): HTMLElement {
  const list = document.createElement(ELEMENT);
  list.setAttribute("theme", currentTheme()); // From here on theme.ts takes care of it.
  for (const [name, setting, values, usual] of ATTRIBUTES) {
    const value = settings[setting] ?? "";
    const known = values.test(value) ? value : usual;
    if (known) list.setAttribute(name, known);
  }
  for (const [name, setting] of ADDRESSES) {
    const url = serviceUrl(settings[setting], "");
    if (url) list.setAttribute(name, url.href);
  }
  return list;
}

/** The buttons of a list open an abstract or a BibTeX entry, or copy one. */
function mountButtons(root: ShadowRoot, status: Element): void {
  if ("adoptedStyleSheets" in root) {
    const styles = new window.CSSStyleSheet();
    styles.replaceSync(STYLES);
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, styles];
  }

  /** Says which parts are open. The element only shows that. */
  const describe = (): void => {
    for (const toggle of root.querySelectorAll<HTMLElement>("[data-toggle]")) {
      const part = root.getElementById(toggle.dataset.toggle ?? "");
      toggle.setAttribute("aria-expanded", String(part?.classList.contains("open") ?? false));
    }
  };
  new MutationObserver(describe).observe(root, { childList: true });

  const act = (event: Event): void => {
    const button = event.target instanceof Element ? event.target.closest("button") : null;
    const { toggle, copyBib, copyUrl }: DOMStringMap = button?.dataset ?? {};
    const part = root.getElementById(toggle ?? copyBib ?? "");
    if (!button || !(part || copyUrl)) return;
    // With every drawing the element adds one more listener of its own, and each of them would act.
    event.stopPropagation();
    if (toggle) {
      part?.classList.toggle("open");
      describe();
    } else {
      const text = part?.textContent ?? copyUrl ?? "";
      const refused = (): { message: string } => {
        if (!part) {
          return {
            message: t("ookciteCopyRefusedAddress", "The browser has refused. The address is {address}", {
              address: text,
            }),
          };
        }
        part.classList.add("open");
        describe();
        select(part, root);
        return { message: t("ookciteOpenedBibtex", "Opened BibTeX for manual copying") };
      };
      void copyFor(button, {
        text,
        status,
        copied: part
          ? t("ookciteBibtexCopied", "BibTeX copied")
          : t("ookciteAddressCopied", "Address copied"),
        refused,
      });
    }
  };
  root.addEventListener("click", act, true);
}

/** Selects a part of a shadow tree. Chrome has a selection of its own for each tree. */
function select(part: Node, root: ShadowRoot & { getSelection?(): Selection | null }): void {
  (root.getSelection?.() ?? getSelection())?.selectAllChildren(part);
}
