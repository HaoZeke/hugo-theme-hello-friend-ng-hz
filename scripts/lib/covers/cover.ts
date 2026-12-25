// The cover of a book: its title, a drawing below that, and its authors and years at the lower edge.

import type { Book } from "./book.ts";
import { randomFrom } from "./chance.ts";
import { COLORS, type Colors } from "./colors.ts";
import { DRAWINGS } from "./drawings/index.ts";
import type { Letters, Style } from "./letters.ts";
import { HEIGHT, MARGIN, WIDTH, compact, element, escapeText, filled, rect } from "./pen.ts";

/** What the settings of a site say about a cover. */
export interface Choice {
  drawing: string;
  /** Without this, the name of the book chooses. */
  colors?: string | undefined;
  /** Another number brings another chance. */
  seed?: number | undefined;
}

/** What a drawing can use. */
export interface Cover {
  book: Book;
  colors: Colors;
  /** Numbers between 0 and 1, which are the same whenever this cover is drawn. */
  random: () => number;
  letters: Letters;
  /** All texts of the cover in this color. */
  text(color: string): string;
}

export type Drawing = (cover: Cover) => string;

/** Draws a cover as an SVG. */
export function drawCover(book: Book, choice: Choice, letters: Letters): string {
  const draw = chosenFrom(DRAWINGS, choice.drawing, "There is no drawing");
  const colors = chosenFrom(COLORS, choice.colors ?? colorsFor(book), "There are no colors");
  const random = randomFrom(choice.seed === undefined ? book.name : `${book.name} ${choice.seed}`);
  const text = (color: string): string => element("use", { href: "#text", fill: color });
  return element(
    "svg",
    { xmlns: "http://www.w3.org/2000/svg", viewBox: `0 0 ${WIDTH} ${HEIGHT}`, width: WIDTH, height: HEIGHT },
    [
      element("title", {}, escapeText(book.title)),
      element("defs", {}, element("path", { id: "text", d: compact(textOf(book, letters)) })),
      filled(rect(0, 0, WIDTH, HEIGHT), colors.ground),
      draw({ book, colors, random, letters, text }),
      text(colors.ink),
    ].join(""),
  );
}

function chosenFrom<Kind>(all: ReadonlyMap<string, Kind>, name: string, complaint: string): Kind {
  const chosen = all.get(name);
  if (chosen) return chosen;
  throw new Error(`${complaint} "${name}". Choose from ${[...all.keys()].join(", ")}`);
}

/** Colors for a book whose settings have none. */
function colorsFor({ name }: Book): string {
  const names = [...COLORS.keys()];
  return names[Math.floor(randomFrom(`${name} colors`)() * names.length)] ?? "";
}

/** The room for a line. The last letter may stand a little in the margin. */
const ROOM = WIDTH - 2 * MARGIN + 5;
/** The drawings begin below this. */
const END_OF_TITLE = 266;

function textOf({ title, authors, posts }: Book, letters: Letters): string {
  const bottom = HEIGHT - MARGIN;
  const style: Style = { size: 23 };
  const years = yearsOf(posts);
  const room = years ? ROOM - letters.widthOf(years, style) - MARGIN : ROOM;
  const all = authors.join(", ");
  const names = authors.length > 1 && letters.widthOf(all, style) > room ? `${authors[0]} et al.` : all;
  const size = names ? Math.min(style.size, (style.size * room) / letters.widthOf(names, style)) : 0;
  return [
    ...titleLines(title, letters).map(({ words, y, style: large }) => letters.write(words, [MARGIN, y], large)),
    names && letters.write(names, [MARGIN, bottom], { size }),
    years && letters.write(years, [WIDTH - MARGIN, bottom], { ...style, anchor: "end" }),
  ].join("");
}

/** The years in which the posts came out, with thin spaces around the dash. */
function yearsOf(posts: Book["posts"]): string {
  const years = posts.flatMap(({ date }) => date?.slice(0, 4) ?? []).sort();
  const [first = "", last = ""] = [years[0], years.at(-1)];
  return first === last ? first : `${first}\u2009\u2013\u2009${last}`;
}

interface Line {
  words: string;
  y: number;
  style: Style;
}

/** The lines of a title, as large as the space above the drawing allows. What comes after a colon is smaller. */
function titleLines(title: string, letters: Letters): Line[] {
  const [, name = title, more = ""] = /^(.*?)(?::\s+(.*))?$/s.exec(title) ?? [];
  const linesIn = (size: number): Line[] => {
    const large: Style = { size, weight: "Bold" };
    const small: Style = { size: Math.min(28, size * 0.6) };
    const start = MARGIN + size * 0.8;
    const names = breakLines(name, large, letters);
    const lines = names.map((words, i) => ({ words, y: start + i * size * 1.06, style: large }));
    const below = (lines.at(-1)?.y ?? start) + size * 0.73;
    const others = more ? breakLines(more, small, letters) : [];
    return [...lines, ...others.map((words, i) => ({ words, y: below + i * small.size * 1.25, style: small }))];
  };
  const fits = ({ words, y, style }: Line): boolean => y <= END_OF_TITLE && letters.widthOf(words, style) <= ROOM;
  let size = 60;
  let lines = linesIn(size);
  while (size > 12 && !lines.every(fits)) {
    size -= 1;
    lines = linesIn(size);
  }
  return lines;
}

/** Breaks a text into lines that are not wider than the room, unless one has a single word. */
function breakLines(text: string, style: Style, letters: Letters): string[] {
  const lines: string[] = [];
  for (const word of text.split(/(?<!&)\s+/)) { // An "&" stands before the word that it brings.
    const longer = `${lines.at(-1)} ${word}`;
    if (lines.length && letters.widthOf(longer, style) <= ROOM) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  return lines;
}
