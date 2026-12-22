/** Zero a builder object. layout.c++ zeroObject and zeroPointerAndFars. */
import { loadU32 } from "./endian.ts";
import { CapnpError, WireKind } from "./kinds.ts";
import { wpMakeCap } from "./pointer.ts";

const BITS = [0, 1, 8, 16, 32, 64];
const MAX_SEGMENT_WORDS = 0x1fffffff;
/** A read or write that would leave the segment stops the clear. Bytes already written stay. */
const OOB = "Message contained out-of-bounds pointer.";
const TOO_BIG =
  "encountered list pointer in builder which is too large to possibly fit in a segment. Bug in builder code?";

export interface ZeroArena {
  segs: { data: Uint8Array }[];
  storeW(seg: number, word: number, w: bigint): void;
  dropCap(index: number): void;
  injectCap(hook: unknown): number;
}

function segData(b: ZeroArena, seg: number): Uint8Array {
  const s = b.segs[seg];
  if (s) return s.data;
  return badSeg(b, seg);
}

function badSeg(b: ZeroArena, seg: number): never {
  const id = seg >>> 0;
  const extra = b.segs.length - 1;
  if (extra < 1) throw new CapnpError("SEGMENT", `invalid segment id; id.value = ${id}`);
  throw new CapnpError(
    "SEGMENT",
    `expected id.value - 1 < s->get()->builders.size() [${id - 1} < ${extra}]; invalid segment id; id.value = ${id}`,
  );
}

function bounds(): never {
  throw new CapnpError("BOUNDS", OOB);
}

/** Zero `n` words at `word`. A positive count that does not fit throws before any byte of that range is written. */
function wipe(data: Uint8Array, word: number, n: number): void {
  if (n > 0 && word >= 0 && n <= (data.length >>> 3) - word) {
    data.fill(0, word * 8, (word + n) * 8);
    return;
  }
  if (n > 0) bounds();
}

function off30(lo: number): number {
  const u = (lo >>> 2) & 0x3fffffff; return u >= 0x20000000 ? u - 0x40000000 : u;
}

function zeroStruct(b: ZeroArena, seg: number, data: Uint8Array, at: number, hi: number): void {
  const dw = hi & 0xffff;
  const pw = hi >>> 16;
  if (pw > 0) {
    const base = at + dw;
    for (let i = 0; i < pw; i++) zeroObject(b, seg, base + i);
  }
  wipe(data, at, dw + pw);
}

function zeroPrimList(data: Uint8Array, at: number, hi: number): void {
  const bits = (hi >>> 3) * BITS[hi & 7]!;
  wipe(data, at, Math.floor((bits + 63) / 64));
}

function zeroPointerList(b: ZeroArena, seg: number, data: Uint8Array, at: number, hi: number): void {
  const count = hi >>> 3;
  for (let i = 0; i < count; i++) zeroObject(b, seg, at + i);
  wipe(data, at, count);
}

function zeroComposite(b: ZeroArena, seg: number, data: Uint8Array, at: number): void {
  if (at < 0 || (at + 1) * 8 > data.length) bounds();
  const tlo = loadU32(data, at * 8);
  const thi = loadU32(data, at * 8 + 4);
  const kind = tlo & 3;
  if (kind !== WireKind.Struct) {
    throw new CapnpError(
      "KIND",
      `expected elementTag->kind() == WirePointer::STRUCT [${kind} == 0]; Don't know how to handle non-STRUCT inline composite.`,
    );
  }
  const dw = thi & 0xffff;
  const pw = thi >>> 16;
  const n = (tlo >>> 2) & 0x1fffffff;
  if (pw > 0) {
    let pos = at + 1;
    for (let i = 0; i < n; i++) {
      pos += dw;
      for (let j = 0; j < pw; j++) {
        zeroObject(b, seg, pos);
        pos++;
      }
    }
  }
  const step = dw + pw;
  if (n > 0 && step > 0 && n > Math.floor((MAX_SEGMENT_WORDS - 1) / step)) throw new CapnpError("BOUNDS", TOO_BIG);
  wipe(data, at, 1 + n * step);
}

