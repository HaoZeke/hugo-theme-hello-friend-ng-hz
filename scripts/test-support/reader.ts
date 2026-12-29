// The page of the reader with every part that its scripts look for, and a layout for the text in it.

import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { type ChapterText, type Piece, readText } from "../../assets/js/lib/reader/text.ts";
import { bookFiles, type TestChapter, zip } from "./epub.ts";
import { answerFetches, type Fetched } from "./network.ts";
import { find, openPage, settle, type TestPage, until } from "./page.ts";
import { addPopovers } from "./popover.ts";

const SITE = "https://example.com";

const book = (name: string, title: string, minutes = 10): string =>
  `<li data-reader-book="${name}" data-title="${title}" data-epub="/epub/series-${name}.epub" data-posts="/series/${name}/" data-minutes="${minutes}">
    <a href="?book=${name}">${title}</a> <span data-reader-progress hidden></span>
    <ul data-reader-badges hidden></ul>
    <button type="button" data-reader-offline-book hidden>Keep offline</button>
  </li>`;

/** The parts of layouts/_default/reader.html and of its partials that the scripts work with. */
export const READER_PAGE = `
  <button id="toggleTheme">Theme</button>
  <div data-reader-shelf>
    <p data-reader-unknown hidden>This book is not here.</p>
    <div data-reader-cards-shelf hidden>
      <p data-reader-cards-shelf-summary></p>
      <button data-reader-cards-shelf-review>Review flashcards</button>
      <button data-reader-cards-shelf-export>Export for Anki</button>
    </div>
    <p role="status" data-reader-cards-status></p>
    <section data-reader-shelf-search hidden>
      <form role="search">
        <label for="reader-shelf-query">Search all books</label>
        <input id="reader-shelf-query" type="search" data-reader-shelf-query>
        <button type="button" data-reader-shelf-clear hidden>Clear</button>
      </form>
      <p role="status" data-reader-shelf-count></p>
      <ol role="list" data-reader-shelf-results hidden></ol>
    </section>
    <div data-reader-shelf-controls hidden>
      <div role="group" aria-label="Filter books">
        <button type="button" data-reader-shelf-filter="all" aria-pressed="true">All</button>
        <button type="button" data-reader-shelf-filter="reading" aria-pressed="false">Reading</button>
        <button type="button" data-reader-shelf-filter="unread" aria-pressed="false">Unread</button>
        <button type="button" data-reader-shelf-filter="annotated" aria-pressed="false">Annotated</button>
      </div>
      <select data-reader-shelf-sort>
        <option value="recent">Recent</option>
        <option value="alpha">Title (A–Z)</option>
        <option value="length">Length</option>
      </select>
    </div>
    <p role="status" data-reader-shelf-filter-empty hidden></p>
    <p role="status" data-reader-shelf-status></p>
    <ul>${book("physics", "Physics", 30)}${book("music", "Music", 12)}${book("art", "Art", 45)}</ul>
  </div>
  <div data-reader data-state="loading" data-site-origin="${SITE}/">
    <div data-reader-bar>
      <button data-reader-skip>Skip to the text</button>
      <button aria-controls="reader-contents" aria-expanded="false">Contents</button>
      <button aria-controls="reader-search" aria-expanded="false">Search</button>
      <button aria-controls="reader-notes" aria-expanded="false">Notes</button>
      <p><span data-reader-title></span> <span data-reader-chapter></span></p>
      <button aria-expanded="false" data-reader-aloud hidden>Read aloud</button>
      <button aria-pressed="false" data-reader-bookmark>Bookmark</button>
      <button aria-pressed="false" data-reader-immerse>Distraction-free</button>
      <button popovertarget="reader-options">Options</button>
      <button popovertarget="reader-menu">More</button>
    </div>
    <div class="reader__body">
      <aside id="reader-contents" tabindex="-1" data-reader-contents hidden>
        <button data-reader-close>Close the contents</button>
        <div role="tablist" aria-label="Contents views" data-reader-contents-tabs hidden></div>
        <div data-reader-entries></div>
      </aside>
      <aside id="reader-search" tabindex="-1" data-reader-search hidden>
        <button data-reader-close>Close the search</button>
        <form><input type="search" data-reader-query></form>
        <p data-reader-count></p>
        <ol data-reader-matches></ol>
      </aside>
      <aside id="reader-notes" tabindex="-1" data-reader-notes hidden>
        <button data-reader-close>Close the notes</button>
        <p data-reader-unkept hidden>This browser refuses to keep your notes.</p>
        <p data-reader-passing hidden>This browser can delete your notes.</p>
        <details>
          <summary>Save your notes, or take them to another device</summary>
          <button data-reader-save>Save as a file</button>
          <button data-reader-open>Open a file</button>
          <input type="file" data-reader-file hidden>
          <p data-reader-filed></p>
          <button data-reader-there hidden></button>
        </details>
        <section data-reader-cards-panel>
          <p data-reader-cards-count></p>
          <button data-reader-cards-new>New card</button>
          <button data-reader-cards-review hidden>Review</button>
          <button data-reader-cards-export hidden>Export for Anki</button>
          <details data-reader-cards-fold hidden>
            <summary>Cards in this book</summary>
            <ol data-reader-cards-list></ol>
          </details>
        </section>
        <details>
          <summary>Name the highlight colors</summary>
          <label>Green <input type="text" maxlength="40" data-reader-color-name="green"></label>
          <label>Yellow <input type="text" maxlength="40" data-reader-color-name="yellow"></label>
          <label>Blue <input type="text" maxlength="40" data-reader-color-name="blue"></label>
          <label>Pink <input type="text" maxlength="40" data-reader-color-name="pink"></label>
        </details>
        <div data-reader-filter-bar hidden>
          <label for="reader-notes-filter">Show</label>
          <select id="reader-notes-filter" data-reader-filter>
            <option value="all">All</option>
            <option value="green">Green</option>
            <option value="yellow">Yellow</option>
            <option value="blue">Blue</option>
            <option value="pink">Pink</option>
            <option value="page">Bookmarks</option>
          </select>
          <input id="reader-notes-search" type="search" data-reader-notes-search>
        </div>
        <p data-reader-filter-empty hidden>No marks in this view.</p>
        <section data-reader-shared hidden>
          <h3 data-reader-shared-title></h3>
          <button data-reader-shared-add>Add all to my notes</button>
          <button data-reader-shared-dismiss>Dismiss</button>
          <ol data-reader-shared-list></ol>
        </section>
        <ol data-reader-marks></ol>
        <button data-reader-copy data-label-all="Copy all as Markdown" data-label-shown="Copy shown as Markdown" hidden>Copy all as Markdown</button>
        <button data-reader-download-md data-label-all="Download .md" data-label-shown="Download shown .md" hidden>Download .md</button>
        <button data-reader-share hidden>Copy link to notes</button>
        <details data-reader-exports hidden>
          <summary>More export formats</summary>
          <button type="button" data-reader-export-obsidian>For Obsidian (.md)</button>
          <button type="button" data-reader-export-readwise>For Readwise (.csv)</button>
          <button type="button" data-reader-export-w3c>W3C Annotations (.jsonld)</button>
        </details>
      </aside>
      <div data-reader-stage>
        <div tabindex="-1" data-reader-view>
          <div class="post-content" tabindex="-1" data-reader-text>Opening the book</div>
        </div>
        <div aria-hidden="true" data-reader-ruler hidden></div>
        <div role="region" aria-label="Jump back" data-reader-jump-back hidden>
          <button type="button" data-reader-jump-back-go></button>
          <button type="button" aria-label="Dismiss jump back" data-reader-jump-back-dismiss>&times;</button>
        </div>
      </div>
    </div>
    <div class="post-content" data-reader-print-root hidden></div>
    <p data-reader-reason></p>
    <button data-reader-retry>Try again</button>
    <div data-reader-foot>
      <div data-reader-voice hidden>
        <button data-reader-sentence-back>Previous sentence</button>
        <button aria-pressed="false" data-reader-play>Play</button>
        <button data-reader-sentence-next>Next sentence</button>
        <select name="rate" data-reader-speed>
          <option value="0.75">0.75</option>
          <option value="1" selected>1</option>
          <option value="1.5">1.5</option>
        </select>
        <select name="voice" data-reader-voices hidden><option value="">Usual voice</option></select>
        <select name="sleep" data-reader-sleep>
          <option value="">Sleep: off</option>
          <option value="chapter">End of chapter</option>
          <option value="15">15 min</option>
          <option value="30">30 min</option>
          <option value="45">45 min</option>
        </select>
        <button data-reader-stop>Stop reading aloud</button>
        <p data-reader-said></p>
      </div>
      <div data-reader-line>
        <button data-reader-back></button>
        <p data-reader-place></p>
        <input type="range" min="0" max="1000" value="0" data-reader-slider>
        <button data-reader-next></button>
      </div>
    </div>
    <div data-reader-marker hidden>
      <p data-reader-marked-note hidden></p>
      <div role="group" aria-label="Highlight color">
        <button data-reader-color="green" aria-pressed="false"><span class="screen-reader-text">Green</span></button>
        <button data-reader-color="yellow" aria-pressed="false"><span class="screen-reader-text">Yellow</span></button>
        <button data-reader-color="blue" aria-pressed="false"><span class="screen-reader-text">Blue</span></button>
        <button data-reader-color="pink" aria-pressed="false"><span class="screen-reader-text">Pink</span></button>
      </div>
      <button data-reader-highlight>Highlight</button>
      <button data-reader-remove hidden>Remove the highlight</button>
      <button data-reader-write>Note</button>
      <button data-reader-make-card>Card</button>
      <button data-reader-copy-link>Copy link</button>
      <button data-reader-copy-source>Copy with source</button>
      <a data-reader-lookup hidden>Look up</a>
      <button data-reader-listen hidden>Read aloud</button>
    </div>
    <div id="reader-options" role="dialog" tabindex="-1" popover>
      <form><input type="checkbox" data-reader-theme></form>
      <form data-reader-form>
        <output for="reader-size"></output>
        <input id="reader-size" type="range" name="size" min="80" max="220" step="10" value="100" autofocus>
        <input type="radio" name="flow" value="pages" checked>
        <input type="radio" name="flow" value="scroll">
        <fieldset data-reader-pages-only>
          <input type="radio" name="columns" value="auto" checked>
          <input type="radio" name="columns" value="one">
          <input type="radio" name="columns" value="two">
        </fieldset>
        <input type="radio" name="paragraphs" value="tight">
        <input type="radio" name="paragraphs" value="normal" checked>
        <input type="radio" name="paragraphs" value="loose">
        <input type="checkbox" name="hyphens">
        <input type="checkbox" name="ruler">
        <button type="reset">Back to the usual look</button>
      </form>
    </div>
    <div id="reader-menu" role="dialog" tabindex="-1" popover>
      <button aria-expanded="false" data-reader-aloud hidden>Read aloud</button>
      <button aria-pressed="false" data-reader-immerse>Distraction-free</button>
      <button aria-pressed="false" data-reader-fullscreen hidden>Fullscreen</button>
      <a href="/read/" data-reader-epub autofocus>Download as EPUB</a>
      <a href="/read/" data-reader-posts>Read the posts</a>
      <button data-reader-cite-open>Cite this chapter</button>
      <button data-reader-menu-review>Review flashcards</button>
      <button data-reader-print>Print this chapter</button>
      <button data-reader-print-book>Print whole book</button>
    </div>
    <dialog data-reader-cite>
      <button data-dialog-close>Close the citation</button>
      <div data-reader-citation></div>
    </dialog>
    <span data-reader-status></span>
    <template data-reader-math></template>
  </div>
  <dialog id="reader-card-dialog" data-reader-card-dialog>
    <h2 data-reader-card-dialog-title>New flashcard</h2>
    <button data-dialog-close>Close flashcard editor</button>
    <form data-reader-card-form novalidate>
      <p data-reader-card-context hidden></p>
      <textarea name="front" data-reader-card-front></textarea>
      <textarea name="back" data-reader-card-back></textarea>
      <p role="alert" data-reader-card-error hidden></p>
      <button type="submit" data-reader-card-save>Save card</button>
      <button type="button" data-reader-card-swap>Swap front and back</button>
      <button type="button" data-reader-card-delete hidden>Delete card</button>
      <button type="button" data-dialog-close>Cancel</button>
    </form>
  </dialog>
  <dialog id="reader-review-dialog" data-reader-review-dialog>
    <button data-dialog-close>Close flashcard review</button>
    <select data-reader-review-book><option value="">All books</option></select>
    <p data-reader-review-progress></p>
    <div data-reader-review-card hidden>
      <p data-reader-review-meta></p>
      <p data-reader-review-front></p>
      <button type="button" data-reader-review-show>Show answer</button>
      <div data-reader-review-answer hidden>
        <p data-reader-review-back></p>
        <button type="button" data-reader-rate="1">Again <span data-reader-rate-due="1"></span></button>
        <button type="button" data-reader-rate="2">Hard <span data-reader-rate-due="2"></span></button>
        <button type="button" data-reader-rate="3">Good <span data-reader-rate-due="3"></span></button>
        <button type="button" data-reader-rate="4">Easy <span data-reader-rate-due="4"></span></button>
      </div>
      <button type="button" data-reader-review-edit>Edit card</button>
      <button type="button" data-reader-review-export>Export for Anki</button>
    </div>
    <div data-reader-review-done hidden>
      <p data-reader-review-done-title></p>
      <p data-reader-review-done-detail></p>
      <button type="button" data-reader-review-ahead hidden>Practice ahead</button>
      <button type="button" data-reader-review-new hidden>New card</button>
      <button type="button" data-reader-review-export-done hidden>Export for Anki</button>
      <button type="button" data-dialog-close data-reader-review-done-close>Close</button>
    </div>
    <p role="status" data-reader-review-status></p>
  </dialog>`;

