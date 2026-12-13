/**
 * The forest floors' study for WP-2.107 (P-041, D-348): measures, where the walker goes, the
 * spacing of the whole trees whose trunks will block once WP-2.33 adds collision classes —
 * the least gap between neighboring trunks, the counts of whole, crown-only and shrub trees,
 * and trees per square kilometer — before and after a lattice change (`CROWN_SPACING`,
 * `OPEN_SPACING` and their jitter bounds in `src/render/world/forest/forestLayer.ts`;
 * `CROWNS=` and `OPEN=` override them).
 *
 * Spots: the walk bench path's keys (`WALK`, default tools/bench/paths/walk.json: from a
 * village over open ground into closed forest) and the forest views' eyes (`FORESTS`,
 * default tools/out/wp250/forest-views.json from tools/forestViews.preview.ts: a floor deep
 * in closed forest, an edge, a hilltop vista). The placement is the wild one, as in
 * tools/treeViews.preview.ts: no clearings and no road rows (towns and roads clear trees in
 * the app), river woods included, so counts near a village are an upper bound.
 *
 * A placement's variant marks its loop: `crown` trees stand on the closed forest's lattice
 * (the interior, no trunk of their own in the placement record), `whole` trees in its edge
 * belts and everywhere else — the fringe, open land, groves, road rows and river woods.
 * Within the mesh band every tree draws its whole model, trunk and crown (D-283), so every
 * tall tree near the walker blocks once collision lands; gaps are measured over all of
 * them, and the two variants' gaps are reported apart (the closed forest's lattice, and
 * the rest).
 *
 *   npx vitest run --config vitest.tools.config.ts tools/forestFloors.preview.ts
 *
 * Env: SEED (1983), WALK, FORESTS, HALF (the window's radius, m; 500), MARGIN (100: gaps are
 * measured inside HALF − MARGIN, against every tree placed in the window), NEAR (the
 * nearest-neighbor search's reach, m; 100), TAG (labels the run; the crown spacing by
 * default), OUT (tools/out) → OUT/forest-floors-<seed>-<tag>.json.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { directionToCubeFace, latLonToDirection } from '../src/core/coords';
import type { CubeFace } from '../src/core/coords';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import { tileKey, tileKeyString } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { ClimateTexture } from '../src/render/common/climateTexture';
import { habitabilityAt } from '../src/render/common/habitabilityTexture';
import type { MeshOptions } from '../src/render/common/terrain/tileMesh';
import {
  CROWN_SPACING,
  GALLERY_SPACING,
  GROVE,
  INSTANCE_FLOATS,
  OPEN_SPACING,
  placeTrees,
  riverStretches,
  ROW_SPACING,
  TREE_SPLIT,
  TREE_TILE_LEVEL,
  treeDataTile,
} from '../src/render/world/forest/forestLayer';
import type { TreeContext } from '../src/render/world/forest/forestLayer';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { buildWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';

const env = process.env;
const HALF = Number(env.HALF ?? 500);
const MARGIN = Number(env.MARGIN ?? 100);
const NEAR = Number(env.NEAR ?? 100);
/** The kinds whose trunks block a walker; shrubs are the step class (WP-2.33). */
const TALL = new Set([
  'tree-fir',
  'tree-pine',
  'tree-oak',
  'tree-broadleaf',
  'tree-birch',
  'tree-poplar',
  'tree-acacia',
  'tree-dead',
]);

interface Tree {
  kind: string;
  variant: string;
  foot: Vec3d;
  within: boolean;
}

