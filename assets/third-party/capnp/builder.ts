/**
 * Multi-segment growable arena builder.
 *
 * Segment size policy (matches capnp-janet):
 *   - Default first segment: DEFAULT_FIRST_WORDS (1024 = 8 KiB).
 *   - Normal alloc tries the last segment; if the run does not fit remaining
 *     capacity, a new segment is appended (unless forceSingle for canonicalize).
 *   - Far landing pads allocate in the target object's segment when possible;
 *     else a double-far pad is placed in a fresh segment.
 *   - Hard ceiling: MAX_SEGMENT_WORDS (1<<29).
 */

import {
  f32ToBits,
  f64ToBits,
  loadU64,
  storeU16,
  storeU32,
  storeU64,
} from "./endian.ts";
import {
  CapnpError,
  ElemSize,
  MAX_SEGMENTS,
  PtrKind,
  WORD_BYTES,
  WireKind,
  assertCapnp,
  assertDataBlobSize,
  assertListElementCount,
  assertTextBlobSize,
  bytesToWords,
  compositeContentWords,
  exactProduct,
  structDataPlace,
} from "./kinds.ts";

// Indirect call so each setter stays small enough to inline into a hot loop.
const structPlace = structDataPlace;
import { serializeToFlat } from "./serialize.ts";
import { Message, type Ptr } from "./message.ts";
import {
  wpCapIndex,
  wpFarOff,
  wpFarSeg,
  wpFarTwo,
  wpKind,
  wpListCount,
  wpListEsize,
  wpMakeCap,
  wpMakeFar,
  wpMakeList,
  wpMakeStruct,
  wpOffset,
  wpStructDwords,
  wpStructPwords,
} from "./pointer.ts";
import { deepCopyPtrToSlot } from "./copy.ts";
import { zeroLocated, zeroObject } from "./zero-object.ts";

export const DEFAULT_FIRST_WORDS = 1024;
export const MAX_SEGMENT_WORDS = 1 << 29;

/** Arena identity. A null orphan holds this token and not the builder. */
const arenaTokens = new WeakMap<MessageBuilder, object>();

function arenaToken(builder: MessageBuilder): object {
  let token = arenaTokens.get(builder);
  if (token === undefined) {
    token = {};
    arenaTokens.set(builder, token);
  }
  return token;
}

interface BSeg {
  data: Uint8Array;
  words: number;
  cap: number;
}

export interface BuilderOptions {
  /** First segment capacity in words (default 1024). Small values force multi-seg. */
  firstWords?: number;
  /** Per-segment hard cap in words (default MAX_SEGMENT_WORDS). */
  maxSegWords?: number;
  /** Grow last segment instead of appending (canonical path). */
  forceSingle?: boolean;
  /** Allocate subsequent segments at max(firstWords, need) without doubling. */
  fixedSegmentGrowth?: boolean;
}

/** Pointer slot or object body location inside a MessageBuilder. */
export class BuilderPointer {
  readonly builder: MessageBuilder;
  readonly seg: number;
  readonly word: number;

  constructor(builder: MessageBuilder, seg: number, word: number) {
    this.builder = builder;
    this.seg = seg;
    this.word = word;
  }

  add(wordDelta: number): BuilderPointer {
    return new BuilderPointer(this.builder, this.seg, this.word + wordDelta);
  }
}

/**
 * Detached pointer object: storage stays in the arena, the original slot is
 * zeroed (disown). Re-link with adopt / MessageBuilder.adopt within the same
 * builder. Mirrors capnp-fortran capnp_disown + capnp_setp.
 *
 * After a successful adopt the orphan is consumed (null) so a second adopt
 * fails rather than double-linking the same object.
 *
 * dispose() zeros an orphan that was never adopted, the way Cap'n Proto C++
 * 1.4.0 does when an orphan is dropped. It zeros the object body and its
 * children. It zeros far landing pads. It releases a capability the orphan
 * holds. A second dispose() after one that returned does nothing. When
 * dispose() throws, the orphan stays alive and isNull stays false.
 * dispose() after adopt() leaves the adopted object in place.
 */
export class Orphan {
  /**
   * 1 while the handle can be adopted.
   * 0 after adopt(). dispose() leaves the adopted object in place.
   * -1 after dispose() returns on an orphan that was never adopted.
   * A second dispose() after one that returned does nothing.
   * A dispose() that throws leaves this at 1. The orphan stays alive and
   * isNull stays false.
   */
  private _alive = 1;
  /** Far pointer word. Adopt copies this word and does not allocate a pad. */
  private _farWord: bigint | null = null;
  /** Owning builder. Null for a null orphan, which keeps only an arena token. */
  private _builder: MessageBuilder | null;
  /** Arena identity. Null only for Orphan.null() with no message. */
  private _arena: object | null;
  private _kind: number;
  /** Object body start (struct) or list content/tag start (list). */
  private _seg: number;
  private _word: number;
  private _dwords: number;
  private _pwords: number;
  private _esize: number;
  /**
   * List pointer element count (for composite: word-count of elements, as
   * on the wire). Cap table index when kind is Cap.
   */
  private _count: number;

