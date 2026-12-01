/**
 * Settlement and road density (P-016, section 2; WP-2.3): the measurement behind D-067's
 * targets, on whole worlds from the coarse pass, with the coarse pass's time.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/density.preview.ts
 *
 * Env: SEEDS (comma list; default 1983,4,7,3,42), RUNS (1; with more, the median coarse
 * pass time), GLOBAL=1 (also build each seed's eroded world on the GPU for its zones, cached
 * on disk by tools/previewWorld.ts: two to three minutes a world on lavapipe; then the zone
 * check), GRES (the global grid, default 512), OUT (default tools/out/density.md).
 *
 * Per seed: land and habitable land (habitability-weighted, km²); settlements by kind from
 * population (city above 10,000 people, town 1,000–10,000, village 100–1,000, hamlet under
 * 100; D-067) against the targets for a 500 km world and their ±25% band; the mean
 * distance from each settlement of a kind to the nearest other of that kind, which a walker
 * feels; road polylines and length by class and the tracks, km of road and track per km² of
 * land, the settlements on the roads and those with neither road nor track; the coarse pass's
 * time and its graph stages. With GLOBAL=1, the zones (on the eroded global grid, as the app
 * segments them, with the graph's settlements) that hold a settlement of any kind, and how
 * many of those hold a village or more; and the same for the zones segmented without the
 * settlements, which do not merge hamlet-only zones into a neighbor (D-141): what the
 * graph's parishes achieve alone.
 *
 * Farmsteads are not counted: they belong to the zone tier (D-069), not the graph.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { cpus } from 'node:os';
import { it } from 'vitest';
import { CubeGrid } from '../src/core/cubeGrid';
import { Vec3d } from '../src/core/vec3d';
import { buildWorld } from '../src/world/worldBuild';
import type { BuiltWorld } from '../src/world/worldBuild';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { ROAD_CLASS_NAMES, roadStart } from '../src/world/graph/graph';
import type { RoadNetwork, WorldGraph } from '../src/world/graph/graph';
import { NO_ZONE, segmentZones } from '../src/world/zones';
import type { Zones } from '../src/world/zones';

/** D-067's kinds by population, largest first, and their targets on a world of 500 km radius. */
const KINDS = [
  { name: 'city', plural: 'cities', min: 10_000, target: [4, 8] },
  { name: 'town', plural: 'towns', min: 1_000, target: [40, 80] },
  { name: 'village', plural: 'villages', min: 100, target: [1_500, 3_000] },
  { name: 'hamlet', plural: 'hamlets', min: 0, target: [8_000, 15_000] },
] as const;
/** The tolerance of the done-when (±25% around the target's range). */
const TOLERANCE = 0.25;

function kindOf(population: number): number {
  for (let k = 0; k < KINDS.length; k++) if (population >= KINDS[k]!.min) return k;
  return KINDS.length - 1;
}

/** Mean distance from each point to its nearest other point of the set (m), bucket-gridded. */
function meanNearest(points: number[][], radius: number): number {
  const n = points.length;
  if (n < 2) return NaN;
  // Buckets of about the expected spacing on the unit sphere.
  const cell = Math.max(2e-3, Math.sqrt((4 * Math.PI) / n));
  const key = (p: number[]) => p.map((x) => Math.floor(x / cell)).join(',');
  const grid = new Map<string, number[]>();
  points.forEach((p, i) => {
    const k = key(p);
    const l = grid.get(k);
    if (l) l.push(i);
    else grid.set(k, [i]);
  });
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const p = points[i]!;
    const b = p.map((x) => Math.floor(x / cell));
    let best = Infinity;
    for (let reach = 1; reach < 64 && !Number.isFinite(best); reach *= 2) {
      for (let dx = -reach; dx <= reach; dx++)
        for (let dy = -reach; dy <= reach; dy++)
          for (let dz = -reach; dz <= reach; dz++) {
            for (const j of grid.get(`${b[0]! + dx},${b[1]! + dy},${b[2]! + dz}`) ?? []) {
              if (j === i) continue;
              const q = points[j]!;
              const dot = p[0]! * q[0]! + p[1]! * q[1]! + p[2]! * q[2]!;
              best = Math.min(best, Math.acos(Math.max(-1, Math.min(1, dot))));
            }
          }
    }
    sum += best * radius;
  }
  return sum / n;
}

