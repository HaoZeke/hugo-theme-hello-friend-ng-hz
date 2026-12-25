// Chance that can be repeated.

/** Gives numbers between 0 and 1. They look random, but the same name brings the same ones every time. */
export function randomFrom(name: string): () => number {
  let state = 2166136261;
  for (const letter of name) state = Math.imul(state ^ (letter.codePointAt(0) ?? 0), 16777619); // FNV-1a
  return () => {
    state = (state + 0x6d2b79f5) | 0; // Mulberry32
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 2 ** 32;
  };
}
