// What becomes of two substances that react and spread, as Gray and Scott described it.

import type { Cover } from "../cover.ts";
import { contours, simplify } from "../fields.ts";
import { type Point, WIDTH, circle, clamp, curve, filled, mix, range, stroked } from "../pen.ts";

const CENTER: Point = [WIDTH / 2, 556];
/** The dish that they are in. */
const RADIUS = 236;
/** The number of cells on each side of the field, and the size of a cell. */
const CELLS = 168;
const CELL = (2 * RADIUS + 24) / CELLS;

/** Where the cells beside one are, as seen from that one. The field goes on at its other edge. */
type Neighbors = readonly [left: number, right: number, above: number, below: number];

/** How much more of a substance the cells around this one have. Those at its corners count less. */
function spreadTo(cell: number, [left, right, above, below]: Neighbors, cells: Float64Array): number {
  const of = (i: number): number => cells[cell + i] as number;
  const sides = of(above) + of(below) + of(left) + of(right);
  const corners = of(above + left) + of(above + right) + of(below + left) + of(below + right);
  return 0.2 * sides + 0.05 * corners - of(0);
}

/**
 * How much of the second substance is in each cell in the end. This does nothing but add and multiply, which
 * brings the same numbers on every computer. The smallest difference would become another pattern.
 */
function react(random: () => number): Float64Array {
  let first = new Float64Array(CELLS * CELLS).fill(1);
  let second = new Float64Array(CELLS * CELLS);
  for (const _ of range(90)) {
    const [x, y] = [random(), random()].map((value) => Math.floor(value * (CELLS - 6))) as [number, number];
    for (const row of range(5)) {
      const start = (y + row) * CELLS + x;
      first.fill(0.5, start, start + 5);
      second.fill(0.35, start, start + 5);
    }
  }
  let nextFirst = new Float64Array(CELLS * CELLS);
  let nextSecond = new Float64Array(CELLS * CELLS);
  for (let round = 0; round < 9000; round += 1) {
    for (let row = 0; row < CELLS; row += 1) {
      // At the upper edge this makes dots, and at the lower one stripes.
      const feed = mix(0.0367, 0.03, row / CELLS);
      const kill = mix(0.0649, 0.0565, row / CELLS);
      const above = row ? -CELLS : CELLS * (CELLS - 1);
      const below = row < CELLS - 1 ? CELLS : -CELLS * (CELLS - 1);
      for (let column = 0; column < CELLS; column += 1) {
        const left = column ? -1 : CELLS - 1;
        const right = column < CELLS - 1 ? 1 : 1 - CELLS;
        const around: Neighbors = [left, right, above, below];
        const cell = row * CELLS + column;
        const [a, b] = [first[cell] as number, second[cell] as number];
        const both = a * b * b;
        nextFirst[cell] = a + spreadTo(cell, around, first) - both + feed * (1 - a);
        nextSecond[cell] = b + 0.5 * spreadTo(cell, around, second) + both - (feed + kill) * b;
      }
    }
    [first, nextFirst] = [nextFirst, first];
    [second, nextSecond] = [nextSecond, second];
  }
  return second;
}

export function patterns({ colors: { ink, accent }, random }: Cover): string {
  const cells = react(random);
  /** Outside the dish there is nothing. */
  const field = (column: number, row: number): number => {
    const far = Math.hypot(column - CELLS / 2, row - CELLS / 2) * CELL;
    return Math.min(cells[row * CELLS + column] ?? 0, 0.2 + 0.2 * clamp((RADIUS - 8 - far) / 9, -1, 1));
  };
  const toPage = ([column, row]: Point): Point => [
    CENTER[0] + (column - CELLS / 2) * CELL,
    CENTER[1] + (row - CELLS / 2) * CELL,
  ];
  const shapes = contours(field, CELLS, CELLS, 0.2)
    .filter(({ points }) => points.length > 6)
    .map(({ points, isClosed }) => curve(simplify(points.map(toPage), 0.3), isClosed));
  return filled(shapes.join(""), accent, { "fill-rule": "evenodd" }) + stroked(circle(CENTER, RADIUS), ink, 5);
}
