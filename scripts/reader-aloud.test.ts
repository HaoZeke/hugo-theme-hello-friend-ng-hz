// A voice reads an open book aloud: what it says, what has its color, and how the pages go along.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import type { TestChapter } from "./test-support/epub.ts";
import { choose, click, comeBack, expectElement, find, press, settle, type } from "./test-support/page.ts";
import { type OpenReader, openReader, select, selectWords, type Visit } from "./test-support/reader.ts";
import { addVoices, type TestVoices, voiceCalled } from "./test-support/speech.ts";

const SITE = "https://example.com";
const LONG = "Nobody has ever been there for longer than three days.";
/** Each page has 50 characters. The first one ends with "It burns.", and the third one begins within "longer". */
const CHAPTERS: TestChapter[] = [
  {
    post: `${SITE}/posts/heat/`,
    title: "Heat",
    body: `<p>It burns. The sun is hot. ${LONG} It ends.</p>
      <div class="footnotes"><ol><li id="fn:1">A note. Another one.</li></ol></div>`,
  },
  {
    post: `${SITE}/posts/light/`,
    title: "Light",
    body: `<p>It is bright. We can see.</p><p style="display: none">This is folded away.</p>`,
  },
];

interface OpenAloud extends OpenReader, TestVoices {
  /** What the voices have been given to say. */
  words(): string[];
  /** Turns the clock until a voice has begun that waits: for the reader, or since another text was broken off. */
  rest(): void;
}

/** Opens the book in a browser with voices. */
async function openAloud(
  t: TestContext,
  { voices, prepare, ...visit }: Visit & { voices?: SpeechSynthesisVoice[] } = {},
): Promise<OpenAloud> {
  const added: TestVoices[] = [];
  const page = await openReader(t, CHAPTERS, {
    ...visit,
    prepare: () => {
      added.push(addVoices(voices));
      prepare?.();
    },
  });
  const [speech] = added;
  assert.ok(speech);
  const words = (): string[] => speech.said.map(({ text }) => text);
  const rest = (): void => {
    t.mock.timers.tick(400);
    t.mock.timers.tick(60);
  };
  return { ...page, ...speech, words, rest };
}

const row = (): HTMLElement => find("[data-reader-voice]");
const part = (name: string): HTMLElement => find(`[data-reader-${name}]`, row());
const opener = (place = "[data-reader-bar]"): HTMLElement => find(`${place} [data-reader-aloud]`);
const isSpeaking = (): boolean => part("play").getAttribute("aria-pressed") === "true";
const message = (): string | null => part("said").textContent;
const chapterOnPage = (): string | null => find("[data-reader-chapter]").textContent;

/** Puts something over the text, such as the search of the site. Returns a function that takes it away. */
function cover(): () => void {
  document.body.insertAdjacentHTML("beforeend", "<dialog open>Search the site</dialog>");
  return () => find("dialog[open]").remove();
}

test("a browser that cannot speak has no buttons for it", async (t) => {
  await openReader(t, CHAPTERS);
  const buttons = [opener(), opener("#reader-menu"), find("[data-reader-listen]")];
  assert.ok(buttons.every(({ hidden }) => hidden));
  press(document.body, "r");
  assert.equal(row().hidden, true);
});

test("a voice reads the book from the page in view to its end, and the pages go along", async (t) => {
  const { words, end, inView, colored } = await openAloud(t);
  const next = (): string[] => {
    end();
    return colored("reader-spoken");
  };
  assert.equal(row().hidden, true);
  click(opener());
  assert.equal(row().hidden, false);
  assert.equal(isSpeaking(), true);
  assert.deepEqual(colored("reader-spoken"), ["Heat"]);

  assert.deepEqual(next(), ["It burns."]);
  assert.match(inView(), /^\s*Heat\s+It burns\.$/);
  assert.deepEqual(next(), ["The sun is hot."]);
  assert.match(inView(), /^ The sun/);
  assert.deepEqual(next(), [LONG]);
  assert.deepEqual(next(), ["It ends."]);
  assert.match(inView(), /It ends\./);

  assert.deepEqual(next(), ["Light"], "the notes of a chapter are left out");
  assert.equal(chapterOnPage(), "Light");
  assert.deepEqual(next(), ["It is bright."]);
  assert.deepEqual(next(), ["We can see."]);
  assert.deepEqual(next(), [], "what is folded away is left out");
  await settle();
  assert.equal(isSpeaking(), false);
  assert.equal(message(), "This is the end of the book.");
  const heat = ["Heat", "It burns.", "The sun is hot.", LONG, "It ends."];
  assert.deepEqual(words(), [...heat, "Light", "It is bright.", "We can see."]);
  click(part("play"));
  assert.equal(message(), "");
  assert.equal(words().at(-1), "We can see.", "it begins with the page in view again");
});