interface ZoneCensus {
  total: number;
  settled: number;
  withVillage: number;
  missing: string[];
}

interface SeedResult {
  seed: string;
  landKm2: number;
  habitableKm2: number;
  counts: number[];
  nearestKm: number[];
  roads: { count: number; km: number }[];
  tracks: { count: number; km: number };
  onRoads: number;
  untracked: number;
  coarseMs: number;
  graphMs: { stage: string; ms: number }[];
  zones?: ZoneCensus & { graphAlone: ZoneCensus };
}

function measure(seed: string, built: BuiltWorld, coarseMs: number): SeedResult {
  const g: WorldGraph = built.graph;
  const grid = built.build.ctx.grid;
  const R = g.radius;
  const label = built.build.ctx.labels.label;
  let land = 0;
  let habitable = 0;
  for (let c = 0; c < grid.cellCount; c++) {
    if (label[c]! < 0) continue;
    const a = grid.areas[c]! * R * R;
    land += a;
    habitable += (a * g.habitability[c]!) / 255;
  }
  const s = g.settlements;
  const n = s.population.length;
  const counts = KINDS.map(() => 0);
  const byKind: number[][][] = KINDS.map(() => []);
  for (let i = 0; i < n; i++) {
    const k = kindOf(s.population[i]!);
    counts[k]!++;
    byKind[k]!.push([s.points[i * 3]!, s.points[i * 3 + 1]!, s.points[i * 3 + 2]!]);
  }
  const nearestKm = byKind.map((pts) => meanNearest(pts, R) / 1000);
  const lengthKm = (r: RoadNetwork, k: number) => {
    let len = 0;
    for (let p = r.offsets[k]! + 1; p < r.offsets[k + 1]!; p++) {
      const a = r.points.subarray((p - 1) * 3, p * 3);
      const b = r.points.subarray(p * 3, p * 3 + 3);
      const dot = a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
      len += Math.acos(Math.max(-1, Math.min(1, dot))) * R;
    }
    return len / 1000;
  };
  const roads = ROAD_CLASS_NAMES.map(() => ({ count: 0, km: 0 }));
  for (let k = 0; k < g.roads.count; k++) {
    const cls = roads[g.roads.roadClass[k]!]!;
    cls.count++;
    cls.km += lengthKm(g.roads, k);
  }
  const t = g.tracks;
  const tracks = { count: t?.count ?? 0, km: 0 };
  for (let k = 0; k < tracks.count; k++) tracks.km += lengthKm(t, k);
  const onRoads = t ? roadStart(s) : n;
  return {
    seed,
    landKm2: land / 1e6,
    habitableKm2: habitable / 1e6,
    counts,
    nearestKm,
    roads,
    tracks,
    onRoads,
    untracked: (() => {
      // Settlements off the roads that no track starts or ends at.
      const ends = new Set<string>();
      for (let p = 0; p < (t?.points.length ?? 0) / 3; p++)
        ends.add(`${t.points[p * 3]},${t.points[p * 3 + 1]},${t.points[p * 3 + 2]}`);
      let none = 0;
      for (let i = onRoads; i < n; i++)
        if (!ends.has(`${s.points[i * 3]},${s.points[i * 3 + 1]},${s.points[i * 3 + 2]}`)) none++;
      return none;
    })(),
    coarseMs,
    graphMs: g.timings,
  };
}

