// The part of a catalog about write access: highlights, organizations, and the repositories
// of the organization that the reader chose. A tab for each forge narrows all of it down.

import { append, onReturn } from "./dom.ts";
import { mountFilterField } from "./filter-field.ts";
import { pageLanguage, t, tn } from "./i18n.ts";
import { once, withTimeout } from "./once.ts";
import { describeList } from "./sorted-list.ts";
import { listStatus } from "./status.ts";
import { wordsOf } from "./text.ts";
import { type Organization, fetchWriteAccess } from "./write-access.ts";

/** How long the list of organizations can take to load, in milliseconds. */
const PATIENCE = 30_000;

/** Shows what is on one forge, or everything for "". */
type ShowForge = (forge: string) => void;

export function mountWriteAccess(section: HTMLDetailsElement): void {
  const parts = [mountHighlights(section), mountOrganizations(section)];
  const tabs = [...section.querySelectorAll<HTMLElement>("[data-wa-forges] [data-forge]")];
  for (const tab of tabs) {
    tab.addEventListener("click", () => {
      for (const other of tabs) setPressed(other, other === tab);
      const { forge = "" } = tab.dataset;
      for (const show of parts) show?.(forge === "all" ? "" : forge);
    });
  }
}

function mountHighlights(section: HTMLElement): ShowForge | undefined {
  const list = section.querySelector<HTMLElement>("[data-wa-notables]");
  if (!list) return undefined;
  const rows = [...list.querySelectorAll<HTMLElement>("[data-forge]")];
  const note = addNote(list, t("writeAccessNoHighlights", "No highlights for this forge."));
  return (forge) => {
    for (const row of rows) row.hidden = forge !== "" && row.dataset.forge !== forge;
    note.hidden = rows.some((row) => !row.hidden);
  };
}

interface Row {
  organization: Organization;
  lowerCaseName: string;
  button: HTMLButtonElement;
  meter: HTMLProgressElement;
}

/** The list is only downloaded once the reader opens this part of the page. */
function mountOrganizations(section: HTMLDetailsElement): ShowForge | undefined {
  if (!section.dataset.writeAccessSrc) return undefined; // The page has only the highlights.
  const part = <Kind extends HTMLElement>(name: string) => section.querySelector<Kind>(`[data-wa-${name}]`);
  const input = part<HTMLInputElement>("org-filter");
  const status = part("status");
  const table = part("orgs");
  const showRepositories = mountRepositories(section);
  if (!input || !status || !table || !showRepositories) return undefined;
  // The catalog of version 2.0.0, which sites may have copied, has none of these.
  const sortSelect = part<HTMLSelectElement>("org-sort");
  const empty = part("org-empty");
  const emptyMessage = part("org-empty-msg");

  const say = listStatus(status);
  let rows: Row[] | undefined;
  let forge = "";

  const paint = (isImmediate: boolean): void => {
    if (!rows) return; // The list has not arrived.
    const query = input.value.trim();
    const words = wordsOf(query);
    const onForge = rows.filter(({ organization }) => !forge || organization.forge === forge);
    const matching = new Set(onForge.filter((row) => words.every((word) => row.lowerCaseName.includes(word))));
    const largest = Math.max(1, ...onForge.map(({ organization }) => organization.count));
    for (const row of rows) {
      row.button.hidden = !matching.has(row);
      row.meter.max = largest;
    }
    const total = onForge.length;
    const noun =
      total === 1
        ? t("writeAccessOrgSingular", "organization")
        : t("writeAccessOrgPlural", "organizations");
    say(describeList({ shown: matching.size, total, noun, isFiltered: query !== "", order: "" }), isImmediate);
    if (emptyMessage) emptyMessage.textContent = t("writeAccessNoOrgsMatch", "No organizations match “{query}”.", { query });
    if (empty) empty.hidden = !query || matching.size > 0;
  };

  const sortRows = (): void => {
    const byName = (a: Row, b: Row): number => a.lowerCaseName.localeCompare(b.lowerCaseName, pageLanguage());
    const byCount = (a: Row, b: Row): number => b.organization.count - a.organization.count || byName(a, b);
    rows?.sort(sortSelect?.value === "alpha" ? byName : byCount);
    table.append(...(rows ?? []).map(({ button }) => button));
  };

  const choose = (chosen: Row | null): void => {
    for (const row of rows ?? []) setPressed(row.button, row === chosen);
    showRepositories(chosen?.organization ?? null);
  };

  const load = once(async (failures) => {
    say(t("loading", "Loading…"), true);
    try {
      const organizations = await withTimeout(fetchWriteAccess(section.dataset, failures), PATIENCE);
      rows = organizations.map((organization) => {
        const row = createRow(organization);
        row.button.setAttribute("aria-controls", part("repos")?.id ?? "");
        row.button.addEventListener("click", () => choose(row));
        return row;
      });
      sortRows();
      paint(true);
    } catch (error) {
      say(
        t("writeAccessLoadFailed", "Could not load list ({reason}).", {
          reason: error instanceof Error ? error.message : String(error),
        }),
        true,
      );
      throw error;
    }
  });
  const loadWhenOpen = (): void => {
    if (section.open) load().catch(() => {}); // The status says so, and opening it again tries again.
  };

  mountFilterField({
    input,
    clearButton: part("org-clear"),
    update: () => paint(false),
    firstResult: () => table.querySelector<HTMLElement>("button:not([hidden])"),
  });
  sortSelect?.addEventListener("change", sortRows);
  section.addEventListener("toggle", loadWhenOpen);
  onReturn(() => {
    paint(true);
    loadWhenOpen(); // Leaving the page may have interrupted the download.
  });
  status.hidden = false; // Screen readers announce changes only in an element that was there before.
  loadWhenOpen();

  return (wanted) => {
    forge = wanted;
    choose(null);
    paint(false);
  };
}

