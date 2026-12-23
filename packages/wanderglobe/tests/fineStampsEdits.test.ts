/**
 * The edits over the fine relief's stamps (WP-2.15a, Rule 12): a road's bed and a pad laid across a
 * hillside of gullies stand where they do without them, while the ground beside them is cut; and a
 * tile that splits starts with the slope its parent drew over them.
 */
import { describe, expect, it } from 'vitest';
import { cubeFaceUvToDirection, CubeFace, directionToCubeFace } from '../src/core/coords';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import {
  tileForDirection,
  TILE_BORDER,
  TILE_STRIDE,
  TILE_TEXELS,
  tileKey,
} from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { Biome } from '../src/world/biomes';
import { TerrainEdits } from '../src/world/edits';
import { CORRIDOR_BANKS } from '../src/world/edits/corridor';
import { FineRelief } from '../src/world/fineRelief';
import type { FineData } from '../src/world/fineRelief';
import { NO_LAKE } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';
import { TILE_SEGMENTS } from '../src/render/common/terrain/quadtree';
import { buildTileMesh, surfaceSampler } from '../src/render/common/terrain/tileMesh';
import type { MeshOptions } from '../src/render/common/terrain/tileMesh';

const R = 500_000;
const KEY = tileKey(CubeFace.PosZ, 6, 40, 37);
const SAMPLE = ((Math.PI / 2) * R) / (64 * TILE_TEXELS);
/** A hillside falling along x at 0.3. */
const height = (x: number) => 4000 - x * SAMPLE * 0.3;

function ground(): FineData {
  const n = TILE_STRIDE * TILE_STRIDE;
  const d: FineData = {
    key: KEY,
    height: new Float32Array(n),
    material: new Uint32Array(n).fill(Biome.TemperateGrassland),
    lake: new Float32Array(n).fill(NO_LAKE),
    strata: new Uint32Array(n),
  };
  for (let j = 0; j < TILE_STRIDE; j++)
    for (let i = 0; i < TILE_STRIDE; i++) d.height[j * TILE_STRIDE + i] = height(i - TILE_BORDER);
  return d;
}
const dirAt = (x: number, y: number) =>
  cubeFaceUvToDirection(
    KEY.face as CubeFace,
    (KEY.x * TILE_TEXELS + x) / (64 * TILE_TEXELS),
    (KEY.y * TILE_TEXELS + y) / (64 * TILE_TEXELS),
  );

