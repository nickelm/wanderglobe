import { describe, expect, it } from 'vitest';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import {
  tileKey,
  tileSampleDirection,
  TILE_BORDER,
  TILE_STRIDE,
  TILE_TEXELS,
} from '../src/core/tiles';
import { PLANET_RADIUS } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { cubeFaceUvToDirection } from '../src/core/coords';
import {
  GALLERY_BANK,
  TREE_WATER_MARGIN,
  GALLERY_ROW_WIDTH,
  GALLERY_ROWS,
  CREST_PLACE,
  crestTrees,
  INSTANCE_FLOATS,
  LANDMARK_SHARE,
  placeTrees,
  TREE_TILE_LEVEL,
  treeDataTile,
  treeGeometry,
  treelineSize,
} from '../src/render/world/forest/forestLayer';
import type { TreeContext } from '../src/render/world/forest/forestLayer';
import { FOREST_TIERS } from '../src/render/world/forest/impostorMaterial';
import { palmShare } from '../src/world/placement/trees';
import { waterDistance } from '../src/world/channels/naturalBanks';
import { buildModel } from '../src/render/common/models/builder';
import { MODEL_SPECS } from '../src/render/common/models/library';
import {
  CANOPY_THRESHOLD,
  canopySeed,
  regionalTerm,
  standAt,
  treeStandAt,
  STAND_HEIGHTS,
  LUMP,
  YOUNG_HEIGHT,
} from '../src/world/canopy';
import type { MeshOptions } from '../src/render/common/terrain/tileMesh';
import { Biome } from '../src/world/biomes';
import { NO_LAKE } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';
import type { TileKey } from '../src/core/tiles';

const opts: MeshOptions = {
  radius: PLANET_RADIUS,
  reliefScale: 0.157,
  mode: 'biome',
  detail: new Noise3(rng(1, 'test-detail')),
};

/** Level-7 data: land at 200 m (sea in the tile's low-x half), forest density `f`. */
function data(
  k: TileKey,
  f: number | ((sx: number, sy: number) => number),
  biome: number = Biome.Taiga,
  ground: (sx: number, sy: number) => number = () => 200,
): TileData {
  const n = TILE_STRIDE * TILE_STRIDE;
  const height = new Float32Array(n);
  const material = new Uint32Array(n);
  const d = new Vec3d();
  for (let sy = -TILE_BORDER; sy <= TILE_TEXELS + TILE_BORDER; sy++) {
    for (let sx = -TILE_BORDER; sx <= TILE_TEXELS + TILE_BORDER; sx++) {
      tileSampleDirection(k, sx, sy, d);
      const i = (sy + TILE_BORDER) * TILE_STRIDE + sx + TILE_BORDER;
      height[i] = sx < TILE_TEXELS / 2 ? -20 : ground(sx, sy);
      material[i] = biome | (Math.round((typeof f === 'number' ? f : f(sx, sy)) * 255) << 24);
    }
  }
  return {
    key: k,
    height,
    material,
    lake: new Float32Array(n).fill(NO_LAKE),
    minHeight: -20,
    maxHeight: 400,
  };
}

/** A climate of `t` °C at sea level, moisture `m`, a low valley floor. */
const climateOf = (t: number, m = 0.6): TreeContext => ({
  climate: (_d, out) => {
    out.set([t, 10, m, 100]);
    return out;
  },
});

/** Instances per list, and all of them. */
function count(p: ReturnType<typeof placeTrees>, prefix = ''): number {
  let n = 0;
  for (const [k, v] of p.lists) if (k.startsWith(prefix)) n += v.length / INSTANCE_FLOATS;
  return n;
}

