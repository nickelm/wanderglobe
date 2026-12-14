/**
 * Footpath and game trail density (P-016, section 1; WP-2.6): the growth rules'
 * measurement, on whole worlds from the coarse pass, against the proposal's
 * route-density targets by context.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/paths.preview.ts
 *
 * Env: SEEDS (comma list; default 1983,4,7,3,42), OUT (default
 * tools/out/paths.md).
 *
 * Per seed: path links and km by class; the contexts of P-016's table — settled
 * lowland (open, gentle countryside, settled or not), forest and hills
 * (the forest biomes and steep ground), high mountains and deserts (alpine,
 * ice, tundra, the dry biomes) — each context's area and the km of footpath and
 * trail per km² of it against the targets; the links' length spread; mill sites
 * and the settlements they serve; the graph's paths stage time.
 *
 * The targets belong to the full network, whose capillaries — farmstead
 * lanes, diorama spurs — come with the zone tier and phase 3 (D-069, D-581);
 * the table reads what the graph tier's slice reaches.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { cpus } from 'node:os';
import { it } from 'vitest';
import { CubeGrid } from '../src/core/cubeGrid';
import { Vec3d } from '../src/core/vec3d';
import { buildWorld } from '../src/world/worldBuild';
import type { BuiltWorld } from '../src/world/worldBuild';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { Biome } from '../src/world/biomes';
import { PATH_CLASS_NAMES, PathClass, hamletStart } from '../src/world/graph/graph';
import type { PathNetwork, WorldGraph } from '../src/world/graph/graph';
import type { GraphContext } from '../src/world/graph/input';

/** P-016's route densities (km per km² of land) by context, and the contexts. */
const CONTEXTS = ['settled lowland', 'forest and hills', 'high mountains, deserts'] as const;
const TARGETS: Record<string, [number, number][]> = {
  footpath: [
    [0.5, 1.0],
    [0.2, 0.4],
    [0.05, 0.05],
  ],
  'game trail': [
    [0.1, 0.2],
    [0.3, 0.6],
    [0.05, 0.1],
  ],
};
const FOREST: readonly Biome[] = [
  Biome.Taiga,
  Biome.TemperateForest,
  Biome.TemperateRainforest,
  Biome.TropicalSeasonalForest,
  Biome.TropicalRainforest,
  Biome.CloudForest,
  Biome.Moorland,
];
const HIGH_DRY: readonly Biome[] = [
  Biome.IceSheet,
  Biome.Alpine,
  Biome.Tundra,
  Biome.ColdDesert,
  Biome.HotDesert,
  Biome.RockyDesert,
  Biome.RedRockDesert,
  Biome.FogDesert,
];

/** Which context a coarse land cell reads as (P-016's three, by its own rules). */
function contextOf(ctx: GraphContext, c: number): number {
  if (HIGH_DRY.includes(ctx.biome[c] as Biome)) return 2;
  if (FOREST.includes(ctx.biome[c] as Biome) || ctx.slope[c]! > 0.12) return 1;
  return 0;
}

interface SeedResult {
  seed: string;
  landKm2: number[];
  links: number[];
  km: number[];
  kmPerKm2: number[][];
  meanKm: number[];
  longestKm: number[];
  rules: { neighbor: number; lane: number; mill: number; other: number };
  mills: number;
  served: number;
  villagesPlus: number;
  pathsMs: number;
}