  private constructor(
    builder: MessageBuilder | null,
    arena: object | null,
    kind: number,
    seg: number,
    word: number,
    dwords: number,
    pwords: number,
    esize: number,
    count: number,
  ) {
    this._builder = builder;
    this._arena = arena;
    this._kind = kind;
    this._seg = seg;
    this._word = word;
    this._dwords = dwords;
    this._pwords = pwords;
    this._esize = esize;
    this._count = count;
  }

  private live<T>(value: T): T {
    if (this._alive < 0) throw new CapnpError("ARG", "orphan was disposed");
    return value;
  }

  get builder(): MessageBuilder | null {
    return this.live(this._builder);
  }

  get kind(): number {
    return this.live(this._kind);
  }

  get seg(): number {
    return this.live(this._seg);
  }

  get word(): number {
    return this.live(this._word);
  }

  get dwords(): number {
    return this.live(this._dwords);
  }

  get pwords(): number {
    return this.live(this._pwords);
  }

  get esize(): number {
    return this.live(this._esize);
  }

  get count(): number {
    return this.live(this._count);
  }

  static null(builder: MessageBuilder | null = null): Orphan {
    return new Orphan(
      null,
      builder === null ? null : arenaToken(builder),
      PtrKind.Null,
      0,
      0,
      0,
      0,
      0,
      0,
    );
  }

  static struct(
    builder: MessageBuilder,
    seg: number,
    word: number,
    dwords: number,
    pwords: number,
  ): Orphan {
    return new Orphan(
      builder,
      arenaToken(builder),
      PtrKind.Struct,
      seg,
      word,
      dwords,
      pwords,
      0,
      0,
    );
  }

  static list(
    builder: MessageBuilder,
    seg: number,
    word: number,
    esize: number,
    count: number,
  ): Orphan {
    return new Orphan(builder, arenaToken(builder), PtrKind.List, seg, word, 0, 0, esize, count);
  }

  static cap(builder: MessageBuilder, index: number): Orphan {
    return new Orphan(builder, arenaToken(builder), PtrKind.Cap, 0, 0, 0, 0, 0, index);
  }

  /**
   * True when the disowned pointer word was null.
   * Also true after a dispose() that returned.
   * Stays false when dispose() throws.
   * A far word is non-null while the landing pad is the zero word.
   */
  get isNull(): boolean {
    return this._farWord === null && this._kind === PtrKind.Null;
  }

  /** Far pointer word to copy on adopt, or null when the pointer is positional. */
  get farWord(): bigint | null {
    return this.live(this._farWord);
  }

  /** Remember a far pointer so adopt can copy it. @internal */
  noteFar(word: bigint): void {
    this._farWord = word;
  }

  /** Whether this handle may still be adopted (not yet consumed). */
  get isAlive(): boolean {
    return this._alive > 0;
  }

  /** @internal */
  get wasDisposed(): boolean {
    return this._alive < 0;
  }

  /**
   * dispose() zeros an orphan that was never adopted, the way Cap'n Proto C++
   * 1.4.0 does when an orphan is dropped. It zeros the object body and its
   * children. It zeros far landing pads. It releases a capability the orphan
   * holds. A second dispose() after one that returned does nothing. When
   * dispose() throws, the orphan stays alive and isNull stays false.
   * dispose() after adopt() leaves the adopted object in place.
   */
  dispose(): void {
    if (this._alive <= 0) return;
    const b = this._builder;
    if (b !== null && this._kind !== PtrKind.Null) {
      const far = this._farWord;
      let lo: number = WireKind.List;
      let hi: number = (this._esize & 7) | ((this._count & 0x1fffffff) << 3);
      let seg = this._seg;
      let word = this._word;
      if (far !== null) {
        lo = Number(far & 0xffffffffn);
        hi = Number((far >> 32n) & 0xffffffffn);
        seg = 0;
        word = 0;
      } else if (this._kind === PtrKind.Cap) {
        lo = WireKind.Cap;
        hi = this._count;
        seg = 0;
        word = 0;
      } else if (this._kind === PtrKind.Struct) {
        lo = WireKind.Struct;
        hi = (this._dwords & 0xffff) | ((this._pwords & 0xffff) << 16);
      }
      zeroLocated(b, lo, hi, seg, word);
    }
    this._alive = -1;
    this.consume();
  }

  /**
   * Mark this orphan consumed after adopt. Subsequent adopt throws.
   * @internal
   */
  consume(): void {
    if (this._alive > 0) this._alive = 0;
    this._builder = null;
    this._arena = null;
    this._kind = PtrKind.Null;
    this._farWord = null;
  }

  /** True when this orphan has no arena, or the arena is `builder`'s. @internal */
  matchesBuilder(builder: MessageBuilder): boolean {
    return this._arena === null || this._arena === arenaToken(builder);
  }
}

export class MessageBuilder {
  /** @internal segments (mutable arena). */
  segs: BSeg[] = [];
  maxSegWords: number;
  forceSingle: boolean;
  readonly firstWords: number;
  readonly fixedSegmentGrowth: boolean;
  /** Builder cap table. injectCap appends one slot. Adopting a capability keeps its wire index. */
  capSlots: unknown[] = [];
  /** C++ `MallocMessageBuilder` next-segment hint. Grows as segments are added. */
  private nextSize: number;

