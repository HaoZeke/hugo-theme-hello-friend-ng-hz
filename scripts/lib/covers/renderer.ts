// What makes outlines and pictures of an SVG: resvg. It is WebAssembly, so it draws the same on every computer.

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { findPackage } from "../html.ts";

type Resvg = typeof import("@resvg/resvg-wasm");

export interface Renderer {
  /** Writes an SVG again, with paths in the places of its texts. */
  outline(svg: string): string;
  /** Makes a PNG that is so many pixels wide. The SVG must not have texts. */
  picture(svg: string, width: number): Uint8Array;
}

const NAME = "@resvg/resvg-wasm";
let started: Promise<Resvg> | undefined;

/** Starts resvg. That works once in a process. */
async function start(): Promise<Resvg> {
  const resvg = createRequire(import.meta.url)(findPackage(NAME)) as Resvg;
  await resvg.initWasm(readFileSync(findPackage(`${NAME}/index_bg.wasm`)));
  return resvg;
}

/** A renderer that has these fonts for the texts. It looks in all of them for a letter that a font does not have. */
export async function openRenderer(fonts: Uint8Array[]): Promise<Renderer> {
  started ??= start();
  const { Resvg } = await started;
  return {
    outline(svg) {
      const drawing = new Resvg(svg, { font: { fontBuffers: fonts } });
      try {
        return drawing.toString();
      } finally {
        drawing.free();
      }
    },
    picture(svg, width) {
      const drawing = new Resvg(svg, { fitTo: { mode: "width", value: width } });
      try {
        const image = drawing.render();
        try {
          return image.asPng();
        } finally {
          image.free();
        }
      } finally {
        drawing.free();
      }
    },
  };
}
