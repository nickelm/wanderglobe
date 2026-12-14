/**
 * The edit pages' residual (D-500, D-578 (d), WP-2.94b part 3): the settle pass's difference from
 * the stack's surface (`settle.ts`), int8 decimeters on the raster's nodes in blocks of 16 × 16,
 * kept only where a block holds a non-zero value. The one height function adds it after the
 * stack: `TerrainEdits.apply` and `forTile` (the CPU twin, `HeightService`) and the detail kernel
 * (`RESIDUAL_WGSL`, reading the pages packed by `residualWords`) take it bilinearly between the
 * four nodes round a point, so all three read the same function within float32's rounding.
 *
 * **Storage** (D-578 (d); stored with the world in part 4): `encodePages` writes each block as a
 * nibble stream of its values' differences along a serpentine scan (runs of equal values coded as
 * runs, `encodeBlock`); `decodePages` reads it back exactly.
 *
 * Pure: no GPU, no three.js.
 */
import { directionToCubeFace } from '../../core/coords';
import type { CubeFaceUv } from '../../core/coords';
import type { Vec3d } from '../../core/vec3d';
import { BLOCK_NODES, blockKey, blockOf, RASTER_BLOCKS, SETTLE } from './settle';

export class ResidualPages {
  /** Blocks by `blockKey`: 256 int8 decimeters each, row by row. */
  readonly blocks = new Map<number, Int8Array>();
  private readonly uv: CubeFaceUv = { face: 0, u: 0, v: 0 };

  /** Keeps block (face, bx, by) if any of its values is non-zero; returns whether it did. */
  set(face: number, bx: number, by: number, q: Int8Array): boolean {
    const key = blockKey(face, bx, by);
    if (!q.some((x) => x !== 0)) {
      this.blocks.delete(key);
      return false;
    }
    this.blocks.set(key, Int8Array.from(q));
    return true;
  }

  get count(): number {
    return this.blocks.size;
  }

  /** The residual (m) at node (i, j) of `face`: 0 where no block holds it. */
  node(face: number, i: number, j: number): number {
    const B = SETTLE.block;
    if (i < 0 || j < 0 || i >= SETTLE.cells || j >= SETTLE.cells) return 0;
    const bx = Math.floor(i / B);
    const by = Math.floor(j / B);
    const b = this.blocks.get(blockKey(face, bx, by));
    return b ? b[(j - by * B) * B + (i - bx * B)]! * SETTLE.quantum : 0;
  }

