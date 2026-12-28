// A voice of the browser reads the book aloud, sentence by sentence. What it says has a color, and the
// text in view goes along.

import { isDialogOpen } from "../dialog.ts";
import { isShown } from "../dom.ts";
import { t } from "../i18n.ts";
import { announce } from "../status.ts";
import { screenLock } from "./awake.ts";
import { colorParts } from "./highlight.ts";
import { partOf } from "./parts.ts";
import { type Sentence, sentencesOf } from "./sentences.ts";
import { browserSpeech, type SpeechEvents } from "./speech.ts";
import type { Goal, OpenChapter, Stage } from "./stage.ts";
import { blockAt, standAt } from "./standing.ts";
import { isOnPage, type Part, reveal } from "./text.ts";
import { mountVoice } from "./voice.ts";

/** The voice goes on when the reader has stayed on another page for so long, in milliseconds. */
const PAUSE = 400;

export interface SpokenBook {
  /** How many chapters it has. */
  chapters: number;
  stage: Pick<Stage, "chapter" | "flow">;
}

export interface SpeakingActions {
  /** Shows the place that the voice has reached. */
  show(chapter: number, goal: Goal): void;
  /** The voice has moved on in the text that is in view. */
  onMove(): void;
  /** The words that the reader has selected. They are no longer selected after this. */
  takeSelected(): Part | undefined;
}

export interface Speaking {
  /** Lets the voice speak from the page in view or from the selected words, or lets it pause. */
  toggle(): void;
  pause(): void;
  /** Whether the voice is actively speaking right now. */
  isActive(): boolean;
  /** The text in view has moved. */
  follow(): void;
  /** The reader has gone to another place in the book. */
  jump(): void;
}

