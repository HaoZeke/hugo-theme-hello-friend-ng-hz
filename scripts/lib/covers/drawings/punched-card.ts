// A punched card with the title. There is one card for every post.

import type { Cover } from "../cover.ts";
import { MARGIN, type Point, WIDTH, arc, at, element, filled, range, rect, short } from "../pen.ts";

const TOP = 352;
const COLUMNS = 19;

const toColumn = (column: number): number => MARGIN + 40 + column * 28.2;
/** The rows from the top: two without a name, and those of the digits. */
const toRow = (row: number): number => TOP + 70 + row * 31;
const ofDigit = (digit: number): number => digit + 2;

/** The rows that have a hole for a letter. */
function holesFor(letter: string): number[] {
  const code = letter.charCodeAt(0);
  if (/^[0-9]$/.test(letter)) return [ofDigit(code - 48)];
  if (/^[A-I]$/.test(letter)) return [0, ofDigit(code - 64)];
  if (/^[J-R]$/.test(letter)) return [1, ofDigit(code - 73)];
  if (/^[S-Z]$/.test(letter)) return [2, ofDigit(code - 81)];
  return [];
}

export function punchedCard({ book: { title, posts }, colors: { ground, ink, accent }, letters }: Cover): string {
  // A card has a hole for "É" where the one for "E" is.
  const [name = ""] = title.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase().split(/:\s/);
  const words = [...name].slice(0, COLUMNS - 1);
  const print = (text: string, place: Point, size: number): string =>
    letters.write(text, place, { size, weight: size > 15 ? "Bold" : "Medium", anchor: "middle" });

  /** A card without its upper left corner. It is wider than the cover. */
  const card = ([x, y]: Point): string => {
    const [height, corner, round] = [436, 46, 10];
    const [start, end]: [Point, Point] = [[x + round, y + height], [x, y + height - round]];
    const sides = `H${WIDTH + 60}V${short(y + height)}H${short(start[0])}`;
    return `M${at([x + corner, y])}${sides}${arc(end, true, round)}V${short(y + corner)}z`;
  };
  // The others stand behind the first one. The edges of those between it and the last one tell them apart.
  const count = Math.min(posts.length, COLUMNS);
  const step = Math.min(30, 90 / Math.max(1, count - 1));
  const others = range(count).slice(1).reverse();
  const behind = others.map((i) => {
    const edge = { stroke: ground, "stroke-width": i < count - 1 ? 3 : 0 };
    return filled(card([MARGIN + i * step, TOP - i * step]), accent, edge);
  });

  const holes = words.flatMap((letter, column) =>
    holesFor(letter).map((row) => rect(toColumn(column) - 7.5, toRow(row) - 11.5, 15, 23)),
  );
  // Every column has all digits, but not where a hole is.
  const digits = range(COLUMNS).flatMap((column) => {
    const own = holesFor(words[column] ?? "");
    const rest = range(10).filter((digit) => !own.includes(ofDigit(digit)));
    return rest.map((digit) =>
      element("use", { href: `#digit-${digit}`, x: toColumn(column), y: toRow(ofDigit(digit)) + 4.6 }),
    );
  });
  const forms = range(10).map((digit) =>
    element("path", { id: `digit-${digit}`, d: print(String(digit), [0, 0], 13) }),
  );
  const printed = words.map((letter, column) =>
    /\s/.test(letter) ? "" : print(letter, [toColumn(column), TOP + 38], 20),
  );
  return [
    element("defs", {}, forms.join("")),
    ...behind,
    filled(card([MARGIN, TOP]), ink),
    filled(holes.join(""), accent),
    element("g", { fill: ground, "fill-opacity": 0.5 }, digits.join("")),
    filled(printed.join(""), ground),
  ].join("");
}
