// Waves made of the sentences of the posts. The longer a sentence, the higher it rises.

import type { Cover } from "../cover.ts";
import { MARGIN, type Point, WIDTH, at, curve, filled, mix, range, stroked } from "../pen.ts";

const [LEFT, RIGHT] = [MARGIN, WIDTH - MARGIN];
/** The waves, and how many sentences each of them has. */
const WAVES = 13;
const COUNT = 24;
/** A sentence of this length, or a longer one, rises as high as possible. */
const LONGEST = 240;
const HIGHEST = 74;

export function sentences({ book: { posts }, colors: { ground, ink, accent } }: Cover): string {
  const text = posts.map(({ readText }) => readText()).join(" ");
  const lengths = text.split(/(?<=[.!?])\s+|(?<=[。！？])/).map((sentence) => Math.min(sentence.length, LONGEST));
  return range(WAVES)
    .map((wave) => {
      const base = 372 + wave * 34;
      const points = range(COUNT + 2).map((i): Point => {
        const isEnd = i === 0 || i > COUNT;
        const length = isEnd ? 0 : (lengths[(wave * COUNT + i - 1) % lengths.length] ?? 0);
        return [mix(LEFT, RIGHT, i / (COUNT + 1)), base - (length / LONGEST) * HIGHEST];
      });
      const line = curve(points);
      const area = `${line}L${at([RIGHT, base + 8])}L${at([LEFT, base + 8])}z`;
      return filled(area, ground) + stroked(line, wave ? ink : accent, 3);
    })
    .join("");
}