  constructor(opts: BuilderOptions = {}) {
    this.maxSegWords = opts.maxSegWords ?? 0;
    this.forceSingle = opts.forceSingle ?? false;
    this.fixedSegmentGrowth = opts.fixedSegmentGrowth ?? false;
    let first = opts.firstWords ?? DEFAULT_FIRST_WORDS;
    if (first < 1) first = 1;
    if (first > MAX_SEGMENT_WORDS) first = MAX_SEGMENT_WORDS;
    this.firstWords = first;
    this.nextSize = first;
    this.appendSegment(first);
  }

  private limWords(): number {
    return this.maxSegWords ? this.maxSegWords : MAX_SEGMENT_WORDS;
  }

  /** Next cap-table index, as BuilderCapabilityTable::injectCap. */
  injectCap(hook: unknown): number {
    return this.capSlots.push(hook) - 1;
  }

  /** Drop a cap the way the arena's local cap table does. The word is left to the caller. */
  dropCap(index: number): void {
    if (index >= this.capSlots.length) {
      throw new CapnpError(
        "KIND",
        `expected index < capTable.size() [${index} < ${this.capSlots.length}]; Invalid capability descriptor in message.`,
      );
    }
    this.capSlots[index] = null;
  }

  get segmentCount(): number {
    return this.segs.length;
  }

  segmentWords(seg: number): number {
    return this.segs[seg]?.words ?? 0;
  }

  segmentData(seg: number): Uint8Array {
    const s = this.segs[seg];
    assertCapnp(s, "SEGMENT");
    return s.data.subarray(0, s.words * WORD_BYTES);
  }

  /** Mutable segment buffer (full capacity). */
  segBytes(seg: number): Uint8Array {
    return this.segs[seg]!.data;
  }

  private appendSegment(capWords: number): void {
    assertCapnp(
      this.segs.length < MAX_SEGMENTS,
      "ALLOC",
      `segment count exceeds MAX_SEGMENTS (${MAX_SEGMENTS})`,
    );
    const lim = this.limWords();
    if (capWords < 1) capWords = 1;
    if (capWords > lim) capWords = lim;
    this.segs.push({
      data: new Uint8Array(capWords * WORD_BYTES),
      words: 0,
      cap: capWords,
    });
  }

  private segEnsure(seg: number, needWords: number): void {
    const lim = this.limWords();
    const s = this.segs[seg];
    assertCapnp(s, "SEGMENT");
    if (needWords <= s.cap) return;
    assertCapnp(needWords <= lim, "ALLOC");
    let ncap = s.cap ? s.cap * 2 : 16;
    while (ncap < needWords) ncap *= 2;
    if (ncap > lim) ncap = lim;
    assertCapnp(ncap >= needWords, "ALLOC");
    const nd = new Uint8Array(ncap * WORD_BYTES);
    nd.set(s.data.subarray(0, s.cap * WORD_BYTES));
    s.data = nd;
    s.cap = ncap;
  }

  /** Allocate `n` words; returns {seg, word} of the start. */
  allocWords(n: number): { seg: number; word: number } {
    assertCapnp(this.segs.length > 0, "ARG");
    const lim = this.limWords();
    assertCapnp(n <= lim, "ALLOC");
    const lastIdx = this.segs.length - 1;
    const last = this.segs[lastIdx]!;
    if (last.words + n <= last.cap && last.words + n <= lim) {
      const word = last.words;
      last.words += n;
      return { seg: lastIdx, word };
    }
    if (this.forceSingle) {
      this.segEnsure(lastIdx, last.words + n);
      const s = this.segs[lastIdx]!;
      const word = s.words;
      s.words += n;
      return { seg: lastIdx, word };
    }
    let ncap = this.fixedSegmentGrowth
      ? Math.max(this.firstWords, n)
      : last.cap
        ? last.cap * 2
        : 16;
    if (ncap < n) ncap = n;
    if (ncap > lim) ncap = lim;
    assertCapnp(ncap >= n, "ALLOC");
    this.appendSegment(ncap);
    const s = this.segs[this.segs.length - 1]!;
    s.words = n;
    return { seg: this.segs.length - 1, word: 0 };
  }

  /**
   * Target of a zero-word list body. Like C++ `allocate(0)`, it is the
   * current end of the slot's segment, not the word after the slot.
   */
  emptyListTarget(slotSeg: number): { seg: number; word: number } {
    return { seg: slotSeg, word: this.segs[slotSeg]!.words };
  }

  /** Allocate `n` words inside a specific segment (grow in place). */
  private allocIn(seg: number, n: number): number | null {
    const s = this.segs[seg];
    if (!s) return null;
    if (s.words + n > this.limWords()) return null;
    if (this.fixedSegmentGrowth && s.words + n > s.cap) return null;
    try {
      this.segEnsure(seg, s.words + n);
    } catch {
      return null;
    }
    const word = s.words;
    s.words += n;
    return word;
  }

  /** Fresh segment for far pad. */
  private allocPadSegment(n: number): { seg: number; word: number } {
    const need = n < 1 ? 1 : n;
    const saved = this.maxSegWords;
    if (saved && saved < need) this.maxSegWords = need;
    try {
      this.appendSegment(need);
    } finally {
      this.maxSegWords = saved;
    }
    const seg = this.segs.length - 1;
    this.segs[seg]!.words = need;
    return { seg, word: 0 };
  }

