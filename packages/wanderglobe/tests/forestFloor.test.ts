/**
 * The forest's floor (WP-2.231a) on a made-up wooded hillside, without a GPU: its placing is the same
 * each time, keeps off trunks, roads and water, gives the drawn things and the obstacle records from
 * one run of the rules, and leaves a body its way.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { cubeFaceUvToDirection } from '../src/core/coords';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import { tileKey, tileKeyString, tileSampleDirection } from '../src/core/tiles';
import { TILE_BORDER, TILE_STRIDE, TILE_TEXELS } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { PLANET_RADIUS } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { buildModel } from '../src/render/common/models/builder';
import { MODEL_SPECS } from '../src/render/common/models/library';
import { coverGround, placementGround } from '../src/render/common/terrain/placementGround';
import type { MeshOptions } from '../src/render/common/terrain/tileMesh';
import { FLOOR_KIT, GROUND_KIT } from '../src/render/world/ground/coverKit';
import {
  COVER_FLOATS,
  placeCoverChunk,
  RUN,
  runsOf,
} from '../src/render/world/ground/groundCoverLayer';
import { Biome } from '../src/world/biomes';
import { canopySeed } from '../src/world/canopy';
import {
  FLOOR_HEIGHT,
  FLOOR_KINDS,
  FLOOR_PIECES,
  floorMix,
  floorPattern,
  floorSeed,
  pieceWeights,
} from '../src/world/forestFloor';
import type { FloorKind } from '../src/world/forestFloor';
import { NO_LAKE } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';
import { COVER_OBSTACLES, coverSource, ObstacleField, plantedFloor } from '../src/world/obstacles';
import type { Solid } from '../src/world/obstacles';
import { modelShapes } from '../src/world/obstacles/shapes';
import { OBSTACLE } from '../src/world/obstacles/solids';
import { COVER_TILE_LEVEL } from '../src/world/placement/cover';
import { feetOf, floorPlanter, PIECE } from '../src/world/placement/floor';
import type { FloorContext, FloorPiece } from '../src/world/placement/floor';
import {
  INSTANCE_FLOATS,
  plantTrees,
  treeDataTile,
  TREE_SPLIT,
} from '../src/world/placement/trees';
import { FallenGiants } from '../src/world/placement/giants';
import { TrunkSites } from '../src/world/placement/trunkSites';
import { CubeGrid } from '../src/core/cubeGrid';
import { InfraScene } from '../src/render/world/infra/infraScene';
import { localFrame } from '../src/world/edits/frame';
import { packAlignments } from '../src/world/networks/alignments';
import { CLASS_KEYS, NETWORK } from '../src/world/networks/link';
import { FORMATION_HALF_WIDTH } from '../src/world/networks/pieces';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { buildWorld } from '../src/world/worldBuild';
import { linkOf } from './madeWorld';
import { crosses, floorBody, leaves, offsetFrom } from './floorWalk';

const R = PLANET_RADIUS;
const SEED = 7;
const opts: MeshOptions = {
  radius: R,
  reliefScale: 0.157,
  mode: 'biome',
  detail: new Noise3(rng(1, 'test-detail')),
};
const t = tileKey(4, COVER_TILE_LEVEL, 300, 280);

/** A wood over rolling ground: slopes to 1 in 4, `forest` its density. */
function data(k: TileKey, forest = 0.9): TileData {
  const n = TILE_STRIDE * TILE_STRIDE;
  const height = new Float32Array(n);
  const material = new Uint32Array(n);
  for (let y = -TILE_BORDER; y <= TILE_TEXELS + TILE_BORDER; y++)
    for (let x = -TILE_BORDER; x <= TILE_TEXELS + TILE_BORDER; x++) {
      const i = (y + TILE_BORDER) * TILE_STRIDE + x + TILE_BORDER;
      height[i] = 300 + 14 * Math.sin(x / 1.9) + 11 * Math.sin(y / 2.3 + x / 5);
      material[i] = Biome.TemperateForest | (Math.round(forest * 255) << 24);
    }
  return {
    key: k,
    height,
    material,
    lake: new Float32Array(n).fill(NO_LAKE),
    minHeight: 270,
    maxHeight: 330,
  };
}

