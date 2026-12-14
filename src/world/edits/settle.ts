/**
 * The settle pass (P-042, D-492; D-578 (b), WP-2.94b part 3): a short thermal settling and a
 * diffusion of fresh fill over the earthworks' banks on a 1 m raster, whose difference from the
 * stack's surface is the edit pages' residual (`residual.ts`). This module holds the figures, the
 * raster's geometry and the CPU reference of the pass; the GPU pass (`settleKernel.ts` in the
 * renderer, which owns the drawn surface) follows it step for step.
 *
 * **The raster** is a lattice of nodes on each cube face, `SETTLE.cells` per edge (3 · 2^18:
 * 0.9987 m on the 500 km planet), node (i, j) at face (u, v) = (i, j) / cells with the face's
 * equi-angular warp, so a level-12 vertex lies on every third node and every lattice the tiles
 * sample maps onto it by an exact multiple. Nodes are grouped in blocks of 16 × 16; a level-12
 * tile holds 12 × 12 blocks, a level-8 tile (an anchor cell of the detail kernel) 192 × 192.
 *
 * **The lean pass** (D-578 (b)): every bank settles only to the repose of its own design run, the
 * steepest any road's bank stands (1 : 1.5 on fill, 1 : 1 in cut, `CORRIDOR_BANKS`): the organic
 * shapes (WP-2.94a) never stand steeper than their plain run, so a bank on its run never moves and
 * only the creases, corners and steps the shapes leave where they meet (switchbacks, junctions,
 * the catch's fades) settle; until WP-2.95 brings each bank its rock.
 *
 * **One patch** is a set of blocks of one face (its own blocks and a halo: the candidate blocks
 * of `SETTLE.halo` rings round them and the blocks touching those, enough that every own node
 * depends only on nodes inside the patch: 20 + 5 iterations reach 25 nodes, the deep cells'
 * reach 10 more, and a node that is no candidate's is never free), with the stack's base and final surface at every node and
 * the held nodes (the formation, the protected channels, the openings, the face's rim). The pass:
 *
 * 1. **Free** nodes: in a candidate block (a bank's, `bankBlocks`), moved more than `moved` m by
 *    the edits, within `near` nodes (a square) of a node moved more than `deep` m, not held, and
 *    with all eight neighbors in the patch.
 * 2. **Thermal** (`thermal` Jacobi iterations, in gather form so the GPU needs no atomics): a free
 *    node's excess over a free neighbor is h − h' − tan · len (tan its repose: fill where the final
 *    stands over the base, cut otherwise; len the step's length on the ground); `share` of its
 *    largest excess leaves it, shared among its downhill free neighbors by their excess.
 * 3. **Diffusion** (`diffuse` iterations, κ = `kappa`, four neighbors) on fresh fill (free nodes
 *    raised more than `moved` m).
 * 4. **Eased in** from the edge of the free nodes: the difference times a smoothstep of
 *    (d − 1) / `ramp`, d the four-neighbor distance to a node that is not free, so the outermost
 *    free nodes keep the stack's height exactly and the pass makes no crease where it stops.
 * 5. **Quantized** to int8 decimeters (`quantum`), clamped to ±127, rounding half up.
 *
 * Pure: no GPU, no three.js.
 */
import { CubeFace, cubeFaceUvToDirection } from '../../core/coords';
import { Vec3d } from '../../core/vec3d';
import { CORRIDOR_BANKS } from './corridor';

/** The settle pass's figures (tuning values; P-042, D-578). */
export const SETTLE = {
  /** Raster nodes per face edge (3 · 2^18: 0.9987 m on the 500 km planet). */
  cells: 786432,
  /** A block's edge in nodes. */
  block: 16,
  thermal: 20,
  diffuse: 5,
  kappa: 0.2,
  /** The share of a node's largest excess that leaves it per iteration (a quarter: eight
   * neighbors may each take from it). */
  share: 0.25,
  /** The repose: the steepest design run of a road's banks (D-578 (b)). */
  fillTan: 1 / CORRIDOR_BANKS.fillRun,
  cutTan: 1 / CORRIDOR_BANKS.cutRun,
  /** A node the edits moved more than this (m) may settle; ... */
  moved: 0.05,
  /** ... within `near` nodes of one they moved more than this (m). */
  deep: 1,
  near: 10,
  /** The residual eases in over this many nodes from the free nodes' edge. */
  ramp: 6,
  /** The formation: the stack's cover over this is held. */
  cover: 0.99,
  /** Halo rings of blocks round a patch's own blocks. */
  halo: 3,
  /** Nodes this close to a face's edge are held (the twins read a seam from either face). */
  faceMargin: 4,
  /** The residual's step (m): int8 decimeters (D-500). */
  quantum: 0.1,
} as const;

