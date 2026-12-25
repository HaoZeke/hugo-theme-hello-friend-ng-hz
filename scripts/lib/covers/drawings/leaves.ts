// An open book, seen from above. One leaf is being turned.

import type { Cover } from "../cover.ts";
import { type Point, WIDTH, around, circle, curve, filled, mix, range, stroked } from "../pen.ts";

const SPINE: Point = [WIDTH / 2, 752];
const LEAVES = 25;
const TURNED = 15;
const LENGTH = 340;

/** A leaf that leaves the spine steeply and bends to its side. A lean of 0 is straight up. */
function leaf(lean: number, from = SPINE): string {
  const steps = 30;
  const points = [from];
  for (const i of range(steps)) {
    const angle = lean * (0.2 + 1.05 * ((i + 0.5) / steps)) - Math.PI / 2;
    points.push(around(points.at(-1) ?? from, LENGTH / steps, angle));
  }
  return curve(points);
}

export function leaves({ colors: { ink, accent } }: Cover): string {
  const [x, y] = SPINE;
  const lean = (i: number): number => mix(-1.4, 1.4, i / (LEAVES - 1));
  const others = range(LEAVES).filter((i) => i !== TURNED);
  const boards = [-1, 1].map((side) => leaf(side * 1.55, [x + side * 5, y + 10]));
  return [
    stroked(others.map((i) => leaf(lean(i))).join(""), ink, 3),
    stroked(leaf(lean(TURNED)), accent, 9),
    stroked(boards.join(""), ink, 10),
    filled(circle([x, y + 8], 11), ink),
  ].join("");
}
