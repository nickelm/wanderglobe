/**
 * Lays out the terrain benchmark's camera paths on a seed (P-017, WP-1.11) and writes
 * them to tools/bench/paths/<name>.json, which are kept in the repository so every run flies
 * the same way. Run it again when the world under them changes (a GENERATOR_VERSION bump).
 *
 *   npx vitest run --config vitest.tools.config.ts tools/bench.paths.preview.ts
 *
 * Env: SEED (1983), GRES (the app's default), OUT (tools/bench/paths), GIVEN (the world as its
 * history settled it, previewWorld.ts: the app's default, so the committed paths are laid out on it).
 *
 * - walk: the walker's eye (2 m) at running speed (5.5 m/s) from a village over open ground,
 *   in through a forest edge and 200 m into closed forest, from the level-6 tiles' forest.
 * - ground: the walk at a 1.7 m eye, for the ground metrics of P-022 (WP-2.29); not in `all`.
 * - summit: 20 s up the last 500 m to the highest point of the level-6 tiles near the highest
 *   global cell, from 30 m above the ground to 2 m, then a full turn in 40 s, looking at the
 *   horizon.
 * - gorge: 30 s at 2 m along the rim where the level-6 ground falls furthest within 300 m in
 *   the country of the canyon spot (tools/landscapeSpots.ts), looking across the drop; a rim
 *   is level for 150 m to either side with no rise behind it. Then 30 s out over the drop,
 *   following the ground down at 30 m above it.
 * - glide: a griffin at 300 m above the ground and 30 m/s for 60 s across a seam of the cube's
 *   faces, over land as close to the main continent as a seam passes.
 * - ramble (WP-2.61, P-039 section 7; its own test, `-t ramble`, which writes ramble.json only):
 *   the chase camera's eye (2.7 m) at running speed at 16:00 from a village on glaciated or soft
 *   ground in hill country with farmland and a river near (the village meeting most of these,
 *   the rest noted in the description), 500 m along its road between fields, 600 m over open
 *   ground past the most forms the interest detector finds (rises, hollows, ponds), on to a
 *   stream or river crossing, 400 m along a forest edge, and 300 m up to a crest where the
 *   sight distance grows the most; on the level-6 tiles (tools/interestTiles.ts).
 * - tunnel (WP-2.36b; its own test, `-t tunnel`, with ALIGNMENTS=<record> of
 *   tools/alignment.preview.ts): the walker's eye (2 m over the floor, the keys' `floor`) at
 *   running speed from 30 m out in the cutting of the seed's longest tunnel through its entry
 *   portal to 200 m inside, along the bore; there 10 s facing in, a half turn in 4 s and 6 s
 *   facing back out toward the mouth. Not in `all`: the app has tunnels only once aligned.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { directionToCubeFace, latLonToDirection } from '../src/core/coords';
import { tileForDirection, tileKeyString } from '../src/core/tiles';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import { settlementPoint } from '../src/world/graph/graph';
import { coverForest, groundCover, tileHeightSampler } from '../src/world/networks/tileHeights';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { cellCenterDirection } from '../src/world/rivers';
import { TOWN_POPULATION } from '../src/world/settlements/tiers';
import { GENERATOR_VERSION } from '../src/world/worldStore';
import type { Alignments } from '../src/world/networks/alignments';
import { tunnelDirection, tunnelFloor, tunnelRecords } from '../src/world/networks/tunnels';
import { buildWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';
import type { BenchKey, BenchPath } from '../src/dev/bench/path';
import { bearing } from '../src/dev/bench/path';
import { FeatureKind, SETTLEMENT_RIVER } from '../src/world/graph/graph';
import { detectForms, routeSamples, sightDistance } from '../src/world/graph/interest';
import { Rock, rockOf } from '../src/world/lithology';
import { interestSynth, InterestTiles } from './interestTiles';
import { findSpots, WorldSampler } from './landscapeSpots';
import { previewGiven, previewWorld } from './previewWorld';

const env = process.env;
/** Whether the paths are laid out on a world its history settled. */
const told = previewGiven ? { given: true } : {};
const lat = (d: Readonly<Vec3d>) => Math.asin(Math.max(-1, Math.min(1, d.y)));
const lon = (d: Readonly<Vec3d>) => Math.atan2(d.x, d.z);
const key = (
  t: number,
  d: Readonly<Vec3d>,
  height: number,
  pitch: number,
  extra: Partial<BenchKey> = {},
): BenchKey => ({
  t: Math.round(t * 100) / 100,
  lat: lat(d),
  lon: lon(d),
  height,
  pitch,
  ...extra,
});

