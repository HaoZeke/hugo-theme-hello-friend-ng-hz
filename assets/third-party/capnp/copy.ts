/**
 * Deep-copy Cap'n pointers into a MessageBuilder (cross-message setp).
 *
 * Mirrors C++ set() / capnp-fortran deep copy / capnp-janet capnp_builder_copy_ptr:
 * allocate objects in the destination arena and recurse into struct/list children.
 * A capability is copied only when the source cap table contains it, and the
 * destination table assigns the index stored on the wire.
 */

import { farLo, listHi, nearLo, storePointer, structHi } from "./halves.ts";
import {
  CapnpError,
  ElemSize,
  PtrKind,
  WORD_BYTES,
  WireKind,
  clearTrailingListBits,
  exactProduct,
  listStepBits,
  primitiveBodySize,
} from "./kinds.ts";
import type { Ptr } from "./message.ts";
import {
  BuilderPointer,
  MessageBuilder,
  type StructBuilder,
} from "./builder.ts";
import { wpMakeCap } from "./pointer.ts";
import { zeroObject } from "./zero-object.ts";

/**
 * Deep-copy `src` into the pointer word at `slot`.
 * Allocates new objects in the destination builder arena.
 */
export function deepCopyPtr(
  src: Ptr,
  builder: MessageBuilder,
  slot: BuilderPointer,
  depth = 0,
): void {
  deepCopyPtrToSlot(builder, slot, src, depth);
}

/**
 * Deep-copy `src` into the pointer word at `slot` of `builder`.
 * Allocates new objects in the destination arena.
 */
export function deepCopyPtrToSlot(
  builder: MessageBuilder,
  slot: BuilderPointer,
  src: Ptr,
  depth = 0,
): void {
  if (depth > src.msg.depthLimit) {
    throw new CapnpError("DEPTH", "deep-copy depth exceeded");
  }
  if (src.kind === PtrKind.Null) {
    zeroObject(builder, slot.seg, slot.word);
    builder.storeW(slot.seg, slot.word, 0n);
    return;
  }
  if (src.kind === PtrKind.Cap) {
    const slots = src.msg.capSlots;
    const hook =
      slots !== null && src.count >= 0 && src.count < slots.length ? slots[src.count] : null;
    if (hook == null) {
      throw new CapnpError("KIND", "Message contained invalid capability pointer.");
    }
    zeroObject(builder, slot.seg, slot.word);
    builder.storeW(slot.seg, slot.word, wpMakeCap(builder.injectCap(hook)));
    return;
  }
  if (src.kind === PtrKind.Struct) {
    copyStruct(builder, slot, src, depth);
    return;
  }
  if (src.kind === PtrKind.List) {
    copyList(builder, slot, src, depth);
    return;
  }
  throw new CapnpError("KIND", "deep-copy: unhandled pointer kind");
}

function copyStructData(
  builder: MessageBuilder,
  destSeg: number,
  destWord: number,
  src: Ptr,
  nd: number,
): void {
  let nbytes = Math.min(nd, src.dwords) * WORD_BYTES;
  if (src.dataBits > 0) {
    nbytes = Math.min(nbytes, (src.dataBits + 7) >>> 3);
  }
  if (nbytes <= 0) return;
  const dest = builder.segBytes(destSeg);
  const srcSeg = src.msg.segs[src.seg]!;
  const srcOff = src.word * WORD_BYTES + (src.bodyByte || 0);
  dest.set(srcSeg.data.subarray(srcOff, srcOff + nbytes), destWord * WORD_BYTES);
}

/**
 * Point `slot` at `amount` fresh words. `WireHelpers::allocate` puts the
 * object in the slot's segment when it fits. Otherwise one allocation holds
 * a landing pad and the object in the next word. The far pointer's offset
 * is that pad's word. The tag on the pad has offset zero. `kind` and `hi`
 * are the wire kind and the high half of the pointer. Set and copy use this.
 */
function place(
  builder: MessageBuilder,
  slot: BuilderPointer,
  amount: number,
  kind: number,
  hi: number,
): { seg: number; word: number; pad: { seg: number; word: number } | null } {
  const alloc = builder.allocLikeCpp(slot.seg, amount);
  const { pad } = alloc;
  if (pad === null) {
    const lo = nearLo(kind, alloc.word - slot.word - 1);
    storePointer(builder.segBytes(slot.seg), slot.word, lo, hi);
    return alloc;
  }
  storePointer(builder.segBytes(pad.seg), pad.word, nearLo(kind, 0), hi);
  storePointer(builder.segBytes(slot.seg), slot.word, farLo(pad.word, false), pad.seg);
  return alloc;
}

