// The winds of an old sea chart, and the lines between them.

import type { Cover } from "../cover.ts";
import { type Point, TURN, WIDTH, around, circle, filled, line, range, stroked } from "../pen.ts";

const CENTER: Point = [WIDTH / 2, 556];
const RADIUS = 240;
const WINDS = 16;

/** The point so far from the center in the direction of a wind. The first one is the north wind. */
const toWind = (far: number, wind: number): Point => around(CENTER, far, (wind / WINDS - 0.25) * TURN);

export function compass({ colors: { ground, ink, accent } }: Cover): string {
  const winds = range(WINDS).map((wind) => toWind(RADIUS, wind));
  const isAcross = (from: number, to: number): boolean => to - from === WINDS / 2;
  const lines = winds.flatMap((from, i) =>
    winds.flatMap((to, k) => (k > i && !isAcross(i, k) ? line([from, to]) : [])),
  );
  const edge = { stroke: ink, "stroke-width": 2.2, "stroke-linejoin": "round" };
  /** A star with four points, from this wind on. One half of each point lies in the shadow. */
  const star = (first: number, long: number, short: number, shadow: string): string => {
    const halves = (side: number): string =>
      range(4)
        .map((i) => first + i * 4)
        .map((wind) => line([CENTER, toWind(short, wind + 2 * side), toWind(long, wind)], true))
        .join("");
    return filled(halves(-1), ground, edge) + filled(halves(1), shadow, edge);
  };
  return [
    stroked(lines.join(""), ink, 1.3, { "stroke-opacity": 0.6 }),
    stroked(circle(CENTER, RADIUS), ink, 3),
    filled(winds.map((wind) => circle(wind, 6)).join(""), ink),
    star(2, 112, 36, ink),
    star(0, 186, 40, accent),
    filled(circle(CENTER, 9), ground, { stroke: ink, "stroke-width": 2.2 }),
  ].join("");
}
