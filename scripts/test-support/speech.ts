// Voices for the page of a test, which has none of its own. What they say ends when the test says so.

/** A voice as a browser describes it. */
export function voiceCalled(
  name: string,
  lang = "en-US",
  more: Partial<SpeechSynthesisVoice> = {},
): SpeechSynthesisVoice {
  return { name, lang, voiceURI: `voice:${name}`, localService: true, default: false, ...more };
}

interface Said extends EventTarget {
  text: string;
  rate: number;
  lang: string;
  voice: SpeechSynthesisVoice | null;
}

export interface TestVoices {
  /** Everything that the page has given to a voice so far. The last one is said now. */
  said: Said[];
  /** The voice begins to speak. */
  begin(): void;
  /** It has reached a word. Not every browser tells how long that is. */
  reach(word: string, charLength?: number): void;
  end(): void;
  fail(error: SpeechSynthesisErrorCode): void;
  /** The browser has other voices now. Not every one tells it. */
  offer(voices: SpeechSynthesisVoice[], isTold?: boolean): void;
}

const USUAL = voiceCalled("Ada", "en-US", { default: true });

/** Adds voices to the page that is open. */
export function addVoices(voices: SpeechSynthesisVoice[] = [USUAL]): TestVoices {
  class SpeechSynthesisUtterance extends window.EventTarget {
    text: string;
    rate = 1;
    lang = "";
    voice: SpeechSynthesisVoice | null = null;
    constructor(text: string) {
      super();
      this.text = text;
    }
  }
  const said: Said[] = [];
  let spoken: Said | undefined;

  const send = (target: EventTarget | undefined, type: string, more = {}): void => {
    target?.dispatchEvent(Object.assign(new Event(type), more));
  };
  /** The next text can begin before the page has heard of the end of this one. */
  const finish = (type: "end" | "error", more = {}): void => {
    const last = spoken;
    spoken = undefined;
    speechSynthesis.speaking = false;
    send(last, type, more);
  };
  const speechSynthesis = Object.assign(new window.EventTarget(), {
    speaking: false,
    pending: false,
    getVoices: (): SpeechSynthesisVoice[] => voices,
    speak(utterance: Said): void {
      said.push(utterance);
      spoken = utterance;
      speechSynthesis.speaking = true;
    },
    // Safari sends the last event before this returns.
    cancel: (): void => finish("end"),
  });
  Object.assign(window, { speechSynthesis, SpeechSynthesisUtterance });

  return {
    said,
    begin: () => send(spoken, "start"),
    reach(word, charLength = word.length) {
      send(spoken, "boundary", { name: "word", charIndex: spoken?.text.indexOf(word), charLength });
    },
    end: () => finish("end"),
    fail: (error) => finish("error", { error }),
    offer(others, isTold = true) {
      voices = others;
      if (isTold) send(speechSynthesis, "voiceschanged");
    },
  };
}