  /** The residual at raster coordinates (x, y) of `face` (nodes), bilinear between four nodes. */
  at(face: number, x: number, y: number): number {
    if (this.blocks.size === 0) return 0;
    const i = Math.floor(x);
    const j = Math.floor(y);
    const tx = x - i;
    const ty = y - j;
    const a = this.node(face, i, j);
    const b = this.node(face, i + 1, j);
    const c = this.node(face, i, j + 1);
    const d = this.node(face, i + 1, j + 1);
    return (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
  }

  /** The residual at unit direction `dir` (m). */
  sample(dir: Readonly<Vec3d>): number {
    if (this.blocks.size === 0) return 0;
    const uv = directionToCubeFace(dir, this.uv);
    return this.at(uv.face, uv.u * SETTLE.cells, uv.v * SETTLE.cells);
  }

  /** The pages' size: blocks, dense bytes, the 4-bit form where small, and the coded form. */
  sizes(): { blocks: number; dense: number; nibble: number; coded: number } {
    let dense = 0;
    let nibble = 0;
    let coded = 0;
    for (const q of this.blocks.values()) {
      dense += BLOCK_NODES + BLOCK_HEAD;
      let small = true;
      for (const x of q) if (x < -7 || x > 7) small = false;
      nibble += (small ? BLOCK_NODES / 2 : BLOCK_NODES) + BLOCK_HEAD;
      coded += encodeBlock(q).length + CODED_HEAD;
    }
    return { blocks: this.blocks.size, dense, nibble, coded };
  }
}

/** Bytes of a dense block's head in storage: its face, column and row. */
export const BLOCK_HEAD = 8;
/** Bytes of a coded block's head: face (1), column (2), row (2), the stream's length (2). */
export const CODED_HEAD = 7;

/** The serpentine scan of a block: row by row, every other row backward. */
const SCAN: Int32Array = (() => {
  const B = SETTLE.block;
  const out = new Int32Array(BLOCK_NODES);
  let k = 0;
  for (let j = 0; j < B; j++)
    for (let n = 0; n < B; n++) out[k++] = j * B + (j % 2 === 0 ? n : B - 1 - n);
  return out;
})();

/**
 * A block as a nibble stream (D-578 (d)): along the serpentine scan, each value's difference d
 * from the one before (from 0 at the start) as one nibble: 0 to 12 for d = −6 to 6; 13 and a
 * nibble r for r + 2 differences of 0; 14 and two nibbles for a value given outright (int8); 15
 * for every difference left 0. Two nibbles a byte, the first in the low half.
 */
export function encodeBlock(q: Int8Array): Uint8Array {
  const nib: number[] = [];
  let prev = 0;
  let k = 0;
  while (k < BLOCK_NODES) {
    const v = q[SCAN[k]!]!;
    const d = v - prev;
    if (d === 0) {
      let r = 1;
      while (k + r < BLOCK_NODES && q[SCAN[k + r]!]! === prev) r++;
      if (k + r === BLOCK_NODES) {
        nib.push(15);
        break;
      }
      let left = r;
      while (left > 0) {
        if (left === 1) {
          nib.push(6);
          left = 0;
        } else {
          const take = Math.min(17, left);
          nib.push(13, take - 2);
          left -= take;
        }
      }
      k += r;
      continue;
    }
    if (d >= -6 && d <= 6) nib.push(d + 6);
    else nib.push(14, v & 15, (v >> 4) & 15);
    prev = v;
    k++;
  }
  const out = new Uint8Array(Math.ceil(nib.length / 2));
  nib.forEach((x, i) => (out[i >> 1] |= x << ((i & 1) * 4)));
  return out;
}

/** `encodeBlock`'s inverse. */
export function decodeBlock(bytes: Uint8Array): Int8Array {
  const q = new Int8Array(BLOCK_NODES);
  let n = 0;
  const next = () => {
    const x = (bytes[n >> 1]! >> ((n & 1) * 4)) & 15;
    n++;
    return x;
  };
  let prev = 0;
  let k = 0;
  while (k < BLOCK_NODES) {
    if (n >= bytes.length * 2) throw new Error('residual block: the stream ends early');
    const c = next();
    if (c <= 12) {
      prev += c - 6;
      q[SCAN[k++]!] = prev;
    } else if (c === 13) {
      const r = next() + 2;
      for (let i = 0; i < r; i++) q[SCAN[k++]!] = prev;
    } else if (c === 14) {
      const lo = next();
      const hi = next();
      prev = (((hi << 4) | lo) << 24) >> 24;
      q[SCAN[k++]!] = prev;
    } else {
      while (k < BLOCK_NODES) q[SCAN[k++]!] = prev;
    }
  }
  return q;
}

/** The pages in storage: a count, then each block's head and its stream (`encodeBlock`). */
export function encodePages(pages: ResidualPages): Uint8Array {
  const parts: Uint8Array[] = [];
  let size = 4;
  const keys = [...pages.blocks.keys()].sort((a, b) => a - b);
  for (const key of keys) {
    const s = encodeBlock(pages.blocks.get(key)!);
    const { face, bx, by } = blockOf(key);
    const head = new Uint8Array(CODED_HEAD);
    const v = new DataView(head.buffer);
    v.setUint8(0, face);
    v.setUint16(1, bx, true);
    v.setUint16(3, by, true);
    v.setUint16(5, s.length, true);
    parts.push(head, s);
    size += CODED_HEAD + s.length;
  }
  const out = new Uint8Array(size);
  new DataView(out.buffer).setUint32(0, keys.length, true);
  let o = 4;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export function decodePages(bytes: Uint8Array): ResidualPages {
  const pages = new ResidualPages();
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = v.getUint32(0, true);
  let o = 4;
  for (let k = 0; k < count; k++) {
    const face = v.getUint8(o);
    const bx = v.getUint16(o + 1, true);
    const by = v.getUint16(o + 3, true);
    const len = v.getUint16(o + 5, true);
    o += CODED_HEAD;
    pages.set(face, bx, by, decodeBlock(bytes.subarray(o, o + len)));
    o += len;
  }
  return pages;
}

/** Where the residual's words start in the detail kernel's `perm` buffer (after the noise's 512). */
export const RESIDUAL_AT = 512;
/** Words of the residual's head: the table's size (a power of two, 0: none), its longest probe. */
const RESIDUAL_HEAD = 2;

/** The table's hash of a block (both sides compute it the same way, in u32). */
export function residualHash(face: number, bx: number, by: number): number {
  return (
    (Math.imul(bx, 0x9e3779b1) ^ Math.imul(by, 0x85ebca77) ^ Math.imul(face + 1, 0xc2b2ae3d)) >>> 0
  );
}

/**
 * The pages for the GPU (appended to the noise's permutation, RESIDUAL_AT): the head, an open
 * hash table of (column | row << 16, face, the block's word) triples, linear probing, empty slots
 * all ones; then the blocks, four int8 values a word.
 */
export function residualWords(pages: ResidualPages | null): Uint32Array {
  const n = pages?.count ?? 0;
  if (!pages || n === 0) return new Uint32Array([0, 0]);
  let size = 1;
  while (size < 2 * n) size *= 2;
  const tableAt = RESIDUAL_HEAD;
  const dataAt = tableAt + 3 * size;
  const words = new Uint32Array(dataAt + n * (BLOCK_NODES / 4));
  words.fill(0xffffffff, tableAt, dataAt);
  let probe = 0;
  let b = 0;
  const keys = [...pages.blocks.keys()].sort((x, y) => x - y);
  for (const key of keys) {
    const { face, bx, by } = blockOf(key);
    let h = residualHash(face, bx, by) & (size - 1);
    let p = 1;
    while (words[tableAt + 3 * h] !== 0xffffffff) {
      h = (h + 1) & (size - 1);
      p++;
    }
    probe = Math.max(probe, p);
    const at = dataAt + b * (BLOCK_NODES / 4);
    words.set([bx | (by << 16), face, RESIDUAL_AT + at], tableAt + 3 * h);
    new Int8Array(words.buffer, at * 4, BLOCK_NODES).set(pages.blocks.get(key)!);
    b++;
  }
  words[0] = size;
  words[1] = probe;
  return words;
}

/**
 * The residual in WGSL (the detail kernel): `residualAt(face, x, y)` at raster coordinates (x, y)
 * of `face` (nodes), 0 off the face and where no block holds a node; the including kernel binds
 * the words of `residualWords` in `perm` from RESIDUAL_AT on.
 */
export const RESIDUAL_WGSL = /* wgsl */ `
const RES_AT: u32 = ${RESIDUAL_AT}u;
const RES_CELLS: i32 = ${SETTLE.cells};
const RES_BLOCKS: u32 = ${RASTER_BLOCKS}u;
fn resNode(face: i32, i: i32, j: i32) -> f32 {
  if (i < 0 || j < 0 || i >= RES_CELLS || j >= RES_CELLS) { return 0.0; }
  let size = perm[RES_AT];
  if (size == 0u) { return 0.0; }
  let bx = u32(i) >> 4u;
  let by = u32(j) >> 4u;
  let f = u32(face);
  var h = ((bx * 0x9e3779b1u) ^ (by * 0x85ebca77u) ^ ((f + 1u) * 0xc2b2ae3du)) & (size - 1u);
  let key = bx | (by << 16u);
  for (var p = 0u; p < perm[RES_AT + 1u]; p++) {
    let at = RES_AT + 2u + 3u * h;
    let k = perm[at];
    if (k == 0xffffffffu) { return 0.0; }
    if (k == key && perm[at + 1u] == f) {
      let n = (u32(j) & 15u) * 16u + (u32(i) & 15u);
      let w = perm[perm[at + 2u] + n / 4u];
      let b = (w >> ((n & 3u) * 8u)) & 255u;
      return f32(i32(b << 24u) >> 24u) * ${SETTLE.quantum};
    }
    h = (h + 1u) & (size - 1u);
  }
  return 0.0;
}
fn residualAt(face: i32, x: f32, y: f32) -> f32 {
  if (perm[RES_AT] == 0u) { return 0.0; }
  let fx = floor(x);
  let fy = floor(y);
  let i = i32(fx);
  let j = i32(fy);
  let tx = x - fx;
  let ty = y - fy;
  let a = resNode(face, i, j);
  let b = resNode(face, i + 1, j);
  let c = resNode(face, i, j + 1);
  let d = resNode(face, i + 1, j + 1);
  return (a + (b - a) * tx) * (1.0 - ty) + (c + (d - c) * tx) * ty;
}
`;