function copyStruct(
  builder: MessageBuilder,
  slot: BuilderPointer,
  src: Ptr,
  depth: number,
): void {
  const nd = src.dwords;
  const np = src.pwords;
  zeroObject(builder, slot.seg, slot.word);
  if (nd === 0 && np === 0) {
    storePointer(builder.segBytes(slot.seg), slot.word, nearLo(WireKind.Struct, -1), 0);
    return;
  }
  const { seg: bodySeg, word: bodyWord } = place(
    builder,
    slot,
    nd + np,
    WireKind.Struct,
    structHi(nd, np),
  );
  copyStructData(builder, bodySeg, bodyWord, src, nd);

  for (let k = 0; k < np; k++) {
    const childSlot = new BuilderPointer(builder, bodySeg, bodyWord + nd + k);
    if (k < src.pwords) {
      deepCopyPtrToSlot(builder, childSlot, src.getP(k), depth + 1);
    } else {
      builder.storeW(bodySeg, bodyWord + nd + k, 0n);
    }
  }
}

function copyList(
  builder: MessageBuilder,
  slot: BuilderPointer,
  list: Ptr,
  depth: number,
): void {
  const n = list.count;
  const esize = list.esize;

  if (esize === ElemSize.Composite) {
    const step = list.stepWords || list.dwords + list.pwords;
    const nd = list.dwords;
    const np = list.pwords;
    // Reject an overflowing size before the destination is cleared.
    const contentWords = exactProduct(n, step);
    const need = 1 + contentWords;
    zeroObject(builder, slot.seg, slot.word);
    const { seg: tagSeg, word: tagWord } = place(
      builder,
      slot,
      need,
      WireKind.List,
      listHi(ElemSize.Composite, contentWords),
    );
    storePointer(builder.segBytes(tagSeg), tagWord, nearLo(WireKind.Struct, n), structHi(nd, np));
    // Zero-sized elements have no body. C++ totalSize does not walk them.
    if (step > 0) {
      for (let i = 0; i < n; i++) {
        const el = list.listGetStruct(i);
        const elWord = tagWord + 1 + i * step;
        copyStructData(builder, tagSeg, elWord, el, nd);
        for (let k = 0; k < np; k++) {
          const cslot = new BuilderPointer(builder, tagSeg, elWord + nd + k);
          if (k < el.pwords) {
            deepCopyPtrToSlot(builder, cslot, el.getP(k), depth + 1);
          } else {
            builder.storeW(tagSeg, elWord + nd + k, 0n);
          }
        }
      }
    }
    return;
  }

  if (esize === ElemSize.Pointer) {
    zeroObject(builder, slot.seg, slot.word);
    let listSeg: number;
    let listStart: number;
    if (n > 0) {
      ({ seg: listSeg, word: listStart } = place(
        builder,
        slot,
        n,
        WireKind.List,
        listHi(ElemSize.Pointer, n),
      ));
    } else {
      ({ seg: listSeg, word: listStart } = builder.emptyListTarget(slot.seg));
      builder.writeListPtr(slot.seg, slot.word, listSeg, listStart, ElemSize.Pointer, n);
    }
    for (let i = 0; i < n; i++) {
      deepCopyPtrToSlot(
        builder,
        new BuilderPointer(builder, listSeg, listStart + i),
        list.listGetP(i),
        depth + 1,
      );
    }
    return;
  }

  // Primitive lists (void / bit / byte / two / four / eight): raw payload copy.
  const stepBits = listStepBits(esize);
  if (stepBits < 0) throw new CapnpError("KIND", `bad list esize ${esize}`);
  const { nbytes, nwords } = primitiveBodySize(n, stepBits);
  zeroObject(builder, slot.seg, slot.word);
  let startSeg: number;
  let startWord: number;
  if (nwords > 0) {
    ({ seg: startSeg, word: startWord } = place(
      builder,
      slot,
      nwords,
      WireKind.List,
      listHi(esize, n),
    ));
    const dest = builder.segBytes(startSeg);
    const srcSeg = list.msg.segs[list.seg]!;
    dest.set(
      srcSeg.data.subarray(
        list.word * WORD_BYTES,
        list.word * WORD_BYTES + nbytes,
      ),
      startWord * WORD_BYTES,
    );
    clearTrailingListBits(dest, startWord * WORD_BYTES, n, stepBits);
  } else {
    ({ seg: startSeg, word: startWord } = builder.emptyListTarget(slot.seg));
    builder.writeListPtr(slot.seg, slot.word, startSeg, startWord, esize, n);
  }
}

/** StructBuilder.setP helper: deep-copy a reader pointer into a pointer slot. */
export function structSetP(
  sb: StructBuilder,
  ptrIndex: number,
  src: Ptr,
): void {
  sb.setP(ptrIndex, src);
}
