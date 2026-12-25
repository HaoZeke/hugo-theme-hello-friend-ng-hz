// A network in which every machine has six neighbors, and a way of six steps through it.

import type { Cover } from "../cover.ts";
import { type Point, WIDTH, around, circle, filled, line, range, stroked } from "../pen.ts";

const CENTER: Point = [WIDTH / 2, 556];
const NEIGHBORS = 6;
/** The neighbor to which each step of the way leads. */
const WAY = [3, 0, 5, 1, 4, 2];

/** Where a machine is. Each bit of its number says to which side it lies in one of the directions. */
function toMachine(number: number): Point {
  return range(NEIGHBORS).reduce((place, i) => {
    const angle = (Math.PI * (i + 0.5)) / NEIGHBORS;
    return around(place, number & (1 << i) ? 61 : -61, angle);
  }, CENTER);
}

export function hypercube({ colors: { ground, ink, accent } }: Cover): string {
  const machines = range(2 ** NEIGHBORS);
  const wires = machines.flatMap((number) =>
    range(NEIGHBORS)
      .map((i) => number | (1 << i))
      .flatMap((other) => (other > number ? line([toMachine(number), toMachine(other)]) : [])),
  );
  const way = WAY.reduce((numbers, i) => [...numbers, (numbers.at(-1) ?? 0) | (1 << i)], [0]).map(toMachine);
  return [
    stroked(wires.join(""), ink, 1.7, { "stroke-opacity": 0.75 }),
    filled(machines.map((number) => circle(toMachine(number), 5.2)).join(""), ink),
    stroked(line(way), accent, 6),
    filled(way.map((place) => circle(place, 9)).join(""), accent, { stroke: ground, "stroke-width": 2.5 }),
  ].join("");
}