function measure(seed: string, built: BuiltWorld): SeedResult {
  const g: WorldGraph = built.graph;
  const ctx = built.build.ctx;
  const grid = ctx.grid;
  const R = g.radius;
  const v = new Vec3d();
  const s = g.settlements;
  const land: number[] = [0, 0, 0];
  const cellContext = new Uint8Array(grid.cellCount);
  for (let c = 0; c < grid.cellCount; c++) {
    if (ctx.labels.label[c]! < 0) continue;
    const k = contextOf(ctx, c);
    cellContext[c] = k;
    land[k] += grid.areas[c]! * R * R;
  }
  const paths = g.paths as PathNetwork;
  const links = PATH_CLASS_NAMES.map(() => 0);
  const km = PATH_CLASS_NAMES.map(() => 0);
  const kmPerKm2 = PATH_CLASS_NAMES.map(() => [0, 0, 0]);
  const lengths = PATH_CLASS_NAMES.map(() => [] as number[]);
  // Which growth rule each footpath link came from, by its exact endpoints:
  // settlement points (a track's end is one), mill sites, network points.
  const key = (p: Float64Array, o: number) => `${p[o]},${p[o + 1]},${p[o + 2]}`;
  const settleEnd = new Set<string>();
  for (let i = 0; i < s.cells.length; i++) settleEnd.add(key(s.points, i * 3));
  const millEnd = new Set<string>();
  for (let i = 0; i < g.mills.count; i++) millEnd.add(key(g.mills.points, i * 3));
  const rules = { neighbor: 0, lane: 0, mill: 0, other: 0 };
  for (let k = 0; k < paths.count; k++) {
    const cls = paths.pathClass[k]!;
    links[cls]!++;
    const a = paths.points.subarray(k * 6, k * 6 + 3);
    const b = paths.points.subarray(k * 6 + 3, k * 6 + 6);
    if (cls === PathClass.Footpath) {
      const sa = settleEnd.has(key(paths.points, k * 6));
      const sb = settleEnd.has(key(paths.points, k * 6 + 3));
      if (sa && sb) rules.neighbor++;
      else if (sa || sb) {
        if (millEnd.has(key(paths.points, sa ? k * 6 + 3 : k * 6))) rules.mill++;
        else rules.lane++;
      } else rules.other++;
    }
    const dot = a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
    const len = Math.acos(Math.max(-1, Math.min(1, dot))) * R;
    km[cls]! += len;
    lengths[cls]!.push(len);
    v.set(a[0]! + b[0]!, a[1]! + b[1]!, a[2]! + b[2]!).normalize();
    const mc = grid.cellOfDirection(v);
    // A link's context is its midpoint's; a midpoint out on the water (none
    // should be — links stay dry) counts nowhere.
    if (ctx.labels.label[mc]! >= 0) kmPerKm2[cls]![cellContext[mc]!]! += len;
  }
  const meanKm = lengths.map((l) => (l.length ? l.reduce((x, y) => x + y) / l.length / 1000 : 0));
  const longestKm = lengths.map((l) => (l.length ? Math.max(...l) / 1000 : 0));
  return {
    seed,
    landKm2: land.map((a) => a / 1e6),
    links,
    km: km.map((x) => x / 1000),
    kmPerKm2: kmPerKm2.map((byC) =>
      byC.map((len, c) => (land[c]! > 0 ? len / 1e3 / (land[c]! / 1e6) : 0)),
    ),
    meanKm,
    longestKm,
    rules,
    mills: g.mills.count,
    served: new Set(Array.from(g.mills.settlement).filter((i) => i >= 0)).size,
    villagesPlus: hamletStart(s),
    pathsMs: g.timings.find((t) => t.stage === 'paths')?.ms ?? 0,
  };
}

const fmt = (x: number, d = 2) =>
  Number.isFinite(x)
    ? x.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d })
    : '–';