test("a page turns within a sentence when the voice tells its words", async (t) => {
  const { words, end, reach, inView, colored } = await openAloud(t);
  press(document.body, "ArrowRight");
  press(document.body, "r");
  assert.deepEqual(words(), ["The sun is hot."]);
  end();
  reach("longer");
  assert.deepEqual(colored("reader-spoken-word"), ["longer"]);
  assert.match(inView(), /^ The sun/);
  reach("than");
  assert.deepEqual(colored("reader-spoken"), [LONG]);
  assert.deepEqual(colored("reader-spoken-word"), ["than"]);
  assert.match(inView(), /^nger than/);
  end();
  assert.deepEqual(colored("reader-spoken-word"), []);
});

test("the voice pauses, and goes on with the same sentence", async (t) => {
  const { words, end, reach, rest, colored } = await openAloud(t);
  click(opener());
  end();
  reach("burns");
  click(part("play"));
  assert.equal(isSpeaking(), false);
  assert.deepEqual(colored("reader-spoken"), ["It burns."], "the reader sees where he was");
  assert.deepEqual(colored("reader-spoken-word"), []);
  rest();
  assert.deepEqual(words(), ["Heat", "It burns."]);
  press(document.body, "r");
  rest();
  assert.equal(isSpeaking(), true);
  assert.deepEqual(words(), ["Heat", "It burns.", "It burns."]);
  comeBack();
  assert.equal(isSpeaking(), false, "a page that is left falls silent");
});

test("the buttons lead from sentence to sentence, with the voice or in silence", async (t) => {
  const { words, rest, colored } = await openAloud(t);
  const step = (name: "back" | "next"): string[] => {
    click(part(`sentence-${name}`));
    rest();
    return colored("reader-spoken");
  };
  click(opener());
  assert.deepEqual(step("next"), ["It burns."]);
  assert.deepEqual(step("next"), ["The sun is hot."]);
  assert.deepEqual(step("back"), ["It burns."]);
  assert.deepEqual(words(), ["Heat", "It burns.", "The sun is hot.", "It burns."]);

  click(part("play"));
  assert.deepEqual(step("back"), ["Heat"]);
  assert.deepEqual(step("back"), ["Heat"]);
  press(document.body, "ArrowRight");
  assert.deepEqual(step("next"), ["The sun is hot."], "the first one on the page that the reader has turned to");
  assert.deepEqual(step("next"), [LONG]);
  assert.deepEqual(step("next"), ["It ends."]);
  assert.deepEqual(step("next"), ["Light"]);
  assert.equal(words().length, 4);
  click(part("play"));
  rest();
  assert.equal(words().at(-1), "Light");
});

test("the voice goes on where the reader is when he has turned the page", async (t) => {
  const { words, rest, colored } = await openAloud(t);
  click(opener());
  press(document.body, "ArrowRight");
  assert.deepEqual(colored("reader-spoken"), []);
  t.mock.timers.tick(300);
  press(document.body, "ArrowRight");
  t.mock.timers.tick(300);
  assert.deepEqual(words(), ["Heat"], "he is still on his way");
  rest();
  assert.deepEqual(words(), ["Heat", "It ends."], "this is the first sentence that begins on the page");
});

