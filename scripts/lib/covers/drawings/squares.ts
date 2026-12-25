// The line for which these squares are smallest.

import type { Cover } from "../cover.ts";
import { type Point, circle, filled, line, mix, range, rect, stroked } from "../pen.ts";

const COUNT = 15;

/** The height of the line at a place. */
function fitLine(points: Point[]): (x: number) => number {
  const meanOf = (values: number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;
  const [middleX, middleY] = [meanOf(points.map(([x]) => x)), meanOf(points.map(([, y]) => y))];
  const together = meanOf(points.map(([x, y]) => (x - middleX) * (y - middleY)));
  const slope = together / meanOf(points.map(([x]) => (x - middleX) ** 2));
  return (x) => middleY + slope * (x - middleX);
}

export function squares({ colors: { ground, ink, accent }, random }: Cover): string {
  const points = range(COUNT).map((i): Point => {
    const x = mix(70, 530, (i + 0.5 + (random() - 0.5) * 0.6) / COUNT);
    return [x, mix(716, 398, (x - 70) / 460) + (random() + random() + random() - 1.5) * 128];
  });
  const lineAt = fitLine(points);
  // A square reaches from its point to the line, and lies on the side where the line leads away from it.
  const areas = points
    .map(([x, y]) => ({ x, y, away: lineAt(x) - y }))
    .filter(({ away }) => Math.abs(away) > 16)
    .sort((a, b) => Math.abs(b.away) - Math.abs(a.away))
    .map(({ x, y, away }) => {
      const side = Math.abs(away);
      return filled(rect(away > 0 ? x - side : x, away > 0 ? y : y - side, side, side), accent, {
        stroke: ground,
        "stroke-width": 3,
        "stroke-linejoin": "round",
      });
    });
  return [
    ...areas,
    stroked(line([[-10, lineAt(-10)], [610, lineAt(610)]]), ink, 6),
    filled(points.map((point) => circle(point, 10)).join(""), ink, { stroke: ground, "stroke-width": 3 }),
  ].join("");
}
