// The voices of the browser: how one of them says a text, which one the reader has chosen, and the screen
// that stays on for it.

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { screenLock } from "../assets/js/lib/reader/awake.ts";
import { browserSpeech, type Manner, type Speech } from "../assets/js/lib/reader/speech.ts";
import { mountVoice } from "../assets/js/lib/reader/voice.ts";
import { choose, find, openPage, settle, textsOf } from "./test-support/page.ts";
import { READER_PAGE } from "./test-support/reader.ts";
import { addVoices, type TestVoices, voiceCalled } from "./test-support/speech.ts";

interface OpenSpeech extends TestVoices {
  speech: Speech;
  say(text: string, manner?: Partial<Manner>): void;
  /** What the voice has told so far. */
  told: string[];
  /** Lets so much time pass, in milliseconds. */
  wait(time: number): void;
}

function openSpeech(t: TestContext, voices?: SpeechSynthesisVoice[]): OpenSpeech {
  openPage(t, "");
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let now = 0;
  t.mock.method(performance, "now", () => now);
  const wait = (time: number): void => {
    now += time;
    t.mock.timers.tick(time);
  };
  const testVoices = addVoices(voices);
  const speech = browserSpeech();
  assert.ok(speech);
  const told: string[] = [];
  const say = (text: string, manner: Partial<Manner> = {}): void =>
    speech.say(
      text,
      { rate: 1, voice: undefined, language: "en-US", ...manner },
      {
        onWord: (at, length) => told.push(length ? text.slice(at, at + length) : `from ${at}`),
        onEnd: () => told.push(`end of ${text}`),
        onFail: (reason) => told.push(reason),
      },
    );
  return { ...testVoices, speech, say, told, wait };
}

test("a voice says a text as the reader wants it, and tells the word that it has reached", (t) => {
  const grace = voiceCalled("Grace", "en-GB");
  const { said, say, begin, reach, end, told } = openSpeech(t, [grace]);
  say("The sun’s light is warm.", { rate: 1.5, voice: grace });
  assert.deepEqual(
    said.map(({ text, rate, lang, voice }) => [text, rate, lang, voice?.name]),
    [["The sun’s light is warm.", 1.5, "en-GB", "Grace"]],
  );
  begin();
  reach("light");
  reach("sun’s", 0); // This browser does not tell how long the word is.
  end();
  assert.deepEqual(told, ["from 0", "light", "sun’s", "end of The sun’s light is warm."]);
});

test("a voice from the network gets a long text in parts, and a voice on the device gets it whole", (t) => {
  const [far, near] = [voiceCalled("Far", "en-US", { localService: false }), voiceCalled("Near")];
  const { said, say, reach, end, told, wait } = openSpeech(t, [far, near]);
  const text = "The sun is warm, and so is its light on the water of the lake, ".repeat(5) + "which shines ".repeat(20);
  say(text, { voice: far });
  while (!told.at(-1)?.startsWith("end")) {
    reach("is");
    end();
  }
  const parts = said.splice(0).map((part) => part.text);
  assert.equal(parts.join(""), text);
  assert.ok(parts.length > 3 && parts.every((part) => part.length <= 160), String(parts.map(({ length }) => length)));
  assert.match(parts[0] ?? "", /\w,$/, "it is cut behind a comma");
  assert.match(parts.at(-2) ?? "", /(?:which|shines) $/, "or else between two words");
  assert.ok(told.filter((word) => word === "is").length > 1, "the places are those in the whole text");
  assert.equal(told.filter((word) => word.startsWith("end")).length, 1);

  say(text, { voice: far, rate: 0.75 });
  const slow = said.pop()?.text ?? "";
  assert.ok(slow && slow.length <= 120, "a slow voice gets less");
  say(text, { voice: near });
  wait(60);
  assert.equal(said.pop()?.text, text);
});

