// The file that takes the notes on a book to another device or program: how it describes the places of a
// book and finds them again, what is in it, and the buttons that write and open it.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { readAnnotations, writeAnnotations } from "../assets/js/lib/reader/annotations.ts";
import { loadBook, openOriginals } from "../assets/js/lib/reader/book.ts";
import { lettersIn } from "../assets/js/lib/reader/letters.ts";
import { idOf, keepMarks, type Mark } from "../assets/js/lib/reader/marks.ts";
import { openSelectors, type Place, type Selector } from "../assets/js/lib/reader/selectors.ts";
import { readText } from "../assets/js/lib/reader/text.ts";
import { uuidFor } from "../assets/js/lib/uuid.ts";
import { textInZip } from "../assets/js/lib/zip.ts";
import { bookFiles, type TestChapter, zip } from "./test-support/epub.ts";
import { answerFetches } from "./test-support/network.ts";
import { click, find, openPage, press, setBrowser, settle, textsOf, type, until } from "./test-support/page.ts";
import { linesOf, openReader, type Visit } from "./test-support/reader.ts";

const SITE = "https://example.com";
const { createObjectURL } = URL;

/** A chapter with what a page shows in another way than the file: numbers, a note, a formula and line breaks. */
const HEAT = `<p>Warm <em>air</em>
  rises.<sup class="footnote-ref">1</sup> Cold air 🧊 sinks.</p>
  <h2 id="sun">The sun</h2><p>It has \\(a \\lt b\\) spots. Warm air rises again.</p>
  <pre><code><span class="ln">1</span>  <span class="cl">if hot:
</span><span class="ln">2</span>  <span class="cl">    melt()
</span></code></pre>`;
const LIGHT = "<p>Light is a wave. It is also a particle, and nobody can say why that is so.</p>";

const chaptersOf = (bodies: Record<string, string>): TestChapter[] =>
  Object.entries(bodies).map(([name, body]) => ({ post: `${SITE}/posts/${name.toLowerCase()}/`, title: name, body }));

/** Opens a book with these chapters, and has shorter ways to name its places. */
async function openText(t: TestContext, bodies: Record<string, string> = { Heat: HEAT, Light: LIGHT }) {
  openPage(t, "", `${SITE}/read/?book=physics`);
  answerFetches(t, () => new Response(zip(bookFiles("Physics", chaptersOf(bodies)))));
  const book = await loadBook(`${SITE}/epub/series-physics.epub`, "physics", new Set([SITE]));
  const texts = book.chapters.map(({ content }) => readText(content).text);
  const originals = await openOriginals(book);
  const selectors = openSelectors(originals, texts);
  const placeOf = (words: string, chapter = 0): Place => {
    const from = texts[chapter]?.indexOf(words) ?? -1;
    assert.ok(from >= 0, `The chapter does not have "${words}"`);
    return { chapter, from, to: from + words.length };
  };
  const wordsAt = (place: Place | undefined): string | undefined =>
    place && texts[place.chapter]?.slice(place.from, place.to);
  return { book, name: "physics", texts, originals, selectors, placeOf, wordsAt };
}

/** The selector of this type. */
function only(selectors: readonly Selector[], type: string): Selector {
  const found = selectors.filter((selector) => selector.type === type);
  assert.equal(found.length, 1, type);
  return found[0] ?? {};
}

function quote(exact: string, prefix = "", suffix = ""): Selector {
  return { type: "TextQuoteSelector", exact, prefix, suffix };
}

test("a name is the same for the same thing, and only for that", () => {
  assert.equal(uuidFor(0, "a"), "urn:uuid:00000000-0000-8af6-a3dc-dc4c8601ec8c");
  assert.equal(uuidFor(1_766_700_000_000, "Grüße"), uuidFor(1_766_700_000_000, "Grüße"));
  const names = Array.from({ length: 2000 }, (_, index) => uuidFor(index % 2, `physics ${index >> 1}`));
  assert.equal(new Set(names).size, 2000);
  for (const name of names) assert.match(name, /^urn:uuid:[\da-f]{8}-[\da-f]{4}-8[\da-f]{3}-a[\da-f]{3}-[\da-f]{12}$/);
});

