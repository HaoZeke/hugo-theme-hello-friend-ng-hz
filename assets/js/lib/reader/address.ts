// The addresses of the reader. "?book=<name>" opens a book where it was left, and
// "&chapter=<name>#<id>" a place in it.

export interface Address {
  book: string;
  /** Without one, the book opens where it was left. */
  chapter: string;
  /** The ID of an element in the chapter, or "". */
  id: string;
}

/** An address for a link on this page. */
export function writeAddress({ book, chapter, id }: Address): string {
  const query = new URLSearchParams({ book });
  if (chapter) query.set("chapter", chapter);
  const hash = id && (id.startsWith("quote=") || id.startsWith("notes=") ? id : encodeURIComponent(id));
  return `?${query}${hash && `#${hash}`}`;
}

/** What an address says, or null when it leads to another page or to no book. */
export function readAddress(href: string): Address | null {
  const url = new URL(href, location.href);
  const book = url.searchParams.get("book");
  if (url.origin !== location.origin || url.pathname !== location.pathname || !book) return null;
  return { book, chapter: url.searchParams.get("chapter") ?? "", id: decoded(url.hash.slice(1)) };
}

/** Text from an address with its codes read. A "%" that starts none stays as it is. */
export function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}
