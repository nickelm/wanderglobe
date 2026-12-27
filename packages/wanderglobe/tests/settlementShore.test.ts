import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { TILE_BORDER, TILE_STRIDE, tileKeyString, tileSampleDirection } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { settlementInput, settlementReach } from '../src/world/settlements/fromGraph';
import type { SettlementWorld } from '../src/world/settlements/fromGraph';
import { SettlementFrame } from '../src/world/settlements/frame';
import { nearWater, shoreKeys, shoreTiles, shoreWater } from '../src/world/settlements/shore';
import { BUILDING_FIELDS } from '../src/world/settlements/pack';
import type { ShoreTile } from '../src/world/settlements/shore';
import { CityCore } from '../src/workers/cityCore';
import { levelSettlements, tileSettlements } from '../src/world/gpu/tileSynth';

const R = 1e6;
const C = new Vec3d(0.3, 0.2, 0.9).normalize();
const N = 32;

/** A world of one settlement of `population`, on a global grid of `height` m all over. */
function world(population: number, height: number): SettlementWorld {
  return {
    graph: {
      nodes: [],
      settlements: {
        points: Float64Array.from([C.x, C.y, C.z]),
        population: Float64Array.from([population]),
        names: ['Strandby'],
        node: Int32Array.from([0]),
        flags: Uint8Array.from([0]),
        cells: Int32Array.from([0]),
      },
    },
    radius: R,
    styles: new Uint8Array(1),
    specialties: [],
    biomes: new Uint8Array(1),
    rivers: null,
    ground: { height: () => height },
    roads: [],
  } as unknown as SettlementWorld;
}

/** Tiles whose ground stands `over(x, y)` m over the water, on the settlement's own plane. */
const tilesOf = (keys: readonly TileKey[], over: (x: number, y: number) => number): ShoreTile[] => {
  const frame = new SettlementFrame([C.x, C.y, C.z], R);
  return keys.map((key) => {
    const height = new Float32Array(TILE_STRIDE * TILE_STRIDE);
    for (let q = 0; q < height.length; q++) {
      const d = tileSampleDirection(
        key,
        (q % TILE_STRIDE) - TILE_BORDER,
        Math.floor(q / TILE_STRIDE) - TILE_BORDER,
      );
      height[q] = over(...frame.toPlane(d.x, d.y, d.z));
    }
    return { key, height };
  });
};

/** What the settlements' worker plans for `w` on `shore`. */
function planOn(w: SettlementWorld, height: number, shore: ShoreTile[] | null) {
  const core = new CityCore();
  const cells = 6 * N * N;
  core.handle({
    type: 'init',
    height: new Float32Array(cells).fill(height),
    lake: new Float32Array(cells),
    n: N,
    radius: R,
    seed: 7,
    fieldSeed: 7,
  });
  const { ground: _g, ...input } = settlementInput(w, 0, [], shore ? shoreWater(shore) : undefined);
  const { reply } = core.handle({ type: 'plan', id: 1, input, shore });
  if (reply?.type !== 'plan') throw new Error('No plan');
  return { input, plan: reply.plan };
}

describe('the drawn shore of a settlement', () => {
  it('is asked of the tiles over its whole reach, and only near water', async () => {
    const w = world(3000, 50);
    const keys = new Set(shoreKeys(w, 0).map(tileKeyString));
    const water = shoreWater(tilesOf(shoreKeys(w, 0), () => -1));
    const frame = new SettlementFrame([C.x, C.y, C.z], R);
    const reach = settlementReach(w, 0);
    for (let k = 0; k < 64; k++) {
      const a = (k / 64) * 2 * Math.PI;
      const p = frame.toSphere(reach * Math.cos(a), reach * Math.sin(a));
      expect(water(new Vec3d(...p))).toBe(true);
    }
    const asked: string[] = [];
    const ask = async (_: number, of: readonly TileKey[]) => {
      asked.push(...of.map(tileKeyString));
      return tilesOf(of, () => 1);
    };
    expect(nearWater(w, 0)).toBe(false);
    expect(await shoreTiles(w, 0, ask)).toBeNull();
    expect(asked).toEqual([]);
    expect(await shoreTiles(world(3000, -5), 0, ask)).toHaveLength(keys.size);
    expect(new Set(asked)).toEqual(keys);
  });

  it('is where the plan ends, whatever the global grid says', () => {
    const w = world(900, 30);
    const keys = shoreKeys(w, 0);
    const all = planOn(w, 30, null);
    expect(all.input.coasts).toHaveLength(0);
    expect(all.plan.buildings.length).toBeGreaterThan(0);
    // Water in the west half, which the grid has at 30 m.
    const west = tilesOf(keys, (x) => x + 40);
    const half = planOn(w, 30, west);
    expect(half.input.coasts.length).toBeGreaterThan(0);
    expect(half.plan.buildings.length).toBeGreaterThan(0);
    for (let o = 0; o < half.plan.buildings.length; o += BUILDING_FIELDS)
      expect(half.plan.buildings[o]!).toBeGreaterThan(-40);
    expect(
      planOn(
        w,
        30,
        tilesOf(keys, () => -1),
      ).plan.buildings,
    ).toHaveLength(0);
    // Dry ground which the grid has under the sea.
    const low = world(900, -2);
    expect(planOn(low, -2, null).plan.buildings).toHaveLength(0);
    expect(
      planOn(
        low,
        -2,
        tilesOf(keys, () => 2),
      ).plan.buildings.length,
    ).toBeGreaterThan(0);
  });

  it('the kernel knows of every settlement, the hamlets last', () => {
    const list = {
      points: Float64Array.from([1, 0, 0, 0, 1, 0, 0, 0, 1]),
      population: Float64Array.from([4000, 300, 40]),
      flags: new Uint8Array(3),
    } as unknown as Parameters<typeof tileSettlements>[0];
    const all = tileSettlements(list);
    expect(all.map((s) => s.hamlet ?? false)).toEqual([false, false, true]);
    expect(levelSettlements(all)).toEqual(all.slice(0, 2));
  });
});
