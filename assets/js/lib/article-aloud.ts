// Standalone Web Speech Read Aloud for individual blog posts, reusing the reader's sentence
// splitter, formula speech formatter, voice selector, and CSS Custom Highlights engine.

import { scrollBehavior } from "./dom.ts";
import { t } from "./i18n.ts";
import { screenLock } from "./reader/awake.ts";
import { colorParts } from "./reader/highlight.ts";
import { createMediaSession } from "./reader/media-session.ts";
import { type Sentence, sentencesOf } from "./reader/sentences.ts";
import { browserSpeech, type SpeechEvents } from "./reader/speech.ts";
import {
  boxAt,
  type ChapterText,
  foldsAround,
  indexAt,
  type Part,
  partIn,
  readText,
  reveal,
} from "./reader/text.ts";
import { mountVoice } from "./reader/voice.ts";
import { announce } from "./status.ts";

export interface ArticleAloudInfo {
  title?: string;
  authors?: readonly string[];
}

export interface ArticleAloud {
  toggle(): void;
  pause(): void;
  step(by: 1 | -1): void;
  close(): void;
  isActive(): boolean;
}

function isVisibleElement(el: Element): boolean {
  if (typeof el.checkVisibility === "function") return el.checkVisibility();
  for (let cur: Element | null = el; cur; cur = cur.parentElement) {
    if (cur.hasAttribute("hidden")) return false;
    if (cur.localName === "details" && !(cur as HTMLDetailsElement).open) {
      const summary = cur.querySelector(":scope > summary");
      if (!summary || !summary.contains(el)) return false;
    }
    if (getComputedStyle(cur).display === "none") return false;
  }
  return true;
}

