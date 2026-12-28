// Which voice of the browser reads aloud, and how fast. The choice holds for every book.

import { append } from "../dom.ts";
import { pageLanguage } from "../i18n.ts";
import { onPreferenceChange, readRecord, savePreference } from "../preference.ts";
import { partOf } from "./parts.ts";
import { type Manner, type Speech, tagOf } from "./speech.ts";

const PREFERENCE = "hf-voice";

const countriesByLanguage = new Map<string, Intl.DisplayNames>();

function regionNames(language: string): Intl.DisplayNames {
  let names = countriesByLanguage.get(language);
  if (!names) {
    try {
      names = new Intl.DisplayNames([language], { type: "region" });
    } catch {
      names = new Intl.DisplayNames(["en"], { type: "region" });
    }
    countriesByLanguage.set(language, names);
  }
  return names;
}

/** What the browser calls a voice. Not every one has given its voices an address. */
const nameOf = ({ voiceURI, name }: SpeechSynthesisVoice): string => voiceURI || name;

/**
 * Lets the reader choose a speed and a voice in the language of the page. Returns a function that
 * gives his choice. The other one runs when he has changed it.
 */
export function mountVoice(row: HTMLElement, speech: Speech, language: string, onChange: () => void): () => Manner {
  const speed = partOf<HTMLSelectElement>(row, "speed");
  const list = partOf<HTMLSelectElement>(row, "voices");
  let voices: SpeechSynthesisVoice[] = [];
  /** The voice for a reader who has chosen none, when the browser would not take a good one. */
  let usual: SpeechSynthesisVoice | undefined;

  /** A voice can be missing for a while. The choice stays then, but it has no effect. */
  const restore = (): void => {
    const { rate, voice } = readRecord(PREFERENCE);
    speed.value = String(rate);
    if (speed.selectedIndex < 0) speed.value = "1";
    list.value = String(voice);
    if (list.selectedIndex < 0) list.value = "";
  };
  const fill = (): void => {
    const [code = ""] = tagOf(language).split("-");
    const own = speech.voices().filter(({ lang }) => tagOf(lang).split("-")[0] === code);
    // On Linux, a voice also comes in a hundred disguises, such as "English+whisper".
    voices = own.filter(({ name }) => !name.includes("+"));
    usual = undefined;
    if (voices.length < own.length) usual = voices.find(({ lang }) => tagOf(lang) === tagOf(language)) ?? voices[0];

    for (const option of [...list.options].slice(1)) option.remove(); // The first one stands for the usual voice.
    const displayLanguage = pageLanguage();
    const entries = voices.map((voice) => ({ label: labelOf(voice, displayLanguage), name: nameOf(voice) }));
    entries.sort((one, other) => one.label.localeCompare(other.label, displayLanguage));
    for (const { label, name } of entries) append(list, "option", "", label).value = name;
    const hasVoices = entries.length >= 2;
    list.hidden = !hasVoices;
    const voicesState = hasVoices ? "on" : "off";
    if (row.dataset.hasVoices !== voicesState) row.dataset.hasVoices = voicesState;
    restore();
  };

  fill();
  speech.onVoices(fill);
  row.addEventListener("change", ({ target }) => {
    const { name, value } = target as HTMLSelectElement;
    if (name !== "rate" && name !== "voice") return;
    savePreference(PREFERENCE, JSON.stringify({ ...readRecord(PREFERENCE), [name]: value }));
    onChange();
  });
  onPreferenceChange(PREFERENCE, () => {
    restore();
    onChange();
  });

  return () => {
    if (!voices.length) fill(); // Not every browser tells when it has loaded them.
    return {
      rate: Number(speed.value),
      voice: voices.find((voice) => nameOf(voice) === list.value) ?? usual,
      language,
    };
  };
}

/** The name of a voice with the country of its accent, such as "Daniel (United Kingdom)". */
function labelOf({ name, lang }: SpeechSynthesisVoice, displayLanguage: string): string {
  const region = /-([a-z]{2}|\d{3})(?=-|$)/.exec(tagOf(lang))?.[1];
  const country = region && regionNames(displayLanguage).of(region.toUpperCase());
  return !country || name.includes("(") || name.includes(country) ? name : `${name} (${country})`;
}