  storeW(seg: number, word: number, w: bigint): void {
    storeU64(this.segs[seg]!.data, word * WORD_BYTES, w);
  }

  loadW(seg: number, word: number): bigint {
    return loadU64(this.segs[seg]!.data, word * WORD_BYTES);
  }

  /**
   * Resolve a pointer word into an Orphan handle (object location + metadata).
   * Does not modify the arena. Far pads are followed so the handle names the
   * object. disown keeps the far word itself, and adopt copies that word.
   */
  resolveSlot(slot: BuilderPointer): Orphan {
    assertCapnp(slot.builder === this, "ARG");
    return this.resolveWord(
      slot.seg,
      slot.word,
      this.loadW(slot.seg, slot.word),
      64,
    );
  }

  private resolveWord(
    seg: number,
    word: number,
    w: bigint,
    depth: number,
  ): Orphan {
    if (w === 0n) return Orphan.null(this);
    assertCapnp(depth > 0, "DEPTH");
    const kind = wpKind(w);
    if (kind === WireKind.Far) {
      const tseg = wpFarSeg(w);
      const toff = wpFarOff(w);
      if (wpFarTwo(w)) {
        const pad = this.loadW(tseg, toff);
        const tag = this.loadW(tseg, toff + 1);
        assertCapnp(wpKind(pad) === WireKind.Far && !wpFarTwo(pad), "KIND");
        const cseg = wpFarSeg(pad);
        const coff = wpFarOff(pad);
        if (wpKind(tag) === WireKind.Struct) {
          return Orphan.struct(
            this,
            cseg,
            coff,
            wpStructDwords(tag),
            wpStructPwords(tag),
          );
        }
        if (wpKind(tag) === WireKind.List) {
          return Orphan.list(
            this,
            cseg,
            coff,
            wpListEsize(tag),
            wpListCount(tag),
          );
        }
        throw new CapnpError("KIND");
      }
      return this.resolveWord(tseg, toff, this.loadW(tseg, toff), depth - 1);
    }
    if (kind === WireKind.Struct) {
      const body = word + 1 + wpOffset(w);
      return Orphan.struct(
        this,
        seg,
        body,
        wpStructDwords(w),
        wpStructPwords(w),
      );
    }
    if (kind === WireKind.List) {
      const start = word + 1 + wpOffset(w);
      return Orphan.list(this, seg, start, wpListEsize(w), wpListCount(w));
    }
    if (kind === WireKind.Cap) {
      return Orphan.cap(this, wpCapIndex(w));
    }
    throw new CapnpError("KIND");
  }

  /**
   * Room for `amount` words of an object whose pointer is in `slotSeg`.
   * `WireHelpers::allocate`: the slot's segment is used when the object fits.
   * Otherwise the object is placed immediately after a one-word landing pad.
   * `forceSingle` grows the slot's segment and keeps the object there.
   */
  allocLikeCpp(
    slotSeg: number,
    amount: number,
  ): { seg: number; word: number; pad: { seg: number; word: number } | null } {
    if (this.fits(slotSeg, amount)) {
      const s = this.segs[slotSeg]!;
      const word = s.words;
      s.words += amount;
      return { seg: slotSeg, word, pad: null };
    }
    if (this.forceSingle) {
      const s = this.segs[slotSeg]!;
      this.segEnsure(slotSeg, s.words + amount);
      const word = s.words;
      s.words += amount;
      return { seg: slotSeg, word, pad: null };
    }
    const block = this.allocArena(amount + 1);
    return {
      seg: block.seg,
      word: block.word + 1,
      pad: { seg: block.seg, word: block.word },
    };
  }

  /**
   * `BuilderArena::allocate`: `n` words at the end of the newest segment, or in
   * a fresh segment when it does not fit. Does not grow a segment.
   */
  allocArena(n: number): { seg: number; word: number } {
    const last = this.segs.length - 1;
    if (this.fits(last, n)) {
      const s = this.segs[last]!;
      const word = s.words;
      s.words += n;
      return { seg: last, word };
    }
    let cap = Math.max(n, this.nextSize);
    const lim = this.limWords();
    if (cap > lim) cap = lim;
    assertCapnp(cap >= n, "ALLOC");
    this.appendSegment(cap);
    const seg = this.segs.length - 1;
    this.segs[seg]!.words = n;
    if (!this.fixedSegmentGrowth) {
      const grown = this.nextSize + cap;
      this.nextSize = grown > lim ? lim : grown;
    }
    return { seg, word: 0 };
  }

  /** `SegmentBuilder::allocate`. Null when this segment's capacity is full. */
  allocWithin(seg: number, n: number): number | null {
    if (!this.fits(seg, n)) return null;
    const s = this.segs[seg]!;
    const word = s.words;
    s.words += n;
    return word;
  }

  private fits(seg: number, n: number): boolean {
    const s = this.segs[seg];
    if (!s) return false;
    return s.words + n <= s.cap && s.words + n <= this.limWords();
  }

