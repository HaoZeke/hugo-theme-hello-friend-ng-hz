// Per-post bibliography drawer: parses embedded Pandoc #refs, ookcite-work,
// CSL-JSON, and BibTeX records into BibTeX, BibLaTeX, CSL-JSON, RIS, APA, and
// IEEE with copy, download, and optional on-demand OokCite BibTeX enrichment.

import { copyFor } from "./clipboard.ts";
import { download } from "./download.ts";
import { t, tn } from "./i18n.ts";
import { isRecord, records, text as readText } from "./json.ts";
import { announce } from "./status.ts";

export type CitationFormat = "bibtex" | "biblatex" | "csl-json" | "ris" | "apa" | "ieee";

export type EntryType = "article-journal" | "book" | "paper-conference" | "software" | "webpage";

export interface AuthorName {
  family?: string;
  given?: string;
  literal?: string;
}

export interface RawBibEntry {
  id?: string;
  key?: string;
  doi?: string;
  url?: string;
  text?: string;
  italic?: string;
  title?: string;
  authors?: string;
  year?: string;
  venue?: string;
  bibtex?: string;
  csl?: Record<string, unknown>;
}

export interface BibEntry {
  id: string;
  key: string;
  type: EntryType;
  title: string;
  authors: AuthorName[];
  etAl?: boolean;
  year: string;
  month: string;
  containerTitle: string;
  publisher: string;
  volume: string;
  issue: string;
  pages: string;
  doi: string;
  url: string;
  text: string;
  rawBibtex?: string;
  rawCsl?: Record<string, unknown>;
}

export interface FormatMeta {
  readonly label: string;
  readonly ext: string;
  readonly mime: string;
}

export const FORMAT_META: Readonly<Record<CitationFormat, FormatMeta>> = {
  bibtex: { label: "BibTeX", ext: "bib", mime: "application/x-bibtex;charset=utf-8" },
  biblatex: { label: "BibLaTeX", ext: "bib", mime: "application/x-bibtex;charset=utf-8" },
  "csl-json": { label: "CSL-JSON", ext: "json", mime: "application/vnd.citationstyles.csl+json;charset=utf-8" },
  ris: { label: "RIS", ext: "ris", mime: "application/x-research-info-systems;charset=utf-8" },
  apa: { label: "APA", ext: "txt", mime: "text/plain;charset=utf-8" },
  ieee: { label: "IEEE", ext: "txt", mime: "text/plain;charset=utf-8" },
};

const FORMATS: ReadonlySet<string> = new Set<CitationFormat>([
  "bibtex",
  "biblatex",
  "csl-json",
  "ris",
  "apa",
  "ieee",
]);

const PARTICLES = new Set([
  "al",
  "bin",
  "da",
  "de",
  "del",
  "della",
  "den",
  "der",
  "di",
  "du",
  "el",
  "la",
  "le",
  "st",
  "ter",
  "van",
  "von",
]);

const LATEX_ACCENTS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "'": { a: "á", A: "Á", e: "é", E: "É", i: "í", I: "Í", o: "ó", O: "Ó", u: "ú", U: "Ú", y: "ý", Y: "Ý", c: "ć", C: "Ć", n: "ń", N: "Ń" },
  "`": { a: "à", A: "À", e: "è", E: "È", i: "ì", I: "Ì", o: "ò", O: "Ò", u: "ù", U: "Ù" },
  '"': { a: "ä", A: "Ä", e: "ë", E: "Ë", i: "ï", I: "Ï", o: "ö", O: "Ö", u: "ü", U: "Ü", y: "ÿ", Y: "Ÿ" },
  "^": { a: "â", A: "Â", e: "ê", E: "Ê", i: "î", I: "Î", o: "ô", O: "Ô", u: "û", U: "Û" },
  "~": { a: "ã", A: "Ã", n: "ñ", N: "Ñ", o: "õ", O: "Õ" },
  c: { c: "ç", C: "Ç", s: "ş", S: "Ş" },
  v: { c: "č", C: "Č", s: "š", S: "Š", z: "ž", Z: "Ž", r: "ř", R: "Ř" },
  r: { a: "å", A: "Å", u: "ů", U: "Ů" },
  "=": { a: "ā", A: "Ā", e: "ē", E: "Ē", i: "ī", I: "Ī", o: "ō", O: "Ō", u: "ū", U: "Ū" },
};

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "as",
  "at",
  "by",
  "for",
  "from",
  "in",
  "of",
  "on",
  "or",
  "the",
  "to",
  "with",
]);

function isCitationFormat(value: string): value is CitationFormat {
  return FORMATS.has(value);
}

/** Strips protocol prefixes and trailing punctuation from a DOI. */
export function normalizeDoi(raw: string): string {
  let d = raw.trim().replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, "");
  d = d.replace(/[.,;:!?]+$/, "");
  if (d.endsWith(")") && !d.includes("(")) d = d.replace(/\)+$/, "");
  d = d.replace(/[.,;:!?]+$/, "");
  return /^10(?:\.\d+)?\/[^\s<>"{}|\\^`]+$/.test(d) ? d : "";
}

