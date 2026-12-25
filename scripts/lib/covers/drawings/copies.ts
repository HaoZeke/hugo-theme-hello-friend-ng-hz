// The cover itself, again and again.

import type { Cover } from "../cover.ts";
import { HEIGHT, MARGIN, WIDTH, filled, group, rect, short } from "../pen.ts";

/** How large a cover is in the one around it, and how many there are. */
const SCALE = 0.538;
const DEEP = 8;

export function copies({ colors: { ground, ink, accent }, text }: Cover): string {
  const pairs = [[accent, ground], [ink, ground], [ground, ink]];
  const place = `translate(${short(WIDTH - MARGIN - WIDTH * SCALE)} 306) scale(${SCALE})`;
  const copy = (depth: number): string => {
    if (depth === DEEP) return "";
    const [paper = "", letters = ""] = pairs[depth % pairs.length] ?? [];
    return group({ transform: place }, filled(rect(0, 0, WIDTH, HEIGHT), paper), text(letters), copy(depth + 1));
  };
  return copy(0);
}