  writeStructPtr(
    slotSeg: number,
    slotWord: number,
    bodySeg: number,
    bodyWord: number,
    dwords: number,
    pwords: number,
  ): void {
    // Empty structs (0 data / 0 pointers) always use offset -1. Offset 0 with
    // zero size is the null pointer (encoding.html).
    if (dwords === 0 && pwords === 0) {
      this.storeW(slotSeg, slotWord, wpMakeStruct(-1, 0, 0));
      return;
    }
    if (slotSeg === bodySeg) {
      const off = bodyWord - slotWord - 1;
      this.storeW(slotSeg, slotWord, wpMakeStruct(off, dwords, pwords));
      return;
    }
    const pad = this.allocIn(bodySeg, 1);
    if (pad !== null) {
      const off = bodyWord - pad - 1;
      this.storeW(bodySeg, pad, wpMakeStruct(off, dwords, pwords));
      this.storeW(slotSeg, slotWord, wpMakeFar(false, pad, bodySeg));
      return;
    }
    const { seg: padSeg, word: padWord } = this.allocPadSegment(2);
    this.storeW(padSeg, padWord, wpMakeFar(false, bodyWord, bodySeg));
    this.storeW(padSeg, padWord + 1, wpMakeStruct(0, dwords, pwords));
    this.storeW(slotSeg, slotWord, wpMakeFar(true, padWord, padSeg));
  }

  writeListPtr(
    slotSeg: number,
    slotWord: number,
    contentSeg: number,
    contentWord: number,
    esize: number,
    count: number,
  ): void {
    if (slotSeg === contentSeg) {
      const off = contentWord - slotWord - 1;
      this.storeW(slotSeg, slotWord, wpMakeList(off, esize, count));
      return;
    }
    const pad = this.allocIn(contentSeg, 1);
    if (pad !== null) {
      const off = contentWord - pad - 1;
      this.storeW(contentSeg, pad, wpMakeList(off, esize, count));
      this.storeW(slotSeg, slotWord, wpMakeFar(false, pad, contentSeg));
      return;
    }
    const { seg: padSeg, word: padWord } = this.allocPadSegment(2);
    this.storeW(padSeg, padWord, wpMakeFar(false, contentWord, contentSeg));
    this.storeW(padSeg, padWord + 1, wpMakeList(0, esize, count));
    this.storeW(slotSeg, slotWord, wpMakeFar(true, padWord, padSeg));
  }

  /**
   * Reserve the root pointer word (seg 0 word 0). Call once on a fresh builder.
   */
  rootSlot(): BuilderPointer {
    assertCapnp(this.segs.length > 0 && this.segs[0]!.words === 0, "ARG");
    const { seg, word } = this.allocWords(1);
    assertCapnp(seg === 0 && word === 0, "ALLOC");
    return new BuilderPointer(this, 0, 0);
  }

  /**
   * Allocate root struct and return its body.
   * Equivalent to rootSlot + initStruct(dwords, pwords).
   */
  initRoot(dwords: number, pwords: number): StructBuilder {
    const slot = this.rootSlot();
    return this.initStructAt(slot, dwords, pwords);
  }

  initStructAt(
    slot: BuilderPointer,
    dwords: number,
    pwords: number,
  ): StructBuilder {
    zeroObject(this, slot.seg, slot.word);
    const n = dwords + pwords;
    if (n === 0) {
      // No body words; wire pointer is wpMakeStruct(-1, 0, 0) (not offset 0).
      // Resolved body location is the pointer word itself (word + 1 + (-1)).
      this.writeStructPtr(slot.seg, slot.word, slot.seg, slot.word, 0, 0);
      return new StructBuilder(this, slot.seg, slot.word, dwords, pwords);
    }
    const { seg: bodySeg, word: bodyWord } = this.allocWords(n);
    this.writeStructPtr(slot.seg, slot.word, bodySeg, bodyWord, dwords, pwords);
    return new StructBuilder(this, bodySeg, bodyWord, dwords, pwords);
  }

  /** Stream-framed multi-segment message. */
  toFlat(): Uint8Array {
    assertCapnp(this.segs.length > 0 && this.segs[0]!.words > 0, "ARG");
    const msg = Message.fromSegments(
      this.segs.map((s) => ({
        data: s.data.subarray(0, s.words * WORD_BYTES),
        words: s.words,
      })),
    );
    return serializeToFlat(msg);
  }

  /**
   * Detach the object at `slot`: zero the pointer word, return an Orphan that
   * still names the object storage in this arena (no copy).
   */
  disown(slot: BuilderPointer): Orphan {
    assertCapnp(slot.builder === this, "ARG");
    const w = this.loadW(slot.seg, slot.word);
    const orphan = this.resolveSlot(slot);
    // A far word is position-independent. Keep it so adopt can copy it.
    if (w !== 0n && wpKind(w) === WireKind.Far) orphan.noteFar(w);
    this.storeW(slot.seg, slot.word, 0n);
    return orphan;
  }