function unescapeLatex(raw: string): string {
  let value = raw.replace(/\s+/g, " ").trim();
  // Strip one or more wrapping brace pairs when balanced across the full string.
  while (value.startsWith("{") && value.endsWith("}")) {
    let depth = 0;
    let wrapsWhole = true;
    for (let i = 0; i < value.length; i += 1) {
      const ch = value[i];
      if (ch === "{" && value[i - 1] !== "\\") depth += 1;
      else if (ch === "}" && value[i - 1] !== "\\") {
        depth -= 1;
        if (depth === 0 && i < value.length - 1) {
          wrapsWhole = false;
          break;
        }
      }
    }
    if (!wrapsWhole || depth !== 0) break;
    value = value.slice(1, -1).trim();
  }
  value = value
    .replace(/\\textbackslash\{\}/g, "\\")
    .replace(/\\textasciitilde\{\}/g, "~")
    .replace(/\\textasciicircum\{\}/g, "^")
    .replace(/\{\\([`'"^~])\{?([A-Za-z])\}?\}/g, (whole, accent: string, letter: string) => LATEX_ACCENTS[accent]?.[letter] ?? whole)
    .replace(/\\([`'"^~])\{([A-Za-z])\}/g, (whole, accent: string, letter: string) => LATEX_ACCENTS[accent]?.[letter] ?? whole)
    .replace(/\\([`'"^~])([A-Za-z])/g, (whole, accent: string, letter: string) => LATEX_ACCENTS[accent]?.[letter] ?? whole)
    .replace(/\{\\([cvr])\{([A-Za-z])\}\}/g, (whole, accent: string, letter: string) => LATEX_ACCENTS[accent]?.[letter] ?? whole)
    .replace(/\\([cvr])\{([A-Za-z])\}/g, (whole, accent: string, letter: string) => LATEX_ACCENTS[accent]?.[letter] ?? whole)
    .replace(/\\([&_%#$~^{}])/g, "$1")
    .replace(/\{\\o\}/g, "ø")
    .replace(/\{\\O\}/g, "Ø")
    .replace(/\{\\aa\}/g, "å")
    .replace(/\{\\AA\}/g, "Å")
    .replace(/\{\\ae\}/g, "æ")
    .replace(/\{\\AE\}/g, "Æ")
    .replace(/--/g, "–")
    .replace(/[{}]/g, "");
  return value.replace(/\s+/g, " ").trim();
}

function escapeLatex(raw: string): string {
  return raw
    .replace(/\\/g, "\\textbackslash{}")
    .replace(/([&_%#${}])/g, "\\$1")
    .replace(/~/g, "\\textasciitilde{}")
    .replace(/\^/g, "\\textasciicircum{}");
}

function mapBibtexType(rawType: string): EntryType {
  switch (rawType.toLowerCase()) {
    case "article":
      return "article-journal";
    case "book":
    case "inbook":
    case "incollection":
      return "book";
    case "inproceedings":
    case "proceedings":
    case "conference":
      return "paper-conference";
    case "software":
      return "software";
    default:
      return "webpage";
  }
}

function mapCslType(rawType: string): EntryType {
  switch (rawType.toLowerCase()) {
    case "article-journal":
    case "article":
    case "article-magazine":
      return "article-journal";
    case "book":
    case "chapter":
      return "book";
    case "paper-conference":
      return "paper-conference";
    case "software":
      return "software";
    default:
      return "webpage";
  }
}

function splitTopLevelAnd(raw: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === "{") depth += 1;
    else if (ch === "}" && depth > 0) depth -= 1;
    else if (depth === 0 && /^\s+and\s+/i.test(raw.slice(i))) {
      const match = /^\s+and\s+/i.exec(raw.slice(i));
      if (match) {
        parts.push(raw.slice(start, i).trim());
        i += match[0].length - 1;
        start = i + 1;
      }
    }
  }
  const tail = raw.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

function splitGivenFamily(name: string): AuthorName {
  const cleaned = name.replace(/\s+/g, " ").trim();
  if (!cleaned) return {};
  if (cleaned.includes(",")) {
    const [familyPart = "", ...rest] = cleaned.split(",");
    const family = familyPart.trim();
    const given = rest.join(",").trim();
    if (family && given) return { family, given };
    return { literal: cleaned };
  }
  const tokens = cleaned.split(/\s+/);
  if (tokens.length === 1) return { literal: cleaned };
  let familyStart = tokens.length - 1;
  while (familyStart > 1 && PARTICLES.has((tokens[familyStart - 1] ?? "").toLowerCase().replace(/\.$/, ""))) {
    familyStart -= 1;
  }
  return {
    given: tokens.slice(0, familyStart).join(" "),
    family: tokens.slice(familyStart).join(" "),
  };
}

function parseBibtexAuthors(raw: string): { authors: AuthorName[]; etAl: boolean } {
  const authors: AuthorName[] = [];
  let etAl = false;
  for (const part of splitTopLevelAnd(raw)) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    if (/^others$/i.test(trimmed)) {
      etAl = true;
      continue;
    }
    // Corporate / literal author wrapped in outer braces, e.g. "{NumPy Developers}".
    if (trimmed.startsWith("{") && trimmed.endsWith("}") && !trimmed.includes(",")) {
      const literal = unescapeLatex(trimmed);
      if (literal) authors.push({ literal });
      continue;
    }
    const clean = unescapeLatex(trimmed);
    if (!clean) continue;
    authors.push(splitGivenFamily(clean));
  }
  return { authors, etAl };
}

function isFamilyParticleChunk(chunk: string): boolean {
  const words = chunk.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return false;
  if (words.length === 1) return true;
  return words.slice(0, -1).every((word) => PARTICLES.has(word.toLowerCase().replace(/\.$/, "")));
}

/** Parses prose author lists (Chicago, APA, or comma-separated Given Family lists). */
export function parseProseAuthors(raw: string): { authors: AuthorName[]; etAl: boolean } {
  let text = raw.replace(/\s+/g, " ").trim();
  if (!text) return { authors: [], etAl: false };

  let etAl = false;
  if (/(?:,\s*|\s+)et\s+al\.?$/i.test(text)) {
    etAl = true;
    text = text.replace(/(?:,\s*|\s+)et\s+al\.?$/i, "").trim();
  }
  text = text.replace(/[,;]+$/, "").trim();
  if (/(?:^|[\s.-])\p{Lu}\.{2,}$/u.test(text)) {
    text = text.replace(/\.{2,}$/, ".");
  } else if (text.endsWith(".") && !/(?:^|[\s.-])\p{Lu}\.$/u.test(text)) {
    text = text.replace(/\.+$/, "").trim();
  }
  if (!text) return { authors: [], etAl };

  // Semicolon-separated list (e.g. "Doe, Jane; Rivera, Alex").
  if (text.includes(";")) {
    const authors = text
      .split(/\s*;\s*/)
      .map((item) => item.replace(/^(?:and|&)\s+/i, "").trim())
      .filter(Boolean)
      .map(splitGivenFamily);
    return { authors, etAl };
  }

  const segments = text
    .split(/\s*,\s*/)
    .map((s) => s.trim())
    .filter(Boolean);

  // Detect "Family, Given" opening (Chicago / APA / inverted first author).
  const firstSegment = segments[0] ?? "";
  const secondSegment = segments[1] ?? "";
  const startsInverted =
    segments.length >= 2 &&
    isFamilyParticleChunk(firstSegment) &&
    !/^(?:and|&)\s+/i.test(secondSegment);

  if (startsInverted) {
    const authors: AuthorName[] = [];
    // Check APA-style all-inverted pairs: "Doe, J., & Rivera, A." or "Doe, J., Smith, K., & Rivera, A."
    const restSegments = segments.slice(2);
    const hasInitialsSecond = /^(?:\p{Lu}\.[\s-]*)+$/u.test(secondSegment) || /^\p{Lu}\.?$/u.test(secondSegment);
    const apaAllInverted =
      hasInitialsSecond &&
      restSegments.length >= 2 &&
      restSegments.length % 2 === 0 &&
      restSegments.every((seg, idx) =>
        idx % 2 === 1
          ? /^(?:\p{Lu}\.[\s-]*)+$/u.test(seg) || /^\p{Lu}\.?$/u.test(seg)
          : isFamilyParticleChunk(seg.replace(/^(?:and|&)\s+/i, "")),
      );

    if (apaAllInverted) {
      authors.push({ family: firstSegment, given: secondSegment });
      for (let i = 0; i < restSegments.length; i += 2) {
        const fam = (restSegments[i] ?? "").replace(/^(?:and|&)\s+/i, "").trim();
        const giv = (restSegments[i + 1] ?? "").trim();
        if (fam) authors.push(giv ? { family: fam, given: giv } : { literal: fam });
      }
      return { authors, etAl };
    }

    // Chicago style: first author is "Family, Given", subsequent authors are "Given Family".
    authors.push({ family: firstSegment, given: secondSegment });
    for (const seg of restSegments) {
      const cleaned = seg.replace(/^(?:and|&)\s+/i, "").trim();
      if (!cleaned) continue;
      // Handle "Given1 Family1 and Given2 Family2" without Oxford comma.
      const subParts = cleaned.split(/\s+(?:and|&)\s+/i).filter(Boolean);
      for (const sub of subParts) authors.push(splitGivenFamily(sub));
    }
    return { authors, etAl };
  }

  // Non-inverted list: "Jane Doe, Alex Rivera" or "Jane Doe and Alex Rivera".
  const authors: AuthorName[] = [];
  for (const seg of segments) {
    const cleaned = seg.replace(/^(?:and|&)\s+/i, "").trim();
    if (!cleaned) continue;
    for (const sub of cleaned.split(/\s+(?:and|&)\s+/i).filter(Boolean)) {
      authors.push(splitGivenFamily(sub));
    }
  }
  return { authors, etAl };
}

/** Parses one or more BibTeX entries from raw `.bib` text. */
export function parseBibtex(raw: string): BibEntry[] {
  const results: BibEntry[] = [];
  let pos = 0;
  const len = raw.length;

  while (pos < len) {
    const at = raw.indexOf("@", pos);
    if (at === -1) break;
    const headerMatch = /^@([A-Za-z]+)\s*([{(])/.exec(raw.slice(at));
    if (!headerMatch) {
      pos = at + 1;
      continue;
    }
    const rawType = headerMatch[1] ?? "";
    const openDelim = headerMatch[2] ?? "{";
    const closeDelim = openDelim === "(" ? ")" : "}";
    const bodyStart = at + headerMatch[0].length;

    // Skip @comment, @preamble, @string directives cleanly.
    let depth = 1;
    let inQuote = false;
    let i = bodyStart;
    while (i < len && depth > 0) {
      const ch = raw[i];
      if (ch === '"' && raw[i - 1] !== "\\" && depth === 1) {
        inQuote = !inQuote;
      } else if (!inQuote) {
        if (ch === openDelim || ch === "{") depth += 1;
        else if (ch === closeDelim || ch === "}") depth -= 1;
      }
      i += 1;
    }
    const entryEnd = i;
    pos = entryEnd;

    if (/^(?:comment|preamble|string)$/i.test(rawType)) continue;
    const rawEntry = raw.slice(at, entryEnd).trim();
    const inner = raw.slice(bodyStart, Math.max(bodyStart, entryEnd - 1));
    const commaIdx = inner.indexOf(",");
    if (commaIdx === -1) continue;

    const key = inner.slice(0, commaIdx).trim();
    const fieldSource = inner.slice(commaIdx + 1);
    const fields: Record<string, string> = {};

    let fp = 0;
    while (fp < fieldSource.length) {
      while (fp < fieldSource.length && /[\s,]/.test(fieldSource[fp] ?? "")) fp += 1;
      if (fp >= fieldSource.length) break;
      const nameStart = fp;
      while (fp < fieldSource.length && /[A-Za-z0-9_-]/.test(fieldSource[fp] ?? "")) fp += 1;
      const fieldName = fieldSource.slice(nameStart, fp).toLowerCase();
      while (fp < fieldSource.length && /\s/.test(fieldSource[fp] ?? "")) fp += 1;
      if (!fieldName || fieldSource[fp] !== "=") {
        while (fp < fieldSource.length && fieldSource[fp] !== ",") fp += 1;
        continue;
      }
      fp += 1; // skip '='

      const valueChunks: string[] = [];
      while (fp < fieldSource.length) {
        while (fp < fieldSource.length && /\s/.test(fieldSource[fp] ?? "")) fp += 1;
        const ch = fieldSource[fp];
        if (ch === "{") {
          let bDepth = 1;
          const vStart = fp + 1;
          fp += 1;
          while (fp < fieldSource.length && bDepth > 0) {
            if (fieldSource[fp] === "{" && fieldSource[fp - 1] !== "\\") bDepth += 1;
            else if (fieldSource[fp] === "}" && fieldSource[fp - 1] !== "\\") bDepth -= 1;
            fp += 1;
          }
          valueChunks.push(fieldSource.slice(vStart, Math.max(vStart, fp - 1)));
        } else if (ch === '"') {
          let bDepth = 0;
          const vStart = fp + 1;
          fp += 1;
          while (fp < fieldSource.length) {
            const c = fieldSource[fp];
            if (c === "{" && fieldSource[fp - 1] !== "\\") bDepth += 1;
            else if (c === "}" && fieldSource[fp - 1] !== "\\" && bDepth > 0) bDepth -= 1;
            else if (c === '"' && fieldSource[fp - 1] !== "\\" && bDepth === 0) {
              fp += 1;
              break;
            }
            fp += 1;
          }
          valueChunks.push(fieldSource.slice(vStart, Math.max(vStart, fp - 1)));
        } else {
          const vStart = fp;
          while (fp < fieldSource.length && !/[,\s#]/.test(fieldSource[fp] ?? "")) fp += 1;
          valueChunks.push(fieldSource.slice(vStart, fp));
        }
        while (fp < fieldSource.length && /\s/.test(fieldSource[fp] ?? "")) fp += 1;
        if (fieldSource[fp] === "#") {
          fp += 1;
          continue;
        }
        if (fieldSource[fp] === ",") fp += 1;
        break;
      }
      fields[fieldName] = valueChunks.join("").trim();
    }

    const authorParsed = parseBibtexAuthors(fields.author ?? fields.editor ?? "");
    const title = unescapeLatex(fields.title ?? "");
    const dateRaw = fields.date ?? "";
    const yearMatch = /\b((?:19|20)\d{2})\b/.exec(fields.year ?? dateRaw);
    const year = yearMatch?.[1] ?? unescapeLatex(fields.year ?? "");
    const month = unescapeLatex(fields.month ?? "");
    const containerTitle = unescapeLatex(fields.journaltitle ?? fields.journal ?? fields.booktitle ?? "");
    const publisher = unescapeLatex(fields.publisher ?? "");
    const volume = unescapeLatex(fields.volume ?? "");
    const issue = unescapeLatex(fields.number ?? fields.issue ?? "");
    const pages = unescapeLatex(fields.pages ?? "").replace(/–/g, "-");
    const doi = normalizeDoi(unescapeLatex(fields.doi ?? ""));
    const url = unescapeLatex(fields.url ?? "") || (doi ? `https://doi.org/${doi}` : "");

    results.push({
      id: "",
      key: key || buildFallbackKey(authorParsed.authors, year, title, results.length + 1),
      type: mapBibtexType(rawType),
      title,
      authors: authorParsed.authors,
      ...(authorParsed.etAl ? { etAl: true } : {}),
      year,
      month,
      containerTitle,
      publisher,
      volume,
      issue,
      pages,
      doi,
      url,
      text: "",
      rawBibtex: rawEntry,
    });
  }

  return results;
}

function buildFallbackKey(authors: readonly AuthorName[], year: string, title: string, index: number): string {
  const firstAuthor = authors[0];
  const fam = (firstAuthor?.family ?? firstAuthor?.literal ?? "ref")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]/g, "")
    .toLowerCase();
  const titleWord =
    title
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .split(/[^A-Za-z0-9]+/)
      .find((w) => w.length > 0 && !STOP_WORDS.has(w.toLowerCase()))
      ?.toLowerCase() ?? "";
  const y = year.replace(/[^0-9]/g, "").slice(0, 4);
  const candidate = `${fam || "ref"}${y}${titleWord}`;
  return candidate || `ref-${index}`;
}

function sanitizeKey(raw: string): string {
  return raw.replace(/[^A-Za-z0-9._:-]+/g, "-").replace(/^-+|-+$/g, "");
}

function parseCslRecord(csl: Record<string, unknown>, raw: RawBibEntry, index: number): BibEntry {
  const cslAuthors: AuthorName[] = [];
  for (const item of records(csl.author)) {
    const family = readText(item.family).trim();
    const given = readText(item.given).trim();
    const literal = readText(item.literal).trim();
    if (family || given) cslAuthors.push({ ...(family ? { family } : {}), ...(given ? { given } : {}) });
    else if (literal) cslAuthors.push({ literal });
  }
  let year = "";
  let month = "";
  if (isRecord(csl.issued) && Array.isArray(csl.issued["date-parts"])) {
    const firstPart = csl.issued["date-parts"][0];
    if (Array.isArray(firstPart)) {
      if (firstPart[0] != null) year = String(firstPart[0]);
      if (firstPart[1] != null) month = String(firstPart[1]);
    }
  }
  const title = readText(csl.title).trim() || (raw.title ?? "").trim();
  const doi = normalizeDoi(readText(csl.DOI) || readText(csl.doi) || (raw.doi ?? ""));
  const url = readText(csl.URL).trim() || readText(csl.url).trim() || (raw.url ?? "").trim() || (doi ? `https://doi.org/${doi}` : "");
  const key =
    sanitizeKey(readText(csl.id).trim() || (raw.key ?? "").trim()) ||
    buildFallbackKey(cslAuthors, year, title, index);

  return {
    id: (raw.id ?? "").trim(),
    key,
    type: mapCslType(readText(csl.type) || "article-journal"),
    title,
    authors: cslAuthors,
    year,
    month,
    containerTitle: readText(csl["container-title"]).trim() || (raw.venue ?? "").trim(),
    publisher: readText(csl.publisher).trim(),
    volume: readText(csl.volume).trim(),
    issue: readText(csl.issue).trim(),
    pages: readText(csl.page).trim().replace(/[–—]/g, "-"),
    doi,
    url,
    text: (raw.text ?? "").trim(),
    rawCsl: csl,
  };
}

function parseVenueSuffix(suffix: string): {
  volume: string;
  issue: string;
  month: string;
  pages: string;
  rest: string;
} {
  let s = suffix.replace(/^[\s.,;:]+/, "").replace(/[.\s]+$/, "").trim();
  let volume = "";
  let issue = "";
  let month = "";
  let pages = "";

  // Pattern: "17 (8): 4929–45" or "16 (March): 103851" or "16: 103899" or "14 (May)" or "17(8), 4929-4945"
  const volMatch =
    /^(\d+)(?:\s*\(([^)]+)\))?(?:\s*[:,\s]\s*(?:pp?\.\s*)?([A-Za-z]?\d+(?:\s*(?:--|–|-)\s*[A-Za-z]?\d+)?))?(.*)$/.exec(
      s,
    );
  if (volMatch) {
    volume = volMatch[1] ?? "";
    const paren = (volMatch[2] ?? "").trim();
    if (paren) {
      if (/^[A-Za-z]+$/.test(paren)) month = paren;
      else issue = paren;
    }
    pages = (volMatch[3] ?? "").replace(/\s*(?:--|–)\s*/g, "-").trim();
    s = (volMatch[4] ?? "").replace(/^[\s.,;:]+/, "").trim();
  }
  return { volume, issue, month, pages, rest: s };
}

/** Parses one raw bibliography entry extracted from a post, carrying previous authors for repeat-author dashes. */
export function parseCslEntry(
  raw: RawBibEntry,
  prevAuthors: readonly AuthorName[] = [],
  index = 1,
): BibEntry {
  const id = (raw.id ?? "").trim();
  const doiFromRaw = normalizeDoi(raw.doi ?? "");
  const urlFromRaw = (raw.url ?? "").trim();
  const text = (raw.text ?? "").trim();

  if (raw.bibtex?.trim()) {
    const parsed = parseBibtex(raw.bibtex)[0];
    if (parsed) {
      const doi = parsed.doi || doiFromRaw;
      const url = parsed.url || urlFromRaw || (doi ? `https://doi.org/${doi}` : "");
      return {
        ...parsed,
        id,
        key: parsed.key || sanitizeKey(raw.key ?? "") || buildFallbackKey(parsed.authors, parsed.year, parsed.title, index),
        doi,
        url,
        text: text || parsed.text,
      };
    }
  }

  if (raw.csl && isRecord(raw.csl) && Object.keys(raw.csl).length > 0) {
    return parseCslRecord(raw.csl, raw, index);
  }

  // Structured fields supplied directly (e.g. ookcite-work shortcode without inline BibTeX).
  if (raw.title && (raw.authors || raw.venue || raw.year)) {
    const parsedAuthors = parseProseAuthors(raw.authors ?? "");
    const year = (raw.year ?? "").trim();
    const title = raw.title.trim();
    const containerTitle = (raw.venue ?? "").trim();
    const url = urlFromRaw || (doiFromRaw ? `https://doi.org/${doiFromRaw}` : "");
    return {
      id,
      key: sanitizeKey(raw.key ?? "") || buildFallbackKey(parsedAuthors.authors, year, title, index),
      type: containerTitle ? "article-journal" : "webpage",
      title,
      authors: parsedAuthors.authors,
      ...(parsedAuthors.etAl ? { etAl: true } : {}),
      year,
      month: "",
      containerTitle,
      publisher: "",
      volume: "",
      issue: "",
      pages: "",
      doi: doiFromRaw,
      url,
      text,
    };
  }

  // Strip trailing URLs / DOIs from Pandoc CSL text before structural parsing.
  let working = text
    .replace(/\s*<?https?:\/\/(?:dx\.)?doi\.org\/\S+>?\s*\.?$/i, "")
    .replace(/\s*doi:\s*10(?:\.\d+)?\/\S+\.?$/i, "")
    .replace(/\s*<?https?:\/\/\S+>?\s*\.?$/i, "")
    .trim();

  // Repeat-author dashes (Chicago style: "———." or "---------.").
  let inherited = false;
  const repeatMatch = /^(?:—{2,}|–{2,}|-{3,}|_{3,})\.?\s*/.exec(working);
  if (repeatMatch) {
    inherited = true;
    working = working.slice(repeatMatch[0].length).trim();
  }

  let authors: AuthorName[] = [];
  let etAl = false;
  let year = "";
  let afterYear = "";

  if (inherited) {
    authors = [...prevAuthors];
    const yearLead = /^((?:19|20)\d{2})[a-z]?(?:\.)?\s*(.*)$/.exec(working);
    if (yearLead) {
      year = yearLead[1] ?? "";
      afterYear = (yearLead[2] ?? "").trim();
    } else {
      afterYear = working;
    }
  } else {
    const apaMatch = /^(.*?)\s*\(((?:19|20)\d{2})[a-z]?\)\.\s*(.*)$/.exec(working);
    const chicagoMatch = /^(.*?)\.\s*((?:19|20)\d{2})[a-z]?\.\s*(.*)$/.exec(working);
    const match = apaMatch ?? chicagoMatch;
    if (match) {
      const authorPart = (match[1] ?? "").trim();
      const parsedAuthors = parseProseAuthors(authorPart);
      authors = parsedAuthors.authors;
      etAl = parsedAuthors.etAl;
      year = match[2] ?? "";
      afterYear = (match[3] ?? "").trim();
    }
  }

  const italic = (raw.italic ?? "").trim();
  let type: EntryType = "webpage";
  let title = (raw.title ?? "").trim();
  let containerTitle = "";
  let publisher = "";
  let volume = "";
  let issue = "";
  let month = "";
  let pages = "";

  if (afterYear) {
    // Quoted article title: "Title." or “Title.”
    const quoteMatch = /^[“"](.+?)[”"]\.?\s*(.*)$/.exec(afterYear);
    if (quoteMatch) {
      type = "article-journal";
      title = (quoteMatch[1] ?? "").replace(/[.,]+$/, "").trim();
      const venuePart = (quoteMatch[2] ?? "").trim();
      if (italic && venuePart.toLowerCase().startsWith(italic.toLowerCase())) {
        containerTitle = italic.replace(/[.,]+$/, "").trim();
        const afterVenue = venuePart.slice(italic.length);
        const parsed = parseVenueSuffix(afterVenue);
        volume = parsed.volume;
        issue = parsed.issue;
        month = parsed.month;
        pages = parsed.pages;
        if (!volume && parsed.rest) publisher = parsed.rest;
      } else {
        const splitVenue = /^(.*?)\s+(\d+(?:\s*\([^)]+\))?[:,\s].*|\d+\s*\([^)]+\).*)$/.exec(venuePart);
        if (splitVenue) {
          containerTitle = (splitVenue[1] ?? "").replace(/[.,]+$/, "").trim();
          const parsed = parseVenueSuffix(splitVenue[2] ?? "");
          volume = parsed.volume;
          issue = parsed.issue;
          month = parsed.month;
          pages = parsed.pages;
        } else {
          containerTitle = venuePart.replace(/[.,]+$/, "").trim();
        }
      }
      if (/proceedings|conference|symposium|workshop/i.test(containerTitle)) {
        type = "paper-conference";
      }
    } else if (italic && afterYear.toLowerCase().includes(italic.toLowerCase())) {
      const idx = afterYear.toLowerCase().indexOf(italic.toLowerCase());
      if (idx <= 2) {
        // Italicized work title -> book or report.
        type = "book";
        title = italic.replace(/[.,]+$/, "").trim();
        publisher = afterYear
          .slice(idx + italic.length)
          .replace(/^[\s.,;:]+/, "")
          .replace(/[.\s]+$/, "")
          .trim();
      } else {
        // APA-style unquoted title followed by italicized journal.
        type = "article-journal";
        title = afterYear.slice(0, idx).replace(/[.\s]+$/, "").trim();
        containerTitle = italic.replace(/[.,]+$/, "").trim();
        const parsed = parseVenueSuffix(afterYear.slice(idx + italic.length));
        volume = parsed.volume;
        issue = parsed.issue;
        month = parsed.month;
        pages = parsed.pages;
      }
    } else {
      const sentenceMatch = /^([^.!?]+[.!?])\s*(.*)$/.exec(afterYear);
      if (sentenceMatch) {
        title = (sentenceMatch[1] ?? "").replace(/\.$/, "").trim();
        publisher = (sentenceMatch[2] ?? "").replace(/\.$/, "").trim();
        type = publisher ? "book" : "webpage";
      } else {
        title = afterYear.replace(/\.$/, "").trim();
      }
    }
  }

  if (!title) {
    title = doiFromRaw ? `DOI ${doiFromRaw}` : working || raw.key || `Reference ${index}`;
  }

  const url = urlFromRaw || (doiFromRaw ? `https://doi.org/${doiFromRaw}` : "");
  const key = sanitizeKey(raw.key ?? "") || buildFallbackKey(authors, year, title, index);

  return {
    id,
    key,
    type,
    title,
    authors,
    ...(etAl ? { etAl: true } : {}),
    year,
    month,
    containerTitle,
    publisher,
    volume,
    issue,
    pages,
    doi: doiFromRaw,
    url,
    text,
  };
}

/** Parses an array of raw entries, preserving previous authors across repeat-author dashes. */
export function parseRawEntries(rawEntries: readonly RawBibEntry[]): BibEntry[] {
  const parsed: BibEntry[] = [];
  let prevAuthors: AuthorName[] = [];
  for (let i = 0; i < rawEntries.length; i += 1) {
    const raw = rawEntries[i];
    if (!raw) continue;
    const entry = parseCslEntry(raw, prevAuthors, i + 1);
    if (entry.authors.length > 0) prevAuthors = entry.authors;
    parsed.push(entry);
  }
  return parsed;
}

function formatBibtexAuthorList(entry: BibEntry): string {
  const parts = entry.authors.map((a) => {
    if (a.literal) return `{${escapeLatex(a.literal)}}`;
    if (a.family && a.given) return `${escapeLatex(a.family)}, ${escapeLatex(a.given)}`;
    return escapeLatex(a.family ?? a.given ?? "");
  });
  if (entry.etAl) parts.push("others");
  return parts.filter(Boolean).join(" and ");
}

function bibtexTypeOf(type: EntryType, biblatex: boolean): string {
  switch (type) {
    case "article-journal":
      return "article";
    case "book":
      return "book";
    case "paper-conference":
      return "inproceedings";
    case "software":
      return "software";
    case "webpage":
      return biblatex ? "online" : "misc";
  }
}

function formatSingleBibtex(entry: BibEntry, biblatex: boolean): string {
  if (!biblatex && entry.rawBibtex?.trim()) {
    return entry.rawBibtex.trim();
  }
  const fields: [string, string][] = [];
  const authorStr = formatBibtexAuthorList(entry);
  if (authorStr) fields.push(["author", authorStr]);
  if (entry.title) fields.push(["title", escapeLatex(entry.title)]);
  if (entry.containerTitle) {
    const fieldName =
      entry.type === "paper-conference" ? "booktitle" : biblatex ? "journaltitle" : "journal";
    fields.push([fieldName, escapeLatex(entry.containerTitle)]);
  }
  if (entry.publisher) fields.push(["publisher", escapeLatex(entry.publisher)]);
  if (entry.year) {
    fields.push([biblatex ? "date" : "year", escapeLatex(entry.year)]);
  }
  if (!biblatex && entry.month) fields.push(["month", escapeLatex(entry.month)]);
  if (entry.volume) fields.push(["volume", escapeLatex(entry.volume)]);
  if (entry.issue) fields.push(["number", escapeLatex(entry.issue)]);
  if (entry.pages) fields.push(["pages", escapeLatex(entry.pages.replace(/-/g, "--"))]);
  if (entry.doi) fields.push(["doi", entry.doi]);
  if (entry.url && (!entry.doi || entry.url !== `https://doi.org/${entry.doi}`)) {
    fields.push(["url", entry.url.replace(/\\/g, "\\textbackslash{}").replace(/([{}])/g, "\\$1")]);
  }

  const lines = [`@${bibtexTypeOf(entry.type, biblatex)}{${entry.key},`];
  for (let i = 0; i < fields.length; i += 1) {
    const pair = fields[i];
    if (!pair) continue;
    const comma = i < fields.length - 1 ? "," : "";
    lines.push(`  ${pair[0]} = {${pair[1]}}${comma}`);
  }
  lines.push("}");
  return lines.join("\n");
}

export function formatBibtex(entries: readonly BibEntry[]): string {
  return entries.map((entry) => formatSingleBibtex(entry, false)).join("\n\n");
}

export function formatBiblatex(entries: readonly BibEntry[]): string {
  return entries.map((entry) => formatSingleBibtex(entry, true)).join("\n\n");
}

export function formatCslJson(entries: readonly BibEntry[]): string {
  const items = entries.map((entry) => {
    if (entry.rawCsl) {
      return { id: entry.key, ...entry.rawCsl };
    }
    const obj: Record<string, unknown> = {
      id: entry.key,
      type: entry.type,
      title: entry.title,
    };
    if (entry.authors.length > 0) {
      obj.author = entry.authors.map((a) =>
        a.literal
          ? { literal: a.literal }
          : { ...(a.family ? { family: a.family } : {}), ...(a.given ? { given: a.given } : {}) },
      );
    }
    const numYear = Number.parseInt(entry.year, 10);
    if (Number.isFinite(numYear)) {
      obj.issued = { "date-parts": [[numYear]] };
    }
    if (entry.containerTitle) obj["container-title"] = entry.containerTitle;
    if (entry.publisher) obj.publisher = entry.publisher;
    if (entry.volume) obj.volume = entry.volume;
    if (entry.issue) obj.issue = entry.issue;
    if (entry.pages) obj.page = entry.pages;
    if (entry.doi) obj.DOI = entry.doi;
    if (entry.url) obj.URL = entry.url;
    return obj;
  });
  return JSON.stringify(items, null, 2);
}

function risTypeOf(type: EntryType): string {
  switch (type) {
    case "article-journal":
      return "JOUR";
    case "book":
      return "BOOK";
    case "paper-conference":
      return "CONF";
    case "software":
      return "COMP";
    case "webpage":
      return "ELEC";
  }
}

export function formatRis(entries: readonly BibEntry[]): string {
  const blocks = entries.map((entry) => {
    const lines: string[] = [`TY  - ${risTypeOf(entry.type)}`, `ID  - ${entry.key}`];
    if (entry.title) lines.push(`TI  - ${entry.title}`);
    for (const a of entry.authors) {
      if (a.literal) lines.push(`AU  - ${a.literal}`);
      else if (a.family && a.given) lines.push(`AU  - ${a.family}, ${a.given}`);
      else if (a.family || a.given) lines.push(`AU  - ${a.family ?? a.given}`);
    }
    if (entry.year) lines.push(`PY  - ${entry.year}`);
    if (entry.containerTitle) {
      lines.push(`${entry.type === "article-journal" ? "JO" : "T2"}  - ${entry.containerTitle}`);
    }
    if (entry.publisher) lines.push(`PB  - ${entry.publisher}`);
    if (entry.volume) lines.push(`VL  - ${entry.volume}`);
    if (entry.issue) lines.push(`IS  - ${entry.issue}`);
    if (entry.pages) {
      const [sp, ep] = entry.pages.split(/\s*(?:--|–|-)\s*/);
      if (sp) lines.push(`SP  - ${sp}`);
      if (ep) lines.push(`EP  - ${ep}`);
    }
    if (entry.doi) lines.push(`DO  - ${entry.doi}`);
    if (entry.url) lines.push(`UR  - ${entry.url}`);
    lines.push("ER  - ");
    return lines.join("\r\n");
  });
  return `${blocks.join("\r\n\r\n")}\r\n`;
}

function initialsOf(given: string): string {
  return given
    .split(/[\s-]+/)
    .filter(Boolean)
    .map((part) => `${part[0]?.toUpperCase() ?? ""}.`)
    .join(" ");
}

function formatApaAuthor(a: AuthorName): string {
  if (a.literal) return a.literal;
  if (a.family && a.given) return `${a.family}, ${initialsOf(a.given)}`;
  return a.family ?? a.given ?? "";
}

function formatApaAuthorList(entry: BibEntry): string {
  const formatted = entry.authors.map(formatApaAuthor).filter(Boolean);
  if (formatted.length === 0) return "";
  if (entry.etAl) return `${formatted[0]} et al.`;
  if (formatted.length === 1) return formatted[0] ?? "";
  if (formatted.length === 2) return `${formatted[0]}, & ${formatted[1]}`;
  if (formatted.length <= 20) return `${formatted.slice(0, -1).join(", ")}, & ${formatted[formatted.length - 1]}`;
  return `${formatted.slice(0, 19).join(", ")}, ... ${formatted[formatted.length - 1]}`;
}

export function formatApa(entries: readonly BibEntry[]): string {
  return entries
    .map((entry) => {
      const parts: string[] = [];
      const authors = formatApaAuthorList(entry);
      const yearStr = `(${entry.year || "n.d."}).`;
      if (authors) parts.push(`${authors} ${yearStr}`);
      else parts.push(yearStr);
      if (entry.title) parts.push(`${entry.title.replace(/\.$/, "")}.`);
      if (entry.containerTitle) {
        let venue = entry.containerTitle;
        if (entry.volume) {
          venue += `, ${entry.volume}`;
          if (entry.issue) venue += `(${entry.issue})`;
        }
        if (entry.pages) venue += `, ${entry.pages}`;
        parts.push(`${venue}.`);
      } else if (entry.publisher) {
        parts.push(`${entry.publisher.replace(/\.$/, "")}.`);
      }
      if (entry.doi) parts.push(`https://doi.org/${entry.doi}`);
      else if (entry.url) parts.push(entry.url);
      return parts.join(" ");
    })
    .join("\n\n");
}

function formatIeeeAuthor(a: AuthorName): string {
  if (a.literal) return a.literal;
  if (a.family && a.given) return `${initialsOf(a.given)} ${a.family}`;
  return a.family ?? a.given ?? "";
}

function formatIeeeAuthorList(entry: BibEntry): string {
  const formatted = entry.authors.map(formatIeeeAuthor).filter(Boolean);
  if (formatted.length === 0) return "";
  if (entry.etAl || formatted.length > 6) return `${formatted[0]} et al.`;
  if (formatted.length === 1) return formatted[0] ?? "";
  if (formatted.length === 2) return `${formatted[0]} and ${formatted[1]}`;
  return `${formatted.slice(0, -1).join(", ")}, and ${formatted[formatted.length - 1]}`;
}

export function formatIeee(entries: readonly BibEntry[]): string {
  return entries
    .map((entry, idx) => {
      const num = `[${idx + 1}]`;
      const parts: string[] = [];
      const authors = formatIeeeAuthorList(entry);
      if (authors) parts.push(`${authors},`);
      if (entry.title) {
        const cleanTitle = entry.title.replace(/\.$/, "");
        parts.push(entry.type === "book" ? `${cleanTitle},` : `"${cleanTitle},"`);
      }
      if (entry.containerTitle) parts.push(`${entry.containerTitle},`);
      if (entry.publisher && !entry.containerTitle) parts.push(`${entry.publisher},`);
      if (entry.volume) parts.push(`vol. ${entry.volume},`);
      if (entry.issue) parts.push(`no. ${entry.issue},`);
      if (entry.pages) {
        const prefix = /[-–]/.test(entry.pages) ? "pp." : "p.";
        parts.push(`${prefix} ${entry.pages},`);
      }
      if (entry.year) parts.push(`${entry.year}.`);
      let line = `${num} ${parts.join(" ").replace(/,$/, ".")}`;
      if (entry.doi) line += ` doi: ${entry.doi}.`;
      else if (entry.url) line += ` Available: ${entry.url}`;
      return line;
    })
    .join("\n\n");
}

export function formatEntries(entries: readonly BibEntry[], format: CitationFormat): string {
  switch (format) {
    case "bibtex":
      return formatBibtex(entries);
    case "biblatex":
      return formatBiblatex(entries);
    case "csl-json":
      return formatCslJson(entries);
    case "ris":
      return formatRis(entries);
    case "apa":
      return formatApa(entries);
    case "ieee":
      return formatIeee(entries);
  }
}

/** Merges authoritative BibTeX records (e.g. from OokCite export.bib) into parsed entries by DOI or key. */
export function mergeBibtexRecords(
  entries: readonly BibEntry[],
  bibtexText: string,
): { entries: BibEntry[]; matched: number } {
  const fetched = parseBibtex(bibtexText);
  const byDoi = new Map<string, BibEntry | "ambiguous">();
  const byKey = new Map<string, BibEntry>();

  for (const rec of fetched) {
    const k = rec.key.toLowerCase();
    if (k && !byKey.has(k)) byKey.set(k, rec);
    const d = rec.doi.toLowerCase();
    if (d) {
      byDoi.set(d, byDoi.has(d) ? "ambiguous" : rec);
    }
  }

  let matched = 0;
  const merged = entries.map((entry) => {
    const doiMatch = entry.doi ? byDoi.get(entry.doi.toLowerCase()) : undefined;
    const candidate =
      doiMatch && doiMatch !== "ambiguous" ? doiMatch : byKey.get(entry.key.toLowerCase());
    if (!candidate) return entry;
    matched += 1;
    return {
      ...candidate,
      id: entry.id,
      text: entry.text,
      doi: candidate.doi || entry.doi,
      url: candidate.url || entry.url,
    };
  });

  return { entries: merged, matched };
}

function selectNodeText(node: Element | null): boolean {
  if (!node || typeof window.getSelection !== "function") return false;
  const selection = window.getSelection();
  if (!selection) return false;
  const range = document.createRange();
  range.selectNodeContents(node);
  selection.removeAllRanges();
  selection.addRange(range);
  return true;
}

export interface MountBibliographyOptions {
  fetchImpl?: typeof fetch;
}

function rawEntryFromRecord(rec: Record<string, unknown>): RawBibEntry {
  const out: RawBibEntry = {};
  const id = readText(rec.id);
  const key = readText(rec.key);
  const doi = readText(rec.doi);
  const url = readText(rec.url);
  const text = readText(rec.text);
  const italic = readText(rec.italic);
  const title = readText(rec.title);
  const authors = readText(rec.authors);
  const year = readText(rec.year);
  const venue = readText(rec.venue);
  const bibtex = readText(rec.bibtex);
  if (id) out.id = id;
  if (key) out.key = key;
  if (doi) out.doi = doi;
  if (url) out.url = url;
  if (text) out.text = text;
  if (italic) out.italic = italic;
  if (title) out.title = title;
  if (authors) out.authors = authors;
  if (year) out.year = year;
  if (venue) out.venue = venue;
  if (bibtex) out.bibtex = bibtex;
  if (isRecord(rec.csl)) out.csl = rec.csl;
  return out;
}

/** Mounts interactive format switching, copy, download, and optional OokCite enrichment on one drawer. */
export function mountBibliographyDrawer(
  root: HTMLElement,
  options: MountBibliographyOptions = {},
): void {
  const dataEl = root.querySelector<HTMLScriptElement>("script[data-bib-data]");
  if (!dataEl) return;

  let slug = root.dataset.bibSlug || "references";
  let entries: BibEntry[] = [];
  try {
    const parsed: unknown = JSON.parse(dataEl.textContent ?? "");
    if (isRecord(parsed)) {
      const parsedSlug = readText(parsed.slug).trim();
      if (parsedSlug) slug = parsedSlug;
      entries = parseRawEntries(records(parsed.entries).map(rawEntryFromRecord));
    }
  } catch {
    return;
  }
  if (entries.length === 0) return;

  const controls = root.querySelector<HTMLElement>("[data-bib-controls]");
  const preview = root.querySelector<HTMLElement>("[data-bib-preview]");
  const previewCode = preview?.querySelector<HTMLElement>("code") ?? preview;
  const status = root.querySelector<HTMLElement>("[data-bib-status]");
  const formatButtons = [...root.querySelectorAll<HTMLButtonElement>("[data-bib-format]")];
  const copyAllBtn = root.querySelector<HTMLButtonElement>("[data-bib-copy]");
  const downloadBtn = root.querySelector<HTMLButtonElement>("[data-bib-download]");
  const enrichBtn = root.querySelector<HTMLButtonElement>("[data-bib-enrich]");
  const entryCopyButtons = [...root.querySelectorAll<HTMLButtonElement>("[data-bib-entry-copy]")];

  if (controls) controls.hidden = false;
  for (const btn of entryCopyButtons) btn.hidden = false;

  let currentFormat: CitationFormat = "bibtex";

  const render = (): void => {
    const meta = FORMAT_META[currentFormat];
    if (previewCode) previewCode.textContent = formatEntries(entries, currentFormat);
    for (const btn of formatButtons) {
      btn.setAttribute("aria-pressed", String(btn.dataset.bibFormat === currentFormat));
    }
    for (const btn of entryCopyButtons) {
      const idx = Number.parseInt(btn.dataset.bibEntryCopy ?? "", 10);
      if (Number.isFinite(idx)) {
        btn.setAttribute(
          "aria-label",
          t("bibliographyCopyEntryLabel", "Copy entry {number} as {format}", {
            number: idx + 1,
            format: meta.label,
          }),
        );
      }
    }
  };

  render();

  for (const btn of formatButtons) {
    btn.addEventListener("click", () => {
      const next = btn.dataset.bibFormat ?? "";
      if (!isCitationFormat(next) || next === currentFormat) return;
      currentFormat = next;
      render();
      if (status) {
        announce(
          status,
          t("bibliographyFormatShown", "Showing {format} format", {
            format: FORMAT_META[currentFormat].label,
          }),
        );
      }
    });
  }

  copyAllBtn?.addEventListener("click", () => {
    const meta = FORMAT_META[currentFormat];
    const formatted = formatEntries(entries, currentFormat);
    void copyFor(copyAllBtn, {
      text: formatted,
      status,
      copied: t("bibliographyCopied", "Copied {format} bibliography", { format: meta.label }),
      refused: () => {
        selectNodeText(previewCode);
        return {
          label: t("copyManually", "Copy manually"),
          message: t("textSelectedCopyManually", "Text selected — press Ctrl+C to copy"),
        };
      },
    });
  });

  downloadBtn?.addEventListener("click", () => {
    const meta = FORMAT_META[currentFormat];
    const formatted = formatEntries(entries, currentFormat);
    const filename = `${slug}-references.${meta.ext}`;
    download(new Blob([formatted], { type: meta.mime }), filename);
    if (status) {
      announce(status, t("bibliographyDownloaded", "Downloaded {filename}", { filename }));
    }
  });

  for (const btn of entryCopyButtons) {
    btn.addEventListener("click", () => {
      const idx = Number.parseInt(btn.dataset.bibEntryCopy ?? "", 10);
      const entry = Number.isFinite(idx) ? entries[idx] : undefined;
      if (!entry) return;
      const meta = FORMAT_META[currentFormat];
      const formatted = formatEntries([entry], currentFormat);
      void copyFor(btn, {
        text: formatted,
        status,
        copied: t("bibliographyEntryCopied", "Copied {format} entry", { format: meta.label }),
        refused: () => ({
          label: t("copyManually", "Copy manually"),
          message: t("textSelectedCopyManually", "Text selected — press Ctrl+C to copy"),
        }),
      });
    });
  }

  const enrichUrl = root.dataset.bibEnrichUrl ?? "";
  if (enrichBtn && enrichUrl) {
    enrichBtn.addEventListener("click", async () => {
      const fetcher = options.fetchImpl ?? globalThis.fetch;
      if (typeof fetcher !== "function") return;
      enrichBtn.disabled = true;
      if (status) announce(status, t("bibliographyEnriching", "Fetching BibTeX from OokCite…"));
      try {
        const res = await fetcher(enrichUrl, { headers: { Accept: "application/x-bibtex, text/plain" } });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const bibText = await res.text();
        const merged = mergeBibtexRecords(entries, bibText);
        if (merged.matched > 0) {
          entries = merged.entries;
          render();
          enrichBtn.hidden = true;
          if (status) {
            announce(
              status,
              tn("bibliographyEnriched", merged.matched, {
                one: "Enriched 1 reference from OokCite",
                other: "Enriched {count} references from OokCite",
              }),
            );
          }
        } else {
          enrichBtn.disabled = false;
          if (status) {
            announce(status, t("bibliographyNoEnrichMatch", "No matching entries found in OokCite."));
          }
        }
      } catch {
        enrichBtn.disabled = false;
        if (status) {
          announce(status, t("bibliographyEnrichFailed", "Could not fetch BibTeX from OokCite."));
        }
      }
    });
  }
}