/** Zones that hold a settlement, and of those how many hold a village or more. */
async function zoneCheck(seed: string, result: SeedResult, g: WorldGraph): Promise<void> {
  const { testGpu } = await import('../tests/gpu/device');
  const { previewWorld } = await import('./previewWorld');
  const gpu = await testGpu();
  if (!gpu) {
    console.log('GLOBAL=1: no GPU adapter; zones skipped');
    return;
  }
  const gres = Number(process.env.GRES ?? DEFAULT_GLOBAL_RESOLUTION);
  const params = { ...DEFAULT_PLANET_PARAMS, seed };
  const { global } = await previewWorld(gpu, params, COARSE_RESOLUTION, gres);
  if (!global.finish.zones) return;
  // As the app segments them (with the graph's settlements), and without the merge of
  // hamlet-only zones (D-141): what the graph alone gives.
  const zgrid = new CubeGrid(global.n);
  const census = (zones: Zones) => {
    const zcount = zones.records.length;
    const settled = new Uint8Array(zcount);
    const village = new Uint8Array(zcount);
    const s = g.settlements;
    for (let i = 0; i < s.population.length; i++) {
      const p = new Vec3d(s.points[i * 3]!, s.points[i * 3 + 1]!, s.points[i * 3 + 2]!);
      const z = zones.zone[zgrid.cellOfDirection(p)]!;
      if (z === NO_ZONE) continue;
      settled[z] = 1;
      if (s.population[i]! >= 100) village[z] = 1;
    }
    let nSettled = 0;
    let nVillage = 0;
    const missing: string[] = [];
    for (let z = 0; z < zcount; z++) {
      if (!settled[z]) continue;
      nSettled++;
      if (village[z]) nVillage++;
      else
        missing.push(
          `${zones.records[z]!.name} (${(zones.records[z]!.area / 1e6).toFixed(0)} km²)`,
        );
    }
    return { total: zcount, settled: nSettled, withVillage: nVillage, missing };
  };
  const f = global.finish;
  const unmerged = segmentZones(
    global.n,
    global.height,
    f.biome,
    f.province!,
    f.drainage.discharge,
    params.radius,
    seed,
  );
  result.zones = { ...census(global.finish.zones), graphAlone: census(unmerged) };
}

const fmt = (x: number, d = 0) =>
  Number.isFinite(x)
    ? x.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d })
    : '–';

