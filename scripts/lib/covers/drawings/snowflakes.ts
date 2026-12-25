// Snowflakes of Koch, one in the other, each with one more step than the one inside it.

import type { Cover } from "../cover.ts";
import { type Point, TURN, WIDTH, around, distance, filled, line, mixPoints, range } from "../pen.ts";

const CENTER: Point = [WIDTH / 2, 552];
const SIZES = [248, 176, 122, 80, 46];

/** A triangle that gets a smaller one in the middle of each side, so many times. */
function snowflake(r: number, steps: number): string {
  let points = range(3).map((i) => around(CENTER, r, (i / 3 - 0.25) * TURN));
  for (const _ of range(steps)) {
    points = points.flatMap((from, i) => {
      const to = points[(i + 1) % points.length] ?? from;
      const [start, end] = [mixPoints(from, to, 1 / 3), mixPoints(from, to, 2 / 3)];
      const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
      return [from, start, around(start, distance(start, end), angle - TURN / 6), end];
    });
  }
  return line(points, true);
}

export function snowflakes({ colors: { ground, ink, accent } }: Cover): string {
  const last = SIZES.length - 1;
  return SIZES.map((size, i) => {
    const color = i === last ? accent : i % 2 ? ground : ink;
    return filled(snowflake(size, last - i), color);
  }).join("");
}