test("the voice goes along to another part of the book", async (t) => {
  const { words, rest, colored } = await openAloud(t);
  click(opener());
  press(document.body, "n");
  rest();
  assert.deepEqual(words(), ["Heat", "Light"]);
  click(part("play"));
  press(document.body, "p");
  rest();
  assert.deepEqual(colored("reader-spoken"), []);
  assert.deepEqual(words(), ["Heat", "Light"], "it stays silent");
  click(part("play"));
  rest();
  assert.equal(words().at(-1), "Heat");
});

test("in a text that scrolls, the voice goes on alone when the reader looks at something else", async (t) => {
  const { words, end, colored } = await openAloud(t);
  const scroll = find<HTMLInputElement>('[name="flow"][value="scroll"]');
  scroll.checked = true;
  scroll.dispatchEvent(new Event("input", { bubbles: true }));
  const scrollTo = async (top: number): Promise<void> => {
    window.scrollTo({ top });
    await settle();
  };
  click(opener());
  end();
  assert.equal(window.scrollY, 0);
  end();
  assert.ok(window.scrollY > 0, "the next sentence is below the window");
  await settle();

  await scrollTo(250);
  end();
  assert.deepEqual(colored("reader-spoken"), [LONG]);
  assert.equal(window.scrollY, 250);
  await scrollTo(100);
  end();
  assert.deepEqual(colored("reader-spoken"), ["It ends."]);
  assert.notEqual(window.scrollY, 100, "he has come back to the voice, so the text goes along again");
  await settle();

  await scrollTo(0);
  end();
  assert.equal(isSpeaking(), false, "the next chapter would take the place of what he looks at");
  assert.equal(chapterOnPage(), "Heat");
  assert.deepEqual(words(), ["Heat", "It burns.", "The sun is hot.", LONG, "It ends."]);
});

test("a page that lies under something else is not turned", async (t) => {
  const { words, end, reach, rest, inView } = await openAloud(t);
  click(opener());
  end();
  const uncover = cover();
  end();
  assert.equal(words().at(-1), "The sun is hot.");
  assert.match(inView(), /^\s*Heat/);
  type(find("#reader-size"), "110");
  type(find("#reader-size"), "100");
  rest();
  assert.equal(words().length, 3, "the options change the pages, and the voice goes on");
  uncover();
  reach("sun");
  assert.match(inView(), /^ The sun/);

  cover();
  end();
  end();
  end();
  assert.equal(isSpeaking(), false);
  assert.equal(chapterOnPage(), "Heat");
  assert.equal(words().at(-1), "It ends.");
});

test("the voice begins with the words that the reader has selected", async (t) => {
  const { words, end, rest } = await openAloud(t);
  press(document.body, "ArrowRight");
  selectWords("been");
  press(document.body, "r");
  assert.deepEqual(words(), [LONG]);
  assert.equal(getSelection()?.isCollapsed, true, "the color of the sentence can be seen");

  select(t, "sun");
  click(find("[data-reader-listen]"));
  rest();
  assert.equal(words().at(-1), "The sun is hot.");
  assert.equal(find("[data-reader-marker]").hidden, true);

  press(document.body, "ArrowRight");
  select(t, "A note");
  click(find("[data-reader-listen]"));
  rest();
  assert.equal(words().at(-1), "A note.");
  end();
  rest();
  assert.equal(words().at(-1), "Another one.", "the notes follow only for a reader who begins there");
  end();
  rest();
  assert.equal(words().at(-1), "Light");
});

test("the controls open and close, and the focus goes with them", async (t) => {
  const { popover, colored } = await openAloud(t);
  const labels = (): (string | null)[] =>
    [opener(), opener("#reader-menu")].map((button) => button.getAttribute("aria-expanded"));
  opener().focus();
  click(opener());
  expectElement(document.activeElement, part("play"));
  assert.deepEqual(labels(), ["true", "true"]);
  click(part("stop"));
  assert.equal(row().hidden, true);
  assert.equal(isSpeaking(), false);
  assert.deepEqual(colored("reader-spoken"), []);
  assert.deepEqual(labels(), ["false", "false"]);
  expectElement(document.activeElement, opener());

  click(find('[popovertarget="reader-menu"]'));
  assert.equal(popover()?.id, "reader-menu");
  click(opener("#reader-menu"));
  expectElement(popover(), undefined);
  assert.equal(row().hidden, false);
  click(opener());
  assert.equal(row().hidden, true, "the button that opens them closes them too");
});