  /**
   * Link `orphan` into `slot` within this same builder. A null orphan from
   * this message clears the slot. Cross-builder orphans are rejected.
   * With forceSingle, a set or copy grows the slot's segment.
   * Consumes the orphan on success so a second adopt of the same handle fails.
   *
   * The other-message check runs before the slot is touched. A null orphan
   * keeps only an arena token, so the source message stays collectable and
   * a failed check leaves an occupied object intact. On success
   * the old object is zeroed and then the new pointer is written, as
   * `PointerBuilder::adopt`. A far pointer is copied as-is, so the landing
   * pad already in the message stays in place.
   */
  adopt(slot: BuilderPointer, orphan: Orphan): void {
    assertCapnp(slot.builder === this, "ARG");
    if (orphan.wasDisposed) throw new CapnpError("ARG", "orphan was disposed");
    assertCapnp(orphan.isAlive, "ARG", "orphan already adopted");
    assertCapnp(
      orphan.matchesBuilder(this),
      "ARG",
      "orphan from a different MessageBuilder",
    );
    zeroObject(this, slot.seg, slot.word);
    if (orphan.isNull) {
      this.storeW(slot.seg, slot.word, 0n);
      orphan.consume();
      return;
    }
    if (orphan.farWord !== null) {
      this.storeW(slot.seg, slot.word, orphan.farWord);
      orphan.consume();
      return;
    }
    if (orphan.kind === PtrKind.Struct) {
      this.writeStructPtr(
        slot.seg,
        slot.word,
        orphan.seg,
        orphan.word,
        orphan.dwords,
        orphan.pwords,
      );
      orphan.consume();
      return;
    }
    if (orphan.kind === PtrKind.List) {
      this.writeListPtr(
        slot.seg,
        slot.word,
        orphan.seg,
        orphan.word,
        orphan.esize,
        orphan.count,
      );
      orphan.consume();
      return;
    }
    if (orphan.kind === PtrKind.Cap) {
      this.storeW(slot.seg, slot.word, wpMakeCap(orphan.count));
      orphan.consume();
      return;
    }
    this.storeW(slot.seg, slot.word, 0n);
    orphan.consume();
  }
}

export class StructBuilder {
  readonly builder: MessageBuilder;
  readonly seg: number;
  /** Word offset of the struct body (data section start). */
  readonly word: number;
  readonly dwords: number;
  readonly pwords: number;

  constructor(builder: MessageBuilder, seg: number, word: number, dwords: number, pwords: number) {
    this.builder = builder;
    this.seg = seg;
    this.word = word;
    this.dwords = dwords;
    this.pwords = pwords;
  }

  asPointer(): BuilderPointer {
    return new BuilderPointer(this.builder, this.seg, this.word);
  }

  /**
   * Scalar data-section writes. Wire stores `value XOR dflt` (schema default),
   * matching getU* / getBool / getF32 / getF64 on the reader.
   * An in-range offset is `offset >= 0` with the field inside the data section
   * and inside the live segment. Anything else goes to a side function. An
   * offset whose bytes still sit inside the live segment is dropped, including
   * a bit index at or above 2^32. structDataPlace throws BOUNDS when the bytes
   * fall past the live segment.
   */
  private place(offset: number, size: number, unitBits: number, origin: number, segEnd: number): number {
    return structPlace(this.dwords * 64, offset, size, unitBits, origin, segEnd);
  }

  private missU8(byteOffset: number, origin: number, segEnd: number): void {
    if ((byteOffset | 0) === byteOffset && origin + byteOffset + 1 <= segEnd) return;
    this.place(byteOffset, 1, 8, origin, segEnd);
  }

  private missU16(byteOffset: number, origin: number, segEnd: number): void {
    if ((byteOffset | 0) === byteOffset && origin + byteOffset + 2 <= segEnd) return;
    this.place(byteOffset, 2, 8, origin, segEnd);
  }

  private missU32(byteOffset: number, origin: number, segEnd: number): void {
    if ((byteOffset | 0) === byteOffset && origin + byteOffset + 4 <= segEnd) return;
    this.place(byteOffset, 4, 8, origin, segEnd);
  }

  private missU64(byteOffset: number, origin: number, segEnd: number): void {
    if ((byteOffset | 0) === byteOffset && origin + byteOffset + 8 <= segEnd) return;
    this.place(byteOffset, 8, 8, origin, segEnd);
  }

  private missBool(bitOffset: number, origin: number, segEnd: number): void {
    if ((bitOffset | 0) === bitOffset && origin + Math.floor(bitOffset / 8) + 1 <= segEnd) return;
    this.place(bitOffset, 1, 1, origin, segEnd);
  }

  setU8(byteOffset: number, value: number, dflt = 0): void {
    const seg = this.builder.segs[this.seg]!;
    const origin = this.word * WORD_BYTES;
    const absEnd = origin + byteOffset + 1;
    const segEnd = seg.words * WORD_BYTES;
    if (byteOffset >= 0 && absEnd <= origin + this.dwords * WORD_BYTES && absEnd <= segEnd) {
      seg.data[origin + byteOffset] = (value ^ dflt) & 0xff;
      return;
    }
    this.missU8(byteOffset, origin, segEnd);
  }

  setU16(byteOffset: number, value: number, dflt = 0): void {
    const seg = this.builder.segs[this.seg]!;
    const origin = this.word * WORD_BYTES;
    const absEnd = origin + byteOffset + 2;
    const segEnd = seg.words * WORD_BYTES;
    if (byteOffset >= 0 && absEnd <= origin + this.dwords * WORD_BYTES && absEnd <= segEnd) {
      storeU16(seg.data, origin + byteOffset, (value ^ dflt) & 0xffff);
      return;
    }
    this.missU16(byteOffset, origin, segEnd);
  }

