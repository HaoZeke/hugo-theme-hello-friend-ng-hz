/** UTF-8 text of the wire as JavaScript strings, and back. */

const DECODER = new TextDecoder("utf-8", { ignoreBOM: true });
const ENCODER = new TextEncoder();

/**
 * Longest text that is put together from its character codes. One call of the
 * decoder takes as long as the codes of about this many bytes.
 */
const SHORT_READ = 24;

/** Longest text that is written code by code, for the same reason. */
const SHORT_WRITE = 64;

/** Text of the bytes from `start` to `end`. Bytes that are not UTF-8 give U+FFFD. */
export function decodeUtf8(data: Uint8Array, start: number, end: number): string {
  // A text on the wire fills whole words. `shortAscii` reads up to the end of the last one.
  const short =
    end - start <= SHORT_READ && end + 7 - ((end - start) & 7) <= data.length
      ? shortAscii(data, start, end)
      : undefined;
  return short ?? DECODER.decode(data.subarray(start, end));
}

/** Text of a few ASCII bytes. Undefined when another byte is among them. */
function shortAscii(data: Uint8Array, start: number, end: number): string | undefined {
  const { fromCharCode } = String;
  let text = "";
  let at = start;
  for (; at + 8 <= end; at += 8) {
    const a = data[at]!;
    const b = data[at + 1]!;
    const c = data[at + 2]!;
    const d = data[at + 3]!;
    const e = data[at + 4]!;
    const f = data[at + 5]!;
    const g = data[at + 6]!;
    const h = data[at + 7]!;
    if ((a | b | c | d | e | f | g | h) > 0x7f) return undefined;
    text += fromCharCode(a, b, c, d, e, f, g, h);
  }
  // The rest in one call as well. Joining strings costs more than making them.
  const a = data[at]!;
  const b = data[at + 1]!;
  const c = data[at + 2]!;
  const d = data[at + 3]!;
  const e = data[at + 4]!;
  const f = data[at + 5]!;
  const g = data[at + 6]!;
  switch (end - at) {
    case 1:
      return a > 0x7f ? undefined : text + fromCharCode(a);
    case 2:
      return (a | b) > 0x7f ? undefined : text + fromCharCode(a, b);
    case 3:
      return (a | b | c) > 0x7f ? undefined : text + fromCharCode(a, b, c);
    case 4:
      return (a | b | c | d) > 0x7f ? undefined : text + fromCharCode(a, b, c, d);
    case 5:
      return (a | b | c | d | e) > 0x7f ? undefined : text + fromCharCode(a, b, c, d, e);
    case 6:
      return (a | b | c | d | e | f) > 0x7f ? undefined : text + fromCharCode(a, b, c, d, e, f);
    case 7:
      return (a | b | c | d | e | f | g) > 0x7f
        ? undefined
        : text + fromCharCode(a, b, c, d, e, f, g);
    default:
      return text;
  }
}

/** UTF-8 bytes of `text`. A lone surrogate gives the bytes of U+FFFD. */
export function encodeUtf8(text: string): Uint8Array {
  return ENCODER.encode(text);
}

/** True for a text that `writeAscii` can store. `encodeUtf8` takes every other one. */
export function isShortAscii(text: string): boolean {
  if (typeof text !== "string" || text.length > SHORT_WRITE) return false;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) > 0x7f) return false;
  }
  return true;
}

/** Store the character codes of `text` at `at`. */
export function writeAscii(data: Uint8Array, at: number, text: string): void {
  for (let i = 0; i < text.length; i++) data[at + i] = text.charCodeAt(i);
}