test("a place is found by its letters, whatever stands between them", () => {
  const one = "The heat\nof the sun. A \uFFFC. The heat of the moon. The heat.";
  const other = lettersIn("Of heat: the  heat of the\n sun. A . The\u00a0heat of the moon.\nThe heat.");
  const find = (words: string, from = 0): string | undefined => {
    const at = one.indexOf(words, from);
    const found = other.find(lettersIn(one).spotAt({ from: at, to: at + words.length }));
    return found && `${found.from}-${found.to}`;
  };
  assert.equal(find("The heat of"), "36-47");
  assert.equal(find("The heat."), "58-67");
  assert.equal(find("sun"), "27-30");
  assert.equal(find("A \uFFFC"), "32-33");
  assert.equal(find("\uFFFC"), undefined);
  assert.equal(find("The heat\nof the sun"), undefined, "a small letter is another one");
});

test("of several places with the same letters, the one with the same surroundings counts, then the nearest", () => {
  const letters = lettersIn("one two. two three. two. two.");
  const find = (before: string, after: string, near: number): number | undefined =>
    letters.find({ words: "two", before, after, near })?.from;
  assert.equal(find("", "", 0), 4);
  assert.equal(find("", "", 17), 20);
  assert.equal(find("", "three", 22), 9);
  assert.equal(find("one", "", 22), 4);
});

test("the selectors of a place name it in the file, as other programs count", async (t) => {
  const { originals, selectors, placeOf } = await openText(t);
  const body = originals[0]?.querySelector("body");
  const whole = [...(body?.textContent ?? "")];
  const describe = (words: string) => {
    const described = selectors.describe(placeOf(words));
    assert.deepEqual(described.map(({ type }) => type), [
      "CssSelector",
      "TextPositionSelector",
      "TextQuoteSelector",
      "ProgressionSelector",
    ]);
    const { exact, prefix, suffix } = only(described, "TextQuoteSelector");
    const { start, end } = only(described, "TextPositionSelector");
    const [from, to] = [Number(start), Number(end)];
    assert.equal(whole.slice(from, to).join(""), exact);
    assert.equal(whole.slice(from - 32, from).join(""), prefix);
    assert.equal(whole.slice(to, to + 32).join(""), suffix);
    return { exact, css: only(described, "CssSelector") };
  };

  const path = "body > article:nth-child(1) > div:nth-child(2)";
  assert.deepEqual(describe("air"), {
    exact: "air",
    css: {
      type: "CssSelector",
      value: `${path} > p:nth-child(1) > em:nth-child(1)`,
      refinedBy: { type: "TextPositionSelector", start: 0, end: 3 },
    },
  });
  assert.deepEqual(describe("sinks"), {
    exact: "sinks",
    css: {
      type: "CssSelector",
      value: `${path} > p:nth-child(1)`,
      refinedBy: { type: "TextPositionSelector", start: 30, end: 35 },
    },
  });
  assert.equal(describe("air\n  rises. Cold").exact, "air\n  rises.1 Cold");
  assert.equal(describe("spots").css.value, `${path} > p:nth-child(3)`);
  assert.equal(describe("hot:\n    melt()").exact, "hot:\n2      melt()");
});

test("each selector alone leads back to the place", async (t) => {
  const { selectors, placeOf, wordsAt } = await openText(t);
  const all = ["air", "sinks", "rises. Cold", "\\(a \\lt b\\) spots", "Warm air rises again", "hot:\n    melt"];
  for (const words of all) {
    const place = placeOf(words);
    for (const selector of selectors.describe(place)) {
      const name = `${words}: ${selector.type}`;
      // How far the reader is in a chapter does not say which words he has marked.
      const expected = selector.type === "ProgressionSelector" ? undefined : place;
      assert.deepEqual(selectors.find(0, [selector], false), expected, name);
      assert.deepEqual(selectors.find(0, [selector], true), { ...place, to: place.from }, name);
    }
  }
  const part = { type: "FragmentSelector", value: "sun" };
  assert.equal(wordsAt(selectors.find(0, [part], false)), "The sun");
  const inPart = { ...part, refinedBy: { type: "TextPositionSelector", start: 4, end: 7 } };
  assert.equal(wordsAt(selectors.find(0, [inPart], false)), "sun");
});

