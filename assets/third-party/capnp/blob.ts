/** Text and Data of a builder: a list of bytes behind a pointer slot. */

import type { BuilderPointer } from "./builder.ts";
import { ElemSize, WORD_BYTES, assertDataBlobSize, assertTextBlobSize, bytesToWords } from "./kinds.ts";
import { encodeUtf8, isShortAscii, writeAscii } from "./wire-text.ts";
import { zeroObject } from "./zero-object.ts";

/** Point `slot` at `text` in UTF-8 plus the NUL. */
export function writeText(slot: BuilderPointer, text: string): void {
  if (isShortAscii(text)) writeBlob(slot, text, text.length + 1);
  else writeTextBytes(slot, encodeUtf8(text));
}

/** Point `slot` at a copy of `bytes`, which need not be UTF-8, plus the NUL. */
export function writeTextBytes(slot: BuilderPointer, bytes: Uint8Array): void {
  assertTextBlobSize(bytes.length, "text blob too big");
  writeBlob(slot, bytes, bytes.length + 1);
}

/** Point `slot` at a copy of `bytes`. */
export function writeData(slot: BuilderPointer, bytes: Uint8Array): void {
  assertDataBlobSize(bytes.length, "text blob too big");
  writeBlob(slot, bytes, bytes.length);
}

/** Point `slot` at a new list of `count` bytes that starts with `source`, a short ASCII text or bytes. */
function writeBlob(slot: BuilderPointer, source: string | Uint8Array, count: number): void {
  const { builder } = slot;
  zeroObject(builder, slot.seg, slot.word);
  const words = bytesToWords(count);
  const { seg, word } = words > 0 ? builder.allocWords(words) : builder.emptyListTarget(slot.seg);
  const data = builder.segBytes(seg);
  const start = word * WORD_BYTES;
  if (typeof source === "string") writeAscii(data, start, source);
  else data.set(source, start);
  // The NUL and the padding. A caller of `segBytes` can have written there.
  for (let at = start + source.length; at < start + words * WORD_BYTES; at++) data[at] = 0;
  builder.writeListPtr(slot.seg, slot.word, seg, word, ElemSize.Byte, count);
}