test("the usual voice gets a text whole when it is on the device and speaks the language", (t) => {
  const text = "The sun is warm. ".repeat(20);
  const { said, say, offer, wait } = openSpeech(t, [voiceCalled("Hans", "de-DE", { default: true })]);
  say(text);
  assert.notEqual(said.at(-1)?.text, text, "another voice will say it, and nobody knows which one");
  assert.deepEqual([said[0]?.voice, said[0]?.lang], [null, "en-US"]);
  offer([voiceCalled("Ada", "en_us", { default: true })]);
  say(text);
  wait(60);
  assert.equal(said.at(-1)?.text, text);
});

test("a text takes the place of the one before, which has nothing to tell any more", (t) => {
  const { said, say, end, told, speech, wait } = openSpeech(t);
  const texts = (): string[] => said.map(({ text }) => text);
  say("One.");
  end();
  say("Two.");
  assert.deepEqual(texts(), ["One.", "Two."], "after the end of a text, the next one begins at once");
  say("Three.");
  assert.equal(said.length, 2, "it waits for a moment, since Safari could lose it");
  wait(60);
  assert.equal(texts().at(-1), "Three.");
  said[1]?.dispatchEvent(new Event("end"));
  assert.deepEqual(told, ["from 0", "end of One.", "from 0", "from 0"]);
  end();
  assert.equal(told.at(-1), "end of Three.");

  say("Four.");
  say("Five.");
  speech.stop();
  wait(6000);
  assert.deepEqual(texts(), ["One.", "Two.", "Three.", "Four."]);
  assert.equal(told.at(-1), "from 0");
});

test("a voice that fails or stays silent is given up", (t) => {
  const { say, begin, end, fail, told, wait } = openSpeech(t);
  say("One.");
  fail("synthesis-failed");
  assert.equal(told.at(-1), "synthesis-failed");
  say("Two.");
  begin();
  wait(20_000);
  end();
  assert.equal(told.at(-1), "end of Two.", "a long text is not silence");
  say("Three.");
  wait(5000);
  assert.equal(told.at(-1), "silent");
});

test("a browser without voices has no speech", (t) => {
  openPage(t, "");
  assert.equal(browserSpeech(), undefined);
});

interface OpenVoice extends TestVoices {
  /** How the text is to be said. */
  manner(): Manner;
  speed: HTMLSelectElement;
  list: HTMLSelectElement;
  /** How often the reader has changed something. */
  changes(): number;
}

function openVoice(t: TestContext, voices: SpeechSynthesisVoice[], kept?: string): OpenVoice {
  openPage(t, READER_PAGE);
  if (kept) localStorage.setItem("hf-voice", kept);
  const testVoices = addVoices(voices);
  const speech = browserSpeech();
  assert.ok(speech);
  let changes = 0;
  const manner = mountVoice(find("[data-reader-voice]"), speech, "en-US", () => {
    changes += 1;
  });
  return {
    ...testVoices,
    manner,
    speed: find("[data-reader-speed]"),
    list: find("[data-reader-voices]"),
    changes: () => changes,
  };
}

const ADA = voiceCalled("Ada");
const GRACE = voiceCalled("Grace", "en_GB");

test("the reader chooses a speed and a voice in the language of the page", (t) => {
  const { manner, speed, list, changes } = openVoice(t, [GRACE, voiceCalled("Hans", "de-DE"), ADA]);
  assert.equal(list.hidden, false);
  assert.deepEqual(textsOf("option", list), ["Usual voice", "Ada (United States)", "Grace (United Kingdom)"]);
  assert.deepEqual(manner(), { rate: 1, voice: undefined, language: "en-US" });
  choose(list, "voice:Grace");
  choose(speed, "1.5");
  assert.deepEqual(manner(), { rate: 1.5, voice: GRACE, language: "en-US" });
  assert.equal(changes(), 2);
  assert.deepEqual(JSON.parse(localStorage.getItem("hf-voice") ?? ""), { voice: "voice:Grace", rate: "1.5" });
  choose(list, "");
  assert.equal(manner().voice, undefined);
});

