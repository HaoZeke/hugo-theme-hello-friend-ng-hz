// Builds a Wiktionary lookup link for a single selected word, without making any network request.

export interface LookupEntry {
  /** Normalized single word extracted from the selection. */
  word: string;
  /** Wiktionary language subdomain (for example "en", "fr", "de"). */
  language: string;
  /** Direct Wiktionary lookup address for the word. */
  href: string;
}

/** Leading and trailing punctuation, symbols, and whitespace stripped from a single-word selection. */
const OUTER = /^[\s\p{P}\p{S}]+|[\s\p{P}\p{S}]+$/gu;
/** One word made of Unicode letters/marks with optional internal hyphens or apostrophes. */
const ONE_WORD = /^[\p{L}\p{M}]+(?:['\u2019\u02bc\-\u2010\u2011][\p{L}\p{M}]+)*$/u;
/** Scripts written without spaces between words, capped shorter so a whole clause is not treated as one word. */
const UNSPACED_SCRIPT = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}]+$/u;
const MAX_WORD_LENGTH = 64;
const MAX_UNSPACED_LENGTH = 12;

/** BCP-47 tags whose Wiktionary subdomain differs from the primary subtag. */
const SUBDOMAIN_ALIASES: Readonly<Record<string, string>> = {
  nb: "no",
  nan: "zh-min-nan",
  "zh-min-nan": "zh-min-nan",
  rup: "roa-rup",
  "roa-rup": "roa-rup",
  simple: "simple",
  "en-simple": "simple",
};

const UNDETERMINED = new Set(["und", "mul", "zxx"]);

/**
 * Extracts a single dictionary word from selected text, or returns undefined when the selection spans
 * multiple words, contains digits/code punctuation, or has no letters.
 */
export function singleWord(raw: string): string | undefined {
  const trimmed = raw.normalize("NFC").replace(OUTER, "");
  if (!trimmed || trimmed.length > MAX_WORD_LENGTH) return undefined;
  if (!/\p{L}/u.test(trimmed) || !ONE_WORD.test(trimmed)) return undefined;
  if (UNSPACED_SCRIPT.test(trimmed) && [...trimmed].length > MAX_UNSPACED_LENGTH) return undefined;
  return trimmed.replace(/[\u2019\u02bc]/g, "'").replace(/[\u2010\u2011]/g, "-");
}

/** Maps a BCP-47 language tag (such as "en-us" or "pt-BR") to its Wiktionary language subdomain. */
export function wiktionaryLanguage(language: string | null | undefined): string {
  const normalized = (language ?? "").trim().toLowerCase().replace(/_/g, "-");
  if (!normalized) return "en";
  if (SUBDOMAIN_ALIASES[normalized]) return SUBDOMAIN_ALIASES[normalized];
  const parts = normalized.split("-").filter(Boolean);
  for (let count = parts.length; count >= 2; count -= 1) {
    const prefix = parts.slice(0, count).join("-");
    if (SUBDOMAIN_ALIASES[prefix]) return SUBDOMAIN_ALIASES[prefix];
  }
  const primary = parts[0] ?? "";
  if (SUBDOMAIN_ALIASES[primary]) return SUBDOMAIN_ALIASES[primary];
  if (!/^[a-z]{2,3}$/.test(primary) || UNDETERMINED.has(primary)) return "en";
  return primary;
}

/**
 * Returns the Wiktionary entry link for a single selected word in the given book language, or undefined
 * when the selection is not one word. Makes no network requests.
 */
export function wiktionaryUrl(raw: string, language?: string | null): LookupEntry | undefined {
  const word = singleWord(raw);
  if (!word) return undefined;
  const lang = wiktionaryLanguage(language);
  const params = new URLSearchParams({ search: word, go: "Go" });
  return {
    word,
    language: lang,
    href: `https://${lang}.wiktionary.org/w/index.php?${params.toString()}`,
  };
}