test("the words of a quote count more than a number, and lead to a chapter that has moved", async (t) => {
  const old = await openText(t);
  const particle = old.selectors.describe(old.placeOf("a particle", 1));
  const again = old.selectors.describe(old.placeOf("Warm air rises again"));
  const added = "<p>Warm air rises. This was added at the start, with 🧊 and all.</p>";
  const { selectors, wordsAt, placeOf } = await openText(t, { Cold: "<p>Ice.</p>", Heat: added + HEAT, Light: LIGHT });
  assert.deepEqual(selectors.find(1, particle, false), placeOf("a particle", 2));
  assert.deepEqual(selectors.find(-1, particle, false), placeOf("a particle", 2));
  assert.deepEqual(selectors.find(1, again, false), placeOf("Warm air rises again", 1));
  const rises = selectors.find(1, [quote("rises", "Warm air", "again")], false);
  assert.equal(rises?.from, placeOf("rises again", 1).from);

  assert.equal(selectors.find(2, [quote("air")], false), undefined, "a short quote can be anywhere");
  assert.equal(wordsAt(selectors.find(0, [quote("air")], false)), undefined);
});

test("words that are gone have no place, but a bookmark still has one", async (t) => {
  const old = await openText(t);
  const place = old.placeOf("Warm air rises again");
  const described = old.selectors.describe(place);
  const heat = HEAT.replace("Warm air rises again", "Nothing rises");
  const { selectors, texts } = await openText(t, { Heat: heat, Light: LIGHT });
  assert.equal(selectors.find(0, described, false), undefined);
  assert.equal(selectors.find(0, described, true)?.from, texts[0]?.indexOf("Nothing rises"));
  assert.equal(selectors.find(-1, described, true), undefined, "a chapter that is not there has no places");
  assert.deepEqual(selectors.find(1, [], true), { chapter: 1, from: 0, to: 0 });
  const half = selectors.find(1, [{ type: "ProgressionSelector", value: 0.5 }], true);
  assert.equal(half?.from, Math.round((texts[1]?.length ?? 0) / 2));
});

test("what is no selector leads nowhere, and does no harm", async (t) => {
  const { selectors } = await openText(t);
  const wrong: Selector[] = [
    { type: "CssSelector", value: "p:nope(" },
    { type: "CssSelector", value: "head" },
    { type: "FragmentSelector", value: "moon" },
    { type: "TextPositionSelector", start: "x", end: 5 },
    { type: "TextPositionSelector", start: 9, end: 5 },
    { type: "FragmentSelector", value: "epubcfi(/6/4!/4/2)" },
    { type: "Unknown" },
    {},
  ];
  assert.equal(selectors.find(0, wrong, false), undefined);
  assert.deepEqual(selectors.find(0, wrong, true), { chapter: 0, from: 0, to: 0 });
});

/** The marks of a book in the browser that has opened it last. */
function marksIn({ book, name, texts }: Awaited<ReturnType<typeof openText>>) {
  return keepMarks(name, book.chapters.map((chapter) => chapter.name), texts, () => {});
}

test("the file has the marks with their notes and times, and where the reader is", async (t) => {
  const text = await openText(t);
  const marks = marksIn(text);
  const air = marks.highlight(0, text.placeOf("air"));
  marks.write(air, "It is *hot*");
  marks.bookmark(1, text.placeOf("It is also", 1).from);
  const written = writeAnnotations(text, marks.list(), text.placeOf("particle", 1));
  const { items, "hf:place": place, id, generated, ...rest } = JSON.parse(JSON.stringify(written));
  assert.deepEqual(rest, {
    "@context": "https://www.w3.org/ns/epub-anno.jsonld",
    type: "AnnotationSet",
    about: {
      "dc:identifier": ["urn:example:7"],
      "dc:title": "Physics",
      "dc:creator": ["Ada Example", "Ben Example"],
    },
  });
  assert.match(id, /^urn:uuid:/);
  assert.ok(Math.abs(Date.parse(generated) - Date.now()) < 10_000);

  const [first, second] = items;
  assert.deepEqual({ ...first, target: { ...first.target, selector: [] } }, {
    id: idOf("physics", air),
    type: "Annotation",
    motivation: "highlighting",
    created: new Date(air.at).toISOString(),
    modified: new Date(marks.list()[0]?.mark.changed ?? 0).toISOString(),
    target: { source: "OEBPS/ch01.xhtml", selector: [] },
    body: { type: "TextualBody", value: "It is *hot*", color: "green" },
  });
  assert.equal(only(first.target.selector, "TextQuoteSelector").exact, "air");
  assert.deepEqual([second.motivation, second.target.source, "body" in second, "modified" in second], [
    "bookmarking",
    "OEBPS/ch02.xhtml",
    false,
    false,
  ]);
  assert.equal(only(second.target.selector, "TextQuoteSelector").exact, "It is also a particle, and nobody can sa");
  assert.equal(place.source, "OEBPS/ch02.xhtml");
  assert.match(String(only(place.selector, "TextQuoteSelector").exact), /^particle, and/);
});

