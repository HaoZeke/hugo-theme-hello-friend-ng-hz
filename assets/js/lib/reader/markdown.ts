// Writes the marks of a book down as Markdown, for a program that keeps notes.

import type { PlacedMark } from "./marks.ts";

export interface NotedChapter {
  title: string;
  /** The full address of the chapter, or "" when it has none. */
  address: string;
}

/** The marks have to come in the order of the book. */
export function asMarkdown(
  book: string,
  chapters: readonly NotedChapter[],
  marks: readonly PlacedMark[],
): string {
  const blocks = [`# Notes on ${literal(book)}`];
  let last: number | undefined;
  for (const { mark, chapter, quote } of marks) {
    const { title = "", address = "" } = chapters[chapter] ?? {};
    if (chapter !== last) blocks.push(`## ${literal(title)}`, address && `<${address}>`);
    last = chapter;
    blocks.push(mark.kind === "page" ? `Bookmark: ${literal(quote)}` : `> ${literal(quote)}`, mark.note.trim());
  }
  return `${blocks.filter(Boolean).join("\n\n")}\n`;
}

/** Text from the book, in which no character has a meaning for Markdown. The notes can have such ones. */
function literal(text: string): string {
  return text.replace(/[\\`*_<]|^[#+-]/g, "\\$&");
}
