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
import type { TileKey } from '../src/core/tiles';
import { PLANET_RADIUS } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { Biome } from '../src/world/biomes';
import { canopySeed } from '../src/world/canopy';
import { NO_LAKE } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';
import { treeSolids } from '../src/world/obstacles/solids';
import type { Solid } from '../src/world/obstacles/solid';
import {
  INSTANCE_FLOATS,
  placeTrees,
  TREE_HEIGHT,
  TREE_TILE_LEVEL,
  treeDataTile,
} from '../src/render/world/forest/forestLayer';
import { DEVICE_PROFILE, GROUND_PROFILE } from '../src/profiles';
import { worldSwitches } from '../src/world/open/openWorld';
import type { TreeContext, TreeKind } from '../src/render/world/forest/forestLayer';
import type { MeshOptions } from '../src/render/common/terrain/tileMesh';
import {
  grownShapes,
  shapeAt,
  shapeScale,
  treeFoot,
  treeShaper,
  TREE_SHAPES,
} from '../src/world/placement/treeShapes';
import type { TreeShape } from '../src/world/placement/treeShapes';
import { readTrees } from '../tools/treeKitFile';

const opts: MeshOptions = {
  radius: PLANET_RADIUS,
  reliefScale: 0.157,
  mode: 'biome',
  detail: new Noise3(rng(1, 'test-detail')),
};

function data(k: TileKey, f: (sx: number, sy: number) => number): TileData {
  const n = TILE_STRIDE * TILE_STRIDE;
  const height = new Float32Array(n).fill(200);
  const material = new Uint32Array(n);
  const d = new Vec3d();
  for (let sy = -TILE_BORDER; sy <= TILE_TEXELS + TILE_BORDER; sy++)
    for (let sx = -TILE_BORDER; sx <= TILE_TEXELS + TILE_BORDER; sx++) {
      tileSampleDirection(k, sx, sy, d);
      const i = (sy + TILE_BORDER) * TILE_STRIDE + sx + TILE_BORDER;
      material[i] = Biome.TemperateForest | (Math.round(f(sx, sy) * 255) << 24);
    }
  return {
    key: k,
    height,
    material,
    lake: new Float32Array(n).fill(NO_LAKE),
    minHeight: 200,
    maxHeight: 200,
  };
}

const ctx: TreeContext = {
  climate: (_d, out) => {
    out.set([14, 10, 0.6, 100]);
    return out;
  },
};

/** Four shapes a kind, about as the kit grows its oaks. */
const SIZE: Record<TreeShape, [height: number, spread: number, girth: number]> = {
  young: [9, 3.5, 0.2],
  grown: [13.5, 6.5, 0.45],
  broad: [12, 9.6, 0.7],
  old: [16, 10.5, 1.1],
};
const kit = (kinds: string[], shapes: readonly TreeShape[] = TREE_SHAPES) =>
  grownShapes(
    kinds.flatMap((kind) =>
      shapes.map((s) => ({
        id: `${kind}-${s}`,
        // Conifers stand taller and narrower.
        about: /fir|pine/.test(kind)
          ? { height: SIZE[s][0] * 1.4, spread: SIZE[s][1] * 0.6, girth: SIZE[s][2] }
          : { height: SIZE[s][0], spread: SIZE[s][1], girth: SIZE[s][2] },
      })),
    ),
  );

const t = tileKey(4, TREE_TILE_LEVEL, 308, 288);
const k7 = treeDataTile(t);
const seed = 1983;
const shapes = kit(['oak', 'birch', 'broadleaf', 'fir', 'pine', 'poplar']);
const shaped = { ...ctx, shape: treeShaper(shapes, canopySeed(seed)) };
const wood = data(k7, () => 0.9);
const edge = data(k7, (_x, y) => (y < 12 ? 0.9 : 0.12));

/** The share of each shape among the trees of a variant. */
function shares(p: ReturnType<typeof placeTrees>, variant: string): number[] {
  const n = [0, 0, 0, 0];
  for (const [key, own] of p.shapes!) if (key.endsWith(variant)) for (const s of own) n[s]!++;
  const all = n.reduce((a, b) => a + b);
  return n.map((x) => x / all);
}

