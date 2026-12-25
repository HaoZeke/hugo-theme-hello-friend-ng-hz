// A tilde, the short name of the home folder, in a field of dots.

import type { Cover } from "../cover.ts";
import { MARGIN, type Point, TURN, WIDTH, circle, clamp, distance, filled, mix, range } from "../pen.ts";

const CENTER: Point = [WIDTH / 2, 550];
const PITCH = 21;

export function tilde({ colors: { ink, accent } }: Cover): string {
  const wave = range(200).map((i): Point => {
    const share = i / 199;
    return [CENTER[0] + mix(-196, 196, share), CENTER[1] - 74 * Math.sin(share * TURN) + mix(26, -26, share)];
  });
  let [field, sign] = ["", ""];
  for (const row of range(23)) {
    for (const column of range(25)) {
      const shift = row % 2 ? 0 : 0.5;
      const dot: Point = [CENTER[0] + (column - 12 + shift) * PITCH, CENTER[1] + (row - 11) * PITCH * 0.98];
      if (Math.abs(dot[0] - CENTER[0]) > WIDTH / 2 - MARGIN + 1) continue;
      // The dots near the wave are larger.
      const share = clamp(1 - Math.min(...wave.map((point) => distance(point, dot))) / 58, 0, 1);
      if (share > 0.25) sign += circle(dot, 2.6 + 7.4 * Math.min(1, share * 1.35));
      else field += circle(dot, 2.4 + 0.6 * share);
    }
  }
  return filled(field, ink, { "fill-opacity": 0.75 }) + filled(sign, accent);
}
