// The voices of the browser. One of them says a text, and tells which word it has reached if it can.

/** How a text is said. */
export interface Manner {
  /** 1 is the usual speed. */
  rate: number;
  /** Undefined for the voice that the browser chooses. */
  voice: SpeechSynthesisVoice | undefined;
  language: string;
}

export interface SpeechEvents {
  /** The voice has reached this character. The length is that of a word, or 0 when it does not tell them. */
  onWord(at: number, length: number): void;
  onEnd(): void;
  /** Nothing more is said. The browser has a name for the reason, unless the voice stays silent. */
  onFail(reason: SpeechSynthesisErrorCode | "silent"): void;
}

export interface Speech {
  voices(): SpeechSynthesisVoice[];
  /** Runs when the browser has got other voices. Many load them only after somebody has asked. */
  onVoices(run: () => void): void;
  /** Says a text in the place of the one before. */
  say(text: string, manner: Manner, events: SpeechEvents): void;
  stop(): void;
}

/** A voice that comes over the network can fall silent after 15 seconds, so it gets no longer text at once. */
const LONGEST = 160;
/** Safari can lose a text that follows so soon after another one was broken off, in milliseconds. */
const REST = 60;
/** A voice that has said nothing for so long does not work. Firefox does not tell that itself. */
const PATIENCE = 5000;

/** A tag such as "en-US", as Android writes it as well: "en_US". */
export const tagOf = (language: string): string => language.toLowerCase().replaceAll("_", "-");

/** Undefined for a browser without voices. One that has none installed is not among these. */
export function browserSpeech(): Speech | undefined {
  const synthesis = window.speechSynthesis as SpeechSynthesis | undefined;
  if (!synthesis) return undefined;

  /** What is said now. The events of anything else come too late. */
  let spoken: SpeechSynthesisUtterance | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let brokenOff = Number.NEGATIVE_INFINITY;

  const stop = (): void => {
    spoken = undefined;
    clearTimeout(timer);
    if (!synthesis.speaking && !synthesis.pending) return;
    synthesis.cancel();
    brokenOff = performance.now();
  };

  return {
    voices: () => synthesis.getVoices(),
    onVoices: (run) => synthesis.addEventListener("voiceschanged", run),
    stop,
    say(text, { rate, voice, language }, { onWord, onEnd, onFail }) {
      stop();
      // Without a choice, the browser takes its usual voice if that speaks this language.
      const isUsual = (each: SpeechSynthesisVoice): boolean => each.default && tagOf(each.lang) === tagOf(language);
      const used = voice ?? synthesis.getVoices().find(isUsual);
      const parts = partsOf(text, used?.localService ? text.length : LONGEST * Math.min(rate, 1));

      const fail = (reason: SpeechSynthesisErrorCode | "silent"): void => {
        stop();
        onFail(reason);
      };
      const sayNext = (): void => {
        clearTimeout(timer);
        const part = parts.shift();
        if (!part) return onEnd();
        const utterance = new window.SpeechSynthesisUtterance(part.text);
        utterance.rate = rate;
        utterance.lang = voice?.lang ?? language;
        utterance.voice = voice ?? null;
        const on = <Type extends keyof SpeechSynthesisUtteranceEventMap>(
          type: Type,
          run: (event: SpeechSynthesisUtteranceEventMap[Type]) => void,
        ): void =>
          utterance.addEventListener(type, (event) => {
            if (utterance === spoken) run(event);
          });
        on("start", () => clearTimeout(timer));
        on("boundary", ({ name, charIndex, charLength }) => {
          if (name === "word") onWord(part.at + charIndex, charLength || lengthOfWord(part.text.slice(charIndex)));
        });
        on("end", sayNext);
        on("error", ({ error }) => fail(error));
        // All of this comes first, since Safari sends the first event before "speak" has returned.
        spoken = utterance;
        timer = setTimeout(() => fail("silent"), PATIENCE);
        onWord(part.at, 0);
        synthesis.speak(utterance);
      };

      const wait = brokenOff + REST - performance.now();
      if (wait > 0) timer = setTimeout(sayNext, wait);
      else sayNext(); // An iPhone speaks only when this happens within the click of the reader.
    },
  };
}

/** Cuts a text behind its commas, or else between two words, so that no part is longer than this. */
function partsOf(text: string, longest: number): { text: string; at: number }[] {
  const parts: { text: string; at: number }[] = [];
  let at = 0;
  while (text.length - at > longest) {
    const room = text.slice(at, at + longest);
    const [toComma = ""] = /^[^]*(?:[,;:–—](?=\s)|[、，；：])/.exec(room) ?? [];
    const [toSpace = room] = /^[^]*\s/.exec(room) ?? [];
    const part = toComma.length > longest / 4 ? toComma : toSpace;
    parts.push({ text: part, at });
    at += part.length;
  }
  parts.push({ text: text.slice(at), at });
  return parts;
}

/** How long the word at the start of a text is. Not every browser tells it. */
function lengthOfWord(text: string): number {
  return /^[\p{L}\p{M}\p{N}'’_-]+/u.exec(text)?.[0].length ?? 0;
}