test("another device has the same marks when it has opened the file", async (t) => {
  const here = await openText(t);
  const marks = marksIn(here);
  marks.write(marks.highlight(0, here.placeOf("Cold air")), "First line\n\nSecond line");
  marks.highlight(1, here.placeOf("wave", 1));
  marks.bookmark(0, here.placeOf("Warm air rises again").from);
  const place = here.placeOf("particle", 1);
  const written = JSON.stringify(writeAnnotations(here, marks.list(), place));

  const there = await openText(t);
  const read = readAnnotations(there, JSON.parse(written));
  assert.deepEqual([read.title, read.isSameBook], ["Physics", true]);
  assert.deepEqual(read.place, { ...place, to: place.from });
  const others = marksIn(there);
  assert.deepEqual(others.merge(read.marks), { added: 3, gone: 0, changed: 0 });
  const summary = (list: typeof marks) =>
    list.list().map(({ mark, from, to, chapter, quote }) => [chapter, from, to, quote, mark.kind, mark.note, mark.at]);
  assert.deepEqual(summary(others), summary(marks));
  assert.deepEqual(others.merge(read.marks), { added: 0, gone: 0, changed: 0 });
});

test("a mark whose words are gone keeps them in the file, and in the list of the other device", async (t) => {
  const old = await openText(t);
  const marks = marksIn(old);
  marks.write(marks.highlight(0, old.placeOf("Warm air\n  rises")), "About air");
  const written = JSON.stringify(writeAnnotations(old, marks.list(), old.placeOf("air")));

  const text = await openText(t, { Heat: "<p>It is cold.</p>", Light: LIGHT });
  const list = marksIn(text);
  assert.deepEqual(list.merge(readAnnotations(text, JSON.parse(written)).marks), { added: 1, gone: 1, changed: 0 });
  const found = list.list().map(({ isThere, chapter, quote, mark }) => [isThere, chapter, quote, mark.note]);
  assert.deepEqual(found, [[false, 0, "Warm air rises", "About air"]]);

  const next = JSON.parse(JSON.stringify(writeAnnotations(text, list.list(), text.placeOf("cold"))));
  assert.deepEqual(next.items[0].target.selector, [quote("Warm air rises")]);
  assert.equal(next.items[0].id, JSON.parse(written).items[0].id);
});

/** What another program has written about the book of openText. */
const foreign = (items: unknown[], about: unknown = { "dc:title": "Physics" }): Record<string, unknown> => ({
  "@context": "https://www.w3.org/ns/epub-anno.jsonld",
  id: "urn:uuid:1",
  type: "AnnotationSet",
  about,
  items,
});