const wood = data(treeDataTile(t));
/** A road across the tile, 5 m to either side of its line of constant v, and a wall of its clearing. */
const roadV = (t.y + 0.44) / 512;
const line = (u: number) => cubeFaceUvToDirection(t.face, u, roadV);
const uOf = (d: Readonly<Vec3d>) => (Math.atan2(d.x, d.z) / (Math.PI / 2) + 0.5) as number;
const gapToRoad = (d: Readonly<Vec3d>) => {
  let lo = uOf(d) - 0.002;
  let hi = uOf(d) + 0.002;
  for (let i = 0; i < 40; i++) {
    const [a, b] = [lo + (hi - lo) / 3, hi - (hi - lo) / 3];
    if (line(a).distanceTo(d) < line(b).distanceTo(d)) hi = b;
    else lo = a;
  }
  return line((lo + hi) / 2).distanceTo(d) * R;
};
const ctx = {
  climate: (_d: Readonly<Vec3d>, out: Float32Array) => {
    out.set([10, 9, 0.8, 100]);
    return out;
  },
  clear: (d: Readonly<Vec3d>, extra = 0) => gapToRoad(d) < 5 + extra,
  fieldSeed: canopySeed(SEED),
};
const floor = (): FloorContext => ({ ...ctx, trunks: new TrunkSites(SEED, R) });

interface Put {
  kind: FloorKind;
  p: Vec3d;
  h: number;
  scale: number;
  angle: number;
  lean: readonly [number, number];
}
/** Chunks of the tile's middle, placed headless. */
function place(cells: readonly [number, number][], from = wood, giants?: FallenGiants) {
  const items: Put[] = [];
  const pieces: FloorPiece[] = [];
  for (const [i, j] of cells) {
    const it = floorPlanter(
      coverGround(t, from, opts),
      { i, j },
      floorSeed(SEED),
      { ...floor(), giants, note: (p) => pieces.push(p) },
      (item, p, h) =>
        items.push({
          kind: item.kind,
          p: p.clone(),
          h,
          scale: item.scale,
          angle: item.angle,
          lean: item.lean ?? [0, 0],
        }),
    );
    while (!it.next().done);
  }
  return { items, pieces };
}
const ALL = Array.from({ length: 36 }, (_, k): [number, number] => [
  1 + (k % 6),
  1 + Math.floor(k / 6),
]);

/** The trunks' feet over the tile. */
function trunks(giants?: FallenGiants): Vec3d[] {
  const out: Vec3d[] = [];
  for (let i = 0; i < TREE_SPLIT; i++)
    for (let j = 0; j < TREE_SPLIT; j++)
      for (const [key, l] of plantTrees(
        placementGround(t, wood, opts),
        SEED,
        { ...ctx, giants },
        { i, j },
      ).lists) {
        if (key.startsWith('tree-shrub')) continue;
        for (let o = 0; o < l.length; o += INSTANCE_FLOATS)
          out.push(new Vec3d(l[o + 3]!, l[o + 4]!, l[o + 5]!).normalize());
      }
  return out;
}

