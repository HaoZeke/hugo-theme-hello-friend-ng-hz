// An open book. The address, the contents, the line below the text and the place that the browser
// keeps all follow the reader.

import { colorBrowser } from "../color-theme.ts";
import { byId, isPlainClick, takesLetters } from "../dom.ts";
import { t, tn } from "../i18n.ts";
import { leavePopover } from "../popover.ts";
import { updateFormulas } from "../scroll-regions.ts";
import { announce } from "../status.ts";
import { readAddress, writeAddress } from "./address.ts";
import type { Point } from "./annotations.ts";
import type { Book } from "./book.ts";
import { type DeckBook, openDeck } from "./cards.ts";
import { mountCardsDialogs } from "./cards-ui.ts";
import { mountCitation } from "./cite.ts";
import { mountContents } from "./contents.ts";
import { mountFoot } from "./foot.ts";
import { type Immersion, mountImmersion } from "./immersion.ts";
import { mountJumpBack } from "./jump-back.ts";
import { mountKeys } from "./keys.ts";
import { mountMarking } from "./marking.ts";
import { typesetter } from "./math.ts";
import { mountOptions, mountThemeSwitch } from "./options.ts";
import { createPaceTracker } from "./pace.ts";
import { mountPanels } from "./panels.ts";
import { partOf } from "./parts.ts";
import { mountPrintBook } from "./print-book.ts";
import { asProgress, measureBook, readProgress, saveProgress, wordsAt } from "./progress.ts";
import { mountRuler, type Ruler } from "./ruler.ts";
import { mountSearch } from "./search-panel.ts";
import {
  decodeQuoteHash,
  decodeSharedNotesHash,
  findQuoteInBook,
  NOTES_PREFIX,
  QUOTE_PREFIX,
} from "./share.ts";
import { mountSpeaking } from "./speaking.ts";
import { type Goal, mountStage, type OpenChapter } from "./stage.ts";
import { blockAt, blockHere, focusOn, leaveHere, standAt } from "./standing.ts";
import { elementIn, readText } from "./text.ts";

/** The place is kept when the reader has stayed at it for so long, in milliseconds. */
const PAUSE = 500;