test("one voice leaves no choice, and one that says its country does not get it twice", (t) => {
  const { list, offer } = openVoice(t, [ADA]);
  assert.equal(list.hidden, true);
  offer([voiceCalled("English United States"), voiceCalled("David (Desktop)"), voiceCalled("Bells", "en")]);
  assert.deepEqual(textsOf("option", list), ["Usual voice", "Bells", "David (Desktop)", "English United States"]);
});

test("a voice in disguise is not in the list, and is never the usual one", (t) => {
  const { manner, list } = openVoice(t, [
    voiceCalled("Afrikaans", "af", { default: true }),
    voiceCalled("English+whisper", "en-US"),
    voiceCalled("English (Scotland)", "en-GB-SCOTLAND"),
    voiceCalled("English (America)", "en-US"),
  ]);
  assert.deepEqual(textsOf("option", list), ["Usual voice", "English (America)", "English (Scotland)"]);
  assert.equal(manner().voice?.name, "English (America)");
});

test("voices can come later, and not every browser tells it", (t) => {
  const { manner, list, offer } = openVoice(t, [], '{"voice":"voice:Grace","rate":"0.75"}');
  assert.deepEqual([list.hidden, manner().voice, manner().rate], [true, undefined, 0.75]);
  offer([ADA, GRACE], false);
  assert.equal(manner().voice, GRACE);
  assert.equal(list.value, "voice:Grace");
  offer([ADA]);
  assert.equal(manner().voice, undefined);
});

test("a voice that is missing for a while stays the choice of the reader", (t) => {
  const { manner, speed, offer } = openVoice(t, [ADA], '{"voice":"voice:Grace","rate":"fast"}');
  assert.equal(manner().rate, 1, "nobody can speak at this speed");
  choose(speed, "0.75");
  assert.deepEqual(JSON.parse(localStorage.getItem("hf-voice") ?? ""), { voice: "voice:Grace", rate: "0.75" });
  offer([ADA, GRACE]);
  assert.equal(manner().voice, GRACE);
});

test("a choice from another page holds here as well", (t) => {
  const { manner, changes } = openVoice(t, [ADA, GRACE]);
  localStorage.setItem("hf-voice", '{"voice":"voice:Ada","rate":"1.5"}');
  window.dispatchEvent(Object.assign(new Event("storage"), { key: "hf-voice" }));
  assert.equal(changes(), 1);
  assert.deepEqual(manner(), { rate: 1.5, voice: ADA, language: "en-US" });
});

/** Shows or hides the page. */
function setVisible(isVisible: boolean): void {
  const value = isVisible ? "visible" : "hidden";
  Object.defineProperty(document, "visibilityState", { value, configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
}

test("the screen stays on as long as it has to", async (t) => {
  openPage(t, "");
  const locks: { released: boolean; release(): Promise<void> }[] = [];
  const request = async (): Promise<unknown> => {
    const lock = {
      released: false,
      release: async (): Promise<void> => {
        lock.released = true;
      },
    };
    locks.push(lock);
    return lock;
  };
  Object.defineProperty(navigator, "wakeLock", { value: { request }, configurable: true });
  const held = async (): Promise<number> => {
    await settle();
    return locks.filter(({ released }) => !released).length;
  };

  const keepOn = screenLock();
  setVisible(true);
  assert.equal(await held(), 0);
  keepOn(true);
  keepOn(true);
  assert.equal(await held(), 1);
  setVisible(false);
  await locks[0]?.release(); // The browser does this.
  assert.equal(await held(), 0);
  setVisible(true);
  assert.equal(await held(), 1);
  keepOn(false);
  assert.equal(await held(), 0);
  setVisible(true);
  assert.equal(await held(), 0);
  assert.equal(locks.length, 2);
});

test("a browser may refuse to keep the screen on", async (t) => {
  openPage(t, "");
  screenLock()(true); // This one does not know how.
  await settle();
  const request = t.mock.fn(() => Promise.reject(new Error("The battery is low")));
  Object.defineProperty(navigator, "wakeLock", { value: { request }, configurable: true });
  const keepOn = screenLock();
  keepOn(true);
  await settle();
  keepOn(false);
  await settle();
  assert.equal(request.mock.callCount(), 1);
});