describe('the forest floor on its own', () => {
  it('knows its models: their heights, and what each blocks', () => {
    for (const kind of FLOOR_KINDS) {
      const { position } = buildModel(MODEL_SPECS[kind]!);
      let top = 0;
      for (let k = 1; k < position.length; k += 3) top = Math.max(top, position[k]!);
      expect(Math.abs(FLOOR_HEIGHT[kind] / top - 1), `${kind}: ${top}`).toBeLessThan(0.08);
      // Every kind with ground of its own is one a body meets, and the other way round.
      const met = (COVER_OBSTACLES as readonly string[]).includes(kind);
      expect(feetOf(kind).length > 0, kind).toBe(met);
      expect(FLOOR_KIT.range[kind], kind).toBeGreaterThan(0);
    }
    // A stump of a ring is low enough to step on.
    const stump = Math.max(...modelShapes('floor-stump').map((s) => s.y1));
    expect(stump * 1.1).toBeLessThan(OBSTACLE.step);
  });

  it('blocks a lying trunk in boxes that taper with it', () => {
    for (const kind of ['floor-giant-fir', 'floor-giant-broad'] as const) {
      // Its stem: the boxes lying along x, from the root plate to the thin end.
      const stem = modelShapes(kind)
        .filter((s) => s.group === 'bark' && s.halfLength > 0.6 && Math.abs(Math.sin(s.yaw)) < 0.4)
        .sort((a, b) => a.x - b.x);
      expect(stem.length, kind).toBeGreaterThanOrEqual(3);
      const wide = stem.map((s) => s.halfWidth);
      if (wide[0]! < wide.at(-1)!) wide.reverse();
      for (let i = 1; i < wide.length; i++)
        // The broadleaf's stem forks into two limbs: each box is thinner than the stem's foot.
        expect(wide[i]!, `${kind} ${i}`).toBeLessThan(
          kind === 'floor-giant-fir' ? wide[i - 1]! : wide[0]!,
        );
      expect(wide.at(-1)!).toBeLessThan(0.75 * wide[0]!);
      // The disc of earth on edge at its foot, 2.4 to 3.6 times as wide as the stem and thin; the
      // roots on it only dress it.
      const disc = modelShapes(kind).find((s) => s.group === 'earth')!;
      const trunk = stem.find((s) => s.x > disc.x + 3)!;
      expect(disc.halfWidth / trunk.halfWidth, kind).toBeGreaterThan(2.4);
      expect(disc.halfWidth / trunk.halfWidth, kind).toBeLessThan(3.6);
      expect(disc.halfLength, kind).toBeLessThan(0.25 * disc.halfWidth);
      expect(modelShapes(kind).filter((s) => s.group === 'root').length, kind).toBe(1);
    }
  });

  it('gives different woods different floors', () => {
    const p = floorPattern(R, 0, 0, 5);
    const site = { moisture: 0.9, meanT: 8, conifer: 0, tropical: 0, steep: 0, hollow: 0 };
    const beds = { ...p, bed: 0.4, spot: 0.4, drift: 0, kin: -0.4 };
    const wet = floorMix(site, beds);
    const dry = floorMix({ ...site, moisture: 0.3, conifer: 1 }, beds);
    expect(wet['floor-fern']!).toBeGreaterThan(2);
    expect(dry['floor-fern']!).toBeLessThan(0.2);
    expect(dry['floor-moss']!).toBeLessThan(0.1);
    // And one wet wood is not the next.
    const moss = floorMix(site, { ...beds, kin: 0.4 });
    expect(moss['floor-fern']!).toBeLessThan(0.4 * wet['floor-fern']!);
    expect(moss['floor-moss']!).toBeGreaterThan(2 * wet['floor-moss']!);
    // Boulders where the ground rises over the place, ferns in a hollow, neither on a level.
    const flat = { ...site, above: 0, bowl: 0 };
    const plain = { ...p, rock: -1, old: 0 };
    const level = pieceWeights(flat, plain);
    expect(level.hollow).toBe(0);
    expect(level.boulders).toBe(0);
    expect(pieceWeights({ ...flat, above: 0.4 }, plain).boulders).toBeGreaterThan(1.5);
    expect(pieceWeights({ ...flat, bowl: 1.5 }, plain).hollow).toBeGreaterThan(2);
  });
});

