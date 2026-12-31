import { parseMarkup } from "./trusted-types.ts";

/** Turns every run of white space into one space. */
export function collapse(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** The text of a value that may hold markup. An inert document parses it, so nothing in it runs. */
export function plainText(markup: unknown): string {
  const text = markup == null ? "" : String(markup);
  if (!/[<&]/.test(text)) return collapse(text);
  return collapse(parseMarkup(text, "text/html").body.textContent ?? "");
}

/** Only the letters and digits, without accents, to see whether two texts say the same. */
export function lettersOf(text: string): string {
  return text.normalize("NFD").toLowerCase().replace(/[^\p{L}\d]/gu, "");
}

/** The words of a query, in lower case. */
export function wordsOf(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}

/** A heading without its permalink sign. "C#" keeps its own. */
export function headingText(text: string): string {
  return collapse(text).replace(/(?:(?:^|\s)#|\s?[¶§])+$/, "");
}

/** At most max characters, cut at a space where one is near. */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${space > max * 0.6 ? cut.slice(0, space) : cut}…`;
}

/** The part of a long text around a match, cut at spaces where they are near. */
export function excerpt(text: string, matchAt: number, max = 205): string {
  if (matchAt < 0) return "";
  let from = Math.max(0, matchAt - 68);
  if (from > 0) {
    const space = text.indexOf(" ", from);
    if (space > from && space < matchAt && space - from <= 24) from = space + 1;
  }
  let to = Math.min(text.length, from + max);
  if (to < text.length) {
    const space = text.lastIndexOf(" ", to);
    if (space > from + max * 0.6) to = space;
  }
  const part = text.slice(from, to).trim();
  return part && `${from > 0 ? "…" : ""}${part}${to < text.length ? "…" : ""}`;
}
