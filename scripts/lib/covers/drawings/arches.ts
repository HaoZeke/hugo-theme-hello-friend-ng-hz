// Arches, one behind the other.

import type { Cover } from "../cover.ts";
import { type Point, WIDTH, arc, at, filled, range, short } from "../pen.ts";

const COUNT = 10;
const MIDDLE = WIDTH / 2;

/** An arch whose sides stand at one height and begin to bend at the other. Each bends around the foot of the other. */
function arch(half: number, foot: number, spring: number): string {
  const wide = 2 * half;
  const top: Point = [MIDDLE, spring - wide * Math.sin(Math.PI / 3)];
  const curves = arc(top, true, wide) + arc([MIDDLE + half, spring], true, wide);
  return `M${at([MIDDLE - half, foot])}V${short(spring)}${curves}V${short(foot)}z`;
}

export function arches({ colors: { ground, ink, accent } }: Cover): string {
  return range(COUNT)
    .map((i) => {
      const share = 0.76 ** i;
      const foot = 650 + 150 * share;
      const color = i === COUNT - 1 ? accent : i % 2 ? ground : ink;
      return filled(arch(214 * share, foot, foot - 116 * share), color);
    })
    .join("");
}
