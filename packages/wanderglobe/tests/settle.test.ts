import { describe, expect, it } from 'vitest';
import { directionToCubeFace } from '../src/core/coords';
import { Vec3d } from '../src/core/vec3d';
import { tileForDirection } from '../src/core/tiles';
import { offsetPoint, TerrainEdits } from '../src/world/edits';
import {
  decodeBlock,
  decodePages,
  encodeBlock,
  encodePages,
  RESIDUAL_AT,
  residualHash,
  ResidualPages,
  residualWords,
} from '../src/world/edits/residual';
import {
  BLOCK_NODES,
  blockKey,
  blockOf,
  nodeAt,
  nodeIJ,
  patchBlocks,
  quantize,
  rasterDir,
  SETTLE,
  settlePatch,
} from '../src/world/edits/settle';
import type { SettlePatch } from '../src/world/edits/settle';

const R = 500_000;

/** A patch of `w` × `h` own blocks from block (x0, y0) of face 4, every block a bank's. */
function patch(x0: number, y0: number, w: number, h: number): SettlePatch {
  const own: [number, number][] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) own.push([x0 + x, y0 + y]);
  return patchBlocks(4, own, () => true, R);
}

/** Fills a patch's surfaces from f(i, j) (base) and g(i, j, base) (final). */
function fill(
  p: SettlePatch,
  base: (i: number, j: number) => number,
  final: (i: number, j: number, b: number) => number,
): void {
  for (let k = 0; k < p.count * BLOCK_NODES; k++) {
    const [i, j] = nodeIJ(p, k);
    p.base[k] = base(i, j);
    p.final[k] = final(i, j, p.base[k]!);
  }
}

describe('the raster', () => {
  it('keys blocks both ways', () => {
    for (const [f, x, y] of [
      [0, 0, 0],
      [5, 49151, 49151],
      [3, 1234, 40000],
    ] as const)
      expect(blockOf(blockKey(f, x, y))).toEqual({ face: f, bx: x, by: y });
  });

  it('puts a level-12 vertex on every third node', () => {
    const n12 = 64 * 4096;
    const a = rasterDir(2, 3 * 12345, 3 * 23456);
    const uv = directionToCubeFace(a);
    expect(uv.u * n12).toBeCloseTo(12345, 6);
    expect(uv.v * n12).toBeCloseTo(23456, 6);
  });

  it('finds neighbors across blocks', () => {
    const p = patch(1000, 2000, 2, 2);
    const k = 15; // node (15, 0) of the first block
    const [i, j] = nodeIJ(p, k);
    for (const [dx, dy] of [
      [1, 0],
      [1, 1],
      [-3, 2],
      [16, 16],
    ] as const) {
      const m = nodeAt(p, k, dx, dy);
      expect(m).toBeGreaterThanOrEqual(0);
      expect(nodeIJ(p, m)).toEqual([i + dx, j + dy]);
    }
    // Every block a candidate: the halo's rings and the ring touching them.
    expect(p.count).toBe((2 + 2 * (SETTLE.halo + 1)) ** 2);
    // A bank one block wide: its candidates along it and the blocks touching them, nothing more.
    const strip = patchBlocks(4, [[500, 500]], (_x, y) => y === 500, R);
    expect(strip.count).toBe(3 * (1 + 2 * (SETTLE.halo + 1)));
  });

  it('measures the steps on the ground', () => {
    const p = patch(30000, 30000, 1, 1);
    for (let q = 0; q < 2; q++) expect(p.lens[q]).toBeCloseTo(0.9, 0);
    expect(p.lens[2]! / p.lens[0]!).toBeCloseTo(Math.SQRT2, 1);
  });
});