/** Mounts standalone Read Aloud controls on an article page. Returns undefined when TTS is unavailable. */
export function mountArticleAloud(
  root: HTMLElement,
  content: HTMLElement,
  info: ArticleAloudInfo = {},
): ArticleAloud | undefined {
  const opener = root.querySelector<HTMLButtonElement>("[data-article-aloud]");
  const row = root.querySelector<HTMLElement>("[data-article-voice]");
  const play = row?.querySelector<HTMLButtonElement>("[data-article-play]");
  const back = row?.querySelector<HTMLButtonElement>("[data-article-sentence-back]");
  const nextBtn = row?.querySelector<HTMLButtonElement>("[data-article-sentence-next]");
  const stopBtn = row?.querySelector<HTMLButtonElement>("[data-article-stop]");
  const message = row?.querySelector<HTMLElement>("[data-article-said]");
  if (!opener || !row || !play || !back || !nextBtn || !stopBtn || !message) return undefined;

  const speech = browserSpeech();
  if (!speech) {
    opener.dataset.unavailable = "";
    return undefined;
  }

  const language = document.documentElement.lang || "en";
  const title = info.title || document.title;
  const authors = info.authors ?? [];
  const manner = mountVoice(row, speech, language, () => {
    if (isSpeaking && at >= 0) choose(at);
  });
  const keepScreenOn = screenLock();

  let chapter: ChapterText | undefined;
  let sentences: Sentence[] = [];
  let isSpeaking = false;
  let at = -1;
  let isAway = false;
  let isOwnScroll = false;
  let scrollTimer: ReturnType<typeof setTimeout> | undefined;

  const mediaSession = createMediaSession(
    { title, authors },
    {
      play: () => {
        if (!isSpeaking) start();
      },
      pause: () => pause(),
      previous: () => step(-1),
      next: () => step(1),
      stop: () => close(),
    },
  );

  const color = (name: string, part: Part | undefined, priority: number): void =>
    colorParts(name, chapter, part ? [part] : [], priority);
  const colorSentence = (): void => color("article-spoken", sentences[at], 1);
  const colorWord = (word?: Part): void => color("article-spoken-word", word, 2);
  const forget = (): void => {
    at = -1;
    colorSentence();
    colorWord();
  };

  const ensureSentences = (): void => {
    if (chapter) return;
    chapter = readText(content);
    sentences = sentencesOf(chapter, language);
  };

  const sentenceShown = (sentence: Sentence): boolean => {
    if (!chapter) return false;
    const piece = chapter.pieces[indexAt(chapter.pieces, sentence.from)];
    const el = piece ? (piece.node instanceof Element ? piece.node : piece.node.parentElement) : null;
    if (!el || !isVisibleElement(el)) return false;
    return foldsAround(chapter, sentence).every(({ open }) => open);
  };

  const find = (from: number, by: 1 | -1 = 1, withNotes = sentences[at]?.isNote ?? false): number => {
    for (let index = from; ; index += by) {
      const sentence = sentences[index];
      if (!sentence) return -1;
      if ((withNotes || !sentence.isNote) && sentenceShown(sentence)) return index;
    }
  };

  const takeSelectionOffset = (): number | undefined => {
    if (!chapter) return undefined;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return undefined;
    const range = sel.getRangeAt(0);
    if (!content.contains(range.commonAncestorContainer)) return undefined;
    const part = partIn(chapter, range);
    if (!part) return undefined;
    sel.removeAllRanges();
    return part.from;
  };

  const scrollToOffset = (offset: number): void => {
    if (!chapter || isAway) return;
    reveal(chapter, offset);
    const box = boxAt(chapter, offset);
    if (box && box.height > 0 && box.top >= 48 && box.bottom <= window.innerHeight - 48) return;
    const piece = chapter.pieces[indexAt(chapter.pieces, offset)];
    const target = piece ? (piece.node instanceof Element ? piece.node : piece.node.parentElement) : null;
    if (!target || typeof target.scrollIntoView !== "function") return;
    isOwnScroll = true;
    target.scrollIntoView({ block: "center", behavior: scrollBehavior() });
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      isOwnScroll = false;
    }, 350);
  };

  const setOpen = (isOpen: boolean): void => {
    row.hidden = !isOpen;
    opener.setAttribute("aria-expanded", String(isOpen));
  };

  const setSpeaking = (on: boolean): void => {
    isSpeaking = on;
    play.setAttribute("aria-pressed", String(on));
    keepScreenOn(on);
    if (!row.hidden) mediaSession.update(title, on ? "playing" : "paused");
  };

  const eventsOf = ({ partAt }: Sentence, index: number): SpeechEvents => ({
    onWord(from, length) {
      const word = partAt(from, length);
      scrollToOffset(word.from);
      colorWord(length ? word : undefined);
    },
    onEnd: () => goOn(index + 1),
    onFail(reason) {
      pause();
      if (reason === "interrupted" || reason === "canceled") return;
      const missing = t(
        "articleAloudNoVoice",
        "This browser has no voice for reading aloud. On Linux, voices come with speech-dispatcher.",
      );
      announce(
        message,
        speech.voices().length ? t("articleAloudVoiceBroken", "This voice does not work here.") : missing,
      );
    },
  });

  const choose = (index: number): void => {
    const sentence = sentences[index];
    if (!sentence) return;
    at = index;
    if (message.textContent) message.textContent = "";
    scrollToOffset(sentence.from);
    colorSentence();
    colorWord();
    if (!row.hidden) mediaSession.update(title, isSpeaking ? "playing" : "paused");
    if (isSpeaking) speech.say(sentence.words, manner(), eventsOf(sentence, index));
  };

  const goOn = (from: number): void => {
    const next = find(from);
    if (next >= 0) return choose(next);
    pause();
    forget();
    announce(message, t("articleAloudEnd", "Finished reading this article."));
  };

  const start = (): void => {
    ensureSentences();
    const selectedOffset = takeSelectionOffset();
    let index = at;
    if (selectedOffset !== undefined) {
      const hit = sentences.findIndex(({ to }) => to > selectedOffset);
      index = hit >= 0 ? find(hit, 1, true) : find(0);
    } else if (index < 0) {
      index = find(0);
    }
    if (index < 0) {
      setOpen(true);
      announce(message, t("articleAloudEnd", "Finished reading this article."));
      return;
    }
    isAway = false;
    setOpen(true);
    setSpeaking(true);
    choose(index);
  };

  const pause = (): void => {
    if (!isSpeaking) return;
    setSpeaking(false);
    speech.stop();
    colorWord();
  };

  const toggle = (): void => (isSpeaking ? pause() : start());

  const step = (by: 1 | -1): void => {
    ensureSentences();
    isAway = false;
    let target: number;
    if (at < 0) {
      target = by > 0 ? find(0) : find(sentences.length - 1, -1);
    } else {
      target = find(at + by, by);
      if (target < 0 && by < 0) target = at;
    }
    if (target < 0) {
      goOn(sentences.length);
      return;
    }
    if (row.hidden) setOpen(true);
    choose(target);
  };

  const close = (): void => {
    const hadFocus = row.contains(document.activeElement);
    pause();
    forget();
    setOpen(false);
    mediaSession.clear();
    if (hadFocus) opener.focus({ preventScroll: true });
  };

  opener.hidden = false;
  opener.addEventListener("click", () => {
    if (!row.hidden) {
      close();
      return;
    }
    start();
    play.focus({ preventScroll: true });
  });
  play.addEventListener("click", toggle);
  back.addEventListener("click", () => step(-1));
  nextBtn.addEventListener("click", () => step(1));
  stopBtn.addEventListener("click", close);

  window.addEventListener(
    "scroll",
    () => {
      if (isSpeaking && !isOwnScroll) isAway = true;
    },
    { passive: true },
  );

  // Stop speech on navigation without mutating DOM when inactive (preserves bfcache).
  window.addEventListener("pagehide", () => {
    if (!isSpeaking && row.hidden) return;
    pause();
    mediaSession.clear();
  });

  return {
    toggle,
    pause,
    step,
    close,
    isActive: () => isSpeaking,
  };
}