test("the notes of another program are read", async (t) => {
  const text = await openText(t);
  const target = { source: "OEBPS/ch02.xhtml", selector: [quote("a wave", "Light is ", ". It is")] };
  const { marks, place } = readAnnotations(
    text,
    foreign([
      { id: "urn:uuid:a", motivation: "highlighting", created: "2026-12-01T10:00:00Z", target },
      {
        id: "urn:uuid:b",
        motivation: "commenting",
        created: "2026-12-01T10:00:00Z",
        modified: "2026-12-02T10:00:00Z",
        body: [{ type: "TextualBody", value: "Is it?", color: "yellow" }, { value: { text: "Yes" } }],
        target: { ...target, source: "../OEBPS/ch02.xhtml#wave" },
      },
      { id: "urn:uuid:c", target },
      { id: "urn:uuid:d", motivation: "bookmarking", target: { source: "ch01.xhtml" } },
      { motivation: "highlighting", target: { source: "OEBPS/ch09.xhtml", selector: [quote("of another\n book")] } },
      "not an annotation",
    ]),
  );
  assert.equal(place, undefined);
  const from = text.placeOf("a wave", 1).from;
  const at = Date.parse("2026-12-01T10:00:00Z");
  const wave = { at, changed: undefined, kind: "words", chapter: "light", offset: from, words: "a wave", note: "" };
  assert.deepEqual(marks.slice(0, 3), [
    { ...wave, id: "urn:uuid:a" },
    { ...wave, id: "urn:uuid:b", changed: Date.parse("2026-12-02T10:00:00Z"), note: "Is it?\n\nYes", color: "yellow" },
    { ...wave, id: "urn:uuid:c", at: marks[2]?.at, kind: "page", words: "a wave. It is also a particle, and nobod" },
  ]);
  assert.deepEqual(marks.slice(3).map(({ id, kind, chapter, offset }) => [id, kind, chapter, offset]), [
    ["urn:uuid:d", "page", "heat", 0],
    [undefined, "words", "OEBPS/ch09.xhtml", 0],
  ]);
  assert.equal(marks[4]?.words, "of another book");
});

test("before the standard, everything without a motivation was a highlight", async (t) => {
  const text = await openText(t);
  const items = [{ target: { source: "OEBPS/ch02.xhtml", selector: [quote("a wave")] } }];
  const older = { ...foreign(items), "@context": "http://www.w3.org/ns/anno.jsonld" };
  assert.deepEqual(readAnnotations(text, older).marks.map(({ kind, words }) => [kind, words]), [["words", "a wave"]]);
});

test("a file says whether it is for this book", async (t) => {
  const text = await openText(t);
  const isSame = (about: unknown): boolean => readAnnotations(text, foreign([], about)).isSameBook;
  assert.equal(isSame({ "dc:identifier": ["urn:thorium:1", "urn:example:7"], "dc:title": "" }), true);
  assert.equal(isSame({ "dc:identifier": "urn:example:7" }), true);
  assert.equal(isSame({ "dc:identifier": ["urn:of-an-older-version"], "dc:title": "physics" }), true);
  assert.equal(isSame({ "dc:title": { text: "Physics", language: "en" } }), true);
  assert.equal(isSame({ "dc:identifier": [""], "dc:title": "Music" }), false);
  assert.equal(isSame({}), false);

  const nameless = { ...text, book: { ...text.book, identifier: "" } };
  const other = foreign([], { "dc:identifier": [""], "dc:title": "Music" });
  assert.equal(readAnnotations(nameless, other).isSameBook, false);
  for (const wrong of [null, "text", [], {}, { items: "none" }]) assert.throws(() => readAnnotations(text, wrong));
});

const CHAPTERS: TestChapter[] = [
  { post: `${SITE}/posts/heat/`, title: "Heat", body: `<p>${linesOf(20)}</p>` },
  { post: `${SITE}/posts/light/`, title: "Light", body: `<p>${linesOf(12)}</p>` },
];

interface Download {
  name: string;
  content: Blob;
}

/** Opens the reader on a device that has nothing of the others. Returns the files that it hands out. */
async function openDevice(t: TestContext, visit: Visit = {}, chapters = CHAPTERS) {
  const downloads: Download[] = [];
  const contents = new Map<string, Blob>();
  t.after(() => Object.assign(URL, { createObjectURL }));
  Object.assign(URL, {
    createObjectURL(content: Blob): string {
      const address = `blob:${SITE}/${contents.size}`;
      contents.set(address, content);
      return address;
    },
  });
  const reader = await openReader(t, chapters, visit);
  Object.assign(window.HTMLAnchorElement.prototype, {
    click(this: HTMLAnchorElement): void {
      downloads.push({ name: this.download, content: contents.get(this.href) ?? new Blob() });
    },
  });
  return { ...reader, downloads };
}

const result = (): HTMLElement => find("[data-reader-filed]");
const there = (): HTMLElement => find("[data-reader-there]");

/** Runs something, and returns the message that the page then has about files. */
async function messageAfter(run: () => void): Promise<string | null> {
  result().textContent = "";
  run();
  await until(() => result().textContent !== "");
  return result().textContent;
}

