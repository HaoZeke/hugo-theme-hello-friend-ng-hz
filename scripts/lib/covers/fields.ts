// Lines on which a field has one value, such as those of equal height on a map.

import { type Point, distance, range } from "./pen.ts";

export interface Contour {
  points: Point[];
  /** False when it begins and ends at the edge of the field. */
  isClosed: boolean;
}

/**
 * From which side of a cell to which one the lines go: top, right, bottom or left. The place in this list
 * says which corners are higher than the value: 1 for the first one, 2, 4 and 8 for the others, clockwise.
 */
const WAYS = ["", "tl", "rt", "rl", "br", "tl br", "bt", "bl", "lb", "tb", "rt lb", "rb", "lr", "tr", "lt", ""];

/** The contours of a value in a field, which is known at the crossings of so many columns and rows. */
export function contours(
  field: (column: number, row: number) => number,
  columns: number,
  rows: number,
  value: number,
): Contour[] {
  const points = new Map<number, Point>();
  const next = new Map<number, number>();

  // A line crosses a side at a point that both cells beside it share. Each side has two numbers, one of them for
  // the way down and the other for the way to the right.
  const crossing = (column: number, row: number, isDown: boolean): number => {
    const id = 2 * (row * columns + column) + (isDown ? 1 : 0);
    if (!points.has(id)) {
      const from = field(column, row);
      const share = (value - from) / (field(column + (isDown ? 0 : 1), row + (isDown ? 1 : 0)) - from);
      points.set(id, isDown ? [column, row + share] : [column + share, row]);
    }
    return id;
  };

  for (const row of range(rows - 1)) {
    for (const column of range(columns - 1)) {
      const corners = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;
      const way = corners.reduce((sum, [x, y], i) => sum + (field(column + x, row + y) > value ? 2 ** i : 0), 0);
      const sides: Record<string, () => number> = {
        t: () => crossing(column, row, false),
        r: () => crossing(column + 1, row, true),
        b: () => crossing(column, row + 1, false),
        l: () => crossing(column, row, true),
      };
      for (const [from, to] of WAYS[way]?.split(" ") ?? []) {
        if (from && to) next.set(sides[from]?.() ?? 0, sides[to]?.() ?? 0);
      }
    }
  }

  // Those that begin at the edge come first. What is left then has no beginning.
  const ends = new Set(next.values());
  const starts = [...next.keys()];
  return [...starts.filter((start) => !ends.has(start)), ...starts].flatMap((start) => {
    if (!next.has(start)) return [];
    const line: Point[] = [];
    let at: number | undefined = start;
    do {
      line.push(points.get(at) as Point);
      const following: number | undefined = next.get(at);
      next.delete(at);
      at = following;
    } while (at !== undefined && at !== start);
    return { points: line, isClosed: at === start };
  });
}

/** The same line with fewer points, none of which it misses by more than this (Douglas and Peucker). */
export function simplify(points: readonly Point[], tolerance: number): Point[] {
  const [first, last] = [points[0], points.at(-1)];
  if (!first || !last || points.length < 3) return [...points];
  const length = distance(first, last);
  let [farthest, most] = [0, tolerance];
  for (const [i, point] of points.entries()) {
    const away = length ? Math.abs(crossProduct(first, last, point)) / length : distance(first, point);
    if (away > most) [farthest, most] = [i, away];
  }
  if (!farthest) return [first, last];
  const [before, after] = [points.slice(0, farthest), points.slice(farthest)];
  return [...simplify([...before, ...after.slice(0, 1)], tolerance).slice(0, -1), ...simplify(after, tolerance)];
}

/** Twice the area between three points. */
function crossProduct([ax, ay]: Point, [bx, by]: Point, [x, y]: Point): number {
  return (bx - ax) * (y - ay) - (x - ax) * (by - ay);
}