/** Shows a book in the frame, which the page calls by this name. */
export function readBook(
  frame: HTMLElement,
  book: Book,
  name: string,
  shelfBooks: readonly DeckBook[] = [],
  cover?: string,
): void {
  const { chapters } = book;
  const texts = chapters.map(({ content }) => readText(content).text);
  const { shareAt, placeAt } = measureBook(texts);
  const pace = createPaceTracker(texts);
  const siteName = document.title.split(" :: ").at(-1);
  const bar = partOf(frame, "bar");
  const box = partOf(frame, "text");
  const foot = partOf(frame, "foot");
  const stagePart = partOf(frame, "stage");
  const contentsPanel = partOf(frame, "contents");
  const searchPanel = partOf(frame, "search");
  const notesPanel = partOf(frame, "notes");
  const status = partOf(frame, "status");

  /** Gives the colors of the pages to the whole document, with its canvas, its dialogs and the bars of the browser. */
  const colorDocument = (): void => {
    document.documentElement.dataset.paper = frame.dataset.paper ?? "usual";
    colorBrowser();
  };
  let ruler: Ruler | undefined;
  let immersion: Immersion | undefined;
  const options = mountOptions(partOf<HTMLFormElement>(frame, "form"), frame, () => {
    colorDocument();
    updateFormulas();
    stage.refresh();
    ruler?.sync();
  });
  colorDocument();
  mountThemeSwitch(partOf<HTMLInputElement>(frame, "theme"), box);
  ruler = mountRuler(
    { frame, bar, stage: stagePart, text: box, foot, ruler: partOf(frame, "ruler"), status },
    () => options.toggle("ruler"),
  );
  const typeset = typesetter(frame.querySelector("template[data-reader-math]"));
  const stage = mountStage(
    frame,
    { bar, stage: stagePart, view: partOf(frame, "view"), text: box, foot },
    { book, name },
    {
      onOpen,
      onMove,
      onTurn: turn,
      onCenterTap: () => immersion?.toggle(),
      onJump: (chapter, id) => {
        marking.showLinked(undefined);
        panels.uncover();
        jump(chapter, { id }, id);
        const { article } = stage.chapter();
        if (!isTouch) focusOn(elementIn(article, id) ?? article.querySelector("h1") ?? box);
      },
      onGo: (end) =>
        travel(() => {
          const wasJumping = isJumping;
          isJumping = true;
          try {
            stage.show(stage.chapter().index, end);
          } finally {
            isJumping = wasJumping;
          }
        }),
    },
    typeset,
  );
  immersion = mountImmersion({ frame, bar, stage: stagePart, foot, status }, () => {
    stage.flow().keepUp();
    ruler?.sync();
  });
  const jumpBack = mountJumpBack(
    {
      box: partOf(frame, "jump-back"),
      go: partOf<HTMLButtonElement>(frame, "jump-back-go"),
      dismiss: partOf<HTMLButtonElement>(frame, "jump-back-dismiss"),
      status,
    },
    {
      onReturn(origin) {
        go(origin.chapter, origin.offset);
        if (!isTouch) standAt(blockAt(stage.chapter().text, origin.offset) ?? box);
      },
      onDismiss() {
        if (!isTouch) standAt(blockHere(stage.chapter(), stage.flow()) ?? box);
      },
      onVisibilityChange() {
        ruler?.sync();
      },
    },
  );
  const contents = mountContents(contentsPanel, name, book, followAsset);
  const panels = mountPanels(frame, [stagePart, partOf(frame, "line")], {
    onChange(id) {
      updateFormulas(); // A panel beside the text makes its lines shorter.
      if (id) found = undefined;
      stage.flow().keepUp(); // The reader goes on at what is in view with or without the panel.
      search.showMatches(id === searchPanel.id);
      marking.follow();
      immersion?.syncPeek();
      ruler?.sync();
    },
    goesOnAt: blockWithoutPanel,
  });
  const search = mountSearch(searchPanel, book, texts, {
    goTo: followPanel,
    place: () => ({ chapter: stage.chapter().index, offset: stage.flow().place() }),
  });
  const deckBooks = shelfBooks.length ? shelfBooks : [{ name, title: book.title }];
  const deck = openDeck(deckBooks, () => {});
  const cardsDialogs = mountCardsDialogs(document, deck, {
    status,
    currentBook: name,
    chapterTitleOf: (bookName, chapterName) =>
      bookName === name ? (chapters.find((chapter) => chapter.name === chapterName)?.title ?? chapterName) : chapterName,
  });
  const marking = mountMarking(
    frame,
    { book, name, texts, shareAt, stage, cardsDialogs },
    {
      openNotes,
      goTo: (mark) => followPanel(mark, true),
      clearSharedHash,
      pauseSpeaking: () => speaking?.pause(),
    },
  );
  const titles = chapters.map(({ title }) => title);
  const speaking = mountSpeaking(
    frame,
    { title: book.title, authors: book.authors, cover, chapters: titles, stage },
    { show: move, onMove, takeSelected: marking.take },
  );
  mountCitation(frame, () => stage.chapter().article);
  const showPosition = mountFoot(foot, titles, {
    turn,
    goTo(share, isFirst) {
      const { chapter, offset } = placeAt(share);
      (isFirst ? jump : go)(chapter, offset);
    },
    titleAt: (share) => titles[placeAt(share).chapter] ?? "",
    timeAt: (share) => {
      const { chapter, offset } = placeAt(share);
      return pace.format(chapter, offset);
    },
  });

  /** The element that the reader has jumped to last, and its place. It is in the address until he goes on. */
  let named = { id: "", place: 0 };
  /** A "#notes=..." fragment kept in the address until the reader adds or dismisses the shared notes. */
  let sharedHash = "";
  /** Where an entry of the open panel has led to last, or what the reader writes about there. */
  let found: Point | undefined;
  /** True while performing a non-reading jump (restore, TOC, search, slider, link, Back/Forward). */
  let isJumping = false;
  /**
   * Whether the reader is using a finger rather than a keyboard or mouse. Starts false like pagedFlow so keyboard,
   * screen-reader, and touch-capable desktop contexts keep initial standing focus until an actual touch occurs. On iOS
   * Safari, focusing a non-editable block with tabindex="-1" suppresses native long-press selection handles inside it.
   */
  let isTouch = false;
  /** Last paged position seen by onMove so same-page reflows do not count as page turns. */
  let lastPagedSpot: { chapter: number; page: number } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  window.addEventListener(
    "pointerdown",
    ({ pointerType }) => {
      isTouch = pointerType === "touch";
      if (isTouch) leaveHere(frame);
    },
    { capture: true },
  );
  window.addEventListener(
    "keydown",
    ({ key, target }) => {
      if (takesLetters(target) && key !== "Escape" && key !== "Tab") return;
      isTouch = false;
    },
    { capture: true },
  );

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
    const index = stage.chapter().index;
    const offset = flow.place();
    const page = flow.page();
    if (isJumping || speaking?.isActive()) {
      pace.reset(index, offset);
      lastPagedSpot = page ? { chapter: index, page: page.at } : null;
    } else if (page) {
      if (!lastPagedSpot || lastPagedSpot.chapter !== index || lastPagedSpot.page !== page.at) {
        pace.advance(index, offset, true);
        lastPagedSpot = { chapter: index, page: page.at };
      }
    } else {
      lastPagedSpot = null;
      pace.advance(index, offset, false);
    }
    contents.follow(offset);
    marking.follow();
    speaking?.follow();
    immersion?.syncPeek();
    ruler?.sync();
    showPosition({ chapter: index, page, share: shareNow(), timeLeft: pace.format(index, offset) });
    clearTimeout(timer);
    timer = setTimeout(save, PAUSE);
  }

  function shareNow(): number {
    const { index } = stage.chapter();
    const isAtEnd = index === chapters.length - 1 && stage.flow().isAtEnd();
    return isAtEnd ? 1 : shareAt(index, stage.flow().place());
  }

  let saved: { chapter: string; offset: number } | undefined;

  /** Keeps the place, for the next visit and for the Back button. */
  function save(): void {
    clearTimeout(timer);
    const { index, text } = stage.chapter();
    const chapter = chapters[index]?.name ?? "";
    const offset = stage.flow().place();
    const progress = { chapter, offset, words: wordsAt(text.text, offset), share: shareNow(), at: Date.now() };
    // Hiding an idle tab must leave a newer place from another tab or device alone. Its Back entry stays local.
    if (saved?.chapter !== chapter || saved.offset !== offset) {
      saveProgress(name, progress);
      saved = progress;
    }
    const id = sharedHash || (offset === named.place ? named.id : "");
    changeHistory("replaceState", progress, writeAddress({ book: name, chapter, id }));
  }

  function clearSharedHash(): void {
    if (!sharedHash && !named.id.startsWith(NOTES_PREFIX)) return;
    sharedHash = "";
    if (named.id.startsWith(NOTES_PREFIX)) named = { id: "", place: 0 };
    save();
  }

  async function openSharedNotes(hash: string): Promise<void> {
    const decoded = await decodeSharedNotesHash(hash);
    // Yield to the next animation frame so panel layout never runs inside a ResizeObserver microtask checkpoint.
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    if (sharedHash !== hash) return;
    if (!decoded || !decoded.marks.length) {
      sharedHash = "";
      save();
      announce(status, t("readerSharedLinkUnreadable", "The shared notes link could not be read."));
      return;
    }
    const count = marking.showShared(decoded);
    panels.open(notesPanel.id);
    announce(
      status,
      tn("readerSharedMarksOpened", count, { one: "1 shared mark opened", other: "{count} shared marks opened" }),
    );
  }

  /** Shows a place, which can have an ID for the address. */
  function move(chapter: number, goal: Goal, id = "", isStep = false): void {
    const wasJumping = isJumping;
    if (!isStep) isJumping = true;
    try {
      stage.show(chapter, goal);
    } finally {
      isJumping = wasJumping;
    }
    named = { id, place: stage.flow().place() };
  }

  /** Goes to a place where the reader wants to be. */
  function go(chapter: number, goal: Goal, id = "", isStep = false): void {
    move(chapter, goal, id, isStep);
    save(); // A link such as "#fn:1" in the text adds to this address.
    speaking?.jump();
  }

  /** Goes to another part of the book. The Back button and jump-back chip lead back to this one. */
  function jump(chapter: number, goal: Goal, id = ""): void {
    if (!chapters[chapter]) return;
    const beforeChapter = stage.chapter().index;
    const beforeFlow = stage.flow();
    const beforeOffset = beforeFlow.place();
    const beforePage = beforeFlow.page()?.at ?? null;
    save();
    changeHistory("pushState", null);
    go(chapter, goal, id);
    const afterChapter = stage.chapter().index;
    const afterFlow = stage.flow();
    const afterOffset = afterFlow.place();
    const afterPage = afterFlow.page()?.at ?? null;
    const movedFar =
      afterChapter !== beforeChapter ||
      (beforePage !== null && afterPage !== null && afterPage !== beforePage) ||
      Math.abs(afterOffset - beforeOffset) >= 120;
    if (movedFar) {
      jumpBack.push({
        chapter: beforeChapter,
        offset: beforeOffset,
        title: chapters[beforeChapter]?.title ?? "",
        page: beforePage !== null ? beforePage + 1 : null,
      });
    }
  }

  function openNotes(words?: Point): void {
    speaking?.pause(); // Nobody can write and listen.
    panels.open(notesPanel.id);
    found = words;
  }

  /** The chapter on the page, and what is in view of it: a page, or a place in a text that scrolls. */
  function findSpot(): { chapter: number; spot: number } {
    const flow = stage.flow();
    return { chapter: stage.chapter().index, spot: flow.page()?.at ?? flow.place() };
  }

  /** Takes a step in the book, and says where it has led. The focus goes along from the text and from the bar. */
  function travel(step: () => void): void {
    const from = findSpot();
    step();
    const to = findSpot();
    const isNew = to.chapter !== from.chapter;
    if (isNew || to.spot !== from.spot) arrive(isNew, [bar, stagePart]);
  }

  /**
   * Says what is in view now. The focus goes there from these parts of the page, or when nothing has it. It stays in a
   * panel, and on the buttons that turn one page after the other.
   */
  function arrive(isNew: boolean, parts: HTMLElement[]): void {
    const { activeElement } = document;
    const isFree = activeElement === document.body || parts.some((part) => part.contains(activeElement));
    const block = !isTouch && isFree ? blockHere(stage.chapter(), stage.flow()) : undefined;
    if (block) standAt(block);
    const page = stage.flow().page();
    const title = isNew && chapters[stage.chapter().index]?.title;
    announce(
      status,
      [title, page && t("readerPageOf", "Page {current} of {total}", { current: page.at + 1, total: page.count })]
        .filter(Boolean)
        .join(", "),
    );
  }

  /** Goes where an entry of a panel leads. A panel that lies over the text makes way for it. */
  function followPanel({ chapter, from }: Point, isJump: boolean): void {
    const isUncovered = panels.uncover();
    travel(() => (isJump ? jump : go)(chapter, from));
    found = { chapter, from };
    if (isUncovered && !isTouch) standAt(blockAt(stage.chapter().text, from) ?? box);
  }

  /** Goes to a figure, table, code listing, or display equation from the contents panel. */
  function followAsset(chapter: number, target: string): void {
    const isUncovered = panels.uncover();
    travel(() => jump(chapter, { target }));
    const from = stage.flow().place();
    found = { chapter, from };
    if (isUncovered && !isTouch) standAt(blockAt(stage.chapter().text, from) ?? box);
  }

  /**
   * Where the reader goes on in the text when he closes a panel: at what he has found with it, or where he was before,
   * unless he has turned the page since. None when he was not in the text, or at a link that can have the focus again.
   */
  function blockWithoutPanel(before: HTMLElement | undefined): HTMLElement | undefined {
    if (isTouch) return undefined;
    const chapter = stage.chapter();
    const { index, text } = chapter;
    const flow = stage.flow();
    if (found?.chapter === index && flow.shows(found.from)) return blockAt(text, found.from);
    if (!before?.isConnected || before === box) return blockHere(chapter, flow);
    if (!box.contains(before)) return undefined;
    if (!flow.shows(before)) return blockHere(chapter, flow);
    return before.tabIndex < 0 ? before : undefined;
  }

  /** Turns a page. A text that scrolls has none, so this leads to another chapter. */
  function turn(by: 1 | -1): void {
    travel(() => {
      const next = stage.chapter().index + by;
      if (stage.turn(by) || !chapters[next]) return;
      if (stage.flow().page()) go(next, by > 0 ? "start" : "end", "", by > 0);
      else jump(next, "start");
    });
  }

  /** Goes to the start of the next chapter or of the last one. */
  function turnChapter(by: 1 | -1): void {
    travel(() => jump(stage.chapter().index + by, "start"));
  }

  /** Opens the options, or closes them. A footnote or a menu that has the focus closes before they open. */
  function toggleOptions(): void {
    const sheet = byId("reader-options");
    if (!sheet?.contains(document.activeElement)) leavePopover();
    sheet?.togglePopover();
  }

  function followLink(event: MouseEvent): void {
    if (event.defaultPrevented) return;
    const link = isPlainClick(event) && (event.target as Element).closest<HTMLAnchorElement>("a[href]");
    const address = link ? readAddress(link.href) : null;
    const chapter = address?.book === name ? chapterCalled(address.chapter) : -1;
    if (!address || chapter < 0) return; // Leads out of the book.
    event.preventDefault();
    marking.showLinked(undefined);
    panels.uncover();
    jump(chapter, address.id ? { id: address.id } : "start", address.id);
    const { article } = stage.chapter();
    if (!isTouch) focusOn(elementIn(article, address.id) ?? article.querySelector("h1") ?? box);
  }

  function chapterCalled(wanted: string): number {
    return chapters.findIndex((chapter) => chapter.name === wanted);
  }

  /** Shows the place that the history or the address names, or else the one that the reader has left last. */
  function restore(): boolean {
    const { chapter = "", id = "" } = readAddress(location.href) ?? {};
    const index = chapterCalled(chapter);
    const isNotes = id.startsWith(NOTES_PREFIX);
    if (!isNotes && sharedHash) {
      sharedHash = "";
      marking.clearShared();
    }
    if (id.startsWith(QUOTE_PREFIX)) {
      const anchor = decodeQuoteHash(id);
      const linked = anchor ? findQuoteInBook(texts, index, anchor) : undefined;
      if (linked) {
        go(linked.chapter, linked.from, id);
        marking.showLinked(linked);
        if (!isTouch) standAt(blockAt(stage.chapter().text, linked.from) ?? box);
        announce(status, t("readerLinkedPassageShown", "Linked passage shown"));
        return true;
      }
      const fallback = Math.max(index, 0);
      go(fallback, "start", "");
      marking.showLinked(undefined);
      announce(status, t("readerLinkedWordsGone", "The linked words are no longer in this book."));
      return true;
    }
    const elementId = isNotes ? "" : id;
    const needOpenShared = isNotes && id !== sharedHash;
    if (isNotes) sharedHash = id;
    let kept = asProgress(history.state);
    if (!kept && !elementId) {
      const last = readProgress(name);
      if (index < 0 || last?.chapter === chapter) kept = last;
    }
    if (kept && chapterCalled(kept.chapter) >= 0) go(chapterCalled(kept.chapter), kept, elementId);
    else go(Math.max(index, 0), elementId ? { id: elementId } : "start", elementId);
    marking.showLinked(undefined);
    if (isNotes) {
      if (needOpenShared) void openSharedNotes(id);
      return true;
    }
    return false;
  }

  history.scrollRestoration = "manual";
  if (!restore()) arrive(true, [stagePart]);
  window.addEventListener("popstate", () => {
    jumpBack.drop();
    travel(() => void restore());
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      pace.pause();
      save();
    } else {
      pace.resume();
    }
  });
  frame.addEventListener("click", followLink);
  partOf(frame, "skip").addEventListener("click", () => standAt(blockHere(stage.chapter(), stage.flow()) ?? box));
  partOf(frame, "print").addEventListener("click", () => window.print());
  mountPrintBook(frame, { book, name, cover, highlights: marking.highlights, typeset });
  mountKeys({
    "/": () => panels.open(searchPanel.id),
    c: () => panels.toggle(contentsPanel.id),
    m: () => panels.toggle(notesPanel.id),
    b: marking.bookmark,
    h: () => marking.highlight(),
    "1": () => marking.highlight("green"),
    "2": () => marking.highlight("yellow"),
    "3": () => marking.highlight("blue"),
    "4": () => marking.highlight("pink"),
    a: marking.write,
    f: marking.makeCard,
    v: marking.openReview,
    r: () => {
      speaking?.toggle();
      immersion?.syncPeek();
    },
    o: toggleOptions,
    n: () => turnChapter(1),
    p: () => turnChapter(-1),
    "+": () => options.resize(1),
    "=": () => options.resize(1), // The same key without Shift.
    "-": () => options.resize(-1),
    g: () => ruler?.toggle(),
    z: () => immersion?.toggle(),
    "[": () => ruler?.nudge(-1),
    "]": () => ruler?.nudge(1),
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
