// What is known about the share of water on a globe, before the first toss and after each of nine. Richard
// McElreath begins "Statistical Rethinking" with it.

import type { Cover } from "../cover.ts";
import { MARGIN, type Point, WIDTH, at, curve, filled, mix, range, stroked } from "../pen.ts";

/** Whether a finger was on water or on land when the globe was caught. */
const TOSSES = "WLWWWLWLW";
const [LEFT, RIGHT] = [MARGIN, WIDTH - MARGIN];

const factorial = (value: number): number => range(value).reduce((product, i) => product * (i + 1), 1);

/** How likely each share of water is, after so many tosses. */
function likelihood(tosses: number): (share: number) => number {
  const water = TOSSES.slice(0, tosses).replaceAll("L", "").length;
  const land = tosses - water;
  const whole = factorial(tosses + 1) / (factorial(water) * factorial(land));
  return (share) => whole * share ** water * (1 - share) ** land;
}

export function beliefs({ colors: { ground, ink, accent } }: Cover): string {
  return range(TOSSES.length + 1)
    .map((tosses) => {
      // The straight line before the first toss needs more room above the next one.
      const base = 412 + tosses * 42 - (tosses ? 0 : 24);
      const heightAt = likelihood(tosses);
      const points = range(61).map((i): Point => [mix(LEFT, RIGHT, i / 60), base - heightAt(i / 60) * 55.3]);
      const line = curve(points);
      const area = `${line}L${at([RIGHT, base])}L${at([LEFT, base])}z`;
      if (tosses === TOSSES.length) return filled(area, accent) + stroked(line, accent, 4);
      // Each area covers what is behind it.
      return filled(area, ground, { stroke: ground, "stroke-width": 9 }) + stroked(line, ink, 3);
    })
    .join("");
}