describe('the giants among the trees (WP-2.248c)', () => {
  it('lie where the trees gave way, and move no other tree', () => {
    const giants = new FallenGiants(SEED, R);
    const before = trunks();
    const after = trunks(giants);
    const at = (d: Readonly<Vec3d>) => `${d.x},${d.y},${d.z}`;
    const kept = new Set(after.map(at));
    const gone = before.filter((d) => !kept.has(at(d)));
    // Every tree left stands where it stood; the ones gone stood in a giant.
    expect(after.length + gone.length).toBe(before.length);
    for (const d of gone) expect(giants.over(d)).toBe(true);
    expect(gone.length).toBeGreaterThan(4);
    expect(gone.length / before.length).toBeLessThan(0.02);

    const { pieces } = place(ALL, wood, giants);
    const lying = pieces.filter((p) => p.kind === 'giant');
    const glades = place(ALL).pieces.filter((p) => p.kind === 'giant');
    expect(lying.length).toBeGreaterThan(glades.length + 3);
    // No trunk stands in any of them, nor so near that a body is caught between.
    for (const g of lying) {
      const [t0, t1] = axes(g.at);
      const [ca, sa] = [Math.cos(g.angle), Math.sin(g.angle)];
      for (const d of after) {
        if (d.distanceTo(g.at) * R > 30) continue;
        const [a, b] = [d.dot(t0) * R, d.dot(t1) * R];
        const [x, z] = [a * ca + b * sa, a * sa - b * ca];
        for (const f of feetOf(g.main))
          expect(Math.hypot(f.x * g.scale - x, f.z * g.scale - z)).toBeGreaterThan(
            f.r * g.scale + PIECE.trunk + 0.9 * PIECE.lane,
          );
      }
    }
  });
});

/** The floor's axes at a piece. */
function axes(c: Readonly<Vec3d>): [Vec3d, Vec3d] {
  const t0 = c
    .clone()
    .cross(new Vec3d(0.0001, 1, 0.0002))
    .normalize();
  return [t0, c.clone().cross(t0)];
}

