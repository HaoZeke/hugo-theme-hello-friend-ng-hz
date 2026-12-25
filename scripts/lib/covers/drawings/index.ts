// The drawings that a cover can have, by the names that they have in the settings of a site.

import type { Drawing } from "../cover.ts";
import { arches } from "./arches.ts";
import { beliefs } from "./beliefs.ts";
import { bridge } from "./bridge.ts";
import { compass } from "./compass.ts";
import { copies } from "./copies.ts";
import { envelope } from "./envelope.ts";
import { hypercube } from "./hypercube.ts";
import { layers } from "./layers.ts";
import { leaves } from "./leaves.ts";
import { letterPairs } from "./letter-pairs.ts";
import { moons } from "./moons.ts";
import { patterns } from "./patterns.ts";
import { punchedCard } from "./punched-card.ts";
import { sentences } from "./sentences.ts";
import { snowflakes } from "./snowflakes.ts";
import { squares } from "./squares.ts";
import { strokes } from "./strokes.ts";
import { sun } from "./sun.ts";
import { tilde } from "./tilde.ts";
import { tunnel } from "./tunnel.ts";
import { valleys } from "./valleys.ts";

export const DRAWINGS: ReadonlyMap<string, Drawing> = new Map([
  ["arches", arches],
  ["beliefs", beliefs],
  ["bridge", bridge],
  ["compass", compass],
  ["copies", copies],
  ["envelope", envelope],
  ["hypercube", hypercube],
  ["layers", layers],
  ["leaves", leaves],
  ["letter-pairs", letterPairs],
  ["moons", moons],
  ["patterns", patterns],
  ["punched-card", punchedCard],
  ["sentences", sentences],
  ["snowflakes", snowflakes],
  ["squares", squares],
  ["strokes", strokes],
  ["sun", sun],
  ["tilde", tilde],
  ["tunnel", tunnel],
  ["valleys", valleys],
]);