/** Undefined for a browser that has no voices. The page shows no button for them then. */
export function mountSpeaking(
  frame: HTMLElement,
  { chapters, stage }: SpokenBook,
  { show, onMove, takeSelected }: SpeakingActions,
): Speaking | undefined {
  const speech = browserSpeech();
  if (!speech) return undefined;
  const row = partOf(frame, "voice");
  const play = partOf(row, "play");
  const message = partOf(row, "said");
  const openers = [...frame.querySelectorAll<HTMLElement>("[data-reader-aloud]")];
  const listen = partOf(frame, "listen");
  const language = document.documentElement.lang || "en";
  const manner = mountVoice(row, speech, language, () => {
    if (isSpeaking) choose(at);
  });
  const keepScreenOn = screenLock();

  let isSpeaking = false;
  /** The chapter whose sentences these are. */
  let page: OpenChapter | undefined;
  let sentences: Sentence[] = [];
  /** The sentence that the voice is at, or -1. */
  let at = -1;
  /** The word that it has reached. */
  let place = 0;
  /** Whether the voice moves the text, and not the reader. */
  let isOwnMove = false;
  /** Whether the reader has scrolled away from the voice. The text stays with him then. */
  let isAway = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const asVoice = (move: () => void): void => {
    isOwnMove = true;
    move();
    isOwnMove = false;
  };
  /** Whether something lies over the text that would close with the next page, such as a footnote. */
  const isCovered = (): boolean => isDialogOpen() || document.querySelector(":popover-open") !== null;

  const color = (name: string, part: Part | undefined, priority: number): void =>
    colorParts(name, page?.text, part ? [part] : [], priority);
  const colorSentence = (): void => color("reader-spoken", sentences[at], 1);
  const colorWord = (word?: Part): void => color("reader-spoken-word", word, 2);
  const forget = (): void => {
    at = -1;
    colorSentence();
    colorWord();
  };

  /** Finds the sentences of the chapter on the page. */
  const read = (): void => {
    const chapter = stage.chapter();
    if (chapter === page) return;
    page = chapter;
    sentences = sentencesOf(chapter.text, language);
    at = -1;
  };
  /**
   * The first sentence from this one on, or back from it, that has a line on the page. The notes of a
   * chapter count only for a voice that reads them already. -1 when there is none.
   */
  const find = (from: number, by: 1 | -1 = 1, withNotes = sentences[at]?.isNote ?? false): number => {
    for (let index = from; ; index += by) {
      const sentence = sentences[index];
      if (!sentence || !page) return -1;
      if ((withNotes || !sentence.isNote) && isOnPage(page.text, sentence.from)) return index;
    }
  };
  const findAfter = (from: number): number => find(sentences.findIndex(({ to }) => to > from), 1, true);
  /** The first sentence that begins in view. One from the page before counts when no other does. */
  const findInView = (): number => {
    const flow = stage.flow();
    const beginsHere = (index: number): boolean => {
      const sentence = sentences[index];
      return sentence !== undefined && flow.shows(sentence.from);
    };
    const first = findAfter(flow.place());
    const second = find(first + 1, 1, true);
    return first < 0 || beginsHere(first) || !beginsHere(second) ? first : second;
  };
  /** The sentence of the voice, or the first one in view when the reader has gone on without it. */
  const current = (): number => (at >= 0 && (isSpeaking || stage.flow().shows(place)) ? at : findInView());

  /** Brings the word that the voice has reached into view, unless the reader looks at something else. */
  const bring = (): void => {
    const { index, text } = stage.chapter();
    const flow = stage.flow();
    if (flow.shows(place)) {
      isAway = false;
      reveal(text, place); // A wide table scrolls along.
      flow.hold(place);
    } else if (!isAway && !isCovered()) {
      asVoice(() => show(index, place));
    }
  };
  /** Goes to a sentence, and says it while the voice speaks. */
  const choose = (index: number): void => {
    const sentence = sentences[index];
    if (!sentence) return;
    clearTimeout(timer);
    at = index;
    place = sentence.from;
    message.textContent = "";
    bring();
    asVoice(onMove);
    colorSentence();
    colorWord();
    if (isSpeaking) speech.say(sentence.words, manner(), eventsOf(sentence, index));
  };
  const eventsOf = ({ partAt }: Sentence, index: number): SpeechEvents => ({
    onWord(from, length) {
      const word = partAt(from, length);
      place = word.from;
      bring();
      colorWord(length ? word : undefined);
    },
    onEnd: () => goOn(index + 1),
    onFail(reason) {
      pause();
      if (reason === "interrupted" || reason === "canceled") return; // Something else has stopped it.
      const missing = t(
        "readerNoVoice",
        "This browser has no voice for reading aloud. On Linux, voices come with speech-dispatcher.",
      );
      announce(message, speech.voices().length ? t("readerVoiceBroken", "This voice does not work here.") : missing);
    },
  });
  /** Goes to the first sentence from this one on, in this chapter or in one of the next. */
  const goOn = (from: number): void => {
    const next = find(from);
    if (next >= 0) return choose(next);
    const { index } = stage.chapter();
    if (index + 1 < chapters && (isAway || isCovered())) return pause(); // The chapter in view stays.
    for (let chapter = index + 1; chapter < chapters; chapter += 1) {
      asVoice(() => show(chapter, "start"));
      read();
      const first = find(0);
      if (first >= 0) return choose(first);
    }
    pause();
    forget();
    announce(message, t("readerEndOfBook", "This is the end of the book."));
  };
  /** Follows a wish of the reader, who sees where it leads. */
  const goTo = (index: number): void => {
    isAway = false;
    if (index < 0) goOn(sentences.length);
    else choose(index);
  };

  const setOpen = (isOpen: boolean): void => {
    row.hidden = !isOpen;
    for (const opener of openers) opener.setAttribute("aria-expanded", String(isOpen));
    stage.flow().keepUp();
  };
  const setSpeaking = (isOn: boolean): void => {
    isSpeaking = isOn;
    play.setAttribute("aria-pressed", String(isOn));
    keepScreenOn(isOn);
  };
  const start = (): void => {
    const selected = takeSelected();
    read();
    const first = selected ? findAfter(selected.from) : current(); // The controls take room from the page.
    setOpen(true);
    setSpeaking(true);
    goTo(first);
  };
  const pause = (): void => {
    if (!isSpeaking) return;
    setSpeaking(false);
    clearTimeout(timer);
    speech.stop();
    colorWord();
  };
  const toggle = (): void => (isSpeaking ? pause() : start());
  /** The first step after a turned page leads to the sentence in view. */
  const step = (by: 1 | -1): void => {
    read();
    const from = current();
    let next = from >= 0 && from === at ? find(at + by, by) : from;
    if (next < 0 && by < 0) next = from < 0 ? find(sentences.length - 1, -1) : at; // The first one starts again.
    goTo(next);
  };
  const close = (): void => {
    const hadFocus = row.contains(document.activeElement);
    pause();
    forget();
    setOpen(false);
    if (!hadFocus) return;
    const opener = openers.find(isShown);
    if (opener) opener.focus({ preventScroll: true });
    else standAt(blockAt(stage.chapter().text, stage.flow().place()) ?? partOf(frame, "text"));
  };
  /** Falls silent, and goes on with what is in view as soon as the reader stays there. */
  const wait = (): void => {
    speech.stop();
    forget();
    clearTimeout(timer);
    timer = setTimeout(() => {
      read();
      goTo(findInView());
    }, PAUSE);
  };

  play.addEventListener("click", toggle);
  partOf(row, "sentence-back").addEventListener("click", () => step(-1));
  partOf(row, "sentence-next").addEventListener("click", () => step(1));
  partOf(row, "stop").addEventListener("click", close);
  listen.hidden = false;
  listen.addEventListener("click", start);
  for (const opener of openers) {
    opener.hidden = false;
    opener.addEventListener("click", () => {
      opener.closest<HTMLElement>("[popover]")?.hidePopover();
      if (!row.hidden) return close();
      start();
      play.focus({ preventScroll: true });
    });
  }
  window.addEventListener("pagehide", pause); // The voice would go on without the page.

  return {
    toggle,
    pause,
    isActive: () => isSpeaking,
    follow() {
      if (isOwnMove || !isSpeaking || isCovered()) return; // The options can change the pages.
      const flow = stage.flow();
      if (at >= 0 && stage.chapter() === page && flow.shows(place)) isAway = false;
      else if (flow.page()) wait();
      else isAway = true;
    },
    jump() {
      if (isSpeaking) wait();
      else forget();
    },
  };
}