/** The parts of the page that a text stands in. */
export const frameOf = () => ({
  bar: find("[data-reader-bar]"),
  view: find("[data-reader-view]"),
  text: find("[data-reader-text]"),
  foot: find("[data-reader-foot]"),
});

/**
 * The layout of setInLines, in pixels: how high a line and the bar are, how wide a page is and how many
 * lines it has, and the size of the buttons beside selected words.
 */
export const LINE = 20;
export const BAR = 50;
export const PAGE = { width: 300, lines: 5 };
export const MARKER = { width: 120, height: 30 };

/** A text of so many lines. Each one has ten characters and begins with its number. */
export const linesOf = (count: number): string =>
  Array.from({ length: count }, (_, line) => `${String(line).padStart(4, "0")} text `).join("");

/**
 * Sets the text of the reader in lines of ten characters. There are fewer when the reader has chosen
 * larger letters, and half as many beside a panel that takes room from the text. Five lines are a page,
 * when the frame says that the text stands in pages. No page cuts a figure in two, or parts a heading from
 * the box below its words. Each page begins so many pixels after the one before. Returns a function that
 * gives the text of the page in view, or of the lines that the window has room for.
 */
export function setInLines(step = PAGE.width, panelsTakeRoom = false): () => string {
  const frame = find("[data-reader]");
  const { bar, view, text: box, foot } = frameOf();
  const root = document.documentElement;

  const isPaged = (): boolean => frame.dataset.flow === "pages";
  const panels = panelsTakeRoom ? [...frame.querySelectorAll("aside")] : [];
  const share = (): number => (panels.some(({ hidden }) => !hidden) ? 0.5 : 1);
  const lettersInLine = (): number =>
    Math.floor((10 * share()) / (Number(frame.style.getPropertyValue("--reader-size")) || 1));
  if (panelsTakeRoom) Object.defineProperty(view, "clientWidth", { get: () => PAGE.width * share() });
  const lineAt = (offset: number): number => Math.floor(offset / lettersInLine());
  /** The word before the number of a footnote. The text leaves the number out, but it stands in the same line. */
  const wordBefore = (node: Node, pieces: readonly Piece[]): Piece | undefined => {
    if (!(node as Element).matches?.(".footnote-popover__btn")) return undefined;
    return pieces.filter((piece) => node.compareDocumentPosition(piece.node) & Node.DOCUMENT_POSITION_PRECEDING).at(-1);
  };
  /** The first line of an element, or of a part of the text in one node, and how many lines it has. */
  const linesIn = (node: Node, from = 0, to?: number): { first: number; count: number } => {
    const { pieces } = readText(box);
    const inside = pieces.filter((piece) => piece.node === node || node.contains(piece.node));
    const [piece] = inside;
    if (!piece) {
      const word = wordBefore(node, pieces);
      return word ? { first: lineAt(word.end - 1), count: 1 } : { first: 0, count: 0 };
    }
    const end = to === undefined ? (inside.at(-1) ?? piece).end : piece.start + to;
    const first = lineAt(piece.start + from);
    return { first, count: lineAt(end - 1) - first + 1 };
  };
  /** The lines that have to stand on one page. */
  const findWholes = (): { first: number; count: number }[] =>
    [...box.querySelectorAll<HTMLElement>("[style]")].flatMap((element) => {
      const isWhole = ["break-inside", "--inside"].some((name) => element.style.getPropertyValue(name) === "avoid");
      if (!isWhole) return [];
      const below = Number.parseFloat(element.style.getPropertyValue("--below")) || 0;
      const { first, count } = linesIn(element);
      return { first, count: count + below / LINE };
    });
  /** The row of every line. The last rows of a page stay empty when they have no room for such lines. */
  const findRows = (): number[] => {
    const wholes = isPaged() ? findWholes() : [];
    let next = 0;
    return Array.from({ length: lineAt(readText(box).text.length - 1) + 1 }, (_, line) => {
      const needed = Math.max(0, ...wholes.filter(({ first }) => first === line).map(({ count }) => count));
      const used = next % PAGE.lines;
      if (used && used + needed > PAGE.lines) next += PAGE.lines - used;
      next += 1;
      return next - 1;
    });
  };
  const boxOfRow = (row: number): DOMRect => {
    const page = isPaged() ? Math.floor(row / PAGE.lines) : 0;
    const shift = Number.parseFloat(box.style.insetInlineStart) || 0;
    const left = page * step - view.scrollLeft + shift;
    const top = BAR + (isPaged() ? row % PAGE.lines : row) * LINE - root.scrollTop;
    return { left, right: left + PAGE.width, width: PAGE.width, top, bottom: top + LINE, height: LINE } as DOMRect;
  };
  const boxesOf = (node: Node, from?: number, to?: number): DOMRect[] => {
    const { first, count } = linesIn(node, from, to);
    return findRows().slice(first, first + count).map(boxOfRow);
  };
  const countRows = (): number => (findRows().at(-1) ?? -1) + 1;

  Object.assign(Range.prototype, {
    getClientRects(this: Range) {
      return boxesOf(this.startContainer, this.startOffset, this.endOffset);
    },
  });
  Object.assign(Element.prototype, {
    getClientRects(this: Element) {
      if (this === box) return [new DOMRect(0, BAR, PAGE.width, PAGE.lines * LINE)];
      // One box for each page that has a part of the element.
      const lines = boxesOf(this);
      return [...new Set(lines.map(({ left }) => left))].map((left) => {
        const here = lines.filter((line) => line.left === left);
        const height = here.length * LINE;
        const top = here[0]?.top ?? 0;
        return { ...here[0], bottom: top + height, height };
      });
    },
    getBoundingClientRect(this: Element) {
      if (this === bar) return { top: 0, bottom: BAR };
      if (this === foot) return { top: BAR + PAGE.lines * LINE };
      if (this === view) return { left: 0, width: PAGE.width };
      if (this.matches("[data-reader-marker]")) return MARKER;
      // The box of the text is as wide as a page, also when it has no words.
      const width = this === box ? PAGE.width : 0;
      return boxesOf(this)[0] ?? { left: 0, right: width, width, top: 0, bottom: 0, height: 0 };
    },
  });

  Object.defineProperty(view, "scrollWidth", {
    get: () => (isPaged() ? Math.ceil(countRows() / PAGE.lines) - 1 : 0) * step + PAGE.width,
  });
  Object.defineProperty(root, "scrollHeight", { get: () => BAR + (isPaged() ? PAGE.lines : countRows()) * LINE });
  Object.assign(window, { innerHeight: BAR + PAGE.lines * LINE });

  // A browser stops at the ends, and the event follows later.
  const scroll = (element: Element, events: EventTarget, { left = 0, top = 0 }: ScrollToOptions): void => {
    element.scrollLeft = Math.max(0, Math.min(left, view.scrollWidth - PAGE.width));
    element.scrollTop = Math.max(0, Math.min(top, root.scrollHeight - window.innerHeight));
    setImmediate(() => events.dispatchEvent(new Event("scroll")));
  };
  Object.assign(view, { scrollTo: (to: ScrollToOptions) => scroll(view, view, to) });
  Object.assign(window, {
    scrollTo: (to: ScrollToOptions) => scroll(root, window, to),
    scrollBy: ({ top = 0 }: ScrollToOptions) => scroll(root, window, { top: root.scrollTop + top }),
  });

  return () => {
    const first = isPaged() ? (view.scrollLeft / step) * PAGE.lines : Math.ceil(root.scrollTop / LINE);
    const { text } = readText(box);
    const letters = lettersInLine();
    let words = "";
    for (const [line, row] of findRows().entries()) {
      if (row >= first && row < first + PAGE.lines) words += text.slice(line * letters, (line + 1) * letters);
    }
    return words;
  };
}

