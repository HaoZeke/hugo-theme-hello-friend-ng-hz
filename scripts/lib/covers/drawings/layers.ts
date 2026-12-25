// The layers of a keyboard, one for every post. The same key does something else in each of them.

import type { Cover } from "../cover.ts";
import { type Point, WIDTH, clamp, filled, line, range, stroked } from "../pen.ts";

const [COLUMNS, ROWS] = [9, 4];
/** Where the next key in a row and the key in the next row are, as they are seen from above and from one side. */
const [ACROSS, DOWN] = [36.8, 17.85];
const THICK = 13;
/** The key that is another color. */
const KEY = { column: 5, row: 2 };

export function layers({ book: { posts }, colors: { ground, ink, accent } }: Cover): string {
  const count = clamp(posts.length, 1, 9);
  const lift = Math.min(118, 300 / Math.max(1, count - 1));
  const top = 552 - ((COLUMNS + ROWS) * DOWN + (count - 1) * lift + THICK) / 2;
  const edge = { stroke: ink, "stroke-width": 2.4, "stroke-linejoin": "round" };

  const drawLayer = (layer: number): string => {
    const place = (column: number, row: number): Point => [
      WIDTH / 2 + (column - row - (COLUMNS - ROWS) / 2) * ACROSS,
      top + (column + row) * DOWN + layer * lift,
    ];
    const lower = ([x, y]: Point): Point => [x, y + THICK];
    const [back, right, front, left] = [place(0, 0), place(COLUMNS, 0), place(COLUMNS, ROWS), place(0, ROWS)];
    const board = line([back, right, lower(right), lower(front), lower(left), left], true);
    const key = (column: number, row: number): string => {
      const [near, far] = [0.075, 0.925];
      const corners = [[near, near], [far, near], [far, far], [near, far]] as const;
      return line(corners.map(([x, y]) => place(column + x, row + y)), true);
    };
    const isOther = (column: number, row: number): boolean => column === KEY.column && row === KEY.row;
    const keys = range(ROWS).flatMap((row) =>
      range(COLUMNS).flatMap((column) => (isOther(column, row) ? [] : key(column, row))),
    );
    // Dots lead from the key up to the same one in the layer above.
    const [x, y] = place(KEY.column + 0.5, KEY.row + 0.5);
    const dots = stroked(line([[x, y - 9], [x, y - lift]]), accent, 4.5, { "stroke-dasharray": "0.1 10" });
    return [
      filled(board, ink, edge),
      filled(keys.join(""), ground),
      filled(key(KEY.column, KEY.row), accent),
      layer ? dots : "",
    ].join("");
  };
  return range(count).reverse().map(drawLayer).join("");
}
