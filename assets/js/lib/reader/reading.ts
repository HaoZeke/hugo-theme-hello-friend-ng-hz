// An open book. The address, the contents, the line below the text and the place that the browser
// keeps all follow the reader.

import { byId, isPlainClick } from "../dom.ts";
import { updateFormulas } from "../scroll-regions.ts";
import { announce } from "../status.ts";
import { readAddress, writeAddress } from "./address.ts";
import type { Book } from "./book.ts";
import { mountCitation } from "./cite.ts";
import { mountContents } from "./contents.ts";
import { mountFoot } from "./foot.ts";
import { mountKeys } from "./keys.ts";
import { mountMarking } from "./marking.ts";
import { mountOptions, mountThemeSwitch } from "./options.ts";
import { mountPanels } from "./panels.ts";
import { partOf } from "./parts.ts";
import { asProgress, measureBook, readProgress, saveProgress, wordsAt } from "./progress.ts";
import { mountSearch } from "./search-panel.ts";
import { mountSpeaking } from "./speaking.ts";
import { type Goal, mountStage, type OpenChapter } from "./stage.ts";
import { elementIn, readText } from "./text.ts";

/** The place is kept when the reader has stayed at it for so long, in milliseconds. */
const PAUSE = 500;

/** Shows a book in the frame, which the page calls by this name. */
export function readBook(frame: HTMLElement, book: Book, name: string): void {
  const { chapters } = book;
  const texts = chapters.map(({ content }) => readText(content).text);
  const { shareAt, placeAt } = measureBook(texts);
  const siteName = document.title.split(" :: ").at(-1);
  const box = partOf(frame, "text");
  const foot = partOf(frame, "foot");
  const stagePart = partOf(frame, "stage");
  const contentsPanel = partOf(frame, "contents");
  const searchPanel = partOf(frame, "search");
  const notesPanel = partOf(frame, "notes");
  const status = partOf(frame, "status");

  const options = mountOptions(partOf<HTMLFormElement>(frame, "form"), frame, () => {
    updateFormulas();
    stage.refresh();
  });
  mountThemeSwitch(partOf<HTMLInputElement>(frame, "theme"));
  const stage = mountStage(
    frame,
    { bar: partOf(frame, "bar"), stage: stagePart, view: partOf(frame, "view"), text: box, foot },
    { book, name },
    { onOpen, onMove, onTurn: turn },
  );
  const contents = mountContents(contentsPanel, name, book);
  const panels = mountPanels(frame, [stagePart, partOf(frame, "line")], (id) => {
    updateFormulas(); // A panel beside the text makes its lines shorter.
    search.showMatches(id === searchPanel.id);
    marking.follow();
  });
  const search = mountSearch(searchPanel, book, texts, {
    goTo: followPanel,
    place: () => ({ chapter: stage.chapter().index, offset: stage.flow().place() }),
  });
  const marking = mountMarking(
    frame,
    { book, name, texts, shareAt, stage },
    { openNotes, goTo: (mark) => followPanel(mark, true) },
  );
  const speaking = mountSpeaking(
    frame,
    { chapters: chapters.length, stage },
    { show: move, onMove, takeSelected: marking.take },
  );
  mountCitation(frame, () => stage.chapter().article);
  const showPosition = mountFoot(foot, {
    turn,
    goTo(share, isFirst) {
      const { chapter, offset } = placeAt(share);
      (isFirst ? jump : go)(chapter, offset);
    },
    titleAt: (share) => chapters[placeAt(share).chapter]?.title ?? "",
  });

  /** The element that the reader has jumped to last, and its place. It is in the address until he goes on. */
  let named = { id: "", place: 0 };
  let timer: ReturnType<typeof setTimeout> | undefined;

  function onOpen(chapter: OpenChapter): void {
    const title = chapters[chapter.index]?.title ?? "";
    partOf(frame, "chapter").textContent = title;
    document.title = `${title} · ${book.title} :: ${siteName}`;
    contents.open(chapter);
    search.open(chapter);
    marking.open();
  }

  function onMove(): void {
    const flow = stage.flow();
    contents.follow(flow.place());
    marking.follow();
    speaking?.follow();
    showPosition({
      chapter: stage.chapter().index,
      chapters: chapters.length,
      page: flow.page(),
      share: shareNow(),
    });
    clearTimeout(timer);
    timer = setTimeout(save, PAUSE);
  }

  function shareNow(): number {
    const { index } = stage.chapter();
    const isAtEnd = index === chapters.length - 1 && stage.flow().isAtEnd();
    return isAtEnd ? 1 : shareAt(index, stage.flow().place());
  }

  /** Keeps the place, for the next visit and for the Back button. */
  function save(): void {
    clearTimeout(timer);
    const { index, text } = stage.chapter();
    const chapter = chapters[index]?.name ?? "";
    const offset = stage.flow().place();
    const progress = { chapter, offset, words: wordsAt(text.text, offset), share: shareNow(), at: Date.now() };
    saveProgress(name, progress);
    const id = offset === named.place ? named.id : "";
    changeHistory("replaceState", progress, writeAddress({ book: name, chapter, id }));
  }

  /** Shows a place, which can have an ID for the address. */
  function move(chapter: number, goal: Goal, id = ""): void {
    stage.show(chapter, goal);
    named = { id, place: stage.flow().place() };
  }

  /** Goes to a place where the reader wants to be. */
  function go(chapter: number, goal: Goal, id = ""): void {
    move(chapter, goal, id);
    save(); // A link such as "#fn:1" in the text adds to this address.
    speaking?.jump();
  }

  /** Goes to another part of the book. The Back button leads back to this one. */
  function jump(chapter: number, goal: Goal, id = ""): void {
    if (!chapters[chapter]) return;
    save();
    changeHistory("pushState", null);
    go(chapter, goal, id);
  }

  function openNotes(): void {
    speaking?.pause(); // Nobody can write and listen.
    panels.open(notesPanel.id);
  }

  /** Goes where an entry of a panel leads. A panel that lies over the text makes way for it. */
  function followPanel({ chapter, from }: { chapter: number; from: number }, isJump: boolean): void {
    const isUncovered = panels.uncover();
    (isJump ? jump : go)(chapter, from);
    if (isUncovered) box.focus({ preventScroll: true });
  }

  /** Turns a page. A text that scrolls has none, so this leads to another chapter. */
  function turn(by: 1 | -1): void {
    const next = stage.chapter().index + by;
    let title = "";
    if (!stage.turn(by)) {
      if (!chapters[next]) return;
      title = chapters[next].title;
      if (stage.flow().page()) go(next, by > 0 ? "start" : "end");
      else jump(next, "start");
    }
    const page = stage.flow().page();
    announce(status, [title, page && `Page ${page.at + 1} of ${page.count}`].filter(Boolean).join(", "));
  }

  function followLink(event: MouseEvent): void {
    const link = isPlainClick(event) && (event.target as Element).closest<HTMLAnchorElement>("a[href]");
    const address = link ? readAddress(link.href) : null;
    const chapter = address?.book === name ? chapterCalled(address.chapter) : -1;
    if (!address || chapter < 0) return; // Leads out of the book.
    event.preventDefault();
    panels.uncover();
    jump(chapter, address.id ? { id: address.id } : "start", address.id);
    const { article } = stage.chapter();
    const target = elementIn(article, address.id) ?? article.querySelector("h1") ?? box;
    if (!target.hasAttribute("tabindex")) target.tabIndex = -1;
    target.focus({ preventScroll: true });
  }

  function chapterCalled(wanted: string): number {
    return chapters.findIndex((chapter) => chapter.name === wanted);
  }

  /** Shows the place that the history or the address names, or else the one that the reader has left last. */
  function restore(): void {
    const { chapter = "", id = "" } = readAddress(location.href) ?? {};
    const index = chapterCalled(chapter);
    let kept = asProgress(history.state);
    if (!kept && !id) {
      const last = readProgress(name);
      if (index < 0 || last?.chapter === chapter) kept = last;
    }
    if (kept && chapterCalled(kept.chapter) >= 0) go(chapterCalled(kept.chapter), kept, id);
    else go(Math.max(index, 0), id ? { id } : "start", id);
  }

  history.scrollRestoration = "manual";
  restore();
  window.addEventListener("popstate", restore);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") save();
  });
  frame.addEventListener("click", followLink);
  partOf(frame, "skip").addEventListener("click", () => box.focus({ preventScroll: true }));
  partOf(frame, "print").addEventListener("click", () => window.print());
  mountKeys({
    "/": () => panels.open(searchPanel.id),
    c: () => panels.toggle(contentsPanel.id),
    m: () => panels.toggle(notesPanel.id),
    b: marking.bookmark,
    h: marking.highlight,
    a: marking.write,
    r: () => speaking?.toggle(),
    o: () => void byId("reader-options")?.togglePopover(),
    n: () => jump(stage.chapter().index + 1, "start"),
    p: () => jump(stage.chapter().index - 1, "start"),
    "+": () => options.resize(1),
    "=": () => options.resize(1), // The same key without Shift.
    "-": () => options.resize(-1),
  });
}

/** Safari refuses more than 100 changes in half a minute. The address is then right with a later one. */
function changeHistory(method: "pushState" | "replaceState", state: unknown, address?: string): void {
  try {
    history[method](state, "", address);
  } catch {
    // The book works without it.
  }
}