test("a sentence is said again when the reader chooses another speed or voice", async (t) => {
  const { said, rest } = await openAloud(t, { voices: [voiceCalled("Ada"), voiceCalled("Grace", "en-GB")] });
  click(opener());
  choose(find("[data-reader-speed]"), "1.5");
  rest();
  choose(find("[data-reader-voices]"), "voice:Grace");
  rest();
  assert.deepEqual(
    said.map(({ text, rate, voice }) => [text, rate, voice?.name]),
    [
      ["Heat", 1, undefined],
      ["Heat", 1.5, undefined],
      ["Heat", 1.5, "Grace"],
    ],
  );
  click(part("play"));
  choose(find("[data-reader-speed]"), "0.75");
  rest();
  assert.equal(said.length, 3, "a voice that pauses stays silent");
});

test("the voice falls silent for a reader who writes a note", async (t) => {
  await openAloud(t);
  click(opener());
  press(document.body, "a");
  assert.equal(find("#reader-notes").hidden, false);
  assert.equal(isSpeaking(), false);
});

test("the reader is told when a voice does not work, or when there is none", async (t) => {
  const { fail, offer } = await openAloud(t);
  click(opener());
  fail("synthesis-failed");
  await settle();
  assert.equal(isSpeaking(), false);
  assert.equal(message(), "This voice does not work here.");
  click(part("play"));
  fail("interrupted"); // By another page, for example.
  await settle();
  assert.equal(isSpeaking(), false);
  assert.equal(message(), "");

  offer([]);
  click(part("play"));
  t.mock.timers.tick(5000);
  await settle();
  assert.match(message() ?? "", /^This browser has no voice/);
});

test("the book opens at the sentence that the voice has reached", async (t) => {
  const { end } = await openAloud(t);
  click(opener());
  end();
  end();
  end();
  t.mock.timers.tick(500);
  const kept = localStorage.getItem("hf-book:physics") ?? "";
  const { words } = await openAloud(t, { kept });
  press(document.body, "r");
  assert.deepEqual(words(), [LONG]);
});