describe('the settle pass', () => {
  it('leaves a bank on its design run as it is', () => {
    const p = patch(20000, 20000, 2, 2);
    // A fill bank falling 1 : 1.5 eastward (the run measured on the ground), 5 m over the base.
    const len = p.lens[0]!;
    fill(
      p,
      () => 100,
      (i, _j, b) => b + Math.max(0, 8 - (i - 20000 * 16) * (len / 1.5) * 0.98),
    );
    const s = settlePatch(p);
    let moved = 0;
    for (let k = 0; k < s.q.length; k++) if (s.q[k] !== 0 && p.own[(k / BLOCK_NODES) | 0]) moved++;
    // Only the toe's and the crest's corners diffuse; nothing settles by the thermal step.
    for (let k = 0; k < s.q.length; k++) expect(Math.abs(s.q[k]!)).toBeLessThanOrEqual(2);
    expect(moved).toBeLessThan(0.2 * 4 * BLOCK_NODES);
  });

  it('settles a step steeper than the repose and keeps the edge and the held nodes', () => {
    const p = patch(21000, 21000, 3, 3);
    const x0 = 21000 * 16 + 24;
    fill(
      p,
      () => 50,
      (i, _j, b) => b - (i < x0 ? 2 : 8), // a cut with a 6 m step at x0
    );
    // Hold a stripe.
    for (let k = 0; k < p.count * BLOCK_NODES; k++)
      if (nodeIJ(p, k)[1] === 21000 * 16 + 5) p.held[k] = 1;
    const s = settlePatch(p);
    let top = 0;
    let lo = 0;
    for (let k = 0; k < s.q.length; k++) {
      if (p.held[k] || !s.free[k]) expect(Math.abs(s.residual[k]!)).toBe(0);
      top = Math.max(top, s.q[k]!);
      lo = Math.min(lo, s.q[k]!);
    }
    // Material moved down the step: the top lowered, the foot raised.
    expect(lo).toBeLessThan(-5);
    expect(top).toBeGreaterThan(5);
    // The outermost free nodes keep the stack's height (eased in from the edge).
    for (let k = 0; k < s.q.length; k++) {
      if (!s.free[k]) continue;
      const edge = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].some(([dx, dy]) => !s.free[nodeAt(p, k, dx!, dy!)]);
      if (edge) expect(Math.abs(s.residual[k]!)).toBe(0);
    }
  });

  it('gives an own block the same residual whatever patch it is settled in', () => {
    // A bank two blocks wide along x, a 7 m step across it: settled as one block's patch and as
    // the middle of a long patch, the shared block keeps the same decimeters.
    const bank = (_x: number, y: number) => y === 22000 || y === 22001;
    const x0 = 22000 * 16 + 9;
    const setUp = (own: [number, number][]) => {
      const p = patchBlocks(4, own, bank, R);
      fill(
        p,
        (i, j) => 80 + 0.05 * i - 0.03 * j,
        (i, j, b) => b - (j < 22000 * 16 + 14 + (i % 5) ? 1.5 : 8.5) * (i > x0 ? 1 : 0.6),
      );
      return { p, s: settlePatch(p) };
    };
    const one = setUp([[22004, 22000]]);
    const long: [number, number][] = [];
    for (let x = 21996; x <= 22012; x++) long.push([x, 22000], [x, 22001]);
    const many = setUp(long);
    const slotOf = (p: SettlePatch) =>
      [...p.bx].findIndex((x, s) => x === 22004 && p.by[s] === 22000);
    const a = slotOf(one.p);
    const b = slotOf(many.p);
    let nonzero = 0;
    for (let r = 0; r < BLOCK_NODES; r++) {
      expect(one.s.q[a * BLOCK_NODES + r]).toBe(many.s.q[b * BLOCK_NODES + r]);
      if (one.s.q[a * BLOCK_NODES + r] !== 0) nonzero++;
    }
    expect(nonzero).toBeGreaterThan(10);
  });

  it('is deterministic and quantizes half up', () => {
    const p = patch(22000, 22000, 2, 2);
    fill(
      p,
      (i, j) => 10 + 0.01 * i - 0.02 * j,
      (i, j, b) => b + (Math.abs(((i * 7 + j * 3) % 23) - 11) > 8 ? 4 : 1.2),
    );
    const a = settlePatch(p);
    const b = settlePatch(p);
    expect(Array.from(a.q)).toEqual(Array.from(b.q));
    expect(quantize(0.05)).toBe(1);
    expect(quantize(-0.05)).toBe(0);
    expect(quantize(99)).toBe(127);
    expect(quantize(-99)).toBe(-127);
  });
});

