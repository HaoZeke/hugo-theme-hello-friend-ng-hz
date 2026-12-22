/** A tag, a category or an entry of another taxonomy. */
export interface Term {
  kind: string;
  title: string;
  path: string;
}

/** A page that search covers. */
export interface SearchPage {
  title: string;
  link: string;
  section: string;
  snippet: string;
  /** The full text, or "" when only the list of pages was loaded. */
  contents: string;
  /** For readers, for example "Dec 21, 2026". */
  date: string;
  /** For sorting, YYYY-MM-DD. */
  isoDate: string;
  /** Minutes, or 0 when unknown. */
  readingTime: number;
  tags: string[];
  categories: string[];
  terms: Term[];
}

const text = (value: unknown): string =>
  value == null || typeof value === "object" ? "" : String(value);

// Front matter may leave a taxonomy out or give it a single value instead of a list.
const texts = (value: unknown): string[] =>
  (Array.isArray(value) ? value : [value]).map(text).filter(Boolean);

/** Reads the rows of index.json. A site can replace the template that writes them. */
export function pagesFromJson(rows: unknown): SearchPage[] {
  if (!Array.isArray(rows)) throw new Error("The search index is not a list");
  return rows.map((row) => ({
    title: text(row.title),
    link: text(row.link),
    section: text(row.section),
    snippet: text(row.snippet),
    contents: text(row.contents),
    date: text(row.date),
    isoDate: text(row.isoDate),
    readingTime: Number(row.readingTime) || 0,
    tags: texts(row.tags),
    categories: texts(row.categories),
    terms: Array.isArray(row.terms)
      ? row.terms.map((term: Partial<Term>) => ({
          kind: text(term.kind),
          title: text(term.title),
          path: text(term.path),
        }))
      : [],
  }));
}
