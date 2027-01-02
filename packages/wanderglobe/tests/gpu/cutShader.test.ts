/**
 * The shared grid's vertex functions (terrainInputs.ts, WP-2.13c) on the GPU against the CPU's
 * rules: the morph each vertex takes and the vertices its morph target comes from
 * (lodCut.ts), and the face a vertex on a face's edge is computed on, so that two tiles sharing
 * a vertex across a seam feed the same numbers to the same code; and the place it gives a vertex,
 * which holds still as the anchor follows the eye (WP-2.228a).
 */
import { describe, expect, it } from 'vitest';
import { cubeFaceUvToDirection } from '../../src/core/coords';
import { neighborTile, tileKey } from '../../src/core/tiles';
import type { TileKey } from '../../src/core/tiles';
import { WORKGROUP_SIZE } from '../../src/world/gpu/gpuContext';
import { morphSources, vertexMorph } from '../../src/render/common/terrain/lodCut';
import type { CutLeaf } from '../../src/render/common/terrain/lodCut';
import {
  CUT_CANON_WGSL,
  CUT_EDGE,
  CUT_VERTICES,
  cutLocalWgsl,
} from '../../src/render/common/terrain/cutGrid';
import { CUT_MORPH_WGSL, CUT_SOURCES_WGSL } from '../../src/render/world/terrain/terrainInputs';
import { testGpu } from './device';

const gpu = await testGpu();

/** Per vertex of each tile: sources (4), morph (1), canonical face and coordinates (3). */
const OUT = 8;

function kernel(): string {
  return `${CUT_MORPH_WGSL}
${CUT_SOURCES_WGSL}
${CUT_CANON_WGSL}
@group(0) @binding(0) var<storage, read> tiles: array<vec4i>;
@group(0) @binding(1) var<storage, read_write> out: array<i32>;
@group(0) @binding(2) var<storage, read_write> morphs: array<f32>;
@compute @workgroup_size(${WORKGROUP_SIZE})
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let v = i32(gid.x);
  if (v >= ${CUT_VERTICES}) { return; }
  let t = tiles[gid.z];
  let i = v % ${CUT_EDGE};
  let j = v / ${CUT_EDGE};
  let src = cutSources(i, j, t.z, t.w);
  let n = 64 << u32(t.y);
  let c = cutCanon(t.x, t.z * 64 + i, t.w * 64 + j, n);
  let o = (i32(gid.z) * ${CUT_VERTICES} + v) * ${OUT};
  out[o] = src.x; out[o + 1] = src.y; out[o + 2] = src.z; out[o + 3] = src.w;
  out[o + 5] = c.x; out[o + 6] = c.y; out[o + 7] = c.z;
  morphs[i32(gid.z) * ${CUT_VERTICES} + v] =
    cutMorph(i, j, 0.5, vec4f(0.1, 0.2, 0.3, 0.4), vec4f(0.6, 0.7, 0.8, 0.9));
}`;
}