/** Returns what shows the repositories of an organization, or none for null. */
function mountRepositories(section: HTMLElement): ((organization: Organization | null) => void) | undefined {
  const panel = section.querySelector<HTMLElement>("[data-wa-repos]");
  const title = section.querySelector<HTMLElement>("[data-wa-repos-title]");
  const meta = section.querySelector<HTMLElement>("[data-wa-repos-meta]");
  const list = section.querySelector<HTMLElement>("[data-wa-repos-list]");
  if (!panel || !title || !meta || !list) return undefined;
  const note = addNote(list, "");

  return (organization) => {
    panel.hidden = !organization;
    if (!organization) return;
    const { name, forge, host, url, count, privateCount, repositories } = organization;
    title.textContent = name;
    meta.replaceChildren();
    addChip(meta, `forge-${forge}`, forge);
    if (host) {
      meta.append(" ");
      addLink(meta, "", `${host}/${name}`, url);
    }
    meta.append(` · ${tn("writeAccessRepoCount", count, { one: "1 repo", other: "{count} repos" })}`);
    if (privateCount) {
      meta.append(
        ` · ${t("writeAccessPublicPrivate", "{publicCount} public · {privateCount} private (not listed)", {
          publicCount: count - privateCount,
          privateCount,
        })}`,
      );
    }

    list.replaceChildren();
    for (const repository of repositories) {
      const row = append(list, "div", "wa__row");
      row.setAttribute("role", "listitem");
      addLink(row, "wa__repo", repository.name, repository.url);
      addChip(row, repository.access, repository.access);
    }
    list.hidden = !repositories.length;
    note.textContent = tn("writeAccessPrivateRepoCount", privateCount, {
      one: "1 private repository (names not listed).",
      other: "{count} private repositories (names not listed).",
    });
    note.hidden = !list.hidden || !privateCount;

    title.focus({ preventScroll: true });
    panel.scrollIntoView({ block: "nearest" });
  };
}

function createRow(organization: Organization): Row {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "wa__org-row";
  setPressed(button, false);
  append(button, "span", "wa__org-name", organization.name);
  addChip(button, `forge-${organization.forge}`, organization.forge);
  const meter = append(button, "progress", "wa__org-meter");
  meter.value = organization.count;
  meter.setAttribute("aria-hidden", "true"); // The number follows.
  append(button, "span", "wa__org-n", String(organization.count));
  return { organization, lowerCaseName: organization.name.toLowerCase(), button, meter };
}

function setPressed(button: HTMLElement, isPressed: boolean): void {
  button.classList.toggle("is-active", isPressed);
  button.setAttribute("aria-pressed", String(isPressed));
}

function addNote(after: HTMLElement, text: string): HTMLElement {
  const note = document.createElement("p");
  note.className = "wa__empty";
  note.textContent = text;
  note.hidden = true;
  after.after(note);
  return note;
}

function addChip(parent: ParentNode, kind: string, text: string): void {
  append(parent, "span", `wa__chip wa__chip--${kind}`, text);
}

/** A link to another site, or only its text when there is no address that can be used. */
function addLink(parent: ParentNode, className: string, text: string, url: string): void {
  if (!url) {
    append(parent, "span", className, text);
    return;
  }
  const link = append(parent, "a", className, text);
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
}