describe('the shapes of the grown trees', () => {
  it('keeps a tree’s whole foot off a way, and lets the slim ones stand nearer', () => {
    // A way along the plane x = m, whose clearing ends where the plane is.
    const origin = placeTrees(t, wood, opts, seed, shaped).origin;
    const off = (d: Readonly<Vec3d>) => Math.abs(d.x * PLANET_RADIUS - origin.x);
    const clear = (d: Readonly<Vec3d>, extra = 0) => off(d) < 1 + extra;
    const count = (p: ReturnType<typeof placeTrees>) =>
      [...p.shapes!.values()].reduce((n, s) => n + s.length, 0);
    const foot = treeFoot(shapes);
    const held = placeTrees(t, wood, opts, seed, { ...shaped, clear, foot });
    expect(count(held)).toBeGreaterThan(0);
    expect(count(held)).toBeLessThan(count(placeTrees(t, wood, opts, seed, { ...shaped, clear })));
    for (const [key, list] of held.lists) {
      const kind = key.split('/')[0] as TreeKind;
      if (!shapes[kind]) continue;
      held.shapes!.get(key)!.forEach((shape, i) => {
        const wide = foot(kind, shape, list[i * INSTANCE_FLOATS + 7]!);
        expect(wide).toBeGreaterThan(0.1);
        expect(Math.abs(list[i * INSTANCE_FLOATS]!)).toBeGreaterThan(1 + wide - 0.01);
      });
    }
  });

  it('reads the kit by its ids and leaves out what it does not know', () => {
    const s = grownShapes([
      { id: 'oak-old', about: { height: 16, spread: 10, girth: 1 } },
      { id: 'oak-grown', about: { height: 13, spread: 6, girth: 0.5 } },
      { id: 'cactus-grown', about: { height: 3, spread: 1, girth: 0.2 } },
      { id: 'oak-dancing', about: { height: 3, spread: 1, girth: 0.2 } },
    ]);
    expect(Object.keys(s)).toEqual(['tree-oak']);
    expect(s['tree-oak']!.map((x) => x.shape)).toEqual(['grown', 'old']);
  });

  it('leaves the kit’s dead trees out of the woods', () => {
    const trees = readTrees('grown');
    const dead = [...trees.values()].filter((x) => x.id.endsWith('-dead'));
    // They call themselves by their living kind.
    expect(dead.map((x) => x.about.kind).sort()).toEqual(['fir', 'oak']);
    const s = grownShapes(trees.values());
    expect(Object.keys(s).sort()).toEqual(
      ['birch', 'broadleaf', 'fir', 'oak', 'pine', 'poplar'].map((k) => `tree-${k}`),
    );
    for (const list of Object.values(s)) expect(list.map((x) => x.shape)).toEqual(TREE_SHAPES);
  });

  it('changes no tree: the lists are the same to the bit with shapes and without', () => {
    for (const d of [wood, edge]) {
      const a = placeTrees(t, d, opts, seed, ctx);
      const b = placeTrees(t, d, opts, seed, shaped);
      expect(a.shapes).toBeUndefined();
      expect([...b.lists.keys()]).toEqual([...a.lists.keys()]);
      for (const [k, v] of a.lists) {
        expect(b.lists.get(k)).toEqual(v);
        expect(b.shapes!.get(k)!.length).toBe(v.length / INSTANCE_FLOATS);
      }
    }
  });

  it('gives the same shapes again, and to the crests of far parts what the whole part has', () => {
    const a = placeTrees(t, wood, opts, seed, shaped);
    const b = placeTrees(t, wood, opts, seed, shaped);
    expect(b.shapes).toEqual(a.shapes);
    const far = placeTrees(t, wood, opts, seed, shaped, { i: 0, j: 0, crestOnly: true });
    const near = placeTrees(t, wood, opts, seed, shaped, { i: 0, j: 0 });
    // Far parts hold the lattice's trees alone: each is found in the near part, shape and all.
    for (const [key, v] of far.lists) {
      const own = near.lists.get(key)!;
      const at = new Map<string, number>();
      for (let i = 0; i < own.length; i += INSTANCE_FLOATS)
        at.set(own.subarray(i, i + 3).join(), near.shapes!.get(key)![i / INSTANCE_FLOATS]!);
      for (let i = 0; i < v.length; i += INSTANCE_FLOATS)
        expect(at.get(v.subarray(i, i + 3).join())).toBe(
          far.shapes!.get(key)![i / INSTANCE_FLOATS],
        );
    }
  });

  it('mixes the ages inside a wood, sets broad crowns at its edge, and keeps the old rare', () => {
    const inside = shares(placeTrees(t, wood, opts, seed, shaped), 'crown');
    const open = shares(placeTrees(t, edge, opts, seed, shaped), 'whole');
    const [young, grown, broad, old] = inside as [number, number, number, number];
    expect(young).toBeGreaterThan(0.12);
    expect(grown).toBeGreaterThan(0.4);
    expect(broad).toBeLessThan(0.12);
    expect(old).toBeLessThan(0.1);
    expect(old).toBeGreaterThan(0.002);
    expect(open[2]).toBeGreaterThan(3 * broad);
    expect(open[3]).toBeLessThan(0.15);
  });

  it('blows no tree far up: the top stands where it stood, by a shape near its height', () => {
    const p = placeTrees(t, wood, opts, seed, shaped);
    let far = 0;
    let all = 0;
    for (const [key, v] of p.lists) {
      const kind = key.split('/')[0] as TreeKind;
      const own = p.shapes!.get(key)!;
      for (let i = 0; i < own.length; i++) {
        const shape = shapes[kind]?.[own[i]!];
        if (!shape) continue;
        const scale = v[i * INSTANCE_FLOATS + 7]!;
        const s = shapeScale(kind, shape, scale);
        expect(s * shape.height).toBeCloseTo(scale * TREE_HEIGHT[kind], 4);
        all++;
        if (s > 2 || s < 0.5) far++;
      }
    }
    expect(far / all).toBeLessThan(0.03);
  });

  it('takes what there is of a kind that has few shapes or none', () => {
    const one = kit(['oak'], ['grown']);
    const site = { x: 1e6, y: 2e6, z: 3e6, scale: 1, open: 0 };
    expect(shapeAt(one, 'tree-oak', site, 1)).toBe(0);
    expect(shapeAt(one, 'tree-fir', site, 1)).toBe(0);
  });

  it('stands a trunk of the drawn thickness in the way, and today’s without shapes', () => {
    const p = placeTrees(t, wood, opts, seed, shaped);
    const key = 'tree-oak/crown';
    const list = p.lists.get(key)!;
    const own = p.shapes!.get(key)!;
    const solids = (grown: boolean) => {
      const out: Solid[] = [];
      const put = (s: Solid) => out.push(s);
      if (grown) treeSolids(key, list, p.origin, () => true, put, shapes['tree-oak'], own);
      else treeSolids(key, list, p.origin, () => true, put);
      return out;
    };
    const grown = solids(true);
    expect(grown.length).toBe(own.length);
    grown.forEach((s, i) => {
      const shape = shapes['tree-oak']![own[i]!]!;
      const scale = shapeScale('tree-oak', shape, list[i * INSTANCE_FLOATS + 7]!);
      expect(s.radius).toBeCloseTo(shape.girth * scale, 6);
    });
    const older = solids(false);
    expect(older.length).toBe(own.length);
    expect(older[0]!.radius / list[7]!).toBeCloseTo(1, 1);
  });

  it('are drawn unless a page asks for the simple ones, and never on a phone’s profile', () => {
    const asked = (v: string | null) => worldSwitches((k) => (k === 'trees' ? v : null)).grownTrees;
    expect([asked(null), asked('grown'), asked('simple')]).toEqual([true, true, false]);
    expect(GROUND_PROFILE.budgets.memory.grownTrees).toBe(true);
    expect(DEVICE_PROFILE.budgets.memory.grownTrees).toBe(false);
  });
});
