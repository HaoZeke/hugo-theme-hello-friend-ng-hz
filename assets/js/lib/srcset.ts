// Reads the versions of an image in a srcset.

/** An address, which can have commas inside, its width in pixels or its density, and the rest up to a comma. */
const CANDIDATE = /([^\s,](?:\S*[^\s,])?)(?:\s+([\d.]+)([wx]))?[^,]*/g;

export interface Candidate {
  address: string;
  size: number;
  /** "w" for a width in pixels, or "x" for a density. */
  unit: string;
}

export function candidatesIn(srcset: string): Candidate[] {
  return Array.from(srcset.matchAll(CANDIDATE), ([, address = "", size = "1", unit = "x"]) => ({
    address,
    size: Number(size),
    unit,
  }));
}