/** Chooses a file in the window of the browser that a button has opened. */
function openFile(content: BlobPart): Promise<string | null> {
  const field = find<HTMLInputElement>("[data-reader-file]");
  let isAsked = false;
  field.click = () => {
    isAsked = true;
  };
  click(find("[data-reader-open]"));
  assert.equal(isAsked, true);
  Object.defineProperty(field, "files", { value: [new Blob([content])], configurable: true });
  return messageAfter(() => field.dispatchEvent(new Event("change")));
}

const save = (): Promise<string | null> => messageAfter(() => click(find("[data-reader-save]")));

/** What the browser has kept: highlights with these words, in the first chapter. */
function keptMarks(...marks: Partial<Mark>[]): string {
  const usual = { kind: "words", chapter: "heat", offset: 0, note: "" };
  return JSON.stringify({ marks: marks.map((mark, index) => ({ at: index + 1, ...usual, ...mark })) });
}

test("the notes and the place go to another device in a file", async (t) => {
  const seven = { offset: 111, words: "0007", note: "About seven" };
  const here = await openDevice(t, { marks: keptMarks(seven, { chapter: "light", offset: 92, words: "0005" }) });
  press(document.body, "ArrowRight");
  press(document.body, "ArrowRight");
  const inView = here.inView();
  assert.equal(await save(), "The file goes to your downloads.");
  assert.equal(here.downloads.length, 1);
  const { name, content } = here.downloads[0] ?? { name: "", content: new Blob() };
  assert.equal(name, "Physics.annotations");
  assert.equal(content.type, "application/octet-stream", "the name keeps its ending");
  const bytes = new Uint8Array(await content.arrayBuffer());
  const notes = await textInZip(bytes, "annotations.json", 100_000);
  assert.equal(JSON.parse(notes ?? "").items.length, 2);

  const next = await openDevice(t);
  assert.notEqual(next.inView(), inView);
  assert.equal(await openFile(bytes), "2 marks added.");
  assert.deepEqual(next.colored("reader-note"), ["0007"]);
  assert.deepEqual(textsOf("[data-reader-marks] .reader__group"), ["Heat", "Light"]);
  assert.equal(document.querySelector<HTMLTextAreaElement>(".reader__note")?.value, "About seven");
  assert.equal(there().hidden, false);
  assert.match(there().textContent ?? "", /^Go to \d+ %, the place in the file$/);
  click(there());
  await settle();
  assert.equal(next.inView(), inView);

  assert.equal(await openFile(bytes), "Everything in this file is already here.");
  assert.equal(there().hidden, true, "the reader is there already");
  assert.equal(await openFile(notes ?? ""), "Everything in this file is already here.", "without an archive around it");
});

test("a browser that can forget the notes says so until files have all of them", async (t) => {
  const isWarned = (): boolean => !find("[data-reader-passing]").hidden;
  let count = (): number => 0;
  const inBrowser = (vendor: string, marks?: string): Visit => ({
    marks,
    prepare: () => void (count = setBrowser(vendor, async () => false)),
  });
  const { downloads } = await openDevice(t, inBrowser("Apple Computer, Inc."));
  assert.equal(isWarned(), false);
  assert.equal(count(), 0, "there is nothing to keep yet");
  press(document.body, "b");
  await settle();
  assert.equal(isWarned(), true);
  await save();
  assert.equal(isWarned(), false);
  type(find<HTMLTextAreaElement>(".reader__note"), "About the start");
  assert.equal(isWarned(), true, "the note is not in the file");
  await save();
  const kept = localStorage.getItem("hf-marks:physics") ?? "";
  const file = await (downloads.at(-1)?.content ?? new Blob()).arrayBuffer();

  await openDevice(t, inBrowser("Apple Computer, Inc.", kept));
  await settle();
  assert.equal(isWarned(), false, "at the next visit");
  press(document.body, "ArrowRight");
  press(document.body, "b");
  assert.equal(isWarned(), true, "one more is not in the file");
  assert.equal(count(), 1);
  Object.assign(window, { confirm: () => true }); // The page asks before a note is gone.
  for (const cross of document.querySelectorAll("[data-reader-marks] .reader__close")) click(cross);
  assert.equal(isWarned(), false, "all of them are gone");

  await openFile(file);
  assert.equal(isWarned(), false, "the reader has this file");

  await openDevice(t, inBrowser("Apple Computer, Inc.", keptMarks({ offset: 111, words: "0007" })));
  await openFile(file);
  assert.equal(isWarned(), true, "the one that was here before is in no file");

  await openDevice(t, inBrowser("Google Inc."));
  press(document.body, "b");
  await settle();
  assert.equal(isWarned(), false);
  assert.equal(count(), 1, "it is asked all the same");
});