  setU32(byteOffset: number, value: number, dflt = 0): void {
    const seg = this.builder.segs[this.seg]!;
    const origin = this.word * WORD_BYTES;
    const absEnd = origin + byteOffset + 4;
    const segEnd = seg.words * WORD_BYTES;
    if (byteOffset >= 0 && absEnd <= origin + this.dwords * WORD_BYTES && absEnd <= segEnd) {
      storeU32(seg.data, origin + byteOffset, value ^ dflt);
      return;
    }
    this.missU32(byteOffset, origin, segEnd);
  }

  setU64(byteOffset: number, value: bigint, dflt = 0n): void {
    const seg = this.builder.segs[this.seg]!;
    const origin = this.word * WORD_BYTES;
    const absEnd = origin + byteOffset + 8;
    const segEnd = seg.words * WORD_BYTES;
    if (byteOffset >= 0 && absEnd <= origin + this.dwords * WORD_BYTES && absEnd <= segEnd) {
      storeU64(seg.data, origin + byteOffset, value ^ dflt);
      return;
    }
    this.missU64(byteOffset, origin, segEnd);
  }

  setF32(byteOffset: number, value: number, dflt = 0): void {
    const seg = this.builder.segs[this.seg]!;
    const origin = this.word * WORD_BYTES;
    const absEnd = origin + byteOffset + 4;
    const segEnd = seg.words * WORD_BYTES;
    if (byteOffset >= 0 && absEnd <= origin + this.dwords * WORD_BYTES && absEnd <= segEnd) {
      storeU32(seg.data, origin + byteOffset, f32ToBits(value) ^ f32ToBits(dflt));
      return;
    }
    this.missU32(byteOffset, origin, segEnd);
  }

  setF64(byteOffset: number, value: number, dflt = 0): void {
    const seg = this.builder.segs[this.seg]!;
    const origin = this.word * WORD_BYTES;
    const absEnd = origin + byteOffset + 8;
    const segEnd = seg.words * WORD_BYTES;
    if (byteOffset >= 0 && absEnd <= origin + this.dwords * WORD_BYTES && absEnd <= segEnd) {
      storeU64(seg.data, origin + byteOffset, f64ToBits(value) ^ f64ToBits(dflt));
      return;
    }
    this.missU64(byteOffset, origin, segEnd);
  }

  setBool(bitOffset: number, value: boolean, dflt = false): void {
    const seg = this.builder.segs[this.seg]!;
    const origin = this.word * WORD_BYTES;
    const segEnd = seg.words * WORD_BYTES;
    const byteEnd = origin + Math.floor(bitOffset / 8) + 1;
    if (bitOffset >= 0 && bitOffset < this.dwords * 64 && byteEnd <= segEnd) {
      const bit = 1 << (bitOffset & 7);
      const data = seg.data;
      const byte = byteEnd - 1;
      if (value !== dflt) data[byte] = data[byte]! | bit;
      else data[byte] = data[byte]! & ~bit;
      return;
    }
    this.missBool(bitOffset, origin, segEnd);
  }

  /** Pointer slot at index. */
  slot(ptrIndex: number): BuilderPointer {
    assertCapnp(ptrIndex >= 0 && ptrIndex < this.pwords, "BOUNDS");
    const pw = this.word + this.dwords + ptrIndex;
    assertCapnp(pw < this.builder.segmentWords(this.seg), "BOUNDS");
    return new BuilderPointer(this.builder, this.seg, pw);
  }

  /**
   * Detach pointer field `ptrIndex` (slot zeroed; object storage intact).
   * Re-link with adopt on any slot of the same MessageBuilder.
   */
  disown(ptrIndex: number): Orphan {
    return this.builder.disown(this.slot(ptrIndex));
  }

  /** Adopt an orphan into pointer field `ptrIndex` (same-message re-link). */
  adopt(ptrIndex: number, orphan: Orphan): void {
    this.builder.adopt(this.slot(ptrIndex), orphan);
  }

  /**
   * Deep-copy `src` into pointer field `ptrIndex`.
   * Works across messages: allocates new objects in this builder's arena.
   * Same-message pointer moves use disown/adopt instead.
   */
  setP(ptrIndex: number, src: Ptr): void {
    deepCopyPtrToSlot(this.builder, this.slot(ptrIndex), src, 0);
  }

  /** Write a null pointer into slot `ptrIndex`. */
  clearPointer(ptrIndex: number): void {
    const slot = this.slot(ptrIndex);
    zeroObject(this.builder, slot.seg, slot.word);
    this.builder.storeW(slot.seg, slot.word, 0n);
  }

  initStruct(ptrIndex: number, dwords: number, pwords: number): StructBuilder {
    return this.builder.initStructAt(this.slot(ptrIndex), dwords, pwords);
  }

  setText(ptrIndex: number, text: string): void {
    this.setTextBytes(ptrIndex, new TextEncoder().encode(text));
  }

