// A language that can run in the page. Each has a file of its own, such as r-engine.ts.

/** Something that code has put out. A message is what a terminal would show beside the output. */
export type Piece =
  | { kind: "output" | "message" | "error"; text: string }
  | { kind: "plot"; image: ImageBitmap; title?: string }
  | { kind: "svg"; svg: string; title?: string }
  | { kind: "html"; html: string; title?: string };

/** Says what the engine does, and how much of it is done: from 0 to 1, or undefined when it cannot know. */
export type Report = (state: string, share?: number) => void;

export interface Engine {
  /** Loads what the code needs and what is not there yet. */
  prepare(code: string, report: Report): Promise<void>;
  /** Runs code, which finds what the code before it has left. An error in it is a part of what it puts out. */
  run(code: string): Promise<Piece[]>;
  /** Ends the engine, whatever it does. Everyone who waits for it gets a StoppedError. */
  stop(): void;
}

/** Starts the language anew, with nothing in it. */
export type StartEngine = () => Engine;

export class StoppedError extends Error {}