describe('the residual pages', () => {
  const blocks: Int8Array[] = [];
  for (let b = 0; b < 40; b++) {
    const q = new Int8Array(BLOCK_NODES);
    for (let k = 0; k < BLOCK_NODES; k++) {
      const x = k % 16;
      const y = (k / 16) | 0;
      if (b % 3 === 0) q[k] = Math.round(30 * Math.sin((x + b) / 5) * Math.cos(y / 7));
      else if (b % 3 === 1) q[k] = (x + y + b) % 11 === 0 ? ((k * 37 + b) % 255) - 127 : 0;
      else q[k] = x > 8 && y < 4 ? -2 : 0;
    }
    if (b === 5) q.fill(0);
    q[255] = b === 7 ? 127 : q[255]!;
    blocks.push(q);
  }

  it('codes and decodes every block exactly', () => {
    for (const q of blocks) expect(Array.from(decodeBlock(encodeBlock(q)))).toEqual(Array.from(q));
    // A smooth block is far smaller than dense.
    expect(encodeBlock(blocks[2]!).length).toBeLessThan(40);
  });

  it('stores pages and reads them back', () => {
    const pages = new ResidualPages();
    blocks.forEach((q, b) => pages.set(b % 6, 100 + b, 200 + 2 * b, q));
    expect(pages.count).toBe(39); // the zero block is not kept
    const back = decodePages(encodePages(pages));
    expect(back.count).toBe(pages.count);
    for (const [k, q] of pages.blocks)
      expect(Array.from(back.blocks.get(k)!)).toEqual(Array.from(q));
    const sz = pages.sizes();
    expect(sz.coded).toBeLessThan(sz.dense);
  });

  it('samples nodes exactly and bilinearly between them', () => {
    const pages = new ResidualPages();
    const q = new Int8Array(BLOCK_NODES);
    q[3 * 16 + 4] = 10;
    q[3 * 16 + 5] = 20;
    q[4 * 16 + 4] = 30;
    pages.set(1, 500, 600, q);
    const i = 500 * 16 + 4;
    const j = 600 * 16 + 3;
    expect(pages.sample(rasterDir(1, i, j))).toBeCloseTo(1, 9);
    expect(pages.sample(rasterDir(1, i + 1, j))).toBeCloseTo(2, 9);
    expect(pages.at(1, i + 0.5, j + 0.5)).toBeCloseTo((1 + 2 + 3 + 0) / 4, 9);
    expect(pages.sample(new Vec3d(1, 0, 0))).toBe(0);
  });

  it('packs a hash table the kernel finds every block in', () => {
    const pages = new ResidualPages();
    blocks.forEach((q, b) => pages.set(b % 6, 49000 + b, 7 * b, q));
    const w = residualWords(pages);
    const size = w[0]!;
    const probes = w[1]!;
    const find = (face: number, bx: number, by: number): number => {
      let h = residualHash(face, bx, by) & (size - 1);
      for (let p = 0; p < probes; p++) {
        const at = 2 + 3 * h;
        if (w[at] === 0xffffffff) return -1;
        if (w[at] === (bx | (by << 16)) >>> 0 && w[at + 1] === face)
          return w[at + 2]! - RESIDUAL_AT;
        h = (h + 1) & (size - 1);
      }
      return -1;
    };
    for (const [key, q] of pages.blocks) {
      const { face, bx, by } = blockOf(key);
      const at = find(face, bx, by);
      expect(at).toBeGreaterThan(0);
      expect(Array.from(new Int8Array(w.buffer, at * 4, BLOCK_NODES))).toEqual(Array.from(q));
    }
    expect(find(0, 1, 1)).toBe(-1);
    expect(Array.from(residualWords(null))).toEqual([0, 0]);
  });
});

describe('the residual in the one height function', () => {
  it('adds the pages where the edits reach, in apply and forTile alike', () => {
    const center = rasterDir(4, 30000 * 16 + 8, 31000 * 16 + 8);
    const a = offsetPoint(center, 0.3, -200, 0, R);
    const b = offsetPoint(center, 0.3, 200, 0, R);
    const road = {
      points: Float64Array.from([a.x, a.y, a.z, b.x, b.y, b.z]),
      elevation: Float64Array.from([90, 94]),
      halfWidth: 4,
      fillRun: 1.5,
      cutRun: 1,
      reach: 40,
      fade: 10,
      priority: 1,
    };
    const plain = new TerrainEdits({ radius: R, corridors: [road] });
    const edits = new TerrainEdits({ radius: R, corridors: [road] });
    const pages = new ResidualPages();
    const q = new Int8Array(BLOCK_NODES);
    for (let k = 0; k < BLOCK_NODES; k++) q[k] = (k % 23) - 11;
    for (let y = -2; y <= 2; y++)
      for (let x = -2; x <= 2; x++) pages.set(4, 30000 + x, 31000 + y, q);
    edits.setResidual(pages);
    const t = tileForDirection(center, 12);
    const tile = edits.forTile(t)!;
    let moved = 0;
    for (let k = 0; k < 200; k++) {
      const d = rasterDir(
        4,
        30000 * 16 - 20 + (k % 20) * 3.3,
        31000 * 16 - 20 + Math.floor(k / 20) * 4.1,
      );
      const r = pages.sample(d);
      const h = 80 + (k % 7);
      expect(edits.apply(d, h)).toBeCloseTo(plain.apply(d, h) + r, 9);
      if (tileForDirection(d, 12).x === t.x && tileForDirection(d, 12).y === t.y)
        expect(tile(d, h)).toBeCloseTo(plain.forTile(t)!(d, h) + r, 9);
      if (Math.abs(r) > 0.05) moved++;
    }
    expect(moved).toBeGreaterThan(100);
    // Under the sea, nothing.
    expect(edits.apply(center, -5)).toBe(plain.apply(center, -5));
  });
});
