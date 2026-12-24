// What the command palette offers on the page it is opened on.

import { byId, fragmentTarget, scrollBehavior } from "./dom.ts";
import { headingText, wordsOf } from "./text.ts";
import { sameOriginUrl } from "./urls.ts";

/** What a command can do to the palette that it was chosen in. */
export interface Palette {
  /** Closes the palette. The browser gives the focus back to where it was. */
  close(): void;
  /** Shows a message in the palette, which stays open. */
  say(message: string): void;
}

export interface PaletteItem {
  kind: "command" | "nav" | "heading" | "post" | "search";
  title: string;
  meta?: string;
  snippet?: string;
  /** More words to find it by. */
  keywords?: string;
  /** Where it leads. */
  href?: string;
  /** What it does, when it is not a link. */
  run?: (palette: Palette) => void;
}

const MAX_HEADINGS = 40;

/** Everything this page can do, and the main places on this site. */
export function pageCommands(settings: DOMStringMap): PaletteItem[] {
  const items: PaletteItem[] = [];
  const command = (title: string, meta: string, keywords: string, run: PaletteItem["run"]): void => {
    items.push({ kind: "command", title, meta, keywords, run });
  };
  const link = (title: string, meta: string, keywords: string, address: unknown): void => {
    const href = sameOriginUrl(address);
    if (href && !items.some((item) => item.href === href)) {
      items.push({ kind: "nav", title, meta, keywords, href });
    }
  };

  const theme = byId("toggleTheme");
  if (theme) {
    command("Toggle color theme", "Shortcut: t", "theme dark light mode appearance toggle", (palette) => {
      theme.click();
      palette.close();
    });
  }
  const lineBreaks = document.querySelector<HTMLElement>(".sembr-toggle, [data-sembr-toggle]");
  if (lineBreaks) {
    const keywords = "sembr snapper semantic line breaks reading mode toggle";
    command("Toggle one sentence per line", "Shortcut: s", keywords, (palette) => {
      lineBreaks.click();
      palette.close();
    });
  }
  const previews = byId("link-previews-enabled");
  if (previews) {
    command("Toggle link previews", "Shortcut: l", "popup hover links mouse on off toggle", (palette) => {
      palette.close();
      previews.click();
    });
  }

  const place = (title: string, meta: string, keywords: string, target: HTMLElement | null): void => {
    if (target) command(title, meta, keywords, (palette) => jumpTo(target, palette));
  };
  place(
    "Jump to table of contents",
    "Navigate",
    "toc table of contents outline headings sections jump",
    byId("toc"),
  );
  place(
    "Jump to source code",
    "Navigate",
    "code source repository git checkout commit article-code jump",
    byId("article-code"),
  );
  place(
    "Cite this page (BibTeX)",
    "Action",
    "cite citation bibtex reference quote academic",
    document.querySelector<HTMLElement>(".cite-this-page"),
  );
  place(
    "Jump to discussion",
    "Navigate",
    "comments discussion replies babbler feedback jump",
    byId("ttech-comments") ?? byId("comments"),
  );

  const next = document.querySelector<HTMLAnchorElement>('.series-position a[rel="next"]');
  if (next) link(`Next in series: ${linkLabel(next) || "Next part"}`, "Series", "part continue", next.href);
  const previous = document.querySelector<HTMLAnchorElement>('.series-position a[rel="prev"]');
  if (previous) {
    link(`Previous in series: ${linkLabel(previous) || "Previous part"}`, "Series", "part back", previous.href);
  }

  // Browsers offer the clipboard only to pages that were loaded over HTTPS.
  if (navigator.clipboard) {
    command("Copy page URL", "Action", "copy url link share clipboard permalink", async (palette) => {
      try {
        await navigator.clipboard.writeText(location.href);
        palette.say("Copied page URL to clipboard.");
      } catch {
        palette.say("Could not copy page URL.");
      }
    });
  }
  command("Print or save as PDF", "Action", "print pdf save export paper", (palette) => {
    palette.close();
    window.print();
  });
  if (byId("keyboard-shortcuts-dialog")) {
    command("Keyboard shortcuts", "Shortcut: ?", "help keys shortcuts hotkeys", (palette) => {
      palette.close();
      document.dispatchEvent(new CustomEvent("shortcuts:open"));
    });
  }

  link("Home", "Navigate", "index start", settings.homeUrl);
  for (const entry of document.querySelectorAll<HTMLAnchorElement>("header .menu a[href]")) {
    const label = linkLabel(entry);
    if (label) link(label, "Navigate", "navigate page", entry.href);
  }
  link("Full search page", "Search", "filter", settings.searchUrl);
  return items;
}

/** The sections of this page. */
export function pageHeadings(): PaletteItem[] {
  const found = new Map<string, PaletteItem>();
  const add = (target: HTMLElement | null, label: string | null): void => {
    const title = headingText(label || target?.textContent || "");
    if (!target || !title || found.has(target.id) || found.size === MAX_HEADINGS) return;
    const { id } = target;
    found.set(id, {
      kind: "heading",
      title,
      meta: "On this page",
      keywords: id.replace(/[-_]+/g, " "),
      run: (palette) => {
        history.replaceState(null, "", `#${encodeURIComponent(id)}`);
        jumpTo(target, palette);
      },
    });
  };
  for (const entry of document.querySelectorAll<HTMLAnchorElement>('#toc a[href^="#"]')) {
    add(fragmentTarget(entry.hash), entry.textContent);
  }
  if (!found.size) {
    const headings = ".post-content h2[id], .post-content h3[id], .post-content h4[id]";
    for (const heading of document.querySelectorAll<HTMLElement>(headings)) {
      const words = heading.cloneNode(true) as HTMLElement;
      for (const number of words.querySelectorAll('sup[id*="fnref"]')) number.remove();
      add(heading, words.textContent);
    }
  }
  return [...found.values()];
}

/** The items that have every word of the query in their title or their keywords. */
export function matchItems(items: PaletteItem[], query: string, limit: number): PaletteItem[] {
  const words = wordsOf(query);
  const matches = items.filter(({ title, keywords = "" }) => {
    const text = `${title} ${keywords}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
  return matches.slice(0, limit);
}

function linkLabel(link: HTMLAnchorElement): string {
  return headingText(link.title || link.textContent || "");
}

/** Scrolls to a part of the page and puts the focus there. */
function jumpTo(target: HTMLElement, palette: Palette): void {
  palette.close();
  let summary: HTMLElement | null = null;
  if ("open" in target) {
    target.open = true;
    summary = target.querySelector("summary");
  } else if (target.tabIndex < 0) {
    target.tabIndex = -1; // Makes it able to take the focus.
  }
  target.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
  (summary ?? target).focus({ preventScroll: true });
}