/** happy-dom cannot color parts of a text. Returns a function that gives the words that have a color. */
export function addHighlights(t: TestContext): (name: string) => string[] {
  class Highlight extends Set<Range> {
    constructor(...ranges: Range[]) {
      super(ranges);
    }
  }
  const highlights = new Map<string, Set<Range>>();
  t.after(() => ["Highlight", "CSS"].forEach((name) => Reflect.deleteProperty(globalThis, name)));
  Object.assign(window, { Highlight });
  Object.assign(globalThis, { Highlight, CSS: { highlights } });
  return (name) => [...(highlights.get(name) ?? [])].map(String);
}

/** Selects words in the chapter on the page. */
export function selectWords(words: string): void {
  for (const { node } of readText(find("[data-reader-text] > article")).pieces) {
    const at = node.textContent?.indexOf(words) ?? -1;
    if (at >= 0) return getSelection()?.setBaseAndExtent(node, at, node, at + words.length);
  }
  assert.fail(`The chapter does not have "${words}"`);
}

export function point(type: string, target: Element, pointerType = "mouse"): void {
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType }));
}

/** Selects words as the reader does it with the mouse or a finger. The buttons for them stand beside them then. */
export function select(t: TestContext, words: string, pointerType?: string): void {
  const { text } = frameOf();
  point("pointerdown", text, pointerType);
  selectWords(words);
  point("pointerup", text, pointerType);
  t.mock.timers.tick(250);
}