test("media session exposes book metadata, cover art, chapter updates, and transport handlers", async (t) => {
  const handlers = new Map<MediaSessionAction, MediaSessionActionHandler | null>();
  let playbackStateWrites = 0;
  let playbackStateValue: MediaSessionPlaybackState = "none";
  const session = {
    metadata: null as MediaMetadata | null,
    get playbackState(): MediaSessionPlaybackState {
      return playbackStateValue;
    },
    set playbackState(next: MediaSessionPlaybackState) {
      playbackStateWrites += 1;
      playbackStateValue = next;
    },
    setActionHandler(action: MediaSessionAction, handler: MediaSessionActionHandler | null) {
      handlers.set(action, handler);
    },
  };
  class FakeMediaMetadata {
    title: string;
    artist: string;
    album: string;
    artwork: MediaImage[];
    constructor(init: MediaMetadataInit = {}) {
      this.title = init.title ?? "";
      this.artist = init.artist ?? "";
      this.album = init.album ?? "";
      this.artwork = [...(init.artwork ?? [])];
    }
  }
  const previousMetadata = globalThis.MediaMetadata;
  t.after(() => {
    if (previousMetadata === undefined) Reflect.deleteProperty(globalThis, "MediaMetadata");
    else Object.assign(globalThis, { MediaMetadata: previousMetadata });
  });

  const { words, end, rest } = await openAloud(t, {
    prepare: () => {
      Object.assign(globalThis, { MediaMetadata: FakeMediaMetadata });
      Object.defineProperty(navigator, "mediaSession", { value: session, configurable: true });
      const bookEl = find('[data-reader-book="physics"]');
      const wrap = document.createElement("span");
      wrap.className = "reader-book__cover";
      const img = document.createElement("img");
      img.setAttribute("src", "/covers/physics.webp");
      wrap.append(img);
      bookEl.append(wrap);
    },
  });

  click(opener());
  assert.equal(session.playbackState, "playing");
  assert.equal(session.metadata?.title, "Heat");
  assert.equal(session.metadata?.album, "Physics");
  assert.deepEqual(session.metadata?.artwork, [{ src: `${SITE}/covers/physics.webp` }]);
  for (const action of ["play", "pause", "previoustrack", "nexttrack", "stop"] as const) {
    assert.equal(typeof handlers.get(action), "function", `${action} handler registered`);
  }

  const writesBeforeStep = playbackStateWrites;
  handlers.get("nexttrack")?.({ action: "nexttrack" });
  rest();
  assert.equal(words().at(-1), "It burns.");
  assert.equal(playbackStateWrites, writesBeforeStep, "same chapter and state skip redundant playbackState writes");
  handlers.get("previoustrack")?.({ action: "previoustrack" });
  rest();
  assert.equal(words().at(-1), "Heat");

  handlers.get("pause")?.({ action: "pause" });
  assert.equal(isSpeaking(), false);
  assert.equal(session.playbackState, "paused");

  handlers.get("play")?.({ action: "play" });
  rest();
  assert.equal(isSpeaking(), true);
  assert.equal(session.playbackState, "playing");

  // Advancing into the next chapter updates Media Session metadata.title.
  for (let i = 0; i < 5; i += 1) {
    end();
    rest();
  }
  assert.equal(chapterOnPage(), "Light");
  assert.equal(session.metadata?.title, "Light");

  handlers.get("stop")?.({ action: "stop" });
  assert.equal(row().hidden, true);
  assert.equal(isSpeaking(), false);
  assert.equal(session.playbackState, "none");
  assert.equal(session.metadata, null);
  for (const action of ["play", "pause", "previoustrack", "nexttrack", "stop"] as const) {
    assert.equal(handlers.get(action), null, `${action} handler cleared`);
  }
});

test("sleep timer pauses cleanly at sentence boundary or end of chapter without touching voice preferences", async (t) => {
  const { words, begin, end, rest } = await openAloud(t);
  const sleep = find<HTMLSelectElement>("[data-reader-sleep]", row());
  const status = find("[data-reader-status]");

  click(opener());
  begin();
  const beforeCount = words().length;
  choose(sleep, "15");
  await settle();
  assert.equal(words().length, beforeCount, "changing sleep timer does not restart the current sentence");
  assert.equal(localStorage.getItem("hf-voice"), null, "sleep timer is not saved into hf-voice");
  assert.equal(status.textContent, "Sleep timer: 15 min");

  // Expiring mid-sentence waits for the current sentence to finish.
  t.mock.timers.tick(15 * 60_000);
  assert.equal(isSpeaking(), true, "still speaking until sentence boundary");
  end();
  await settle();
  assert.equal(isSpeaking(), false, "paused cleanly after sentence finished");
  assert.equal(sleep.value, "", "sleep control resets after firing");
  assert.equal(message(), "Sleep timer paused reading aloud.");

  // Clearing a timer prevents it from firing later.
  click(part("play"));
  rest();
  begin();
  choose(sleep, "15");
  choose(sleep, "");
  await settle();
  assert.equal(status.textContent, "Sleep timer off");
  t.mock.timers.tick(15 * 60_000);
  end();
  rest();
  begin();
  assert.equal(isSpeaking(), true, "cancelled timer does not pause");

  // End-of-chapter mode pauses before advancing to Light.
  choose(sleep, "chapter");
  await settle();
  assert.equal(status.textContent, "Sleep timer: End of chapter");
  while (isSpeaking()) {
    end();
    rest();
  }
  await settle();
  assert.equal(chapterOnPage(), "Heat", "stopped before turning into Light");
  assert.equal(sleep.value, "");
  assert.equal(message(), "Paused at the end of the chapter.");
});