describe('tree placement', () => {
  // A TREE_TILE_LEVEL tile in the land half of its data tile, next to the coast. The landmark
  // tree hashes the tile's coordinates: these give none in `t` and a fair share over the 16.
  const t = tileKey(4, TREE_TILE_LEVEL, 308, 288);
  const k7 = treeDataTile(t);

  it('is deterministic per tile and seed', () => {
    const a = placeTrees(t, data(k7, 0.8), opts, 1983, climateOf(0));
    const b = placeTrees(t, data(k7, 0.8), opts, 1983, climateOf(0));
    expect([...a.lists.keys()]).toEqual([...b.lists.keys()]);
    for (const [k, v] of a.lists) expect(b.lists.get(k)).toEqual(v);
    const c = placeTrees(t, data(k7, 0.8), opts, 7, climateOf(0));
    expect(c.lists.get('tree-fir/crown')).not.toEqual(a.lists.get('tree-fir/crown'));
  });

  it('stands a big tree lower on a slope, so that its roots end in the ground', () => {
    const hill = data(k7, 0.8);
    const level = data(k7, 0.8);
    for (let sy = 0; sy < TILE_STRIDE; sy++)
      for (let sx = 0; sx < TILE_STRIDE; sx++)
        hill.height[sy * TILE_STRIDE + sx] = 4000 + 14 * sx + 9 * sy;
    const plant = (ground: TileData, foot: number) =>
      [
        ...placeTrees(t, ground, opts, 1983, {
          ...climateOf(0),
          shape: () => 0,
          foot: () => foot,
        }).lists.values(),
      ].flatMap((l) =>
        Array.from({ length: l.length / INSTANCE_FLOATS }, (_, k) => l[k * INSTANCE_FLOATS + 6]!),
      );
    const small = plant(hill, 0.3);
    const big = plant(hill, 1.2);
    expect(big).toHaveLength(small.length);
    const sampleM = ((Math.PI / 2) * PLANET_RADIUS) / (2 ** 6 * TILE_TEXELS);
    const fall = (Math.hypot(14, 9) / sampleM) * 2.1 * 1.2 + 0.14 * 1.2;
    // Each follows its own ground: the fine relief moves it round the plain slope's fall.
    const falls = big.map((h, k) => (small[k]! - h) / fall).sort((a, b) => a - b);
    expect(falls[falls.length >> 1]).toBeCloseTo(1, 1);
    expect(falls[0]).toBeGreaterThan(0.4);
    expect(falls.at(-1)).toBeLessThan(1.7);
    expect(plant(level, 1.2)).toEqual(plant(level, 0.3));
  });

  it('closes the canopy in forest, scatters trees in the open, none at sea', () => {
    expect(count(placeTrees(t, data(k7, 0), opts, 1, climateOf(0)))).toBe(0);
    const dense = placeTrees(t, data(k7, 1), opts, 1, climateOf(0));
    // A part is about 770 m on this planet: an 11 m lattice holds about 4,500 crowns
    // (WP-2.107: lanes between the trunks, the crowns still closing).
    expect(count(dense)).toBeGreaterThan(3500);
    for (const v of dense.lists.values())
      for (let i = 0; i < v.length; i += INSTANCE_FLOATS) expect(v[i + 6]).toBeGreaterThan(0);
    // Inside the forest, crowns only; whole trees along its edge, and round the rare clearing
    // in dense forest (D-296).
    expect(count(dense, 'tree-fir/whole') + count(dense, 'tree-pine/whole')).toBeLessThan(
      count(dense) * 0.01,
    );
    const edged = placeTrees(
      t,
      data(k7, (_x, y) => (y < 8 ? 1 : 0.1)),
      opts,
      1,
      climateOf(0),
    );
    const whole = count(edged, 'tree-fir/whole') + count(edged, 'tree-pine/whole');
    expect(whole).toBeGreaterThan(0);
    expect(count(edged, 'tree-fir/crown')).toBeGreaterThan(whole);
    // Open land with a little density: a few trees and shrubs, all whole.
    const open = placeTrees(t, data(k7, 0.15), opts, 1, climateOf(10));
    expect(count(open)).toBeGreaterThan(20);
    expect(count(open)).toBeLessThan(count(dense) * 0.05);
    for (const k of open.lists.keys()) expect(k.endsWith('/whole')).toBe(true);
  });

  it("grows the stand's kind: conifers in the cold, broadleaf in the warmth, acacia in dry heat", () => {
    const cold = placeTrees(t, data(k7, 1), opts, 1, climateOf(-5));
    // Every tree is a conifer; the glades (D-296) hold a few shrubs.
    expect(count(cold, 'tree-fir') + count(cold, 'tree-pine')).toBe(
      count(cold) - count(cold, 'tree-shrub'),
    );
    expect(count(cold, 'tree-shrub')).toBeLessThan(count(cold) * 0.01);
    const warm = placeTrees(t, data(k7, 1), opts, 1, climateOf(18));
    expect(count(warm, 'tree-fir') + count(warm, 'tree-pine')).toBe(0);
    expect(count(warm, 'tree-oak')).toBeGreaterThan(0);
    expect(count(warm, 'tree-birch')).toBeGreaterThan(0);
    const savanna = placeTrees(t, data(k7, 0.2, Biome.Savanna), opts, 1, climateOf(24, 0.3));
    expect(count(savanna, 'tree-acacia')).toBeGreaterThan(0);
    // Acacias grow in savanna only, not in other dry, warm land.
    const dryForestLand = placeTrees(
      t,
      data(k7, 0.2, Biome.TemperateForest),
      opts,
      1,
      climateOf(24, 0.3),
    );
    expect(count(dryForestLand, 'tree-acacia')).toBe(0);
  });

  it('grows palms in open land by warm seas and in the wet tropics, and nowhere cool (WP-2.235)', () => {
    expect(palmShare(26, 1, 0.6, 5)).toBeGreaterThan(palmShare(26, 1, 0.6, 200));
    expect(palmShare(26, 1, 0.6, 200)).toBeGreaterThan(0.2);
    expect(palmShare(15, 0, 0.6, 5)).toBe(0);
    expect(palmShare(26, 1, 0.05, 5)).toBe(0);
    const grown = (t0: number, h: number, biome: number, f: number) =>
      placeTrees(
        t,
        data(k7, f, biome, () => h),
        opts,
        1,
        climateOf(t0),
      );
    const share = (p: ReturnType<typeof placeTrees>) =>
      count(p, 'tree-palm') / (count(p) - count(p, 'tree-shrub'));
    const wet = Biome.TropicalRainforest;
    // Open land by the sea, and the edge of a forest that comes down to it.
    expect(share(grown(26, 5, wet, 0.05))).toBeGreaterThan(0.4);
    expect(share(grown(26, 5, wet, 0.15))).toBeGreaterThan(0.2);
    expect(share(grown(12, 5, Biome.TemperateForest, 0.15))).toBe(0);
    // A forest inland keeps its own crowns.
    expect(share(grown(26, 200, wet, 0.4))).toBeLessThan(0.02);
  });

  it('grows groves of palms on the bare sand of a warm beach, near the sea alone (WP-2.235)', () => {
    /** Bare ground at `h` m, with the fixture's sea over the tile's western half or none. */
    const beach = (t0: number, h: number, sea: boolean) => {
      const bare = data(k7, 0, Biome.TropicalRainforest, () => h);
      if (!sea) bare.height.fill(h);
      return placeTrees(t, bare, opts, 1, climateOf(t0));
    };
    const palms = beach(26, 6, true);
    expect(count(palms, 'tree-palm')).toBeGreaterThan(20);
    expect(count(palms)).toBe(count(palms, 'tree-palm'));
    expect(count(beach(26, 6, false))).toBe(0);
    expect(count(beach(12, 6, true))).toBe(0);
    expect(count(beach(26, 40, true))).toBe(0);
  });

  it('stands each forest tree with its top at the canopy height of its stand, the trees shortened toward the treeline (WP-2.60, D-302)', () => {
    const p = placeTrees(t, data(k7, 1), opts, 1983, climateOf(0));
    const seed = canopySeed(1983);
    const fir = p.lists.get('tree-fir/crown')!;
    const height = buildModel(MODEL_SPECS['tree-fir']!, { noAo: true }).bounds.max[1];
    // The fixture's climate (0 °C at the ground, a 10 K range) sits below the treeline
    // everywhere, so every tree stands at the line's size.
    const shorten = treelineSize(0);
    for (let i = 0; i < Math.min(fir.length, 200 * INSTANCE_FLOATS); i += INSTANCE_FLOATS) {
      const R = opts.radius;
      // Its own stand's, or near a border the stand across it (D-294).
      const [x, y, z] = [fir[i + 3]! * R, fir[i + 4]! * R, fir[i + 5]! * R];
      const top = fir[i + 7]! * height;
      const fits = [standAt(x, y, z, 1, 0, seed), treeStandAt(x, y, z, 1, 0, seed, 0)].some(
        (s) =>
          top >= s.height * shorten * (1 - LUMP) * 0.85 - 1e-3 &&
          top <= s.height * shorten * (1 + LUMP) * 1.1 + 1e-3,
      );
      expect(fits).toBe(true);
      expect(top).toBeGreaterThanOrEqual(
        STAND_HEIGHTS.conifer[0] * YOUNG_HEIGHT * (1 - LUMP) * 0.85 * shorten - 1e-3,
      );
    }
    expect(CANOPY_THRESHOLD).toBe(0.42);
  });

  it('places the crest-only ring as a subset of the whole part, crests only (D-279)', () => {
    // Ridges across the land every 1.6 km: 120 m above the plain at their line, gone 400 m out.
    const m = ((Math.PI / 2) * PLANET_RADIUS) / (TILE_TEXELS << k7.level);
    const ground = (sx: number) => {
      const x = ((sx * m) % 1600) - 800;
      return 200 + 120 * Math.max(0, 1 - Math.abs(x) / 400);
    };
    const d = data(k7, 1, Biome.Taiga, ground);
    // The inland part: more than CREST_REACH from the fixture's coast.
    const whole = placeTrees(t, d, opts, 1983, climateOf(0), { i: 1, j: 0 });
    const crest = placeTrees(t, d, opts, 1983, climateOf(0), { i: 1, j: 0, crestOnly: true });
    expect(count(crest)).toBeGreaterThan(0);
    expect(count(crest)).toBeLessThan(count(whole) * 0.6);
    const key = (v: Float32Array, i: number) => `${v[i]},${v[i + 1]},${v[i + 2]}`;
    for (const [k, v] of crest.lists) {
      const w = whole.lists.get(k)!;
      const all = new Set<string>();
      for (let i = 0; i < w.length; i += INSTANCE_FLOATS) all.add(key(w, i));
      for (let i = 0; i < v.length; i += INSTANCE_FLOATS) {
        expect(all.has(key(v, i))).toBe(true);
        expect(v[i + 12]).toBeGreaterThanOrEqual(CREST_PLACE);
      }
    }
    // And the whole part's crests are the crest-only part: the layer keeps a whole part that
    // passes into the outer ring (`wantedTreeParts`), where its compaction draws the trees that
    // stand half the crests' rise and more over their surroundings, or cuts it down to them
    // (`crestTrees`), and places no twin. (No hedge, river or landmark stands here: those a
    // crest-only placement leaves out.)
    expect(FOREST_TIERS.crestRise * 0.5).toBe(CREST_PLACE);
    const cut = crestTrees(whole);
    expect(cut.part).toEqual(crest.part);
    expect(cut.origin).toEqual(crest.origin);
    expect([...cut.lists.keys()].sort()).toEqual([...crest.lists.keys()].sort());
    for (const [k, v] of crest.lists) expect(cut.lists.get(k)).toEqual(v);
    // On flat ground nothing stands proud.
    const flat = placeTrees(t, data(k7, 1), opts, 1983, climateOf(0), {
      i: 1,
      j: 0,
      crestOnly: true,
    });
    expect(count(flat)).toBe(0);
  });

  it('drops the trunk from crown-only trees and folds occlusion into the colors', () => {
    const oak = buildModel(MODEL_SPECS['tree-oak']!);
    const whole = treeGeometry(oak, 'whole');
    const crown = treeGeometry(oak, 'crown');
    expect(whole.position.length / 9).toBe(oak.triangles);
    expect(crown.position.length).toBeLessThan(whole.position.length);
    expect(crown.position.length).toBeGreaterThan(0);
    for (let i = 0; i < whole.color.length; i++)
      expect(whole.color[i]).toBeLessThanOrEqual(oak.color[i]! + 1e-6);
  });
  it('fringes a forest with its own kinds, and keeps the cold free of birch', () => {
    // Forest in the low rows, fringe density beyond: warm and dry enough for acacia in the open.
    const edged = data(k7, (_x, y) => (y < 8 ? 1 : 0.35));
    const warm = placeTrees(t, edged, opts, 1, climateOf(24, 0.3));
    expect(count(warm, 'tree-acacia')).toBe(0);
    expect(count(warm, 'tree-broadleaf') + count(warm, 'tree-oak')).toBeGreaterThan(0);
    const cold = placeTrees(
      t,
      data(k7, (_x, y) => (y < 8 ? 1 : 0.3)),
      opts,
      1,
      climateOf(-2),
    );
    expect(count(cold, 'tree-birch') + count(cold, 'tree-pine')).toBe(0);
    expect(count(cold, 'tree-fir')).toBeGreaterThan(0);
  });

  it('hedges field boundaries by climate: bocage in maritime farmland, none on continental plains', () => {
    const farm = data(k7, 0.05, Biome.TemperateGrassland);
    const settled = { habitability: () => 0.6 };
    // A maritime climate: small seasonal range, wet. Continental: a large range.
    const maritime = (_d: unknown, out: Float32Array) => (out.set([12, 6, 0.6, 100]), out);
    const continental = (_d: unknown, out: Float32Array) => (out.set([12, 15, 0.4, 100]), out);
    // A world whose regional term favors hedges here (it varies over hundreds of km).
    const c = tileSampleDirection(t, TILE_TEXELS / 2, TILE_TEXELS / 2, new Vec3d()).scale(
      opts.radius,
    );
    const world = Array.from({ length: 400 }, (_, k) => k + 1).find(
      (w) => regionalTerm(c.x, c.y, c.z, canopySeed(w)) > 0.65,
    )!;
    let hedged = 0;
    let plain = 0;
    for (let i = 0; i < 2; i++)
      for (let j = 0; j < 2; j++) {
        hedged += count(
          placeTrees(t, farm, opts, world, { climate: maritime, ...settled }, { i, j }),
          'tree-shrub',
        );
        plain += count(
          placeTrees(t, farm, opts, world, { climate: continental, ...settled }, { i, j }),
          'tree-shrub',
        );
      }
    expect(hedged).toBeGreaterThan(plain * 3);
    // Unsettled land has no fields and no hedges.
    const wild = placeTrees(t, farm, opts, world, { climate: maritime, habitability: () => 0.1 });
    const open = placeTrees(t, farm, opts, world, { climate: maritime });
    expect(count(wild)).toBe(count(open));
  });

  it('lines rivers with woods in open, watered land, never in the water', () => {
    const size = TILE_TEXELS * (1 << t.level);
    const at = (sx: number, sy: number) =>
      cubeFaceUvToDirection(
        t.face,
        (t.x * TILE_TEXELS + sx) / size,
        (t.y * TILE_TEXELS + sy) / size,
      );
    // A river 20 m wide across the part, north–south, and a stream meeting it.
    const river = {
      a: at(TILE_TEXELS / 4, 1),
      b: at(TILE_TEXELS / 4, TILE_TEXELS / 2 - 1),
      width: 20,
      id: 7,
    };
    const stream = {
      a: at(2, TILE_TEXELS / 4),
      b: at(TILE_TEXELS / 4, TILE_TEXELS / 4),
      width: 4,
      id: 8,
    };
    const rivers = () => [river, stream];
    const wet = placeTrees(t, data(k7, 0), opts, 1, { ...climateOf(10), rivers });
    const bare = placeTrees(t, data(k7, 0), opts, 1, climateOf(10));
    const n = count(wet) - count(bare);
    // Both banks of ~760 m of river and ~370 m of stream, a tree every 7 m in each row.
    const expected = ((2 * (760 + 370)) / 7) * GALLERY_ROWS.reduce((a, b) => a + b, 0);
    expect(n).toBeGreaterThan(expected * 0.6);
    expect(n).toBeLessThan(expected * 1.3);
    // Every tree stands on a bank: out of the water the shader draws, natural banks and
    // all, and the woods within the rows' reach of it.
    // The rows follow the bank noise at the centerline point; at a tree up to 25 m out it
    // differs by a few meters (the wander's and the ragged edge's change), hence the slack.
    const reach = GALLERY_BANK + GALLERY_ROWS.length * GALLERY_ROW_WIDTH + 10;
    let nearWet = 0;
    for (const v of wet.lists.values()) {
      for (let i = 0; i < v.length; i += INSTANCE_FLOATS) {
        const p = new Vec3d(v[i + 3]!, v[i + 4]!, v[i + 5]!);
        const near = waterDistance([river, stream], p, v[i + 6]!, PLANET_RADIUS);
        expect(near).toBeGreaterThan(TREE_WATER_MARGIN - 0.01);
        if (near < reach) nearWet++;
      }
    }
    // The trees the river adds line it: open land's own trees, which the removed ones'
    // draws reshuffle, are not compared one by one.
    let nearBare = 0;
    for (const v of bare.lists.values())
      for (let i = 0; i < v.length; i += INSTANCE_FLOATS) {
        const p = new Vec3d(v[i + 3]!, v[i + 4]!, v[i + 5]!);
        if (waterDistance([river, stream], p, v[i + 6]!, PLANET_RADIUS) < reach) nearBare++;
      }
    expect(nearWet - nearBare).toBeGreaterThan(0.9 * n);
    // None above the tree line.
    const tundra = data(k7, 0, Biome.Tundra);
    expect(count(placeTrees(t, tundra, opts, 1, { ...climateOf(10), rivers }))).toBe(
      count(placeTrees(t, tundra, opts, 1, climateOf(10))),
    );
    // No gallery in the desert, and none added to closed forest, whose trees that stood
    // in the drawn water are gone.
    const dry = placeTrees(t, data(k7, 0), opts, 1, { ...climateOf(10, 0.02), rivers });
    expect(count(dry)).toBe(count(placeTrees(t, data(k7, 0), opts, 1, climateOf(10, 0.02))));
    const forest = (c: TreeContext) => placeTrees(t, data(k7, 1), opts, 1, c);
    const woods = forest({ ...climateOf(10), rivers });
    expect(count(woods)).toBeLessThan(count(forest(climateOf(10))));
    for (const v of woods.lists.values())
      for (let i = 0; i < v.length; i += INSTANCE_FLOATS) {
        const p = new Vec3d(v[i + 3]!, v[i + 4]!, v[i + 5]!);
        expect(waterDistance([river, stream], p, v[i + 6]!, PLANET_RADIUS)).toBeGreaterThan(
          TREE_WATER_MARGIN - 0.01,
        );
      }
  });

  it('stands a large lone landmark in about a third of the parts of open land', () => {
    let parts = 0;
    let landmarks = 0;
    for (let i = 0; i < 24; i++) {
      const tile = tileKey(4, TREE_TILE_LEVEL, 308 + (i % 4), 288 + Math.floor(i / 4));
      const d7 = data(treeDataTile(tile), 0);
      for (const part of [
        { i: 1, j: 0 },
        { i: 1, j: 1 },
      ]) {
        const p = placeTrees(tile, d7, opts, 1, climateOf(10), part);
        const again = placeTrees(tile, d7, opts, 1, climateOf(10), part);
        expect(count(again)).toBe(count(p));
        parts++;
        for (const v of p.lists.values())
          for (let k = 0; k < v.length; k += INSTANCE_FLOATS) if (v[k + 7]! >= 1.5) landmarks++;
      }
    }
    expect(landmarks / parts).toBeGreaterThan(LANDMARK_SHARE * 0.4);
    expect(landmarks / parts).toBeLessThan(LANDMARK_SHARE * 1.8);
  });
});
