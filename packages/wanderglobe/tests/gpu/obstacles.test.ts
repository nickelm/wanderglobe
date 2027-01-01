/**
 * The obstacle records against the drawn placement on seed 1983 (WP-2.119, D-557): within 200 m of
 * the three forest views (WP-2.50) and on a rocky slope, every tree and rock the renderer places
 * has its record where it stands, as high and as wide, and no record stands without one. The
 * records are made both ways: from the renderer's own lists, as the world view feeds them, and by
 * running the placement rules headless. The ground is the GPU synthesizer's with the fine relief
 * (WP-2.145) on it, on both sides, and a road across each view that the edits grade and the plants
 * keep off; what is drawn also stands on the ground the headless `WorldQuery` answers with.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { latLonToDirection } from '../../src/core/coords';
import { Noise3 } from '../../src/core/noise';
import { rng } from '../../src/core/rng';
import { tileForDirection, tileKeyString } from '../../src/core/tiles';
import type { TileKey } from '../../src/core/tiles';
import { Vec3d } from '../../src/core/vec3d';
import { ClimateTexture } from '../../src/render/common/climateTexture';
import { coverGround, placementGround } from '../../src/render/common/terrain/placementGround';
import type { MeshOptions } from '../../src/render/common/terrain/tileMesh';
import { makeZoneShift } from '../../src/render/common/zoneLook';
import { placeTrees, treeDataTile } from '../../src/render/world/forest/forestLayer';
import { COVER_PLACEMENT } from '../../src/render/world/ground/coverPaint';
import { COVER_FLOATS, placeCoverChunk } from '../../src/render/world/ground/groundCoverLayer';
import { canopySeed } from '../../src/world/canopy';
import { COARSE_RESOLUTION } from '../../src/world/coarsePass';
import { CORRIDOR_BANKS, localFrame, terrainEditsFor } from '../../src/world/edits';
import { finishWorld } from '../../src/world/finishWorld';
import { buildGlobalWorld } from '../../src/world/globalPipeline';
import { TileSynthesizer, tileSettlements } from '../../src/world/gpu/tileSynth';
import type { TileData } from '../../src/world/gpu/tileSynth';
import { coverSeed } from '../../src/world/groundCover';
import { drawnGroundSampler, renderDetailNoise } from '../../src/world/networks/fineGround';
import {
  COVER_OBSTACLES,
  coverSource,
  ObstacleField,
  plantedCover,
  plantedTrees,
  treeSource,
} from '../../src/world/obstacles';
import type { Solid } from '../../src/world/obstacles';
import { modelShapes } from '../../src/world/obstacles/shapes';
import { OBSTACLE, trunkOf } from '../../src/world/obstacles/solids';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../../src/world/params';
import { INSTANCE_FLOATS } from '../../src/world/placement/trees';
import type { TreeContext, TreeInstances, TreeKind } from '../../src/world/placement/trees';
import { riverStretches } from '../../src/world/placement/rivers';
import type { CoverContext } from '../../src/world/placement/cover';
import { RiverIndex } from '../../src/world/riverIndex';
import { WorldQuery, tileGround } from '../../src/world/query';
import { fineReliefOf } from '../../src/world/fineRelief';
import type { FineRelief } from '../../src/world/fineRelief';
import { buildWorld } from '../../src/world/worldBuild';
import { zoneSettlements } from '../../src/world/zones';
import { testGpu } from './device';

const gpu = await testGpu();
const params = { ...DEFAULT_PLANET_PARAMS, seed: '1983' };
const R = params.radius;
/** How far round a view the two are compared (m): the mesh band. */
const REACH = 200;

/** The forest views' poses (`tools/forestViews.preview.ts`) and a 24° mountainside strewn with rocks. */
const VIEWS: Record<string, [lat: number, lon: number]> = {
  'forest floor': [-0.258858852152242, -0.786932144185334],
  'forest edge': [-0.8123397492418689, 2.1594149146578987],
  'forest vista': [-0.8792187097220208, -2.1824103650137054],
  'rocky slope': [0.3872042054957993, -2.8884677707693114],
};

/** A thing the renderer draws: where it stands, how high, and its record's radius (m). */
interface Drawn {
  what: string;
  at: Vec3d;
  h: number;
  wide: number;
}