/** Puts a chapter into the reader, and returns its text. */
export function showChapter(markup: string): ChapterText {
  const { text } = frameOf();
  text.innerHTML = `<article>${markup}</article>`;
  return readText(find("article", text));
}

export interface OpenReader extends TestPage {
  requests: Fetched[];
  /** The popover that is open. */
  popover(): HTMLElement | undefined;
  /** The text of the page in view. */
  inView(): string;
  /** The words that have the color with this name. */
  colored(name: string): string[];
}

export interface Visit {
  /** What stands behind the address of the page. */
  query?: string;
  /** What the browser has kept about this book: the place that the reader has left, and his marks. */
  kept?: string;
  marks?: string;
  answer?: () => Response;
  /** Whether the text has shorter lines beside an open panel. */
  panelsTakeRoom?: boolean;
  /** Runs before the scripts of the page, and adds what else the browser has. */
  prepare?: () => void;
}

/**
 * Opens a book on the page of the reader. Without an answer, the server sends a book with these
 * chapters. The test turns the clock, so that nothing of it is left for the next one.
 */
export async function openReader(
  t: TestContext,
  chapters: TestChapter[],
  { query = "?book=physics", kept, marks, answer, panelsTakeRoom, prepare }: Visit = {},
): Promise<OpenReader> {
  const page = openPage(t, READER_PAGE, `${SITE}/read/${query}`);
  if (kept) localStorage.setItem("hf-book:physics", kept);
  if (marks) localStorage.setItem("hf-marks:physics", marks);
  t.mock.timers.reset();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  document.title = "Read :: Example — A site";
  const popover = addPopovers(t);
  const requests = answerFetches(t, answer ?? (() => new Response(zip(bookFiles("Physics", chapters)))));
  const inView = setInLines(PAGE.width, panelsTakeRoom);
  const colored = addHighlights(t);
  prepare?.();
  await page.run("reader-init.ts");
  await page.run("reader.ts");
  // Without a book in the address, the page shows its shelf.
  if (document.documentElement.dataset.reading !== undefined) {
    await until(() => find("[data-reader]").dataset.state !== "loading");
  }
  await settle();
  return { ...page, requests, popover, inView, colored };
}