describe.skipIf(!gpu)("the shared grid's vertex functions (GPU)", () => {
  it('take the morphs and sources of lodCut.ts, and one face for a point on a seam', async () => {
    // A tile on face 4's edge with face 0, its neighbor across it, and inner tiles.
    const a = tileKey(4, 3, 7, 2);
    const b = neighborTile(a, 1, 0);
    expect(b.face).not.toBe(4);
    const tiles: TileKey[] = [a, b, tileKey(2, 5, 13, 22), tileKey(0, 1, 0, 1)];
    const words = new Int32Array(tiles.flatMap((t) => [t.face, t.level, t.x, t.y]));
    const tileBuf = gpu!.storageFrom(words, 'test.tiles');
    const out = gpu!.storage(tiles.length * CUT_VERTICES * OUT * 4, 'test.out');
    const morphs = gpu!.storage(tiles.length * CUT_VERTICES * 4, 'test.morphs');
    gpu!.dispatch(
      gpu!.kernel(kernel()),
      [tileBuf, out, morphs],
      [Math.ceil(CUT_VERTICES / WORKGROUP_SIZE), 1, tiles.length],
    );
    gpu!.flush();
    const got = new Int32Array(await gpu!.read(out));
    const mu = new Float32Array(await gpu!.read(morphs));
    const leaf = (t: TileKey): CutLeaf => ({
      tile: t,
      morph: 0.5,
      edges: [0.1, 0.2, 0.3, 0.4],
      corners: [0.6, 0.7, 0.8, 0.9],
      coarser: [false, false, false, false],
    });
    const canonOf = new Map<string, string>();
    tiles.forEach((t, n) => {
      for (let v = 0; v < CUT_VERTICES; v++) {
        const i = v % CUT_EDGE;
        const j = Math.floor(v / CUT_EDGE);
        const o = (n * CUT_VERTICES + v) * OUT;
        const [[ai, aj], [bi, bj]] = morphSources(t, i, j);
        expect([...got.slice(o, o + 4)], `${t.face}/${t.level} (${i}, ${j})`).toEqual([
          ai,
          aj,
          bi,
          bj,
        ]);
        expect(mu[n * CUT_VERTICES + v]).toBe(Math.fround(vertexMorph(leaf(t), i, j)));
        // Never a higher face than the vertex's own, and itself off the edges.
        const face = got[o + 5]!;
        expect(face).toBeLessThanOrEqual(t.face);
        const onEdge = i === 0 || j === 0 || i === CUT_EDGE - 1 || j === CUT_EDGE - 1;
        if (!onEdge)
          expect([face, got[o + 6], got[o + 7]]).toEqual([t.face, t.x * 64 + i, t.y * 64 + j]);
        if (n < 2) canonOf.set(`${n}:${i},${j}`, `${face},${got[o + 6]},${got[o + 7]}`);
      }
    });
    // Across the seam, the shared edge's vertices are one and the same: tile a's right edge
    // (i = 64) meets b along one of b's edges; every vertex there must have a twin in b.
    const bEdge = new Set<string>();
    for (let k = 0; k < CUT_EDGE; k++)
      for (const [i, j] of [
        [k, 0],
        [k, CUT_EDGE - 1],
        [0, k],
        [CUT_EDGE - 1, k],
      ])
        bEdge.add(canonOf.get(`1:${i},${j}`)!);
    for (let k = 0; k < CUT_EDGE; k++)
      expect(bEdge.has(canonOf.get(`0:${CUT_EDGE - 1},${k}`)!), `edge vertex ${k}`).toBe(true);
    for (const x of [tileBuf, out, morphs]) x.destroy();
  });

  it('hold a vertex still to a millimeter near an eye that walks, alike on two levels', async () => {
    const R = 500_000;
    const n = 64 * 2 ** 12;
    const face = 2;
    // Eyes 7 cm apart, as a step a frame, and vertices 3 m to 400 m from them.
    const eyes = Array.from({ length: 64 }, (_, k): [number, number] => [
      Math.fround(0.3141 + k * 9e-8),
      Math.fround(0.6273 + k * 5e-8),
    ]);
    const steps = [1, -2, 7, -13, 40, -71, 128, -133];
    const at = steps.flatMap((i) =>
      steps.map((j): [number, number] => [Math.round(0.3141 * n) + i, Math.round(0.6273 * n) + j]),
    );
    const eyeBuf = gpu!.storageFrom(new Float32Array(eyes.flat()), 'test.eyes');
    const atBuf = gpu!.storageFrom(new Int32Array(at.flat()), 'test.at');
    const out = gpu!.storage(eyes.length * at.length * 16, 'test.out');
    gpu!.dispatch(
      gpu!.kernel(`${cutLocalWgsl(R)}
@group(0) @binding(0) var<storage, read> eyes: array<vec2f>;
@group(0) @binding(1) var<storage, read> at: array<vec2i>;
@group(0) @binding(2) var<storage, read_write> out: array<vec4f>;
@compute @workgroup_size(${WORKGROUP_SIZE})
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let k = gid.x;
  if (k >= ${eyes.length * at.length}u) { return; }
  let g = at[k % ${at.length}u];
  let a = eyes[k / ${at.length}u];
  let p = cutLocal(${face}, g.x, g.y, ${n}, a);
  // The same vertex on the next finer level, which a leaf beside it may draw.
  let same = all(p == cutLocal(${face}, 2 * g.x, 2 * g.y, ${2 * n}, a));
  out[k] = vec4f(p, select(1.0, 0.0, same));
}`),
      [eyeBuf, atBuf, out],
      [Math.ceil((eyes.length * at.length) / WORKGROUP_SIZE), 1, 1],
    );
    gpu!.flush();
    const got = new Float32Array(await gpu!.read(out));
    let worst = 0;
    let torn = 0;
    eyes.forEach(([ua, va], e) => {
      const anchor = cubeFaceUvToDirection(face, ua, va).scale(R);
      at.forEach(([x, y], v) => {
        const exact = cubeFaceUvToDirection(face, x / n, y / n)
          .scale(R)
          .sub(anchor);
        const o = (e * at.length + v) * 4;
        const off = Math.hypot(got[o]! - exact.x, got[o + 1]! - exact.y, got[o + 2]! - exact.z);
        worst = Math.max(worst, off);
        torn += got[o + 3]!;
      });
    });
    expect(worst).toBeLessThan(1e-3);
    expect(torn).toBe(0);
    for (const x of [eyeBuf, atBuf, out]) x.destroy();
  });
});