  /** Store Text bytes exactly as given (they need not be UTF-8) plus the NUL. */
  setTextBytes(ptrIndex: number, enc: Uint8Array): void {
    assertTextBlobSize(enc.length, "text blob too big");
    const nbytes = enc.length + 1; // trailing NUL
    const nwords = bytesToWords(nbytes);
    const slot = this.slot(ptrIndex);
    zeroObject(this.builder, slot.seg, slot.word);
    const { seg: startSeg, word: startWord } = this.builder.allocWords(nwords);
    const data = this.builder.segBytes(startSeg);
    const base = startWord * WORD_BYTES;
    data.fill(0, base, base + nwords * WORD_BYTES);
    data.set(enc, base);
    this.builder.writeListPtr(
      slot.seg,
      slot.word,
      startSeg,
      startWord,
      ElemSize.Byte,
      nbytes,
    );
  }

  setData(ptrIndex: number, bytes: Uint8Array): void {
    assertDataBlobSize(bytes.length, "text blob too big");
    const slot = this.slot(ptrIndex);
    zeroObject(this.builder, slot.seg, slot.word);
    const nwords = bytesToWords(bytes.length);
    let startSeg: number;
    let startWord: number;
    if (nwords) {
      ({ seg: startSeg, word: startWord } = this.builder.allocWords(nwords));
      const data = this.builder.segBytes(startSeg);
      const base = startWord * WORD_BYTES;
      data.fill(0, base, base + nwords * WORD_BYTES);
      data.set(bytes, base);
    } else {
      ({ seg: startSeg, word: startWord } = this.builder.emptyListTarget(slot.seg));
    }
    this.builder.writeListPtr(
      slot.seg,
      slot.word,
      startSeg,
      startWord,
      ElemSize.Byte,
      bytes.length,
    );
  }

  /**
   * Init composite List(Struct) of `count` elements.
   * Returns the first element body; use `.nextElement()` for subsequent ones.
   */
  initCompositeList(
    ptrIndex: number,
    count: number,
    elemDwords: number,
    elemPwords: number,
  ): StructBuilder {
    const slot = this.slot(ptrIndex);
    zeroObject(this.builder, slot.seg, slot.word);
    const step = elemDwords + elemPwords;
    const contentWords = compositeContentWords(count, step);
    const need = 1 + contentWords;
    const { seg: tagSeg, word: tagWord } = this.builder.allocWords(need);
    this.builder.storeW(
      tagSeg,
      tagWord,
      wpMakeStruct(count | 0, elemDwords, elemPwords),
    );
    this.builder.writeListPtr(
      slot.seg,
      slot.word,
      tagSeg,
      tagWord,
      ElemSize.Composite,
      contentWords,
    );
    return new StructBuilder(
      this.builder,
      tagSeg,
      tagWord + 1,
      elemDwords,
      elemPwords,
    );
  }

  /** Alias: initList for composite structs. */
  initList(
    ptrIndex: number,
    count: number,
    elemDwords: number,
    elemPwords: number,
  ): StructBuilder {
    return this.initCompositeList(ptrIndex, count, elemDwords, elemPwords);
  }

  /** Init List of pointer-sized elements (e.g. List(Text) slots). */
  initPointerList(ptrIndex: number, count: number): BuilderPointer {
    assertListElementCount(count);
    const slot = this.slot(ptrIndex);
    zeroObject(this.builder, slot.seg, slot.word);
    let listSeg: number;
    let listStart: number;
    if (count) {
      ({ seg: listSeg, word: listStart } = this.builder.allocWords(count));
    } else {
      ({ seg: listSeg, word: listStart } = this.builder.emptyListTarget(slot.seg));
    }
    this.builder.writeListPtr(
      slot.seg,
      slot.word,
      listSeg,
      listStart,
      ElemSize.Pointer,
      count,
    );
    return new BuilderPointer(this.builder, listSeg, listStart);
  }

  /**
   * Init primitive list and optionally copy little-endian payload. A Bit
   * list takes ceil(count / 8) bytes and ignores `itemBytes`.
   */
  initPrimList(
    ptrIndex: number,
    esize: number,
    count: number,
    itemBytes: number,
    items?: Uint8Array,
  ): BuilderPointer {
    assertListElementCount(count);
    const slot = this.slot(ptrIndex);
    zeroObject(this.builder, slot.seg, slot.word);
    const nbytes = esize === ElemSize.Bit ? Math.ceil(count / 8) : exactProduct(count, itemBytes);
    const nwords = bytesToWords(nbytes);
    let startSeg: number;
    let startWord: number;
    if (nwords) {
      ({ seg: startSeg, word: startWord } = this.builder.allocWords(nwords));
      const data = this.builder.segBytes(startSeg);
      const base = startWord * WORD_BYTES;
      data.fill(0, base, base + nwords * WORD_BYTES);
      if (items && nbytes) data.set(items.subarray(0, nbytes), base);
    } else {
      ({ seg: startSeg, word: startWord } = this.builder.emptyListTarget(slot.seg));
    }
    this.builder.writeListPtr(
      slot.seg,
      slot.word,
      startSeg,
      startWord,
      esize,
      count,
    );
    return new BuilderPointer(this.builder, startSeg, startWord);
  }

  /** Next composite element: step = dwords + pwords. */
  nextElement(): StructBuilder {
    return new StructBuilder(
      this.builder,
      this.seg,
      this.word + this.dwords + this.pwords,
      this.dwords,
      this.pwords,
    );
  }
}