it(
  'measures settlement and road density',
  async () => {
    const seeds = (process.env.SEEDS ?? '1983,4,7,3,42').split(',').map((x) => x.trim());
    const runs = Math.max(1, Number(process.env.RUNS ?? 1));
    const results: SeedResult[] = [];
    const grid = new CubeGrid(COARSE_RESOLUTION);
    for (const seed of seeds) {
      const params = { ...DEFAULT_PLANET_PARAMS, seed };
      const times: number[] = [];
      let built: BuiltWorld | null = null;
      for (let k = 0; k < runs; k++) {
        const t0 = performance.now();
        built = buildWorld(params, { grid });
        times.push(performance.now() - t0);
      }
      times.sort((a, b) => a - b);
      const result = measure(seed, built!, times[Math.floor(times.length / 2)]!);
      if (process.env.GLOBAL === '1') await zoneCheck(seed, result, built!.graph);
      results.push(result);
      console.log(
        `seed ${seed}: ${result.counts.join(' / ')} settlements, coarse pass ${(result.coarseMs / 1000).toFixed(1)} s`,
      );
    }

    const L: string[] = [];
    L.push('# Settlement and road density');
    L.push('');
    L.push(
      `Coarse pass at ${COARSE_RESOLUTION}² per face, radius ${fmt(DEFAULT_PLANET_PARAMS.radius / 1000)} km, on ${cpus()[0]?.model ?? 'unknown CPU'} (${cpus().length} threads); median of ${runs} run(s). Targets (D-067) for a 500 km world, ±${TOLERANCE * 100}%.`,
    );
    L.push('');
    L.push(
      '| seed | land (km²) | habitable (km²) | ' +
        KINDS.map((k) => k.plural).join(' | ') +
        ' | in range | coarse pass (s) |',
    );
    L.push(
      '| ' +
        Array(KINDS.length + 5)
          .fill('---')
          .join(' | ') +
        ' |',
    );
    for (const r of results) {
      const ok = KINDS.every((k, i) => {
        const c = r.counts[i]!;
        return c >= k.target[0] * (1 - TOLERANCE) && c <= k.target[1] * (1 + TOLERANCE);
      });
      L.push(
        `| ${r.seed} | ${fmt(r.landKm2)} | ${fmt(r.habitableKm2)} | ${r.counts.map((c) => fmt(c)).join(' | ')} | ${ok ? 'yes' : 'no'} | ${fmt(r.coarseMs / 1000, 1)} |`,
      );
    }
    L.push(
      `| target | | | ${KINDS.map((k) => `${fmt(k.target[0])}–${fmt(k.target[1])}`).join(' | ')} | | |`,
    );
    L.push(
      `| ±25% | | | ${KINDS.map((k) => `${fmt(k.target[0] * (1 - TOLERANCE))}–${fmt(k.target[1] * (1 + TOLERANCE))}`).join(' | ')} | | |`,
    );
    L.push('');
    L.push(
      'Mean distance to the nearest settlement of the same kind (km); roads (aligned with the world) by class and tracks (topology, D-140): polylines and km; settlements on the roads, and those with no road or track:',
    );
    L.push('');
    L.push(
      '| seed | ' +
        KINDS.map((k) => k.plural).join(' | ') +
        ' | ' +
        ROAD_CLASS_NAMES.map((c) => `${c}s`).join(' | ') +
        ' | tracks | km road and track per km² land | on roads | no road | km² land per settlement |',
    );
    L.push(
      '| ' +
        Array(KINDS.length + ROAD_CLASS_NAMES.length + 6)
          .fill('---')
          .join(' | ') +
        ' |',
    );
    for (const r of results) {
      const km = r.roads.reduce((s, x) => s + x.km, 0) + r.tracks.km;
      const total = r.counts.reduce((s, x) => s + x, 0);
      L.push(
        `| ${r.seed} | ${r.nearestKm.map((x) => fmt(x, 1)).join(' | ')} | ${[...r.roads, r.tracks].map((x) => `${fmt(x.count)}, ${fmt(x.km)}`).join(' | ')} | ${fmt(km / r.landKm2, 3)} | ${fmt(r.onRoads)} | ${fmt(r.untracked)} | ${fmt(r.landKm2 / total)} |`,
      );
    }
    L.push('');
    L.push('Graph stages (ms):');
    L.push('');
    const stages = results[0]!.graphMs.map((t) => t.stage);
    L.push('| seed | ' + stages.join(' | ') + ' |');
    L.push(
      '| ' +
        Array(stages.length + 1)
          .fill('---')
          .join(' | ') +
        ' |',
    );
    for (const r of results) {
      L.push(
        `| ${r.seed} | ${stages.map((st) => fmt(r.graphMs.find((t) => t.stage === st)?.ms ?? NaN)).join(' | ')} |`,
      );
    }
    if (results.some((r) => r.zones)) {
      L.push('');
      L.push(
        'Zones (eroded global grid, as the app segments them) that hold a settlement, and those that hold a village or more; then the same without the merge of hamlet-only zones (D-141), which is what the graph alone gives:',
      );
      L.push('');
      L.push(
        '| seed | zones | settled | with a village | without | graph alone: zones | settled | with a village | without |',
      );
      L.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
      for (const r of results) {
        if (!r.zones) continue;
        const z = r.zones;
        const a = z.graphAlone;
        const list = (m: string[]) =>
          `${m.length}${m.length ? `: ${m.slice(0, 3).join(', ')}${m.length > 3 ? ', …' : ''}` : ''}`;
        L.push(
          `| ${r.seed} | ${z.total} | ${z.settled} | ${z.withVillage} | ${list(z.missing)} | ${a.total} | ${a.settled} | ${a.withVillage} | ${list(a.missing)} |`,
        );
      }
    }
    const text = L.join('\n') + '\n';
    console.log('\n' + text);
    const out = process.env.OUT ?? join('tools', 'out', 'density.md');
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, text);
  },
  6 * 3600_000,
);
