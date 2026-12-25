/**
 * Little-endian scalar load/store for Cap'n wire words.
 * All multi-byte access goes through these so host endianness never leaks.
 */

// Eight bytes seen as floats, as 64-bit integers and as two 32-bit halves. A
// conversion writes one view and reads another, and needs no array of its own.
const SCRATCH = new ArrayBuffer(8);
const F64 = new Float64Array(SCRATCH);
const F32 = new Float32Array(SCRATCH);
const U64 = new BigUint64Array(SCRATCH);
const I64 = new BigInt64Array(SCRATCH);
const U32 = new Uint32Array(SCRATCH);
/** Index in `U32` of the low half and of the high half, in the host's byte order. */
const LO = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1 ? 0 : 1;
const HI = 1 - LO;

export function loadU8(buf: Uint8Array, off: number): number {
  return buf[off]!;
}

export function storeU8(buf: Uint8Array, off: number, v: number): void {
  buf[off] = v & 0xff;
}

export function loadU16(buf: Uint8Array, off: number): number {
  return buf[off]! | (buf[off + 1]! << 8);
}

export function storeU16(buf: Uint8Array, off: number, v: number): void {
  buf[off] = v & 0xff;
  buf[off + 1] = (v >>> 8) & 0xff;
}

export function loadU32(buf: Uint8Array, off: number): number {
  return (
    (buf[off]! |
      (buf[off + 1]! << 8) |
      (buf[off + 2]! << 16) |
      (buf[off + 3]! << 24)) >>>
    0
  );
}

export function storeU32(buf: Uint8Array, off: number, v: number): void {
  buf[off] = v & 0xff;
  buf[off + 1] = (v >>> 8) & 0xff;
  buf[off + 2] = (v >>> 16) & 0xff;
  buf[off + 3] = (v >>> 24) & 0xff;
}

/** Unsigned 64-bit; returns bigint in 0n .. 2^64-1. */
export function loadU64(buf: Uint8Array, off: number): bigint {
  loadHalves(buf, off);
  return U64[0]!;
}

export function storeU64(buf: Uint8Array, off: number, v: bigint): void {
  U64[0] = v;
  storeHalves(buf, off);
}

/** Put the 8 bytes at `off` into the scratch buffer. */
function loadHalves(buf: Uint8Array, off: number): void {
  U32[LO] = loadI32(buf, off);
  U32[HI] = loadI32(buf, off + 4);
}

/** Write the scratch buffer to the 8 bytes at `off`. */
function storeHalves(buf: Uint8Array, off: number): void {
  storeU32(buf, off, U32[LO]!);
  storeU32(buf, off + 4, U32[HI]!);
}

export function loadI8(buf: Uint8Array, off: number): number {
  const u = loadU8(buf, off);
  return u > 0x7f ? u - 0x100 : u;
}

export function storeI8(buf: Uint8Array, off: number, v: number): void {
  storeU8(buf, off, v);
}

export function loadI16(buf: Uint8Array, off: number): number {
  const u = loadU16(buf, off);
  return u > 0x7fff ? u - 0x1_0000 : u;
}

export function storeI16(buf: Uint8Array, off: number, v: number): void {
  storeU16(buf, off, v);
}

export function loadI32(buf: Uint8Array, off: number): number {
  return (
    buf[off]! |
    (buf[off + 1]! << 8) |
    (buf[off + 2]! << 16) |
    (buf[off + 3]! << 24)
  );
}

export function storeI32(buf: Uint8Array, off: number, v: number): void {
  storeU32(buf, off, v);
}

export function loadI64(buf: Uint8Array, off: number): bigint {
  loadHalves(buf, off);
  return I64[0]!;
}

export function storeI64(buf: Uint8Array, off: number, v: bigint): void {
  I64[0] = v;
  storeHalves(buf, off);
}

export function loadF32(buf: Uint8Array, off: number): number {
  return bitsToF32(loadU32(buf, off));
}

export function storeF32(buf: Uint8Array, off: number, v: number): void {
  storeU32(buf, off, f32ToBits(v));
}

export function loadF64(buf: Uint8Array, off: number): number {
  loadHalves(buf, off);
  return F64[0]!;
}

export function storeF64(buf: Uint8Array, off: number, v: number): void {
  F64[0] = v;
  storeHalves(buf, off);
}

/** IEEE-754 bit pattern of an f64 (for default XOR on the wire). */
export function f64ToBits(v: number): bigint {
  F64[0] = v;
  return U64[0]!;
}

/** Reconstruct f64 from IEEE-754 bit pattern. */
export function bitsToF64(bits: bigint): number {
  U64[0] = bits;
  return F64[0]!;
}

/** IEEE-754 bit pattern of an f32. */
export function f32ToBits(v: number): number {
  F32[0] = v;
  return U32[0]!;
}

/** Reconstruct f32 from IEEE-754 bit pattern. */
export function bitsToF32(bits: number): number {
  U32[0] = bits;
  return F32[0]!;
}