/** Nodes in a block. */
export const BLOCK_NODES = SETTLE.block * SETTLE.block;
/** Blocks per face edge. */
export const RASTER_BLOCKS = SETTLE.cells / SETTLE.block;

/** The unit direction of raster node (i, j) on `face`. */
export function rasterDir(face: number, i: number, j: number, out = new Vec3d()): Vec3d {
  return cubeFaceUvToDirection(face as CubeFace, i / SETTLE.cells, j / SETTLE.cells, out);
}

/** A block's key in maps: face, block row and column (`blockKey` ⇄ `blockOf`). */
export function blockKey(face: number, bx: number, by: number): number {
  return (face * RASTER_BLOCKS + by) * RASTER_BLOCKS + bx;
}

export function blockOf(key: number): { face: number; bx: number; by: number } {
  const bx = key % RASTER_BLOCKS;
  const r = (key - bx) / RASTER_BLOCKS;
  const by = r % RASTER_BLOCKS;
  return { face: (r - by) / RASTER_BLOCKS, bx, by };
}

/** The eight neighbor offsets, in the order of a patch's neighbor table. */
export const NEIGHBORS: readonly (readonly [number, number])[] = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
];

/** Which of a block's four step lengths (east, north, northeast, northwest) neighbor q takes. */
export const NEIGHBOR_LEN: readonly number[] = [2, 1, 3, 0, 0, 3, 1, 2];

/** The four-neighbor steps (left, right, down, up) as indices into NEIGHBORS. */
export const FOUR: readonly number[] = [3, 4, 1, 6];

/** A patch of the raster: blocks of one face, their surfaces and what is held. */
export interface SettlePatch {
  face: number;
  /** Blocks in the patch. */
  count: number;
  bx: Int32Array;
  by: Int32Array;
  /** 1: the block is the patch's own (its residual is kept); 0: halo. */
  own: Uint8Array;
  /** 1: the block lies on a bank (`bankBlocks`), its nodes may be free. */
  candidate: Uint8Array;
  /** Per block, the slots of its eight neighbors (NEIGHBORS' order); −1 outside the patch. */
  nbr: Int32Array;
  /** Per block, the ground length (m) of a step east, north, northeast and northwest at its center. */
  lens: Float32Array;
  /** Per node (slot · 256 + j · 16 + i): the stack's base and final surface (m). */
  base: Float32Array;
  final: Float32Array;
  /** Per node: 1 held (the formation, a protected channel, an opening, the face's rim). */
  held: Uint8Array;
}

/**
 * The blocks of a patch round `own` (block coordinates on `face`, deduplicated) and its halo,
 * inside the face; surfaces and holds left zero for the caller to fill. The halo: the candidate
 * blocks within `halo` rings of an own block (their nodes may be free and move what the own nodes
 * do), and every block that touches one of those or an own block (the values the free nodes
 * settle against, and the deep nodes `near` reaches: none is free there). A block that is not a
 * candidate further out changes nothing the own blocks keep, so it is left out.
 */
export function patchBlocks(
  face: number,
  own: readonly (readonly [number, number])[],
  candidate: (bx: number, by: number) => boolean,
  radius: number,
  halo: number = SETTLE.halo,
): SettlePatch {
  const slot = new Map<number, number>();
  const bx: number[] = [];
  const by: number[] = [];
  const inside = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < RASTER_BLOCKS && y < RASTER_BLOCKS;
  const add = (x: number, y: number) => {
    if (!inside(x, y)) return false;
    const k = y * RASTER_BLOCKS + x;
    if (slot.has(k)) return false;
    slot.set(k, bx.length);
    bx.push(x);
    by.push(y);
    return true;
  };
  for (const [x, y] of own) add(x, y);
  const owned = bx.length;
  // The candidates within the halo's rings (own blocks are candidates whether or not they are).
  const core: [number, number][] = own.map(([x, y]) => [x, y]);
  const seen = new Set<number>();
  for (const [x, y] of own)
    for (let dy = -halo; dy <= halo; dy++)
      for (let dx = -halo; dx <= halo; dx++) {
        const cx = x + dx;
        const cy = y + dy;
        const k = cy * RASTER_BLOCKS + cx;
        if (!inside(cx, cy) || seen.has(k)) continue;
        seen.add(k);
        if (candidate(cx, cy) && add(cx, cy)) core.push([cx, cy]);
      }
  for (const [x, y] of core)
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) add(x + dx, y + dy);
  const count = bx.length;
  const p: SettlePatch = {
    face,
    count,
    bx: Int32Array.from(bx),
    by: Int32Array.from(by),
    own: new Uint8Array(count),
    candidate: new Uint8Array(count),
    nbr: new Int32Array(count * 8).fill(-1),
    lens: new Float32Array(count * 4),
    base: new Float32Array(count * BLOCK_NODES),
    final: new Float32Array(count * BLOCK_NODES),
    held: new Uint8Array(count * BLOCK_NODES),
  };
  p.own.fill(1, 0, owned);
  const a = new Vec3d();
  const b = new Vec3d();
  for (let s = 0; s < count; s++) {
    const x = bx[s]!;
    const y = by[s]!;
    if (candidate(x, y)) p.candidate[s] = 1;
    NEIGHBORS.forEach(([dx, dy], q) => {
      const m = slot.get((y + dy) * RASTER_BLOCKS + x + dx);
      if (m !== undefined && x + dx >= 0 && x + dx < RASTER_BLOCKS) p.nbr[s * 8 + q] = m;
    });
    // The step lengths at the block's center (float64).
    const ci = x * SETTLE.block + SETTLE.block / 2;
    const cj = y * SETTLE.block + SETTLE.block / 2;
    rasterDir(face, ci, cj, a);
    const len = (di: number, dj: number) =>
      rasterDir(face, ci + di, cj + dj, b).distanceTo(a) * radius;
    p.lens.set([len(1, 0), len(0, 1), len(1, 1), len(-1, 1)], s * 4);
  }
  return p;
}