it('lays out the benchmark paths', async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const seed = env.SEED ?? '1983';
  const gres = Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION);
  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed }, { given: previewGiven });
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  const R = params.radius;
  const { world, global } = await previewWorld(gpu, params, COARSE_RESOLUTION, gres, built.graph);
  const sampler = new WorldSampler(global, R);
  const out = env.OUT ?? join(import.meta.dirname, 'bench', 'paths');
  mkdirSync(out, { recursive: true });
  const base = { seed, generatorVersion: GENERATOR_VERSION, ...told, globalResolution: gres };
  const write = (p: BenchPath) => {
    writeFileSync(join(out, `${p.name}.json`), JSON.stringify(p, null, 2) + '\n');
    console.log(
      `${p.name}: ${p.keys.length} keys, ${p.keys[p.keys.length - 1]!.t} s; ${p.description}`,
    );
  };

  // ---- walk: a village, open ground, a forest edge, 200 m of closed forest.
  const synth = new TileSynthesizer(global.grid, {
    seed: params.seed,
    reliefScale: params.reliefScale,
    radius: R,
    biome: global.finish.biome,
    lakeDepth: global.finish.drainage.lakeDepth,
    height: global.height,
    forest: global.finish.forest,
    treeline: global.finish.treeline,
    // The prevailing wind of the climate stage, for the tree line's lee shelter (WP-2.108, D-559).
    windEast: world.maps.windEast,
    windNorth: world.maps.windNorth,
    // The tree line's shift reads the valley floor (WP-2.80), as the app's tiles do.
    valleyFloor: global.finish.display.valleyFloor,
    lithology: global.finish.lithology,
    geology: global.geology,
    province: global.finish.province,
    basinCell: global.finish.drainage.basinCell,
    basinLevel: global.finish.drainage.basinLevel,
    index: new RiverIndex(global.finish.rivers, {
      height: global.height,
      radius: R,
      lakeDepth: global.finish.drainage.lakeDepth,
      channels: global.finish.channels,
    }),
    settlements: tileSettlements(built.graph.settlements),
  });
  const LEVEL = 6;
  /** Height and cover of the level-6 tiles within `radius` m of `center`. */
  const groundNear = async (center: Readonly<Vec3d>, radius: number) => {
    const keys = new Map<string, ReturnType<typeof tileForDirection>>();
    for (let h = 0; h < 16; h++)
      for (let dist = 0; dist <= radius; dist += 400) {
        const k = tileForDirection(sampler.offset(center, (h * Math.PI) / 8, dist), LEVEL);
        keys.set(tileKeyString(k), k);
      }
    const tiles = await synth.generate([...keys.values()]);
    return tileHeightSampler(
      new Map(
        tiles.map((t) => [
          tileKeyString(t.key),
          { height: t.height, cover: groundCover(t.material) },
        ]),
      ),
      LEVEL,
    );
  };
  /** Points on a square grid of `step` m within `radius` m of `center`. */
  const around = (center: Readonly<Vec3d>, radius: number, step: number) => {
    const out: Vec3d[] = [];
    for (let y = -radius; y <= radius; y += step)
      for (let x = -radius; x <= radius; x += step) {
        const r = Math.hypot(x, y);
        if (r <= radius)
          out.push(r > 0 ? sampler.offset(center, Math.atan2(x, y), r) : center.clone());
      }
    return out;
  };
  const sp = built.graph.settlements;
  const main = new Vec3d(...world.info.mainContinent);
  // Villages with forest in their global cell's neighborhood, nearest the main continent first.
  const villages = [...sp.cells.keys()]
    .filter((i) => sp.population[i]! < TOWN_POPULATION && sp.population[i]! >= 100)
    .map((i) => ({ i, p: new Vec3d(...settlementPoint(sp, i)) }))
    .filter(({ p }) => {
      let best = 0;
      for (let h = 0; h < 8; h++) {
        const q = sampler.offset(p, (h * Math.PI) / 4, 1500);
        best = Math.max(best, global.finish.forest[sampler.cell(q)]! / 255);
      }
      return best > 0.5;
    })
    .sort((a, b) => b.p.dot(main) - a.p.dot(main))
    // The nearest first; up to 40 (12 before generator 15, which found none on seed 1983).
    .slice(0, 40);
  let walk: BenchPath | null = null;
  for (const v of villages) {
    const ground = await groundNear(v.p, 1600);
    const forest = (d: Readonly<Vec3d>) => coverForest(ground.cover(d));
    // A heading on which open ground gives way to closed forest 250–700 m out, which then
    // holds for 200 m.
    for (let h = 0; h < 32 && !walk; h++) {
      const heading = (h * 2 * Math.PI) / 32;
      let edge = -1;
      for (let d = 250; d <= 700; d += 25) {
        const before = forest(sampler.offset(v.p, heading, d - 50));
        const after = forest(sampler.offset(v.p, heading, d + 25));
        if (before < 0.25 && after > 0.7) {
          edge = d;
          break;
        }
      }
      if (edge < 0) continue;
      let closed = true;
      for (let d = edge + 25; d <= edge + 225; d += 25)
        if (forest(sampler.offset(v.p, heading, d)) < 0.6) closed = false;
      if (!closed) continue;
      const speed = 5.5;
      const end = sampler.offset(v.p, heading, edge + 260);
      const length = edge + 260;
      walk = {
        ...base,
        name: 'walk',
        description: `From village ${v.i} over open ground into closed forest: the edge ${edge} m out, ${length} m at ${speed} m/s on a heading of ${(heading / DEG).toFixed(0)}°`,
        keys: [key(0, v.p, 2, -0.12), key(length / speed, end, 2, -0.12)],
      };
    }
    if (walk) break;
  }
  if (!walk) throw new Error('No village with a forest edge found for the walk');
  write(walk);
  // ---- ground: the walk's route at the standing eye, for the ground metrics (P-022, WP-2.29).
  write({
    ...walk,
    name: 'ground',
    description: `The walk's route at a 1.7 m eye, for the ground metrics (P-022). ${walk.description}`,
    keys: walk.keys.map((k) => ({ ...k, height: 1.7 })),
  });

  // ---- summit: the highest land, the last 500 m up, then a full turn.
  // The highest global cell holds the range's top; its highest point on the level-6 tiles
  // within 2 km of the cell is the summit.
  let top = -1;
  for (let c = 0; c < global.height.length; c++)
    if (top < 0 || global.height[c]! > global.height[top]!) top = c;
  const topCell = cellCenterDirection(global.n, top);
  const peakGround = await groundNear(topCell, 2500);
  let summit = topCell.clone();
  for (const q of around(topCell, 2000, 25))
    if (peakGround.height(q) > peakGround.height(summit)) summit = q;
  // Approach from the side the ground falls away to least steeply: the way up a ridge.
  let approach = 0;
  let gentlest = Infinity;
  for (let h = 0; h < 32; h++) {
    const a = (h * Math.PI) / 16;
    const drop = peakGround.height(summit) - peakGround.height(sampler.offset(summit, a, 500));
    if (drop < gentlest) {
      gentlest = drop;
      approach = a;
    }
  }
  const start = sampler.offset(summit, approach, 500);
  write({
    ...base,
    name: 'summit',
    description: `Up the last 500 m (${gentlest.toFixed(0)} m of climb) to the highest land (${peakGround.height(summit).toFixed(0)} m on the level-6 tiles), then a full turn`,
    keys: [
      key(0, start, 30, -0.1),
      key(20, summit, 2, -0.02),
      key(60, summit, 2, -0.02, { turn: 2 * Math.PI }),
    ],
  });

  // ---- gorge: along a rim of the canyon country, then out over the drop and down.
  // The canyon spot looks 3–8 km across the deepest ground of an arid upland; the rim is
  // the point within 6 km of where it looks whose ground falls furthest within 300 m on the
  // level-6 tiles, and the path crosses it facing that fall.
  const spots = await findSpots(global, R);
  const canyon = spots.get('canyon') ?? spots.get('glacial') ?? spots.get('peaks');
  if (!canyon) throw new Error('No canyon, glacial valley or peak to lay out the gorge path');
  const focus = sampler.offset(canyon.point, canyon.facing, 4000);
  const gorgeGround = await groundNear(focus, 7000);
  let rim = focus;
  let fall = 0;
  let across = 0;
  for (const q of around(focus, 6000, 100)) {
    const hq = gorgeGround.height(q);
    for (let h = 0; h < 16; h++) {
      const a = (h * Math.PI) / 8;
      const drop = hq - gorgeGround.height(sampler.offset(q, a, 300));
      if (drop <= fall) continue;
      // A rim, not a mountainside: the ground behind it does not rise, and it runs level
      // for 150 m to either side.
      if (gorgeGround.height(sampler.offset(q, a + Math.PI, 150)) - hq > 30) continue;
      const side = (sign: number) =>
        Math.abs(gorgeGround.height(sampler.offset(q, a + (sign * Math.PI) / 2, 150)) - hq);
      if (side(1) > 40 || side(-1) > 40) continue;
      fall = drop;
      rim = q;
      across = a;
    }
  }
  const along = across + Math.PI / 2;
  const rimStart = sampler.offset(rim, along + Math.PI, 150);
  const rimEnd = sampler.offset(rim, along, 150);
  const over = sampler.offset(rimEnd, across, 600);
  write({
    ...base,
    name: 'gorge',
    description: `Along a rim of the ${canyon.kind} spot's country (${canyon.note}), where the ground falls ${fall.toFixed(0)} m in 300 m, looking across, then out over the drop and down`,
    keys: [
      key(0, rimStart, 2, -0.2, { heading: across }),
      key(30, rimEnd, 2, -0.2, { heading: across }),
      key(32, rimEnd, 2, -0.3, { heading: across }),
      key(60, over, 30, -0.3, { heading: across }),
    ],
  });

  // ---- glide: across a seam of the cube's faces, over land near the main continent.
  let seam: { p: Vec3d; across: number } | null = null;
  let bestDot = -2;
  for (const seamLon of [45, 135, -45, -135]) {
    for (let la = -34; la <= 34; la += 0.5) {
      const p = latLonToDirection(la * DEG, seamLon * DEG);
      if (sampler.height(p) <= 50) continue;
      if (p.dot(main) > bestDot) {
        bestDot = p.dot(main);
        seam = { p, across: Math.PI / 2 };
      }
    }
  }
  if (!seam) throw new Error('No land on a face seam for the glide');
  const g0 = sampler.offset(seam.p, seam.across + Math.PI, 900);
  const g1 = sampler.offset(seam.p, seam.across, 900);
  const f0 = directionToCubeFace(g0).face;
  const f1 = directionToCubeFace(g1).face;
  write({
    ...base,
    name: 'glide',
    description: `At 300 m and 30 m/s across the seam of faces ${f0} and ${f1} at ${(lat(seam.p) / DEG).toFixed(2)}°, ${(lon(seam.p) / DEG).toFixed(2)}°`,
    keys: [key(0, g0, 300, -0.25), key(60, g1, 300, -0.25)],
  });
  console.log(
    `walk heading check: ${(bearing(latLonToDirection(walk.keys[0]!.lat, walk.keys[0]!.lon), latLonToDirection(walk.keys[1]!.lat, walk.keys[1]!.lon)) / DEG).toFixed(0)}°`,
  );
  synth.dispose();
}, 3_600_000);

