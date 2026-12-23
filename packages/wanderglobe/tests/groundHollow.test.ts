/**
 * What the snow keeps to (world/groundHollow.ts, WP-2.15a): a hollow and a rib told apart, the
 * same value at every level and on both sides of a data tile's border, through a slot's bits; and the snow's depth that follows it.
 */
import { describe, expect, it } from 'vitest';
import { CubeFace } from '../src/core/coords';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import { TILE_BORDER, TILE_STRIDE, TILE_TEXELS, tileKey } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Biome } from '../src/world/biomes';
import { FineRelief } from '../src/world/fineRelief';
import type { FineData } from '../src/world/fineRelief';
import {
  FAN_STEPS,
  HOLLOW_STEPS,
  packGround,
  packRoot,
  unpackGround,
} from '../src/world/groundBits';
import { GROUND_HOLLOW, hollowAt } from '../src/world/groundHollow';
import { NO_LAKE } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';
import { TILE_SEGMENTS } from '../src/render/common/terrain/quadtree';
import { buildTileMesh } from '../src/render/common/terrain/tileMesh';
import {
  CUT_VERTEX_WORDS,
  packCutVertices,
  unpackCutGround,
} from '../src/render/common/terrain/cutGrid';
import { snowDepthAt } from '../src/render/world/terrain/snowDepth';
import type { SnowDepthPoint, SnowParams } from '../src/render/world/terrain/snowDepth';

const R = 500_000;
const KEY = tileKey(CubeFace.PosZ, 6, 40, 37);

/** Valleys and ribs over a slope, a function of the face's samples so tiles agree on borders. */
function ground(key: TileKey): FineData {
  const n = TILE_STRIDE * TILE_STRIDE;
  const d: FineData = {
    key,
    height: new Float32Array(n),
    material: new Uint32Array(n).fill(Biome.Alpine),
    lake: new Float32Array(n).fill(NO_LAKE),
    strata: new Uint32Array(n),
  };
  for (let j = 0; j < TILE_STRIDE; j++)
    for (let i = 0; i < TILE_STRIDE; i++) {
      const x = key.x * TILE_TEXELS + i - TILE_BORDER;
      const y = key.y * TILE_TEXELS + j - TILE_BORDER;
      d.height[j * TILE_STRIDE + i] = 2500 + 160 * Math.sin(x / 5) + 12 * (y % 4096) * 0.5;
    }
  return d;
}