/** The node index of the neighbor (dx, dy) of node `k` (|dx|, |dy| ≤ 16), or −1 outside the patch. */
export function nodeAt(p: SettlePatch, k: number, dx: number, dy: number): number {
  const B = SETTLE.block;
  const s = (k / BLOCK_NODES) | 0;
  const r = k - s * BLOCK_NODES;
  let i = (r % B) + dx;
  let j = ((r / B) | 0) + dy;
  const ox = i < 0 ? -1 : i >= B ? 1 : 0;
  const oy = j < 0 ? -1 : j >= B ? 1 : 0;
  let t = s;
  if (ox !== 0 || oy !== 0) {
    t = p.nbr[s * 8 + (oy + 1) * 3 + (ox + 1) - ((oy + 1) * 3 + (ox + 1) > 4 ? 1 : 0)]!;
    if (t < 0) return -1;
    i -= ox * B;
    j -= oy * B;
  }
  return t * BLOCK_NODES + j * B + i;
}

/** The face-lattice node (i, j) of node index `k` of a patch. */
export function nodeIJ(p: SettlePatch, k: number): [number, number] {
  const s = (k / BLOCK_NODES) | 0;
  const r = k - s * BLOCK_NODES;
  return [
    p.bx[s]! * SETTLE.block + (r % SETTLE.block),
    p.by[s]! * SETTLE.block + ((r / SETTLE.block) | 0),
  ];
}

/** Whether node (i, j) lies within the face's held rim. */
export function onFaceRim(i: number, j: number): boolean {
  const m = SETTLE.faceMargin;
  const n = SETTLE.cells;
  return i < m || j < m || i > n - m || j > n - m;
}

/** The settled patch: the free nodes, the settled height and the residual (m, and int8 decimeters). */
export interface Settled {
  free: Uint8Array;
  h: Float32Array;
  residual: Float32Array;
  q: Int8Array;
}

/** The figures a pass runs with (`SETTLE` by default; the study varies them). */
export type SettleFigures = typeof SETTLE;

/** int8 decimeters of a residual (m): rounded half up, clamped to ±127. */
export function quantize(r: number, quantum: number = SETTLE.quantum): number {
  return Math.max(-127, Math.min(127, Math.floor(r / quantum + 0.5)));
}

/**
 * The settle pass on a patch, on the CPU (the reference the GPU pass is tested against): the
 * steps of the module's comment, every node's value stored in float32 as the GPU stores it.
 */
