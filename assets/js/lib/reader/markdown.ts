// Writes the marks of a book down as Markdown, for a program that keeps notes.

import { t } from "../i18n.ts";
import { defaultColorName, displayColor } from "./colors.ts";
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
  nameOfColor: (color: string | undefined) => string = (color) => defaultColorName(displayColor(color)),
): string {
  const blocks = [`# ${t("readerMarkdownTitle", "Notes on {book}", { book: literal(book) })}`];
  let last: number | undefined;
  for (const { mark, chapter, quote } of marks) {
    const { title = "", address = "" } = chapters[chapter] ?? {};
    if (chapter !== last) blocks.push(`## ${literal(title)}`, address && `<${address}>`);
    last = chapter;
    if (mark.kind === "page") {
      blocks.push(t("readerMarkdownBookmark", "Bookmark: {quote}", { quote: literal(quote) }), mark.note.trim());
    } else {
      blocks.push(
        t("readerMarkdownHighlight", "Highlight ({color}):", { color: literal(nameOfColor(mark.color)) }),
        `> ${literal(quote)}`,
        mark.note.trim(),
      );
    }
  }
  return `${blocks.filter(Boolean).join("\n\n")}\n`;
}

/** Text from the book, in which no character has a meaning for Markdown. The notes can have such ones. */
function literal(text: string): string {
  return text.replace(/[\\`*_<]|^[#+-]/g, "\\$&");
}
