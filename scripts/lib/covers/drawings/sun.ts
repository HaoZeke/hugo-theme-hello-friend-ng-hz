// The sun of a summer, with a ray for every post, as long as it takes to read.

import type { Cover } from "../cover.ts";
import { type Point, WIDTH, arc, around, at, filled, mix, rect } from "../pen.ts";

const CENTER: Point = [WIDTH / 2, 786];
const RADIUS = 118;

export function sun({ book: { posts }, colors: { ink, accent } }: Cover): string {
  const longest = Math.max(1, ...posts.map(({ minutes }) => minutes));
  const wedge = Math.PI / posts.length;
  const rays = posts.map(({ minutes }, i) => {
    const middle = Math.PI + (i + 0.5) * wedge;
    const half = Math.min(wedge * 0.27, 0.3);
    const near = RADIUS + 26;
    const far = near + mix(70, 332, minutes / longest);
    const corner = (r: number, side: number): Point => around(CENTER, r, middle + side * half);
    const [outside, inside] = [arc(corner(far, 1), true, far), arc(corner(near, -1), false, near)];
    return `M${at(corner(near, -1))}L${at(corner(far, -1))}${outside}L${at(corner(near, 1))}${inside}z`;
  });
  const [x, y] = CENTER;
  return [
    filled(rays.join(""), ink),
    filled(`M${at([x - RADIUS, y])}${arc([x + RADIUS, y], true, RADIUS)}z`, accent),
    filled(rect(0, y + 9, WIDTH, 5), ink),
  ].join("");
}