export function settlePatch(p: SettlePatch, f: SettleFigures = SETTLE): Settled {
  const N = p.count * BLOCK_NODES;
  // Neighbor indices, once.
  const nb = new Int32Array(N * 8);
  for (let k = 0; k < N; k++)
    NEIGHBORS.forEach(([dx, dy], q) => (nb[k * 8 + q] = nodeAt(p, k, dx, dy)));
  // 1. The free nodes.
  const deep = new Uint8Array(N);
  for (let k = 0; k < N; k++) if (Math.abs(p.final[k]! - p.base[k]!) > f.deep) deep[k] = 1;
  const near = dilate(p, deep, f.near);
  const free = new Uint8Array(N);
  for (let k = 0; k < N; k++) {
    const s = (k / BLOCK_NODES) | 0;
    if (!p.candidate[s] || p.held[k] || !near[k]) continue;
    if (!(Math.abs(p.final[k]! - p.base[k]!) > f.moved)) continue;
    let all = true;
    for (let q = 0; q < 8 && all; q++) if (nb[k * 8 + q]! < 0) all = false;
    if (all) free[k] = 1;
  }
  const tan = new Float32Array(N);
  for (let k = 0; k < N; k++) tan[k] = p.final[k]! > p.base[k]! ? f.fillTan : f.cutTan;
  const lenOf = (k: number, q: number) => p.lens[((k / BLOCK_NODES) | 0) * 4 + NEIGHBOR_LEN[q]!]!;
  // 2. Thermal settling, in gather form.
  let h = Float32Array.from(p.final);
  let next = new Float32Array(N);
  const out = new Float32Array(N);
  const sum = new Float32Array(N);
  for (let it = 0; it < f.thermal; it++) {
    for (let k = 0; k < N; k++) {
      out[k] = 0;
      sum[k] = 0;
      if (!free[k]) continue;
      let s = 0;
      let top = 0;
      for (let q = 0; q < 8; q++) {
        const m = nb[k * 8 + q]!;
        if (!free[m]) continue;
        const e = Math.fround(Math.fround(h[k]! - h[m]!) - Math.fround(tan[k]! * lenOf(k, q)));
        if (e > 0) {
          s = Math.fround(s + e);
          top = Math.max(top, e);
        }
      }
      out[k] = f.share * top;
      sum[k] = s;
    }
    for (let k = 0; k < N; k++) {
      if (!free[k]) {
        next[k] = h[k]!;
        continue;
      }
      let d = -out[k]!;
      for (let q = 0; q < 8; q++) {
        const m = nb[k * 8 + q]!;
        if (!free[m] || !(out[m]! > 0)) continue;
        // The excess of m over k, as m computed it (the opposite step, m's block's length).
        const e = Math.fround(Math.fround(h[m]! - h[k]!) - Math.fround(tan[m]! * lenOf(m, 7 - q)));
        if (e > 0) d = Math.fround(d + Math.fround(Math.fround(out[m]! * e) / sum[m]!));
      }
      next[k] = h[k]! + d;
    }
    [h, next] = [next, h];
  }
  // 3. Diffusion on fresh fill.
  for (let it = 0; it < f.diffuse; it++) {
    for (let k = 0; k < N; k++) {
      if (!free[k] || !(p.final[k]! > p.base[k]! + f.moved)) {
        next[k] = h[k]!;
        continue;
      }
      let lap = 0;
      for (const q of FOUR) lap = Math.fround(lap + h[nb[k * 8 + q]!]!);
      next[k] = h[k]! + Math.fround(f.kappa * Math.fround(lap - 4 * h[k]!));
    }
    [h, next] = [next, h];
  }
  // 4. The distance to the free nodes' edge, and the residual eased in from it.
  const cap = f.ramp + 1;
  let depth = new Int32Array(N);
  let depth2 = new Int32Array(N);
  for (let k = 0; k < N; k++) depth[k] = free[k] ? cap : 0;
  for (let it = 0; it < cap; it++) {
    for (let k = 0; k < N; k++) {
      if (!free[k]) {
        depth2[k] = 0;
        continue;
      }
      let m = cap;
      for (const q of FOUR) m = Math.min(m, depth[nb[k * 8 + q]!]! + 1);
      depth2[k] = m;
    }
    [depth, depth2] = [depth2, depth];
  }
  const residual = new Float32Array(N);
  const q8 = new Int8Array(N);
  for (let k = 0; k < N; k++) {
    if (!free[k]) continue;
    const t = Math.min(1, Math.max(0, (depth[k]! - 1) / f.ramp));
    const w = Math.fround(t * t * (3 - 2 * t));
    residual[k] = Math.fround(Math.fround(h[k]! - p.final[k]!) * w);
    q8[k] = quantize(residual[k]!, f.quantum);
  }
  return { free, h, residual, q: q8 };
}

/** A node mask widened by `r` nodes (a square), across the patch's blocks. */
function dilate(p: SettlePatch, mask: Uint8Array, r: number): Uint8Array {
  const N = mask.length;
  const row = new Uint8Array(N);
  for (let k = 0; k < N; k++)
    for (let d = -r; d <= r; d++) {
      const m = nodeAt(p, k, d, 0);
      if (m >= 0 && mask[m]) {
        row[k] = 1;
        break;
      }
    }
  const out = new Uint8Array(N);
  for (let k = 0; k < N; k++)
    for (let d = -r; d <= r; d++) {
      const m = nodeAt(p, k, 0, d);
      if (m >= 0 && row[m]) {
        out[k] = 1;
        break;
      }
    }
  return out;
}