it(
  'measures footpath and trail density',
  async () => {
    const seeds = (process.env.SEEDS ?? '1983,4,7,3,42').split(',').map((x) => x.trim());
    const results: SeedResult[] = [];
    const grid = new CubeGrid(COARSE_RESOLUTION);
    for (const seed of seeds) {
      const params = { ...DEFAULT_PLANET_PARAMS, seed };
      const built = buildWorld(params, { grid });
      const r = measure(seed, built);
      results.push(r);
      console.log(
        `seed ${seed}: ${r.links.join(' + ')} path links, ${r.km.map((k) => k.toFixed(0)).join(' + ')} km, paths stage ${(r.pathsMs / 1000).toFixed(2)} s`,
      );
    }

    const L: string[] = [];
    L.push('# Footpath and game trail density');
    L.push('');
    L.push(
      `Coarse pass at ${COARSE_RESOLUTION}² per face, radius ${fmt(DEFAULT_PLANET_PARAMS.radius / 1000, 0)} km, on ${cpus()[0]?.model ?? 'unknown CPU'} (${cpus().length} threads). P-016's targets by context; the graph tier's slice (D-069, D-581), whose capillaries the zone tier and phase 3 add.`,
    );
    L.push('');
    L.push('| seed | class | links | km | mean (km) | longest (km) | paths stage (ms) |');
    L.push('| ' + Array(7).fill('---').join(' | ') + ' |');
    for (const r of results)
      for (let c = 0; c < PATH_CLASS_NAMES.length; c++)
        L.push(
          `| ${r.seed} | ${PATH_CLASS_NAMES[c]} | ${fmt(r.links[c], 0)} | ${fmt(r.km[c], 0)} | ${fmt(r.meanKm[c])} | ${fmt(r.longestKm[c])} | ${c === 0 ? fmt(r.pathsMs, 0) : ''} |`,
        );
    L.push('');
    L.push(
      'The footpath links by the growth rule their exact endpoints name (settlement points, mill sites, network points), and the trail terminals joined:',
    );
    L.push('');
    L.push('| seed | settlement to settlement | to a mill site | to the network | trail terminals |');
    L.push('| --- | --- | --- | --- | --- |');
    for (const r of results)
      L.push(
        `| ${r.seed} | ${fmt(r.rules.neighbor, 0)} | ${fmt(r.rules.mill, 0)} | ${fmt(r.rules.lane, 0)} | ${fmt(r.links[1]!, 0)} |`,
      );
    L.push(
      'Where a road already crosses the stream at a mill’s cell, the lane’s segment reaches the site and the spur is not stored twice; every site keeps its record and its reaching link (tests/paths.test.ts).',
    );
    if (results.some((r) => r.rules.other > 0))
      L.push('', `Footpath links with no settlement end (a growth bug): ${results.map((r) => r.rules.other).join(', ')}.`);
    L.push('');
    L.push('Km of path per km² of each context, against P-016’s targets:');
    L.push('');
    for (let c = 0; c < PATH_CLASS_NAMES.length; c++) {
      L.push(`**${PATH_CLASS_NAMES[c]}**`);
      L.push('');
      L.push('| seed | ' + CONTEXTS.join(' | ') + ' |');
      L.push('| ' + Array(CONTEXTS.length + 1).fill('---').join(' | ') + ' |');
      for (const r of results)
        L.push(
          `| ${r.seed} | ${r.kmPerKm2[c]!.map((x, i) => `${fmt(x)} of ${fmt(TARGETS[PATH_CLASS_NAMES[c]]![i]![0], 2)}–${fmt(TARGETS[PATH_CLASS_NAMES[c]]![i]![1], 2)}`).join(' | ')} |`,
        );
      L.push('');
    }
    L.push(
      'Mill sites (D-581): the spurs’ targets and the settlements they serve, of the villages, towns and cities (hamlets hold no mills):',
    );
    L.push('');
    L.push('| seed | villages, towns, cities | mill sites | settlements served |');
    L.push('| --- | --- | --- | --- |');
    for (const r of results)
      L.push(`| ${r.seed} | ${fmt(r.villagesPlus, 0)} | ${fmt(r.mills, 0)} | ${fmt(r.served, 0)} |`);
    L.push('');
    L.push('Context areas (km² of land):');
    L.push('');
    L.push('| seed | ' + CONTEXTS.join(' | ') + ' |');
    L.push('| ' + Array(CONTEXTS.length + 1).fill('---').join(' | ') + ' |');
    for (const r of results)
      L.push(`| ${r.seed} | ${r.landKm2.map((x) => fmt(x, 0)).join(' | ')} |`);
    L.push('');

    const out = process.env.OUT ?? 'tools/out/paths.md';
    mkdirSync(dirname(join(process.cwd(), out)), { recursive: true });
    writeFileSync(join(process.cwd(), out), L.join('\n') + '\n');
    console.log(`wrote ${out} (${L.length} lines)`);
  },
  600_000,
);