describe('the edits over gullies', () => {
  const data = ground() as TileData;
  const relief = (gullies: number) => {
    const f = new FineRelief({
      radius: R,
      noise: new Noise3(rng('edits', 'fine-relief')),
      geology: null,
      wind: null,
      calm: [],
      seed: 'edits',
    });
    f.setScales({ gullies });
    return f;
  };
  const cut = relief(1);
  const uncut = relief(0);
  const opts = (fineRelief: FineRelief, edits: TerrainEdits): MeshOptions => ({
    radius: R,
    reliefScale: 1,
    mode: 'biome',
    detail: new Noise3(rng('edits', 'render-detail')),
    edits,
    fineRelief,
  });
  /** The finest surface's height at a data place, with the gullies and without. */
  const pair = (edits: TerrainEdits, x: number, y: number) => {
    const p = dirAt(x, y);
    const t = tileForDirection(p, 12);
    const uv = directionToCubeFace(p);
    const [sx, sy] = [(uv.u * 4096 - t.x) * TILE_TEXELS, (uv.v * 4096 - t.y) * TILE_TEXELS];
    return [cut, uncut].map((f) => surfaceSampler(t, 12, data, opts(f, edits))(sx, sy, p));
  };

  it('keep a road’s bed level across them', () => {
    // Along the contour over the whole tile, 1 m under the hillside.
    const x = 128;
    const points: number[] = [];
    const elevation: number[] = [];
    for (let y = 40; y <= 216; y += 0.5) {
      const p = dirAt(x, y);
      points.push(p.x, p.y, p.z);
      elevation.push(height(x) - 1);
    }
    const edits = new TerrainEdits({
      radius: R,
      corridors: [
        {
          points: Float64Array.from(points),
          elevation: Float64Array.from(elevation),
          halfWidth: 4,
          ...CORRIDOR_BANKS,
          reach: 60,
          priority: 2,
        },
      ],
    });
    let bed = 0;
    let beside = 0;
    for (let y = 42; y < 214; y += 0.1)
      for (const off of [-3.5, 0, 3.5, 70]) {
        const [a, b] = pair(edits, x + off / SAMPLE, y) as [number, number];
        if (off === 70) beside = Math.max(beside, b - a);
        else bed = Math.max(bed, Math.abs(a - b));
      }
    expect(beside).toBeGreaterThan(3);
    expect(bed).toBeLessThan(0.05);
  });

  it('leave a tile that splits with the slope its parent drew, which decides its rock (CUT_SLOPE_GAP)', () => {
    const g = cut.stamps!.all(data).gullies.find((q) => q.depth > 6)!;
    const p = g.at
      .clone()
      .addScaled(g.along, (0.5 * g.length) / R)
      .normalize();
    const o = opts(cut, new TerrainEdits({ radius: R }));
    const V = TILE_SEGMENTS + 1;
    for (const level of [9, 10, 11, 12]) {
      const t = tileForDirection(p, level);
      const src = { data, parentData: null };
      const child = buildTileMesh(t, src, o);
      const parent = buildTileMesh(tileKey(t.face, level - 1, t.x >> 1, t.y >> 1), src, o);
      let apart = 0;
      let gap = 0;
      for (let j = 0; j < V; j += 2)
        for (let i = 0; i < V; i += 2) {
          const v = (j * V + i) * 3;
          const w = (((t.y & 1) * TILE_SEGMENTS + j) / 2) * V + ((t.x & 1) * TILE_SEGMENTS + i) / 2;
          for (let k = 0; k < 3; k++) {
            const d = child.slopeGap[v + k]!;
            gap = Math.max(gap, Math.abs(d));
            apart = Math.max(apart, Math.abs(child.slope[v + k]! + d - parent.slope[w * 3 + k]!));
          }
        }
      expect(gap, `level ${level}`).toBeGreaterThan(0.05);
      expect(apart, `level ${level}`).toBeLessThan(0.01);
    }
  });

  it('keep a pad level where one is cut', () => {
    // The deepest place of a gully in the tile's middle.
    const g = cut.stamps!.all(data).gullies.find((q) => {
      const c = directionToCubeFace(q.at);
      const u = (c.u * 64 - KEY.x) * TILE_TEXELS;
      const v = (c.v * 64 - KEY.y) * TILE_TEXELS;
      return q.depth > 6 && u > 60 && u < 190 && v > 60 && v < 190;
    })!;
    const center = g.at
      .clone()
      .addScaled(g.along, (0.6 * g.length) / R)
      .normalize();
    const c = directionToCubeFace(center);
    const cx = (c.u * 64 - KEY.x) * TILE_TEXELS;
    const cy = (c.v * 64 - KEY.y) * TILE_TEXELS;
    const none = new TerrainEdits({ radius: R });
    const pad = new TerrainEdits({
      radius: R,
      pads: [
        {
          center: new Vec3d(center.x, center.y, center.z),
          heading: 0,
          along0: -12,
          along1: 12,
          across0: -12,
          across1: 12,
          elevation: height(cx),
          margin: 12,
        },
      ],
    });
    let deepest = 0;
    for (let a = -10; a <= 10; a += 2)
      for (let b = -10; b <= 10; b += 2) {
        const [x, y] = [cx + a / SAMPLE, cy + b / SAMPLE];
        const [p, q] = pair(pad, x, y) as [number, number];
        expect(Math.abs(p - q)).toBeLessThan(0.05);
        expect(Math.abs(p - height(cx))).toBeLessThan(0.5);
        const [m, n] = pair(none, x, y) as [number, number];
        deepest = Math.max(deepest, n - m);
      }
    expect(deepest).toBeGreaterThan(3);
  });
});
