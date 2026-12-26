// Names that no other thing in the world has.

const HASH_START = 0xcbf29ce484222325n;
const HASH_FACTOR = 0x100000001b3n;

/**
 * The name for what was made at a time, in milliseconds, and has this text. It is always the same one, so
 * nothing has to keep it. A browser hands out random names only to a page with HTTPS.
 */
export function uuidFor(time: number, text: string): string {
  // FNV-1a, which needs no more than this. Nobody has to be kept from finding two texts with one name.
  const hash = new TextEncoder()
    .encode(text)
    .reduce((sum, byte) => BigInt.asUintN(64, (sum ^ BigInt(byte)) * HASH_FACTOR), HASH_START);
  const made = Math.max(time, 0).toString(16).padStart(12, "0").slice(-12);
  const rest = hash.toString(16).padStart(16, "0");
  // Version 8 is for names that are made in a way of one's own, and the letter "a" says which standard this is.
  return `urn:uuid:${made.slice(0, 8)}-${made.slice(8)}-8${rest.slice(0, 3)}-a${rest.slice(3, 6)}-${rest.slice(4)}`;
}