test("the message says what has come of the marks in a file", async (t) => {
  const marks = [
    { at: 1, offset: 41, words: "0000", note: "New", changed: 9 },
    { at: 2, offset: 51, words: "0001" },
    { at: 3, offset: 61, words: "9999" },
  ];
  const here = await openDevice(t, { marks: keptMarks(...marks) });
  await save();
  const bytes = new Uint8Array(await (here.downloads[0]?.content ?? new Blob()).arrayBuffer());

  await openDevice(t, { marks: keptMarks({ ...marks[0], note: "Old", changed: 5 }) });
  const gone = "1 mark is for words that this book no longer has.";
  assert.equal(await openFile(bytes), `2 marks added, 1 note updated. ${gone}`);
  await openDevice(t, { marks: keptMarks(...marks.slice(0, 2)) });
  assert.equal(await openFile(bytes), `1 mark added. ${gone}`);
});

test("the notes on another book are added only when the reader wants that", async (t) => {
  await openDevice(t);
  const target = { source: "OEBPS/ch01.xhtml", selector: [quote("0000 text")] };
  const items = [{ id: "urn:uuid:a", motivation: "highlighting", target }];
  const questions: string[] = [];
  const answers = [false, true, false];
  const confirm = (question: string): boolean | undefined => {
    questions.push(question);
    return answers.shift();
  };
  Object.assign(window, { confirm });
  const file = JSON.stringify(foreign(items, { "dc:title": "Music" }));
  assert.equal(await openFile(file), "Nothing was added.");
  assert.deepEqual(textsOf("[data-reader-marks] .reader__match"), []);
  assert.equal(await openFile(file), "1 mark added.");
  assert.equal(there().hidden, true, "the file does not say where the reader was");
  await openFile(JSON.stringify(foreign(items, {})));
  assert.deepEqual(questions, [
    "The notes in this file are for another book, “Music”. Add them to this one?",
    "The notes in this file are for another book, “Music”. Add them to this one?",
    "The notes in this file are for another book. Add them to this one?",
  ]);
});

test("a file without notes says so, and so does a browser that cannot write one", async (t) => {
  await openDevice(t);
  for (const content of ["", "Hello", "{}", "PK", zip({ "other.json": "{}" }), "a".repeat(10_000_001)]) {
    assert.equal(await openFile(content), "This is not a file with notes.");
  }
  Object.assign(URL, {
    createObjectURL() {
      throw new TypeError("Not here");
    },
  });
  assert.equal(await save(), "This browser could not write the file.");
});