it('lays out the tunnel path', () => {
  if (!env.ALIGNMENTS) {
    console.log('tunnel: needs ALIGNMENTS=<record of tools/alignment.preview.ts>; skipped');
    return;
  }
  const seed = env.SEED ?? '1983';
  const gres = Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION);
  const al = deserialize(readFileSync(env.ALIGNMENTS)) as Alignments;
  const tunnels = tunnelRecords(al);
  if (!tunnels.length) throw new Error('No tunnel in the alignments');
  const t = tunnels.reduce((a, b) => (b.length > a.length ? b : a));
  const n = tunnels.indexOf(t);
  const face = t.portals[0];
  const speed = 5.5;
  const eye = 2;
  const keys: BenchKey[] = [];
  let time = 0;
  let last: Vec3d | null = null;
  const walkTo = (d: Vec3d, floor: number) => {
    if (last) time += (Math.acos(Math.min(1, last.dot(d))) * al.radius) / speed;
    keys.push(key(time, d, eye, 0, { floor: Math.round(floor * 100) / 100 }));
    last = d;
  };
  // The cutting from 30 m out to the face, on its own floor.
  const ap = t.approaches[0];
  if (ap) {
    for (let q = ap.d.findIndex((d) => d >= 30); q > 0; q--)
      walkTo(ap.points[q]!.clone(), ap.floor[q]!);
  } else {
    walkTo(tunnelDirection(t, face - 30), tunnelFloor(t, face));
  }
  // The bore, every 10 m, to 200 m in.
  for (let d = 0; d <= 200; d += 10) walkTo(tunnelDirection(t, face + d), tunnelFloor(t, face + d));
  const at = last!;
  const floor = keys.at(-1)!.floor!;
  keys.push(key(time + 10, at, eye, 0, { floor }));
  keys.push(key(time + 14, at, eye, 0, { floor, turn: Math.PI }));
  keys.push(key(time + 20, at, eye, 0, { floor }));
  const out = env.OUT ?? join(import.meta.dirname, 'bench', 'paths');
  mkdirSync(out, { recursive: true });
  const p: BenchPath = {
    seed,
    generatorVersion: GENERATOR_VERSION,
    ...told,
    globalResolution: gres,
    name: 'tunnel',
    description: `Through the entry of tunnel ${n} (the longest, ${t.length.toFixed(0)} m) from 30 m out in its cutting to 200 m in at ${speed} m/s, the eye ${eye} m over the floor; 10 s there facing in, a half turn in 4 s, 6 s facing out`,
    keys,
  };
  writeFileSync(join(out, 'tunnel.json'), JSON.stringify(p, null, 2) + '\n');
  console.log(`tunnel: ${keys.length} keys, ${keys.at(-1)!.t} s; ${p.description}`);
});

