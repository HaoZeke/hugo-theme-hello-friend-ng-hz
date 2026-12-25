// The home row of Colemak. The wider an arc, the more often one letter follows the other in the posts.

import type { Cover } from "../cover.ts";
import { MARGIN, type Point, WIDTH, arc, at, circle, filled, stroked } from "../pen.ts";

const KEYS = "arstdhneio";
const KEY = 23;
const ROW = 552;

const toKey = (letter: string): Point => {
  const pitch = (WIDTH - 2 * MARGIN - 2 * KEY) / (KEYS.length - 1);
  return [MARGIN + KEY + KEYS.indexOf(letter) * pitch, ROW];
};

export function letterPairs({ book: { posts }, colors: { ground, ink, accent }, letters }: Cover): string {
  const counts = new Map<string, number>();
  for (const { readText } of posts) {
    // Each letter is the second one of a pair, and the first one of the next.
    for (const [, first = "", second = ""] of readText().toLowerCase().matchAll(/(?=(.)(.))/gsu)) {
      if (first === second || !KEYS.includes(first) || !KEYS.includes(second)) continue;
      counts.set(first + second, (counts.get(first + second) ?? 0) + 1);
    }
  }
  const most = Math.max(1, ...counts.values());
  const pairs = [...counts].filter(([, count]) => count > most * 0.06).sort(([, a], [, b]) => a - b);
  // A pair that goes to the right has its arc above the keys, and one that goes to the left has it below them.
  const arcs = pairs.map(([[first = "", second = ""], count]) => {
    const [from, to] = [toKey(first), toKey(second)];
    const path = `M${at(from)}${arc(to, true, Math.abs(to[0] - from[0]) / 2)}`;
    const color = count === most ? accent : ink;
    return stroked(path, color, 1.4 + 12.6 * (count / most), { "stroke-linecap": "butt" });
  });
  const keys = [...KEYS].map((letter) => circle(toKey(letter), KEY));
  const names = [...KEYS].map((letter) => {
    const [x, y] = toKey(letter);
    return letters.write(letter.toUpperCase(), [x, y + 8], { size: 24, weight: "Bold", anchor: "middle" });
  });
  return [
    ...arcs,
    filled(keys.join(""), ink, { stroke: ground, "stroke-width": 5 }),
    filled(names.join(""), ground),
  ].join("");
}