describe('the ground’s hollows (WP-2.15a)', () => {
  it('tell a hollow from a rib and a plane from both', () => {
    const d = ground(KEY);
    const at = (x: number) => hollowAt(d, x, 100, 0, 100);
    let least = 1;
    let most = -1;
    for (let x = 0; x <= 256; x += 0.25) {
      const h = at(x);
      const s = Math.sin((KEY.x * TILE_TEXELS + x) / 5);
      if (s > 0.8) expect(h).toBeLessThan(-0.4);
      if (s < -0.8) expect(h).toBeGreaterThan(0.4);
      least = Math.min(least, h);
      most = Math.max(most, h);
    }
    expect(least).toBeGreaterThanOrEqual(-1);
    expect(most).toBeLessThanOrEqual(1);
    const plane = { ...d, height: d.height.map((_, k) => 900 + 20 * (k % TILE_STRIDE)) };
    expect(Math.abs(hollowAt(plane, 77.3, 40.6, 0, 100))).toBeLessThan(1e-4);
    // A gully holds snow whatever the slope round it; a face's edge has no value of the data's.
    expect(hollowAt(plane, 77.3, 40.6, 5, 100)).toBeGreaterThan(0.7);
    expect(hollowAt(d, 30, 100, 0, 0)).toBeCloseTo(0, 12);
    // A gully in a rib is as whole a hollow as one in a plane.
    const rib = [...Array(60).keys()].find((x) => at(x) < -0.4)!;
    expect(hollowAt(d, rib, 100, 7, 100)).toBeGreaterThan(0.95);
  });

  it('are the same to the bit on both sides of a data tile’s border', () => {
    const a = ground(KEY);
    const b = ground(tileKey(KEY.face, 6, KEY.x + 1, KEY.y));
    for (let y = 0; y <= 256; y += 0.125)
      expect(hollowAt(a, 256, y, 0, 100)).toBe(hollowAt(b, 0, y, 0, 100));
  });

  it('go through a slot and a root finely enough for the snow’s edge', () => {
    let most = 0;
    for (let k = 0; k <= 400; k++) {
      const g = {
        aridity: (k % 16) / 15,
        glaciation: (k % 8) / 7,
        farm: k % 2,
        hollow: k / 200 - 1,
        hollowParent: 1 - k / 200,
        fan: k / 400,
        fanParent: k % 3 ? k / 400 : 0,
        unit: k % 16,
      };
      const [word, half] = packGround(g);
      expect(half).toBeLessThan(65536);
      const u = unpackGround(word, half);
      expect([u.aridity, u.glaciation, u.farm, u.unit]).toEqual([
        g.aridity,
        g.glaciation,
        g.farm,
        g.unit,
      ]);
      most = Math.max(
        most,
        Math.abs(u.hollow - g.hollow),
        Math.abs(u.hollowParent - g.hollowParent),
      );
      expect(Math.abs(u.fan - g.fan)).toBeLessThanOrEqual(0.5001 / FAN_STEPS);
      expect(Math.abs(u.fanParent - g.fanParent)).toBeLessThanOrEqual(0.5001 / FAN_STEPS);
      // A root's number is whole, and small enough for a float32.
      const r = packRoot(g.farm, g.hollow, g.fan);
      expect(Math.fround(r)).toBe(r);
      expect(r).toBeLessThan(2 ** 24);
    }
    // Under a hundredth of a degree of the 5 °C a whole hollow counts for.
    expect(most * 5).toBeLessThan(0.01);
    expect(most).toBeLessThanOrEqual(0.5001 / HOLLOW_STEPS);
  });

  it('keep their place as the level of detail changes', () => {
    const data = ground(KEY) as TileData;
    const relief = new FineRelief({
      radius: R,
      noise: new Noise3(rng('hollow', 'fine-relief')),
      geology: null,
      wind: null,
      seed: 'hollow',
    });
    const mesh = (level: number) =>
      buildTileMesh(
        tileKey(KEY.face, level, KEY.x << (level - 6), KEY.y << (level - 6)),
        { data, parentData: data },
        {
          radius: R,
          reliefScale: 1,
          mode: 'biome',
          detail: new Noise3(rng('hollow', 'render-detail')),
          fineRelief: relief,
        },
      );
    const V = TILE_SEGMENTS + 1;
    let coarser = mesh(6);
    expect(coarser.hollow.every((h) => h === 0)).toBe(true);
    for (const level of [7, 8, 9, 10]) {
      const m = mesh(level);
      let some = 0;
      // The tile's first quarter lies under the coarser tile's: a vertex both have holds the
      // coarser tile's own value as the one it morphs toward.
      for (let j = 0; j < V; j += 2)
        for (let i = 0; i < V; i += 2) {
          const parent = m.hollow[(j * V + i) * 2 + 1]!;
          expect(parent).toBe(coarser.hollow[((j / 2) * V + i / 2) * 2]!);
          // And without a gully there, the value is the place's: the same at both levels.
          if (level === 8) expect(m.hollow[(j * V + i) * 2]).toBe(parent);
          if (Math.abs(m.hollow[(j * V + i) * 2]!) > 0.3) some++;
        }
      expect(some).toBeGreaterThan(50);
      const w = packCutVertices(m);
      for (const v of [0, 700, V * V - 1]) {
        const g = unpackCutGround(w, v * CUT_VERTEX_WORDS);
        expect(g.hollow).toBeCloseTo(m.hollow[v * 2]!, 3);
        expect(g.hollowParent).toBeCloseTo(m.hollow[v * 2 + 1]!, 3);
      }
      coarser = m;
    }
    expect(GROUND_HOLLOW.minLevel).toBe(7);
  });

  it('fill with snow and leave the ribs bare', () => {
    const s: SnowParams = {
      enabled: 1,
      depthScale: 1,
      detail: 0,
      fineSnow: 0,
      drifts: 0,
      reliefScale: 1,
      seasonPhase: 0.5,
      temperatureOffset: 0,
    };
    const tilt = 0.4;
    const point = (mean: number, hollow: number): SnowDepthPoint => ({
      distance: 50,
      dir: { x: 0, y: 1, z: 0 },
      height: 1000,
      normal: { x: Math.sin(tilt), y: Math.cos(tilt), z: 0 },
      albedo: [0.3, 0.25, 0.15],
      wrapped: [3, 5, 7],
      climate: [mean, 0, 0.6, 1000],
      settled: 0,
      hollow,
    });
    // At the snow line: snow in the hollow, none on the slope beside it.
    const line = snowDepthAt(point(5, 0), s);
    expect(snowDepthAt(point(5, 1), s)).toBeGreaterThan(line + 0.05);
    // Well over it: snow on the slope, none on the rib.
    expect(snowDepthAt(point(-6, 0), s)).toBeGreaterThan(0.2);
    expect(snowDepthAt(point(-6, -0.8), s)).toBe(0);
  });
});