it('lays out the ramble path', async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const seed = env.SEED ?? '1983';
  const gres = Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION);
  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed }, { given: previewGiven });
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  const R = params.radius;
  const { world, global } = await previewWorld(gpu, params, COARSE_RESOLUTION, gres, built.graph);
  const sampler = new WorldSampler(global, R);
  const fin = global.finish;
  const graph = built.graph;
  const synth = interestSynth(global, built, params, world);
  const T = new InterestTiles(synth, global);
  const SOFT = new Set<number>([Rock.Till, Rock.Shale, Rock.Loess, Rock.Sandstone, Rock.Ash]);
  const main = new Vec3d(...world.info.mainContinent);
  const sp = graph.settlements;
  const hills = (i: number) => {
    const f = graph.features.layers.relief[sp.cells[i]!]!;
    return f >= 0 && graph.features.kind[f] === FeatureKind.Hills;
  };
  // The global grid's criteria first (soft rock, hill country, open land, a river), nearest the main
  // continent first; the tiles then check glaciation, the fields and the river.
  const candidates = [...sp.cells.keys()]
    .filter((i) => sp.population[i]! < TOWN_POPULATION && sp.population[i]! >= 100)
    .map((i) => {
      const p = new Vec3d(...settlementPoint(sp, i));
      const c = sampler.cell(p);
      const soft = SOFT.has(rockOf(fin.lithology?.[c] ?? 0));
      const open = fin.forest[c]! / 255 < 0.35;
      const river = (sp.flags[i]! & SETTLEMENT_RIVER) !== 0;
      return { i, p, soft, hills: hills(i), open, pre: +soft + +hills(i) + +open + +river };
    })
    .sort((a, b) => b.pre - a.pre || b.p.dot(main) - a.p.dot(main))
    .slice(0, Number(env.RAMBLE_CANDIDATES ?? 24));
  const ring = (c: Readonly<Vec3d>, radius: number, step: number) => {
    const out: Vec3d[] = [];
    for (let r = step; r <= radius; r += step)
      for (let h = 0; h < 32; h++) out.push(sampler.offset(c, (h * Math.PI) / 16, r));
    return out;
  };
  type Village = {
    i: number;
    p: Vec3d;
    score: number;
    notes: string[];
    glaciation: number;
    soft: boolean;
  };
  const villages: Village[] = [];
  for (const v of candidates) {
    T.clear();
    await T.cover([v.p], 3000, R);
    const around = ring(v.p, 500, 100);
    const fields = around.filter((q) => T.forest(q) < 0.3 && !T.water(q)).length / around.length;
    const river = ring(v.p, 2000, 50).some((q) => T.river(q));
    const glaciation = T.glaciation(v.p);
    const glaciated = glaciation >= 0.3;
    const notes: string[] = [];
    if (!glaciated && !v.soft) notes.push('neither glaciated nor on soft rock');
    if (!v.hills) notes.push('not in hill country');
    if (fields < 0.6) notes.push(`fields round it only ${(fields * 100).toFixed(0)}% open`);
    if (!river) notes.push('no river within 2 km');
    const score =
      +(glaciated || v.soft) + +glaciated * 0.5 + +v.hills + Math.min(1, fields / 0.6) + +river;
    villages.push({ i: v.i, p: v.p, score, notes, glaciation, soft: v.soft });
  }
  villages.sort((a, b) => b.score - a.score);
  if (!villages.length) throw new Error('No village for the ramble');
  /** The ramble from village v: its way points, legs, what is missing and a score. */
  const layout = async (village: Village) => {
    const v = { ...village, notes: [...village.notes] };
    T.clear();
    await T.cover([v.p], 4000, R);
    const dist = (a: Readonly<Vec3d>, b: Readonly<Vec3d>) =>
      Math.acos(Math.max(-1, Math.min(1, a.dot(b)))) * R;
    const way: Vec3d[] = [v.p.clone()];
    const legs: string[] = [];
    const goTo = (q: Vec3d) => way.push(q);
    const here = () => way[way.length - 1]!;
    const heading = () => bearing(way[way.length - 2] ?? here(), here());
    /** Points every `step` m on a straight line of `length` m from p on heading h. */
    const line = (p: Readonly<Vec3d>, h: number, length: number, step = 25) => {
      const out: Vec3d[] = [];
      for (let d = step; d <= length + 1e-6; d += step) out.push(sampler.offset(p, h, d));
      return out;
    };
    const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);

    const villageRivers = ring(v.p, 2500, 50).filter((q) => T.river(q));
    const nearestRiver = (q: Readonly<Vec3d>) =>
      villageRivers.length ? Math.min(...villageRivers.map((r) => dist(q, r))) : Infinity;
    // ---- 1. 500 m along the village's road or track between fields: the line least wooded.
    let road: { pts: Vec3d[]; forest: number; cls: string } | null = null;
    for (const [net, cls] of [
      [graph.roads, 'road'],
      [graph.tracks, 'track'],
    ] as const) {
      for (let k = 0; k < net.count; k++) {
        const a = net.offsets[k]!;
        const b = net.offsets[k + 1]! - 1;
        for (const [from, dir] of [
          [a, 1],
          [b, -1],
        ] as const) {
          const p0 = new Vec3d(
            net.points[from * 3]!,
            net.points[from * 3 + 1]!,
            net.points[from * 3 + 2]!,
          );
          if (dist(p0, v.p) > 150) continue;
          // Walk the polyline 500 m from the village.
          const pts: Vec3d[] = [];
          let left = 500;
          let prev = v.p.clone();
          for (let q = from + dir; q >= a && q <= b && left > 0; q += dir) {
            const pq = new Vec3d(
              net.points[q * 3]!,
              net.points[q * 3 + 1]!,
              net.points[q * 3 + 2]!,
            );
            const seg = dist(prev, pq);
            const h = bearing(prev, pq);
            for (const x of line(prev, h, Math.min(seg, left))) pts.push(x);
            left -= seg;
            prev = pq;
          }
          if (pts.length < 10) continue;
          // Least wooded, and toward the river the walk will cross.
          const forest =
            mean(pts.map((q) => T.forest(q))) +
            Math.min(2000, nearestRiver(pts[pts.length - 1]!)) / 2000;
          if (!road || forest < road.forest) road = { pts, forest, cls };
        }
      }
    }
    if (road) {
      for (const q of road.pts) goTo(q);
      legs.push(`${(road.pts.length * 25).toFixed(0)} m along its ${road.cls}`);
    } else {
      v.notes.push('no road or track leaves it');
      for (const q of line(v.p, 0, 500)) goTo(q);
      legs.push('500 m north (no road)');
    }

    // ---- 2. 600 m over open ground past the most forms the detector finds, toward a river.
    const forms = detectForms(here(), 1500, T, R, { cover: T, route: [here()] });
    const formPts = forms
      .filter((f) => ['rise', 'hollow', 'pond'].includes(f.kind))
      .map((f) => ({ p: new Vec3d(...f.point), kind: f.kind }));
    const riverPts = ring(here(), 2500, 50).filter((q) => T.river(q));
    const riverDistance = (q: Readonly<Vec3d>) =>
      riverPts.length ? Math.min(...riverPts.map((r) => dist(q, r))) : Infinity;
    let open: { h: number; score: number; passed: string[] } | null = null;
    const back = heading() + Math.PI;
    for (let k = 0; k < 36; k++) {
      const h = (k * Math.PI) / 18;
      const turn = Math.abs(Math.atan2(Math.sin(h - back), Math.cos(h - back)));
      if (turn < Math.PI / 3) continue;
      const pts = line(here(), h, 600);
      if (pts.some((q) => T.water(q) || T.river(q))) continue;
      const forest = mean(pts.map((q) => T.forest(q)));
      if (forest > 0.35 || pts.some((q) => T.forest(q) > 0.8)) continue;
      const passed = formPts.filter((f) => pts.some((q) => dist(q, f.p) < 120));
      const water = passed.some((f) => f.kind === 'pond' || f.kind === 'hollow');
      const toRiver = riverDistance(pts[pts.length - 1]!);
      const score = passed.length + (water ? 3 : 0) - Math.min(4, toRiver / 300);
      if (!open || score > open.score) open = { h, score, passed: passed.map((f) => f.kind) };
    }
    if (open) {
      for (const q of line(here(), open.h, 600)) goTo(q);
      const counts = open.passed.reduce<Record<string, number>>(
        (a, k) => ((a[k] = (a[k] ?? 0) + 1), a),
        {},
      );
      legs.push(
        `600 m over open ground past ${
          Object.entries(counts)
            .map(([k, n]) => `${n} ${k}${n > 1 ? 's' : ''}`)
            .join(', ') || 'no detected form'
        }`,
      );
      if (!open.passed.some((k) => k === 'pond' || k === 'hollow'))
        v.notes.push('no pond or dell on the open ground');
    } else v.notes.push('no open heading for the 600 m');

    // ---- 3. A stream or river crossing: to the nearest river sample and 40 m beyond.
    const nearRiver = ring(here(), 1500, 25)
      .filter((q) => T.river(q))
      .sort((a, b) => dist(here(), a) - dist(here(), b))[0];
    if (nearRiver) {
      const h = bearing(here(), nearRiver);
      const d = dist(here(), nearRiver);
      for (const q of line(here(), h, d + 40)) goTo(q);
      legs.push(`${(d + 40).toFixed(0)} m to a river and across it`);
    } else v.notes.push('no river within 1.5 km of the open ground');

    // ---- 4. 400 m along a forest edge (the wood on the left), from the nearest edge.
    const left = (p: Readonly<Vec3d>, h: number, d: number) =>
      sampler.offset(p, h - Math.PI / 2, d);
    const right = (p: Readonly<Vec3d>, h: number, d: number) =>
      sampler.offset(p, h + Math.PI / 2, d);
    const edgeAt = (q: Readonly<Vec3d>) => {
      if (T.forest(q) >= 0.5) return false;
      for (let k = 0; k < 8; k++)
        if (T.forest(sampler.offset(q, (k * Math.PI) / 4, 30)) >= 0.6) return true;
      return false;
    };
    const edge = ring(here(), 1000, 25)
      .filter(edgeAt)
      .sort((a, b) => dist(here(), a) - dist(here(), b))[0];
    if (edge) {
      const d = dist(here(), edge);
      if (d > 25) for (const q of line(here(), bearing(here(), edge), d)) goTo(q);
      // The wood's side: the heading with the wood 30 m to the left.
      let h = 0;
      let bestSide = -Infinity;
      for (let k = 0; k < 24; k++) {
        const a = (k * Math.PI) / 12;
        const s = T.forest(left(here(), a, 30)) - T.forest(right(here(), a, 30));
        if (s > bestSide) {
          bestSide = s;
          h = a;
        }
      }
      let along = 0;
      for (let step = 0; step < 16; step++) {
        let pick = h;
        let score = Infinity;
        for (let k = -6; k <= 6; k++) {
          const a = h + (k * Math.PI) / 36;
          const q = sampler.offset(here(), a, 25);
          const s =
            Math.abs(T.forest(left(q, a, 30)) - 1) +
            T.forest(right(q, a, 30)) +
            T.forest(q) +
            (T.water(q) ? 5 : 0) +
            0.02 * Math.abs(k);
          if (s < score) {
            score = s;
            pick = a;
          }
        }
        h = pick;
        goTo(sampler.offset(here(), h, 25));
        along += 25;
      }
      legs.push(`${d > 25 ? `${d.toFixed(0)} m to a forest edge, ` : ''}${along} m along it`);
    } else v.notes.push('no forest edge within 1 km of the crossing');

    // ---- 5. 300 m up to a crest where the sight distance grows the most.
    const sample = (p: Vec3d, h: number) => {
      const s = routeSamples([p, sampler.offset(p, h, 10)], R)[0]!;
      return sightDistance(s, T.height(p), T, R);
    };
    let climb: { h: number; gain: number; rise: number; from: number; to: number } | null = null;
    const start = here();
    const sight0 = sample(start, heading());
    for (let k = 0; k < 24; k++) {
      const h = (k * Math.PI) / 12;
      const pts = line(start, h, 300);
      const end = pts[pts.length - 1]!;
      const rise = T.height(end) - T.height(start);
      if (rise < 3 || pts.some((q) => T.water(q))) continue;
      const to = sample(end, h);
      const gain = to / Math.max(10, sample(pts[pts.length - 3]!, h));
      if (!climb || gain * Math.min(1, to / 1000) > climb.gain * Math.min(1, climb.to / 1000))
        climb = { h, gain, rise, from: sight0, to };
    }
    if (climb) {
      for (const q of line(start, climb.h, 300)) goTo(q);
      legs.push(
        `300 m up ${climb.rise.toFixed(0)} m to a crest where the sight distance grows to ${climb.to.toFixed(0)} m`,
      );
      if (climb.to < 1000) v.notes.push('no reveal over 1 km at the crest');
    } else v.notes.push('no rise within 300 m at the end');

    let total = 0;
    for (let k = 1; k < way.length; k++) total += dist(way[k - 1]!, way[k]!);
    // The village's criteria, the legs found, and a length near 2 km (P-039: 1.8 to 2.2 km).
    const score =
      v.score -
      v.notes.length +
      village.notes.length +
      5 -
      Math.max(0, Math.abs(total - 2000) - 200) / 300;
    return { v, way, legs, total, score };
  };
  let best: Awaited<ReturnType<typeof layout>> | null = null;
  for (const village of villages.slice(0, Number(env.RAMBLE_TRIES ?? 16))) {
    const r = await layout(village);
    console.log(
      `ramble: village ${village.i}: score ${r.score.toFixed(2)}, ${r.total.toFixed(0)} m; ${r.legs.join('; ')}; missing: ${r.v.notes.join('; ') || 'nothing'}`,
    );
    if (!best || r.score > best.score + 1e-9) best = r;
  }
  const { v, way, legs } = best!;
  const dist = (a: Readonly<Vec3d>, b: Readonly<Vec3d>) =>
    Math.acos(Math.max(-1, Math.min(1, a.dot(b)))) * R;
  // ---- The keys: every way point, at the run.
  const speed = 5.5;
  const keys: BenchKey[] = [];
  let t = 0;
  for (let k = 0; k < way.length; k++) {
    if (k > 0) t += dist(way[k - 1]!, way[k]!) / speed;
    keys.push(key(t, way[k]!, 2.7, -0.1));
  }
  const total = t * speed;
  const why = [
    v.glaciation >= 0.3 ? `glaciated (${v.glaciation.toFixed(2)})` : null,
    v.soft ? 'soft rock' : null,
  ]
    .filter(Boolean)
    .join(', ');
  const p: BenchPath = {
    seed,
    generatorVersion: GENERATOR_VERSION,
    ...told,
    globalResolution: gres,
    name: 'ramble',
    description:
      `P-039's ramble (WP-2.61) from village ${v.i}${why ? ` (${why})` : ''}: ${legs.join('; ')}; ` +
      `${total.toFixed(0)} m at ${speed} m/s, the chase camera's eye (2.7 m), 16:00` +
      (v.notes.length ? `. Missing: ${v.notes.join('; ')}` : ''),
    hour: 16,
    keys,
  };
  const out = env.OUT ?? join(import.meta.dirname, 'bench', 'paths');
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'ramble.json'), JSON.stringify(p, null, 2) + '\n');
  console.log(`ramble: ${keys.length} keys, ${keys.at(-1)!.t} s; ${p.description}`);
  synth.dispose();
}, 3_600_000);