describe('the forest floor on the ground', () => {
  let all: ReturnType<typeof place>;
  let trees: Vec3d[];
  beforeAll(() => {
    all = place(ALL);
    trees = trunks();
  });

  it('is the same each time, whatever was placed before it', () => {
    const one = place([[3, 4]]);
    const two = place([
      [5, 1],
      [3, 4],
    ]);
    expect(one.items.length).toBeGreaterThan(200);
    expect(two.items.slice(-one.items.length)).toEqual(one.items);
    expect(two.pieces.slice(-one.pieces.length)).toEqual(one.pieces);
  });

  it('is nothing where there is no wood', () => {
    expect(place([[3, 4]], data(treeDataTile(t), 0.2)).items).toEqual([]);
  });

  it("draws the trees' sites again: every tree of the lattices stands on one", () => {
    const sites = new TrunkSites(SEED, R);
    const size = TILE_TEXELS * 512;
    let worst = 0;
    let seen = 0;
    for (const [i, j] of [
      [2.5, 2.5],
      [4.1, 3.9],
      [6, 6],
    ] as const) {
      const U = (t.x + i / 8) * TILE_TEXELS;
      const V = (t.y + j / 8) * TILE_TEXELS;
      const c = cubeFaceUvToDirection(t.face, U / size, V / size);
      const near: Vec3d[] = [];
      sites.forEachNear(t.face, U, V, 60, (u, v) =>
        near.push(cubeFaceUvToDirection(t.face, u / size, v / size)),
      );
      for (const d of trees) {
        if (d.distanceTo(c) * R > 150) continue;
        seen++;
        worst = Math.max(worst, Math.min(...near.map((s) => s.distanceTo(d) * R)));
      }
    }
    expect(seen).toBeGreaterThan(300);
    expect(worst).toBeLessThan(0.05);
  });

  it('sets its pieces apart, each kind somewhere, with open ground between', () => {
    const { pieces } = all;
    expect(pieces.length).toBeGreaterThan(30);
    const near = pieces.map((p) =>
      Math.min(...pieces.filter((o) => o !== p).map((o) => o.at.distanceTo(p.at) * R)),
    );
    // A piece may move `shift` off its place to find room.
    expect(Math.min(...near)).toBeGreaterThan(PIECE.apart - 2 * PIECE.shift);
    near.sort((a, b) => a - b);
    expect(near[near.length >> 1]!).toBeLessThan(110);
    const kinds = new Set(pieces.map((p) => p.kind));
    expect(kinds.size).toBeGreaterThanOrEqual(FLOOR_PIECES.length - 3);
  });

  it('keeps every solid thing off the trunks, the road and the slope it would slide on', () => {
    let logs = 0;
    for (const it of all.items) {
      const feet = feetOf(it.kind);
      if (feet.length === 0) {
        expect(gapToRoad(it.p)).toBeGreaterThan(5);
        continue;
      }
      expect(Math.abs(it.lean[0])).toBeLessThanOrEqual(PIECE.lean);
      logs++;
    }
    expect(logs).toBeGreaterThan(200);
    // By the records: whole shapes, not middles.
    const solids = records().filter((s) => s.top - s.base > 0.2);
    for (const s of solids) {
      const ends = s.halfLength > 0 ? [-1, -0.5, 0, 0.5, 1] : [0];
      for (const e of ends) {
        const p = s.at
          .clone()
          .addScaled(s.ax, (e * s.halfLength) / R)
          .normalize();
        const r = s.radius || s.halfWidth;
        expect(gapToRoad(p), s.what).toBeGreaterThan(5 + r);
      }
    }
  });

  it('lays branches, moss and cones along the ground, on every side of a slope', () => {
    const ground = coverGround(t, wood, opts);
    const AXIS = new Vec3d(0.0001, 1, 0.0002);
    let steep = 0;
    let level = 0;
    let laid = 0;
    let lying = 0;
    for (const it of all.items) {
      if (!['floor-branch', 'floor-moss', 'floor-cones'].includes(it.kind)) continue;
      lying++;
      if (Math.hypot(...it.lean) > 0.2) steep++;
      // The model's frame at its place, as it is drawn.
      const t0 = it.p.clone().cross(AXIS).normalize();
      const t1 = it.p.clone().cross(t0);
      const [ca, sa] = [Math.cos(it.angle), Math.sin(it.angle)];
      const ax = t0.clone().scale(ca).addScaled(t1, sa);
      const az = t0.clone().scale(sa).addScaled(t1, -ca);
      const far = 0.6 * it.scale;
      for (const [x, z] of [
        [far, 0],
        [-far, 0],
        [0, far],
        [0, -far],
      ] as const) // prettier-ignore
      {
        const q = it.p
          .clone()
          .addScaled(ax, x / R)
          .addScaled(az, z / R)
          .normalize();
        const h = ground.facet(q);
        laid += Math.abs(it.h + it.lean[0] * x + it.lean[1] * z - h);
        level += Math.abs(it.h - h);
      }
    }
    expect(lying).toBeGreaterThan(500);
    expect(steep).toBeGreaterThan(100);
    // Within a finger's breadth on average, where they stood off a hand's when they lay level.
    expect(laid / lying / 4).toBeLessThan(0.02);
    expect(level).toBeGreaterThan(5 * laid);
  });

  /** The records of the floor round the tile's middle, from the rules run headless. */
  function records(reach = 350): Solid[] {
    const field = new ObstacleField({ radius: R, sources: [headless()], reach: reach + 20 });
    field.follow({ spot: middle });
    field.settle();
    const out: Solid[] = [];
    field.forEachNear(middle, reach, (s) => out.push(s));
    return out;
  }
  const middle = cubeFaceUvToDirection(t.face, (t.x + 0.5) / 512, (t.y + 0.5) / 512);
  const groundOf = (k: TileKey) =>
    tileKeyString(k) === tileKeyString(t) ? coverGround(k, wood, opts) : null;
  const headless = () => plantedFloor(groundOf, floorSeed(SEED), floor());

  it('gives the picture and the obstacles from one record', () => {
    const chunks = new Map<string, ReturnType<typeof placeCoverChunk>>();
    const planter = FLOOR_KIT.planter(SEED, R);
    const drawn = coverSource((k, i, j) => {
      if (tileKeyString(k) !== tileKeyString(t)) return null;
      const id = `${i}/${j}`;
      let c = chunks.get(id);
      if (!c)
        chunks.set(
          id,
          (c = placeCoverChunk(k, { i, j }, wood, opts, floorSeed(SEED), ctx, planter)),
        );
      return c;
    }, COVER_FLOATS);
    const field = new ObstacleField({ radius: R, sources: [drawn], reach: 270 });
    field.follow({ spot: middle });
    field.settle();
    const fed: Solid[] = [];
    field.forEachNear(middle, 250, (s) => fed.push(s));
    const own = records(250);
    expect(fed.length).toBeGreaterThan(100);
    const key = (s: Solid) => [s.at.x * R, s.at.y * R, s.at.z * R] as const;
    const sort = (l: Solid[]) =>
      [...l].sort((a, b) => key(a)[0] - key(b)[0] || key(a)[1] - key(b)[1] || a.top - b.top);
    const [a, b] = [sort(fed), sort(own)];
    expect(a.length).toBe(b.length);
    a.forEach((s, i) => {
      expect(s.what).toBe(b[i]!.what);
      expect(s.at.distanceTo(b[i]!.at) * R).toBeLessThan(2e-3);
      expect(Math.abs(s.top - b[i]!.top)).toBeLessThan(2e-3);
    });
    // Each drawn solid thing has its record over its foot.
    let things = 0;
    for (const c of chunks.values())
      for (const kind of COVER_OBSTACLES) {
        const l = c.lists.get(kind) ?? [];
        for (let o = 0; o < l.length; o += COVER_FLOATS) {
          const foot = new Vec3d(
            c.origin.x + l[o]!,
            c.origin.y + l[o + 1]!,
            c.origin.z + l[o + 2]!,
          ).normalize();
          if (foot.distanceTo(middle) * R > 230) continue;
          const scale = l[o + 9]!;
          const shapes = modelShapes(kind).filter((s) => s.y1 * scale >= OBSTACLE.trace);
          if (shapes.length === 0) continue;
          things++;
          const wide = Math.max(...shapes.map((s) => Math.hypot(s.x, s.z) + s.halfLength + s.r));
          expect(
            fed.some((s) => s.at.distanceTo(foot) * R < wide * scale + 0.1),
            kind,
          ).toBe(true);
        }
      }
    expect(things).toBeGreaterThan(50);
  });

  it('fills by runs of items whose spheres hold every one, at any exaggeration', () => {
    const c = placeCoverChunk(
      t,
      { i: 3, j: 4 },
      wood,
      opts,
      floorSeed(SEED),
      ctx,
      FLOOR_KIT.planter(SEED, R),
    );
    for (const l of c.lists.values()) {
      const runs = runsOf(l);
      const items = l.length / COVER_FLOATS;
      expect(runs.length / 8).toBe(Math.ceil(items / RUN));
      for (let i = 0; i < items; i++)
        for (const ex of [1, 3]) {
          const [o, w] = [i * COVER_FLOATS, Math.floor(i / RUN) * 8];
          const off = (q: number) =>
            l[o + q]! + ex * l[o + q + 3]! - runs[w + q]! - ex * runs[w + q + 3]!;
          expect(Math.hypot(off(0), off(1), off(2))).toBeLessThan(
            runs[w + 6]! + ex * runs[w + 7]! + 0.01,
          );
        }
    }
  });

  it('lets a body cross the wood and leave every piece', () => {
    const field = new ObstacleField({
      radius: R,
      sources: [headless()],
      reach: 420,
    });
    field.follow({ spot: middle });
    field.settle();
    const facet = coverGround(t, wood, opts).facet;
    const body = floorBody(R, { height: (d) => facet(d) }, field);
    let ways = 0;
    for (let k = 0; k < 10; k++) {
      const a = (k * Math.PI) / 5;
      const from = offsetFrom(middle, 160 * Math.sin(a), 160 * Math.cos(a), R);
      const to = offsetFrom(middle, -160 * Math.sin(a + 0.3), -160 * Math.cos(a + 0.3), R);
      const way = crosses(body, R, from, to);
      expect(way, `way ${k}`).not.toBeNull();
      expect(way!, `way ${k}`).toBeLessThan(1.8);
      ways++;
    }
    expect(ways).toBe(10);
    const near = all.pieces.filter((p) => p.at.distanceTo(middle) * R < 300);
    expect(near.length).toBeGreaterThan(10);
    for (const p of near)
      for (let q = 0; q < 6; q++) {
        const from = offsetFrom(p.at, 4 * Math.sin(q), 4 * Math.cos(q), R);
        expect(leaves(body, R, from), `${p.kind} from ${q}`).toBe(true);
      }
  });

  it('keeps every shape off roads, tracks, footpaths, game trails and trails laid later', () => {
    // A way of each kind across the wood, 130 m apart, and one walked after the world was shown.
    const { east, north } = localFrame(middle);
    const at = (x: number, y: number) =>
      middle
        .clone()
        .addScaled(east, x / R)
        .addScaled(north, y / R)
        .normalize();
    const winding = (y: number) =>
      Array.from({ length: 71 }, (_, i) => at(-700 + i * 20, y + 30 * Math.sin(i / 5)));
    const ways = [
      { y: -390, cls: 'main', network: NETWORK.Road },
      { y: -260, cls: 'local', network: NETWORK.Road },
      { y: -130, cls: 'track', network: NETWORK.Track },
      { y: 0, cls: 'footpath', network: NETWORK.Path },
      { y: 130, cls: 'trail', network: NETWORK.Path },
    ] as const;
    const scene = new InfraScene(
      buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: 7 }, { grid: new CubeGrid(64) }).graph,
      R,
      packAlignments(
        ways.map((w, id) => {
          const l = linkOf(winding(w.y), undefined, { network: w.network, id, line: id });
          l.cls.fill(CLASS_KEYS.indexOf(w.cls));
          return l;
        }),
        R,
        { ms: 0, tiles: 0 },
      ),
    );
    const late = winding(260);
    scene.addWalks([
      { points: Float64Array.from(late.flatMap((d) => [d.x, d.y, d.z])), soft: new Uint8Array(71) },
    ]);
    const lines = [
      ...ways.map((w) => ({
        name: w.cls as string,
        half: FORMATION_HALF_WIDTH[w.cls],
        of: winding(w.y),
      })),
      { name: 'peak trail', half: FORMATION_HALF_WIDTH.trail, of: late },
    ];
    const field = new ObstacleField({
      radius: R,
      sources: [
        plantedFloor(groundOf, floorSeed(SEED), {
          ...floor(),
          clear: (d, extra = 0, cover) => scene.isClear(d, false, extra, cover),
          clearNear: (c, reach) => scene.clearTester(c, reach),
        }),
      ],
      reach: 420,
    });
    field.follow({ spot: middle });
    field.settle();
    const near = new Map(lines.map((l) => [l.name, Infinity]));
    let seen = 0;
    field.forEachNear(middle, 400, (s) => {
      seen++;
      const shape = s.halfLength > 0 ? [-1, -0.5, 0, 0.5, 1] : [0];
      for (const l of lines)
        for (const e of shape) {
          const p = s.at
            .clone()
            .addScaled(s.ax, (e * s.halfLength) / R)
            .normalize();
          let gap = Infinity;
          for (let i = 1; i < l.of.length; i++) {
            const a = l.of[i - 1]!;
            const ab = l.of[i]!.clone().sub(a);
            const u = Math.min(1, Math.max(0, p.clone().sub(a).dot(ab) / ab.dot(ab)));
            gap = Math.min(gap, a.clone().addScaled(ab, u).distanceTo(p) * R);
          }
          gap -= (s.radius || s.halfWidth) + l.half;
          near.set(l.name, Math.min(near.get(l.name)!, gap));
        }
    });
    expect(seen).toBeGreaterThan(300);
    for (const [name, gap] of near) {
      expect(gap, name).toBeGreaterThan(0.2);
      // And the wood closes in on it: it is a way through the floor, not a bare strip.
      expect(gap, name).toBeLessThan(25);
    }
  });

  it('leaves the ground cover as it was: two kits, apart', () => {
    expect(GROUND_KIT.kinds.some((k) => k.startsWith('floor-'))).toBe(false);
    const d = new Vec3d();
    tileSampleDirection(t, 0, 0, d);
    // In the closed wood the open land's cover places nothing: all that lies there is the floor's.
    const c = placeCoverChunk(t, { i: 3, j: 4 }, wood, opts, 7, { ...ctx, clear: undefined });
    expect([...c.lists.values()].reduce((n, l) => n + l.length, 0)).toBe(0);
  });
});