test("highlight colors and custom names round-trip, and Thorium colors survive unchanged", async (t) => {
  const text = await openText(t);
  const targetFor = (words: string, chapter = 0) => ({
    source: chapter === 0 ? "OEBPS/ch01.xhtml" : "OEBPS/ch02.xhtml",
    selector: [quote(words)],
  });
  const thorium = foreign([
    {
      id: "urn:uuid:t-orange",
      motivation: "highlighting",
      created: "2026-12-01T10:00:00Z",
      body: { type: "TextualBody", value: "Orange note", color: "#FAD0C3" },
      target: targetFor("Cold air"),
    },
    {
      id: "urn:uuid:t-purple",
      motivation: "highlighting",
      created: "2026-12-01T10:01:00Z",
      body: { type: "TextualBody", value: "", color: "purple" },
      target: targetFor("a wave", 1),
    },
    {
      id: "urn:uuid:t-pink",
      motivation: "highlighting",
      created: "2026-12-01T10:02:00Z",
      body: { type: "TextualBody", value: "Pink", color: "#EB9694" },
      target: targetFor("a particle", 1),
    },
  ]);
  const read = readAnnotations(text, thorium);
  assert.deepEqual(read.marks.map((mark) => mark.color), ["orange", "purple", "pink"]);
  const marks = marksIn(text);
  marks.merge(read.marks);
  const exported = JSON.parse(
    JSON.stringify(writeAnnotations(text, marks.list(), text.placeOf("Cold air"), { yellow: "Important", pink: "Ask" })),
  );
  assert.deepEqual(exported["hf:colors"], { yellow: "Important", pink: "Ask" });
  assert.deepEqual(
    exported.items.map((item: { body?: { color?: string } }) => item.body?.color),
    ["orange", "purple", "pink"],
  );
  const reRead = readAnnotations(text, exported);
  assert.deepEqual(reRead.colors, { yellow: "Important", pink: "Ask" });

  // End-to-end file transfer between devices carries colors and custom color names without clobbering local names.
  const here = await openDevice(t, {
    marks: keptMarks(
      { offset: 41, words: "0000", color: "yellow" },
      { offset: 61, words: "0002", color: "orange" },
      { offset: 81, words: "0004", color: "purple" },
    ),
    prepare: () => localStorage.setItem("hf-colors", JSON.stringify({ names: { yellow: "Key", pink: "Follow up" } })),
  });
  await save();
  const bytes = new Uint8Array(await (here.downloads[0]?.content ?? new Blob()).arrayBuffer());

  const there = await openDevice(t);
  assert.equal(await openFile(bytes), "3 marks added.");
  assert.deepEqual(there.colored("reader-mark-yellow"), ["0000", "0002"]);
  assert.deepEqual(there.colored("reader-mark-pink"), ["0004"]);
  assert.equal(find<HTMLInputElement>('[data-reader-color-name="yellow"]').value, "Key");
  assert.equal(find<HTMLInputElement>('[data-reader-color-name="pink"]').value, "Follow up");
  assert.equal(await openFile(bytes), "Everything in this file is already here.");

  // Existing local custom names are kept while missing ones are adopted from the file.
  await openDevice(t, {
    prepare: () => localStorage.setItem("hf-colors", JSON.stringify({ names: { yellow: "Mine" } })),
  });
  assert.equal(await openFile(bytes), "3 marks added.");
  assert.equal(find<HTMLInputElement>('[data-reader-color-name="yellow"]').value, "Mine");
  assert.equal(find<HTMLInputElement>('[data-reader-color-name="pink"]').value, "Follow up");
});

test("deletion tombstones round-trip in .annotations files and remove deleted marks on another device", async (t) => {
  const initialMarks = keptMarks(
    { at: 100, offset: 41, words: "0000", note: "Keep me" },
    { at: 200, offset: 61, words: "0002", note: "Delete me" },
  );
  // Device B has both marks and exports an older backup.
  const deviceB = await openDevice(t, { marks: initialMarks });
  await save();
  const olderBackup = new Uint8Array(await (deviceB.downloads[0]?.content ?? new Blob()).arrayBuffer());

  // Device A starts with both marks, deletes the second one, and saves a newer .annotations file.
  const deviceA = await openDevice(t, { marks: initialMarks });
  Object.assign(window, { confirm: () => true });
  const crosses = [...document.querySelectorAll("[data-reader-marks] .reader__close")];
  assert.equal(crosses.length, 2);
  click(crosses[1]!);
  await save();
  const afterDelete = new Uint8Array(await (deviceA.downloads[0]?.content ?? new Blob()).arrayBuffer());
  const raw = JSON.parse((await textInZip(afterDelete, "annotations.json", 100_000)) ?? "{}") as {
    items?: unknown[];
    "hf:deleted"?: Record<string, string>;
  };
  assert.equal(raw.items?.length, 1);
  assert.equal(Object.keys(raw["hf:deleted"] ?? {}).length, 1);

  // Importing the older backup on Device A does NOT resurrect the deleted mark.
  assert.equal(await openFile(olderBackup), "Everything in this file is already here.");
  assert.equal(document.querySelectorAll("[data-reader-marks] .reader__mark").length, 1);

  // Importing Device A's file on Device B propagates the deletion.
  await openDevice(t, { marks: initialMarks });
  assert.equal(await openFile(afterDelete), "1 mark removed.");
  assert.equal(document.querySelectorAll("[data-reader-marks] .reader__mark").length, 1);
});
