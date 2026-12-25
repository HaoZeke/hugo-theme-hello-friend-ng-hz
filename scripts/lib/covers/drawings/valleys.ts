// The energy surface that Klaus Müller and Leo Brown made up to try methods with, and the path of least energy
// between two of its valleys.

import type { Cover } from "../cover.ts";
import { contours, simplify } from "../fields.ts";
import { type Point, WIDTH, circle, curve, distance, filled, mix, mixPoints, range, stroked } from "../pen.ts";

/** The surface is the sum of four hills and valleys around these places. */
const PARTS = [
  { height: -200, a: -1, b: 0, c: -10, x: 1, y: 0 },
  { height: -100, a: -1, b: 0, c: -10, x: 0, y: 0.5 },
  { height: -170, a: -6.5, b: 11, c: -6.5, x: -0.5, y: 1.5 },
  { height: 15, a: 0.7, b: 0.6, c: 0.7, x: -1, y: 1 },
];

/** The energy at a place, and how steep the surface is there. */
function surfaceAt([x, y]: Point): { energy: number; slope: Point } {
  let [energy, toRight, down] = [0, 0, 0];
  for (const { height, a, b, c, ...middle } of PARTS) {
    const [dx, dy] = [x - middle.x, y - middle.y];
    const part = height * Math.exp(a * dx * dx + b * dx * dy + c * dy * dy);
    energy += part;
    toRight += part * (2 * a * dx + b * dy);
    down += part * (b * dx + 2 * c * dy);
  }
  return { energy, slope: [toRight, down] };
}

/**
 * The path of least energy from one place to another, by the string method of Weinan E, Weiqing Ren and Eric
 * Vanden-Eijnden: all points of a line go downhill, and then spread evenly along the line again.
 */
function pathBetween(from: Point, to: Point, count: number): Point[] {
  let path = range(count).map((i) => mixPoints(from, to, i / (count - 1)));
  for (const _ of range(4000)) {
    path = spread(
      path.map((point): Point => {
        const { slope } = surfaceAt(point);
        const step = 0.0002 / Math.max(1, Math.hypot(...slope) / 200);
        return [point[0] - step * slope[0], point[1] - step * slope[1]];
      }),
    );
  }
  return path;
}

/** Puts the same number of points on a line, each as far from the next one. */
function spread(points: Point[]): Point[] {
  const lengths = [0];
  for (const [i, point] of points.slice(1).entries()) {
    lengths.push((lengths[i] ?? 0) + distance(points[i] ?? point, point));
  }
  const whole = lengths.at(-1) ?? 0;
  return points.map((point, i) => {
    const wanted = whole * (i / (points.length - 1));
    const next = Math.max(1, lengths.findIndex((length) => length >= wanted));
    const [before = 0, after = 0] = lengths.slice(next - 1, next + 1);
    const share = after > before ? (wanted - before) / (after - before) : 0;
    return mixPoints(points[next - 1] ?? point, points[next] ?? point, share);
  });
}

/** The part of the surface that is looked at. */
const [WEST, SOUTH] = [-2.1, -0.9];
const [COLUMNS, ROWS] = [180, 160];
const STEP = 0.022;

export function valleys({ colors: { ground, ink, accent } }: Cover): string {
  const placeOf = (column: number, row: number): Point => [WEST + column * STEP, SOUTH + row * STEP];
  const depths = range(ROWS).map((row) => range(COLUMNS).map((column) => -surfaceAt(placeOf(column, row)).energy));
  const lines = range(15).map((i) =>
    contours((column, row) => depths[row]?.[column] ?? 0, COLUMNS, ROWS, i * 10 - 2).map(({ points }) =>
      points.map(([column, row]) => placeOf(column, row)),
    ),
  );

  // The outermost line fills the room. On the surface, the way up is the way to larger numbers.
  const shore = lines[0]?.flat() ?? [];
  const edgesOf = (values: number[]): [number, number] => [Math.min(...values), Math.max(...values)];
  const [west, east] = edgesOf(shore.map(([x]) => x));
  const [south, north] = edgesOf(shore.map(([, y]) => y));
  const scale = Math.min((WIDTH - 72) / (east - west), 486 / (north - south));
  const toPage = ([x, y]: Point): Point => [
    WIDTH / 2 + (x - mix(west, east, 0.5)) * scale,
    549 - (y - mix(south, north, 0.5)) * scale,
  ];

  const layers = lines.map((points, i) => {
    const path = points.map((line) => curve(simplify(line.map(toPage), 0.3), true)).join("");
    return filled(path, ink, { "fill-opacity": 0.05, stroke: ink, "stroke-width": i ? 2 : 3.4 });
  });
  const path = pathBetween([-0.558, 1.442], [0.623, 0.028], 25).map(toPage);
  const isEnd = (i: number): boolean => i === 0 || i === path.length - 1;
  return [
    ...layers,
    stroked(curve(path), ground, 11),
    stroked(curve(path), accent, 5),
    filled(path.map((point, i) => circle(point, isEnd(i) ? 13 : 6.5)).join(""), accent, {
      stroke: ground,
      "stroke-width": 2.5,
    }),
  ].join("");
}