describe.skipIf(!gpu)('the obstacle records and the drawn placement (GPU)', () => {
  const tiles = new Map<string, TileData>();
  const dataOf = (t: TileKey) => tiles.get(tileKeyString(treeDataTile(t)));
  let opts: MeshOptions;
  let trees: TreeContext;
  let cover: CoverContext;
  /** The headless ground, with the fine relief and without it. */
  let world: WorldQuery;
  let flat: WorldQuery;

  beforeAll(async () => {
    const built = buildWorld(params, { resolution: COARSE_RESOLUTION });
    const g = await buildGlobalWorld(gpu!, params, built.world, {
      n: DEFAULT_GLOBAL_RESOLUTION,
      finish: async (input) => finishWorld({ ...input, settlements: zoneSettlements(built.graph) }),
    });
    const f = g.finish;
    const rivers = new RiverIndex(f.rivers, {
      height: g.height,
      radius: R,
      lakeDepth: f.drainage.lakeDepth,
      channels: f.channels,
    });
    const synth = new TileSynthesizer(g.grid, {
      seed: params.seed,
      reliefScale: params.reliefScale,
      radius: R,
      biome: f.biome,
      lakeDepth: f.drainage.lakeDepth,
      height: g.height,
      forest: f.forest,
      treeline: f.treeline,
      windEast: built.world.maps.windEast,
      windNorth: built.world.maps.windNorth,
      lithology: f.lithology,
      geology: g.geology,
      province: f.province,
      basinCell: f.drainage.basinCell,
      basinLevel: f.drainage.basinLevel,
      index: rivers,
      settlements: tileSettlements(built.graph.settlements),
    });
    const poses = Object.values(VIEWS).map(([lat, lon]) => latLonToDirection(lat, lon));
    for (const p of poses) {
      const { east, north } = localFrame(p);
      for (const e of [-1500, 0, 1500])
        for (const n of [-1500, 0, 1500]) {
          const d = p
            .clone()
            .addScaled(east, e / R)
            .addScaled(north, n / R)
            .normalize();
          const k = tileForDirection(d, 6);
          if (tiles.has(tileKeyString(k))) continue;
          const [t] = await synth.generate([k]);
          tiles.set(tileKeyString(k), t!);
        }
    }
    // A road past each view, 60 m to its north, cut a little into the ground.
    const plain = new Map([...tiles].map(([k, t]) => [k, t.height]));
    const ground = drawnGroundSampler(plain, R, renderDetailNoise(params.seed));
    const roads = poses.map((p) => {
      const { east, north } = localFrame(p);
      return Array.from({ length: 41 }, (_, i) =>
        p
          .clone()
          .addScaled(east, ((i - 20) * 15) / R)
          .addScaled(north, 60 / R)
          .normalize(),
      );
    });
    const edits = terrainEditsFor({
      radius: R,
      channels: rivers,
      corridors: roads.map((r) => ({
        points: Float64Array.from(r.flatMap((d) => [d.x, d.y, d.z])),
        elevation: Float64Array.from(r, (d) => ground.height(d) - 1),
        halfWidth: 4.5,
        ...CORRIDOR_BANKS,
        reach: 30,
        priority: 2,
      })),
    });
    const fineRelief = fineReliefOf({
      seed: params.seed,
      radius: R,
      geology: g.geology,
      maps: built.world.maps,
      mapsN: built.world.info.resolution,
      settlements: built.graph.settlements,
    });
    const groundWith = (relief: FineRelief | null) =>
      new WorldQuery({
        radius: R,
        ground: tileGround({
          radius: R,
          seed: params.seed,
          edits,
          fineRelief: relief,
          tile: (k) => tiles.get(tileKeyString(k)),
        }),
      });
    world = groundWith(fineRelief);
    flat = groundWith(null);
    opts = {
      fineRelief,
      radius: R,
      reliefScale: params.reliefScale,
      mode: 'biome',
      detail: new Noise3(rng(params.seed, 'render-detail')),
      lakeShore: true,
      edits,
      zoneShift: makeZoneShift(f.zones!, g.n),
    };
    const climate = new ClimateTexture();
    climate.setWorld(built.world);
    const clear = (d: Readonly<Vec3d>, extra = 0) =>
      roads.some((r) => r.some((p) => p.distanceTo(d) * R < 9 + extra));
    const common = {
      climate: (d: Readonly<Vec3d>, out: Float32Array) => climate.sampleAt(d, out),
      clear,
      habitability: () => 0.3,
      rivers: (k: TileKey) => riverStretches(rivers, k, R),
    };
    trees = common;
    cover = {
      ...common,
      fieldSeed: canopySeed(params.seed),
      understory: COVER_PLACEMENT.more,
    };
  }, 1_800_000);

  /** The renderer's own placement, kept as its layers keep it. */
  const drawnLists = () => {
    const t = new Map<string, TreeInstances>();
    const c = new Map<string, ReturnType<typeof placeCoverChunk>>();
    return {
      t,
      c,
      sources: [
        treeSource((tile, i, j) => {
          const id = `${tileKeyString(tile)}/${i}${j}`;
          if (!t.has(id))
            t.set(id, placeTrees(tile, dataOf(tile)!, opts, params.seed, trees, { i, j }));
          return t.get(id)!;
        }),
        coverSource((tile, i, j) => {
          const id = `${tileKeyString(tile)}/${i}/${j}`;
          if (!c.has(id))
            c.set(
              id,
              placeCoverChunk(tile, { i, j }, dataOf(tile)!, opts, coverSeed(params.seed), cover),
            );
          return c.get(id)!;
        }, COVER_FLOATS),
      ],
    };
  };

  it.each(Object.entries(VIEWS))(
    'agree on every tree and rock round the %s',
    (name, [lat, lon]) => {
      const spot = latLonToDirection(lat, lon);
      const lists = drawnLists();
      const headless = [
        plantedTrees(
          (t) => (dataOf(t) ? placementGround(t, dataOf(t)!, opts) : null),
          params.seed,
          trees,
        ),
        plantedCover(
          (t) => (dataOf(t) ? coverGround(t, dataOf(t)!, opts) : null),
          coverSeed(params.seed),
          cover,
        ),
      ];
      const recordsOf = (sources: typeof headless): Solid[] => {
        const f = new ObstacleField({ radius: R, sources, reach: REACH + 20 });
        f.follow({ spot });
        f.settle();
        expect(f.ready(spot)).toBe(true);
        const out: Solid[] = [];
        f.forEachNear(spot, REACH + 10, (s) => out.push(s));
        return out;
      };
      const fed = recordsOf(lists.sources);
      const own = recordsOf(headless);

      // What is drawn, read from the instances the renderer uploads.
      const drawn: Drawn[] = [];
      const foot = new Vec3d();
      let shrubs = 0;
      for (const { origin, lists: byKind } of lists.t.values())
        for (const [key, d] of byKind) {
          const kind = key.split('/')[0] as TreeKind;
          for (let o = 0; o < d.length; o += INSTANCE_FLOATS) {
            foot.set(origin.x + d[o]!, origin.y + d[o + 1]!, origin.z + d[o + 2]!).normalize();
            if (foot.distanceTo(spot) * R > REACH) continue;
            const shrub = kind === 'tree-shrub';
            if (shrub) shrubs++;
            const scale = d[o + 7]!;
            drawn.push({
              what: shrub ? 'shrub' : 'tree',
              at: foot.clone(),
              h: d[o + 6]!,
              wide: (shrub ? OBSTACLE.shrubRadius : trunkOf(kind)[0]!.r) * scale,
            });
          }
        }
      const standing = drawn.length - shrubs;
      for (const { origin, lists: byKind } of lists.c.values())
        for (const kind of COVER_OBSTACLES) {
          const d = byKind.get(kind) ?? new Float32Array(0);
          for (let o = 0; o < d.length; o += COVER_FLOATS) {
            foot.set(origin.x + d[o]!, origin.y + d[o + 1]!, origin.z + d[o + 2]!).normalize();
            if (foot.distanceTo(spot) * R > REACH) continue;
            const scale = d[o + 9]!;
            const main = modelShapes(kind)[0]!;
            if (main.y1 * scale < OBSTACLE.trace) continue;
            drawn.push({
              what: kind.includes('log') ? 'log' : kind.includes('stump') ? 'stump' : 'rock',
              at: foot.clone(),
              h: d[o + 3]! * foot.x + d[o + 4]! * foot.y + d[o + 5]! * foot.z,
              wide: (main.r || main.halfWidth) * scale,
            });
          }
        }
      console.log(
        `${name}: ${standing} trees, ${shrubs} shrubs, ${drawn.length - standing - shrubs} rocks and logs`,
      );
      expect(drawn.length).toBeGreaterThan(50);
      // The fine relief is in it: what is drawn stands on the headless ground that holds it, and
      // that ground differs from the one without it.
      const off = drawn.map((it) => Math.abs(it.h - world.ground(it.at)!.height));
      const band = drawn.map((it) =>
        Math.abs(world.ground(it.at)!.height - flat.ground(it.at)!.height),
      );
      const at = (v: number[], q: number) =>
        [...v].sort((a, b) => a - b)[Math.floor(q * (v.length - 1))]!;
      console.log(
        `${name}: feet off the headless ground ${at(off, 0.5).toFixed(3)} m median, ` +
          `${at(off, 0.95).toFixed(3)} at the 95th percentile, ${at(off, 1).toFixed(3)} at most; ` +
          `the fine relief there ${at(band, 0.5).toFixed(3)} median, ${at(band, 1).toFixed(3)} at most`,
      );
      expect(at(band, 1)).toBeGreaterThan(0.1);
      // Rocks and logs lie on the mesh's facets. A tree stands on the surface the facets cut across,
      // which on a wood's humps (WP-2.158) is some decimeters higher or lower: its trunk reaches
      // 0.9 m down, so it is never off by more than half of that. Its foot on the facets would cost
      // the placement of a dense wood 80% more.
      const lying = off.filter((_, i) => drawn[i]!.what !== 'tree' && drawn[i]!.what !== 'shrub');
      if (lying.length > 0) expect(at(lying, 0.95)).toBeLessThan(0.05);
      expect(at(off, 1)).toBeLessThan(0.45);

      for (const [which, records] of [
        ['fed', fed],
        ['headless', own],
      ] as const) {
        const free = new Set(records);
        let missing = 0;
        for (const it of drawn) {
          let found: Solid | null = null;
          for (const s of free) {
            if (s.what !== it.what || s.at.distanceTo(it.at) * R > 0.35) continue;
            if (Math.abs((s.radius || s.halfWidth) - it.wide) > 1e-3) continue;
            // Its base lies under the drawn foot and its top over it.
            if (s.base > it.h || s.top < it.h + 0.1) continue;
            found = s;
            break;
          }
          if (found) free.delete(found);
          else missing++;
        }
        expect(missing, `${which}: drawn without a record`).toBe(0);
        // The other way: every record belongs to something drawn (a slab's or a boulder's second part
        // stands beside its first).
        const astray = [...free].filter(
          (s) =>
            s.at.distanceTo(spot) * R < REACH - 3 &&
            !drawn.some((it) => it.what === s.what && it.at.distanceTo(s.at) * R < 3),
        );
        expect(astray.length, `${which}: a record without a thing drawn`).toBe(0);
        // A trunk may stand a hand's breadth off its foot, so the rim is left out.
        const spare = [...free].filter(
          (s) => s.what === 'tree' && s.at.distanceTo(spot) * R < REACH - 1,
        );
        expect(spare.length, `${which}: a trunk too many`).toBe(0);
      }
      // Both ways give the same records.
      const sorted = (l: Solid[]) =>
        l
          .map((s) => [s.what, s.at.x * R, s.at.y * R, s.at.z * R, s.top] as const)
          .sort((a, b) => a[1] - b[1] || a[2] - b[2] || a[3] - b[3]);
      const [a, b] = [sorted(fed), sorted(own)];
      expect(a.length).toBe(b.length);
      let apart = 0;
      for (const p of a)
        if (
          !b.some(
            (q) =>
              q[0] === p[0] &&
              Math.hypot(q[1] - p[1], q[2] - p[2], q[3] - p[3]) < 1e-3 &&
              Math.abs(q[4] - p[4]) < 1e-3,
          )
        )
          apart++;
      expect(apart).toBe(0);
    },
    600_000,
  );
});
