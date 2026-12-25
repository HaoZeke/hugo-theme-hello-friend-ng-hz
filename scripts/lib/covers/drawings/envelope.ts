// A sealed letter. Its flap is made of straight lines only, which have a parabola as their envelope.

import type { Cover } from "../cover.ts";
import { MARGIN, type Point, WIDTH, arc, circle, filled, line, mixPoints, range, stroked } from "../pen.ts";

const [LEFT, RIGHT, TOP, BOTTOM] = [MARGIN, WIDTH - MARGIN, 388, 730];
/** Where the two edges of the flap would meet. */
const TIP: Point = [WIDTH / 2, 588];
const LINES = 22;

/** The edge of the envelope, with round corners. */
function edge(): string {
  const round = 16;
  const [left, right, top, bottom] = [LEFT + round, RIGHT - round, TOP + round, BOTTOM - round];
  const corner = (x: number, y: number): string => arc([x, y], true, round);
  return [
    `M${left} ${TOP}H${right}${corner(RIGHT, top)}V${bottom}${corner(right, BOTTOM)}`,
    `H${left}${corner(LEFT, bottom)}V${top}${corner(left, TOP)}z`,
  ].join("");
}

export function envelope({ colors: { ground, ink, accent }, letters }: Cover): string {
  const [from, to]: [Point, Point] = [[LEFT + 12, TOP + 12], [RIGHT - 12, TOP + 12]];
  const flap = range(LINES).map((i) => {
    const share = i / (LINES - 1);
    return line([mixPoints(from, TIP, share), mixPoints(TIP, to, share)]);
  });
  const folds = [LEFT + 14, RIGHT - 14].map((x) => {
    const corner: Point = [x, BOTTOM - 14];
    return line([corner, mixPoints(corner, [TIP[0], TIP[1] - 30], 0.56)]);
  });
  const [x, y] = TIP;
  return [
    filled(edge(), ink),
    stroked(folds.join(""), ground, 3),
    stroked(flap.join(""), ground, 2.2),
    filled(circle([x, y - 6], 37), accent, { stroke: ink, "stroke-width": 6 }),
    filled(letters.write("@", [x, y + 6], { size: 42, weight: "Bold", anchor: "middle" }), ground),
  ].join("");
}