it('measures the forest floors the walker navigates', async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const out = env.OUT ?? join(import.meta.dirname, 'out');
  mkdirSync(out, { recursive: true });
  const seedName = env.SEED ?? '1983';
  const crownSpacing = Number(env.CROWNS) || CROWN_SPACING;
  const openSpacing = Number(env.OPEN) || OPEN_SPACING;
  const tag = env.TAG ?? `${crownSpacing}m`;
  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: seedName });
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  const R = params.radius;
  const { world, global } = await previewWorld(
    gpu,
    params,
    COARSE_RESOLUTION,
    Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION),
  );
  const h = global.height;
  const lake = global.finish.drainage.lakeDepth;
  const forest = global.finish.forest;
  const index = new RiverIndex(global.finish.rivers, {
    height: h,
    radius: R,
    lakeDepth: lake,
    channels: global.finish.channels,
  });
  const synth = new TileSynthesizer(global.grid, {
    seed: params.seed,
    reliefScale: params.reliefScale,
    radius: R,
    biome: global.finish.biome,
    lakeDepth: lake,
    height: h,
    forest,
    treeline: global.finish.treeline,
    // The prevailing wind of the climate stage, for the tree line's lee shelter (WP-2.108, D-559).
    windEast: world.maps.windEast,
    windNorth: world.maps.windNorth,
    lithology: global.finish.lithology!,
    geology: global.geology,
    province: global.finish.province!,
    basinCell: global.finish.drainage.basinCell,
    basinLevel: global.finish.drainage.basinLevel,
    index,
    settlements: tileSettlements(built.graph.settlements),
  });
  const climate = new ClimateTexture();
  climate.setWorld(world);
  climate.setValleyFloor(global.finish.display.valleyFloor ?? null, world.maps.height);
  const hab = built.graph.habitability;
  const coarseN = Math.round(Math.sqrt(hab.length / 6));
  const ctx: TreeContext = {
    climate: (d, o) => climate.sampleAt(d, o),
    habitability: (d) => habitabilityAt(hab, coarseN, d),
    rivers: (k) => riverStretches(index, k, R),
  };
  const opts: MeshOptions = {
    radius: R,
    reliefScale: params.reliefScale,
    mode: 'biome',
    detail: new Noise3(rng(params.seed, 'render-detail')),
    edits: null,
    crownSpacing,
    openSpacing,
  };

  // Spots: the walk path's keys, then the forest views' eyes.
  interface Spot {
    name: string;
    center: Vec3d;
  }
  const spots: Spot[] = [];
  const walkFile = env.WALK ?? join(import.meta.dirname, 'bench', 'paths', 'walk.json');
  if (existsSync(walkFile)) {
    const walk = JSON.parse(readFileSync(walkFile, 'utf8')) as {
      keys: { lat: number; lon: number }[];
    };
    walk.keys.forEach((k, i) =>
      spots.push({
        name: `walk-${`${i}`.padStart(2, '0')}`,
        center: latLonToDirection(k.lat, k.lon),
      }),
    );
  } else {
    console.log(`${walkFile} not found: the walk spots are skipped`);
  }
  const viewFile = env.FORESTS ?? join(import.meta.dirname, 'out', 'wp250', 'forest-views.json');
  if (existsSync(viewFile)) {
    for (const v of JSON.parse(readFileSync(viewFile, 'utf8')) as {
      kind: string;
      pose: { lat: number; lon: number };
    }[])
      spots.push({ name: v.kind, center: latLonToDirection(v.pose.lat, v.pose.lon) });
  } else {
    console.log(`${viewFile} not found: the forest views' spots are skipped`);
  }

  const tiles = new Map<string, TileData>();
  const dataTile = async (k: TileKey) => {
    const s = tileKeyString(k);
    if (!tiles.has(s)) for (const t of await synth.generate([k])) tiles.set(s, t);
    return tiles.get(s)!;
  };

  /** Every tree placed within HALF of `center`: kind, variant, foot, and whether inside the
   * margin (gaps are measured there, against every tree in the window). */
  const treesAround = async (center: Vec3d): Promise<Tree[]> => {
    const east = new Vec3d(0, 1, 0).cross(center).normalize();
    const north = center.clone().cross(east);
    const keys = new Map<string, { k: TileKey; i: number; j: number }>();
    const size = 1 << TREE_TILE_LEVEL;
    for (let y = -HALF; y <= HALF; y += 100)
      for (let x = -HALF; x <= HALF; x += 100) {
        const d = center
          .clone()
          .addScaled(east, x / R)
          .addScaled(north, y / R)
          .normalize();
        const uv = directionToCubeFace(d);
        const kx = Math.min(size - 1, Math.floor(uv.u * size));
        const ky = Math.min(size - 1, Math.floor(uv.v * size));
        const k = tileKey(uv.face as CubeFace, TREE_TILE_LEVEL, kx, ky);
        const i = Math.min(TREE_SPLIT - 1, Math.floor((uv.u * size - kx) * TREE_SPLIT));
        const j = Math.min(TREE_SPLIT - 1, Math.floor((uv.v * size - ky) * TREE_SPLIT));
        keys.set(`${tileKeyString(k)}/${i}${j}`, { k, i, j });
      }
    const trees: Tree[] = [];
    const dist = (d: Readonly<Vec3d>) => Math.acos(Math.min(1, d.dot(center))) * R;
    for (const { k, i, j } of keys.values()) {
      const data = await dataTile(treeDataTile(k));
      const p = placeTrees(k, data, opts, params.seed, ctx, { i, j });
      for (const [key, v] of p.lists) {
        const [kind, variant] = key.split('/') as [string, string];
        for (let o = 0; o < v.length; o += INSTANCE_FLOATS) {
          const foot = new Vec3d(
            p.origin.x + v[o]!,
            p.origin.y + v[o + 1]!,
            p.origin.z + v[o + 2]!,
          ).normalize();
          const within = dist(foot) < HALF - MARGIN;
          trees.push({ kind, variant, foot, within });
        }
      }
    }
    return trees;
  };

  // A grid over the trees for neighbor queries (cells of 50 m in a local frame).
  const gridOf = (trees: Tree[], center: Vec3d) => {
    const east = new Vec3d(0, 1, 0).cross(center).normalize();
    const north = center.clone().cross(east);
    const dist = (a: Readonly<Vec3d>, b: Readonly<Vec3d>) => Math.acos(Math.min(1, a.dot(b))) * R;
    const cell = 50;
    const at = (d: Readonly<Vec3d>) => [
      Math.floor((d.dot(east) * R) / cell),
      Math.floor((d.dot(north) * R) / cell),
    ];
    const map = new Map<string, Tree[]>();
    for (const t of trees) {
      const [x, y] = at(t.foot);
      const s = `${x},${y}`;
      if (!map.has(s)) map.set(s, []);
      map.get(s)!.push(t);
    }
    return (d: Readonly<Vec3d>, r: number): Tree[] => {
      const [x, y] = at(d);
      const reach = Math.ceil(r / cell);
      const outList: Tree[] = [];
      for (let dy = -reach; dy <= reach; dy++)
        for (let dx = -reach; dx <= reach; dx++)
          for (const t of map.get(`${x + dx},${y + dy}`) ?? [])
            if (dist(t.foot, d) <= r) outList.push(t);
      return outList;
    };
  };

  const percentile = (gaps: number[], q: number): number => {
    if (gaps.length === 0) return NaN;
    const s = [...gaps].sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.floor(q * s.length))]!;
  };
  const areaKm2 = (Math.PI * (HALF - MARGIN) ** 2) / 1e6;

  const rows: Record<string, unknown>[] = [];
  const dist = (a: Readonly<Vec3d>, b: Readonly<Vec3d>) => Math.acos(Math.min(1, a.dot(b))) * R;
  for (const spot of spots) {
    const trees = await treesAround(spot.center);
    const near = gridOf(trees, spot.center);
    const within = trees.filter((t) => t.within);
    const whole = within.filter((t) => t.variant === 'whole');
    const tall = within.filter((t) => TALL.has(t.kind));
    const crownTall = tall.filter((t) => t.variant === 'crown').length;
    const shrubs = whole.filter((t) => t.kind === 'tree-shrub').length;
    // Trees a walker must pass: every tall one inside the margin — within the mesh band
    // every tree draws its trunk (D-283), whatever its placement's variant.
    const blockers = tall;
    const gaps: number[] = [];
    const forestGaps: number[] = [];
    const wholeGaps: number[] = [];
    let lone = 0;
    for (const t of blockers) {
      const neighbors = near(t.foot, NEAR).filter((o) => o !== t && TALL.has(o.kind));
      if (neighbors.length === 0) {
        lone++;
        continue;
      }
      const gap = Math.min(...neighbors.map((o) => dist(o.foot, t.foot)));
      gaps.push(gap);
      (t.variant === 'crown' ? forestGaps : wholeGaps).push(gap);
    }
    const least = (g: number[]) => (g.length ? +Math.min(...g).toFixed(1) : null);
    const ll = {
      lat: (Math.asin(spot.center.y) * 180) / Math.PI,
      lon: (Math.atan2(spot.center.x, spot.center.z) * 180) / Math.PI,
    };
    rows.push({
      spot: spot.name,
      lat: +ll.lat.toFixed(2),
      lon: +ll.lon.toFixed(2),
      tall: blockers.length,
      crownTall,
      shrubs,
      perKm2: +(blockers.length / areaKm2).toFixed(0),
      minGap: least(gaps),
      p5: gaps.length ? +percentile(gaps, 0.05).toFixed(1) : null,
      median: gaps.length ? +percentile(gaps, 0.5).toFixed(1) : null,
      lone,
      minForest: least(forestGaps),
      minWhole: least(wholeGaps),
    });
    console.log(JSON.stringify(rows[rows.length - 1]));
  }

  const summary = {
    seed: seedName,
    tag,
    crownSpacing,
    openSpacing,
    groveNear: GROVE.near,
    rowSpacing: ROW_SPACING,
    gallerySpacing: GALLERY_SPACING,
    half: HALF,
    margin: MARGIN,
    areaKm2: +areaKm2.toFixed(3),
    minGap: Math.min(
      ...rows.map((r) => r.minGap).filter((g): g is number => typeof g === 'number'),
    ),
    walkMeanPerKm2: +(
      rows
        .filter((r) => `${r.spot}`.startsWith('walk'))
        .reduce((a, r) => a + (r.perKm2 as number), 0) /
      Math.max(1, rows.filter((r) => `${r.spot}`.startsWith('walk')).length)
    ).toFixed(0),
    spots: rows.length,
  };
  const file = join(out, `forest-floors-${seedName}-${tag}.json`);
  writeFileSync(file, JSON.stringify({ ...summary, rows }, null, 1));
  console.log(`${JSON.stringify(summary, null, 1)}`);
  console.log(`wrote ${file}`);
  synth.dispose();
}, 3_600_000);