function zeroBody(b: ZeroArena, seg: number, data: Uint8Array, at: number, lo: number, hi: number): void {
  const kind = lo & 3;
  if (kind === WireKind.Struct) {
    zeroStruct(b, seg, data, at, hi);
    return;
  }
  if (kind !== WireKind.List) {
    throw new CapnpError("KIND", kind === WireKind.Far ? "Unexpected FAR pointer." : "Unexpected OTHER pointer.");
  }
  const esize = hi & 7;
  if (esize < 6) {
    zeroPrimList(data, at, hi);
    return;
  }
  if (esize === 6) {
    zeroPointerList(b, seg, data, at, hi);
    return;
  }
  zeroComposite(b, seg, data, at);
}

function zeroFar(b: ZeroArena, lo: number, hi: number): void {
  const seg = hi >>> 0;
  const data = segData(b, seg);
  const off = (lo >>> 3) & 0x1fffffff;
  if ((lo & 4) !== 0) {
    const base = off * 8;
    if (base + 16 <= data.length) {
      const plo = loadU32(data, base);
      const phi = loadU32(data, base + 4);
      const dest = phi >>> 0;
      zeroBody(
        b,
        dest,
        segData(b, dest),
        (plo >>> 3) & 0x1fffffff,
        loadU32(data, base + 8),
        loadU32(data, base + 12),
      );
      data.fill(0, base, base + 16);
      return;
    }
    zeroDfarPartial(b, data, off);
  }
  zeroObject(b, seg, off);
  wipe(data, off, 1);
}

/** Pad is not fully inside the segment. Resolve the landing segment from the first pad word, then stop. */
function zeroDfarPartial(b: ZeroArena, data: Uint8Array, off: number): never {
  const base = off * 8;
  if (base + 8 > data.length) bounds();
  segData(b, loadU32(data, base + 4) >>> 0);
  bounds();
}

function zeroTag(b: ZeroArena, lo: number, hi: number, seg: number, at: number): void {
  const kind = lo & 3;
  if (kind === WireKind.Struct || kind === WireKind.List) {
    zeroBody(b, seg, segData(b, seg), at, lo, hi);
    return;
  }
  if (kind === WireKind.Far) {
    zeroFar(b, lo, hi);
    return;
  }
  if (lo !== 3) throw new CapnpError("KIND", "Unknown pointer type.");
  b.dropCap(hi >>> 0);
}

export function zeroObject(b: ZeroArena, seg: number, word: number): void {
  const data = segData(b, seg);
  if (word < 0 || (word + 1) * 8 > data.length) bounds();
  const lo = loadU32(data, word * 8);
  const hi = loadU32(data, word * 8 + 4);
  if ((lo | hi) === 0) return;
  const kind = lo & 3;
  const at =
    kind === WireKind.Struct || kind === WireKind.List ? word + 1 + off30(lo) : word;
  zeroTag(b, lo, hi, seg, at);
}

/**
 * Zero a detached object. `lo` and `hi` are the pointer tag. A struct or list
 * tag applies at `seg` and `word`. A far tag follows the pad already in the
 * arena. A capability tag drops that cap.
 */
export function zeroLocated(
  b: ZeroArena,
  lo: number,
  hi: number,
  seg: number,
  word: number,
): void {
  if ((lo | hi) === 0) return;
  zeroTag(b, lo, hi, seg, word);
}

export function zeroPointerAndFars(b: ZeroArena, seg: number, word: number): void {
  const data = segData(b, seg);
  if (word < 0 || (word + 1) * 8 > data.length) bounds();
  const lo = loadU32(data, word * 8);
  if ((lo & 3) === WireKind.Far) {
    const pad = segData(b, loadU32(data, word * 8 + 4) >>> 0);
    wipe(pad, (lo >>> 3) & 0x1fffffff, (lo & 4) !== 0 ? 2 : 1);
  }
  wipe(data, word, 1);
}

export function writeCap(b: ZeroArena, seg: number, word: number, hook: unknown): void {
  zeroObject(b, seg, word);
  if (hook == null) { b.storeW(seg, word, 0n); return; }
  b.storeW(seg, word, wpMakeCap(b.injectCap(hook)));
}
