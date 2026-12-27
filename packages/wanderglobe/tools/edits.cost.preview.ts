/**
 * The edits' per-tile cost (WP-2.92): how long the GPU detail kernel takes to write an edited
 * tile, with the world's edits and without them, and how long the CPU twin takes to build the
 * same tile's mesh, at the benchmark sites of a seed (portals, switchbacks, junctions,
 * cuttings) at levels 7 to 12. Run once on the code before a change to the edits and once
 * after, on the same machine: the package's bound is the edited tiles' cost.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/edits.cost.preview.ts
 *
 * Env: ALIGNMENTS (required: a record of tools/alignment.preview.ts, SAVE), SEED (1983), GRES,
 *   SITES (tools/bench/edits.json), LEVELS (7,9,11,12), SITE_KINDS (portal,switchback,junction,
 *   cutting), PER_KIND (3: sites of each kind), REPS (5: timed builds per tile and setting),
 *   OUT (tools/out/wp292), TAG (a label: before, after), CARVE=0 (the plain banks), BERMS=0
 *   (without the third setting: the edits with the roads' berms, WP-2.103, timed beside the
 *   others in the same run), ORGANIC_COST=0 (without the fourth: the edits with the organic
 *   roads' surface switched off, WP-2.104a, from BASE, a second record, by default ALIGNMENTS,
 *   timed beside the others in the same run); ORGANIC, ROAD_UNDULATION, ROAD_CAMBER, ROAD_WIDTH
 *   set the first setting's organic switches.
 *
 * Output: OUT/edits-cost-<seed>-<TAG>.json and a table on the log.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import { tileForDirection, tileKeyString } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { globalMapSampler, RETAIN, terrainEditsFor } from '../src/world/edits';
import { TileSynthesizer } from '../src/world/gpu/tileSynth';
import { TilePagePool, TileSamplePool } from '../src/world/gpu/tilePages';
import { alignmentCorridors, mouthTerraform } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { alignmentBerms, bermLine } from '../src/world/networks/berms';
import { organicSwitchesFromEnv } from '../src/world/networks/organicRoads';
import { boreHolds, tunnelInteriors, tunnelRecords } from '../src/world/networks/tunnels';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { buildWorld } from '../src/world/worldBuild';
import { GENERATOR_VERSION } from '../src/world/worldStore';
import {
  buildTileMesh,
  dataTileFor,
  renderDetailOctaves,
} from '../src/render/common/terrain/tileMesh';
import type { MeshOptions } from '../src/render/common/terrain/tileMesh';
import { TileDetailKernel } from '../src/render/common/terrain/detailKernel';
import { SLOT_BYTES } from '../src/render/common/terrain/cutGrid';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';

const env = process.env;
// The retaining walls over the mouths (WP-2.134, off by default, D-745): RETAINING_WALLS=1 builds them.
RETAIN.enabled = env.RETAINING_WALLS === '1';
const DEG = Math.PI / 180;

interface Site {
  kind: string;
  name: string;
  lat: number;
  lon: number;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length === 0 ? 0 : s[Math.floor(s.length / 2)]!;
};

it('times the edited tiles', async () => {
  if (!env.ALIGNMENTS) throw new Error('ALIGNMENTS=path to a saved record is required');
  const seed = env.SEED ?? '1983';
  const tag = env.TAG ?? `g${GENERATOR_VERSION}`;
  const outDir = env.OUT ?? join(import.meta.dirname!, 'out', 'wp292');
  mkdirSync(outDir, { recursive: true });
  const levels = (env.LEVELS ?? '7,9,11,12').split(',').map(Number);
  const kinds = (env.SITE_KINDS ?? 'portal,switchback,junction,cutting').split(',');
  const perKind = Number(env.PER_KIND ?? 3);
  const reps = Number(env.REPS ?? 5);
  const log: string[] = [];
  const say = (s: string) => {
    log.push(s);
    writeFileSync(join(outDir, `edits-cost-${seed}-${tag}.log`), log.join('\n') + '\n');
  };

  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed });
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  const R = params.radius;
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter');
  const { world, global } = await previewWorld(
    gpu,
    params,
    COARSE_RESOLUTION,
    Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION),
    built.graph,
  );
  const al = deserialize(readFileSync(env.ALIGNMENTS)) as Alignments;
  const riverIndex = new RiverIndex(global.finish.rivers, {
    height: global.height,
    radius: R,
    lakeDepth: global.finish.drainage.lakeDepth,
    channels: global.finish.channels,
  });
  const records = tunnelRecords(al);
  const t0 = performance.now();
  // The banks carved by the ground as the app has them (CARVE=0: the plain runs).
  const geology = env.CARVE === '0' ? null : (global.geology ?? null);
  const organic = organicSwitchesFromEnv(env);
  const corridors = alignmentCorridors(al, params.seed, geology, organic);
  const parts = {
    radius: R,
    channels: riverIndex,
    corridors,
    mouths: mouthTerraform(al),
    bores: boreHolds(records),
    interiors: tunnelInteriors(records, R),
  };
  const edits = terrainEditsFor(parts);
  const assembly = performance.now() - t0;
  say(`seed ${seed}, ${tag}: edits assembled in ${assembly.toFixed(0)} ms`);
  // The same edits with the roads' berms (WP-2.103), timed beside them in the same run; BERMS=0
  // leaves the third setting out.
  const t1 = performance.now();
  const berms = env.BERMS === '0' ? null : alignmentBerms(al, corridors, geology);
  const bermEdits = berms ? terrainEditsFor({ ...parts, berms: berms.berms }) : null;
  const bermMs = performance.now() - t1;
  if (berms)
    say(`${bermLine(berms.stats)}; the edits with them assembled in ${bermMs.toFixed(0)} ms`);
  // The same tiles with the organic roads' surface off (WP-2.104a), from BASE's record (the
  // plans before the wobble) or this one; ORGANIC_COST=0 leaves the fourth setting out.
  const t2 = performance.now();
  const base = env.BASE ? (deserialize(readFileSync(env.BASE)) as Alignments) : al;
  const flatEdits =
    env.ORGANIC_COST === '0'
      ? null
      : terrainEditsFor({
          ...parts,
          corridors: alignmentCorridors(base, params.seed, geology, {
            undulation: false,
            camber: false,
            width: false,
          }),
          mouths: mouthTerraform(base),
          bores: boreHolds(tunnelRecords(base)),
          interiors: tunnelInteriors(tunnelRecords(base), R),
        });
  const flatMs = performance.now() - t2;
  if (flatEdits)
    say(
      `organic ${JSON.stringify(organic)}; the edits without the surface${env.BASE ? ' from BASE' : ''} assembled in ${flatMs.toFixed(0)} ms`,
    );

  const sitesFile = env.SITES ?? join(import.meta.dirname!, 'bench', 'edits.json');
  const file = JSON.parse(readFileSync(sitesFile, 'utf8')) as {
    seeds: Record<string, { sites: Site[] }>;
  };
  const sites: Site[] = [];
  for (const k of kinds)
    sites.push(...(file.seeds[seed]?.sites ?? []).filter((s) => s.kind === k).slice(0, perKind));
  const tiles = new Map<string, { key: TileKey; site: string }>();
  for (const s of sites) {
    const d = latLonToDirection(s.lat * DEG, s.lon * DEG);
    for (const L of levels) {
      const t = tileForDirection(d, L);
      tiles.set(tileKeyString(t), { key: t, site: s.name });
    }
  }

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
    lithology: global.finish.lithology,
    geology: global.geology,
    province: global.finish.province,
    basinCell: global.finish.drainage.basinCell,
    basinLevel: global.finish.drainage.basinLevel,
    index: riverIndex,
  });
  const pages = new TilePagePool(global.grid.gpu, 4, R);
  const samples = new TileSamplePool(global.grid.gpu, 4);
  const detail = new Noise3(rng(params.seed, 'render-detail'));
  const octaves = (level: number) => renderDetailOctaves(level, R).length;
  const kernelOpts = {
    radius: R,
    reliefScale: params.reliefScale,
    detail,
    octaves,
    geology: global.geology,
    anchorGround: globalMapSampler(global.height, global.n),
  };
  const withEdits = new TileDetailKernel(global.grid.gpu, samples, pages, {
    ...kernelOpts,
    edits,
  });
  const plain = new TileDetailKernel(global.grid.gpu, samples, pages, kernelOpts);
  const withBerms = bermEdits
    ? new TileDetailKernel(global.grid.gpu, samples, pages, { ...kernelOpts, edits: bermEdits })
    : null;
  const withFlat = flatEdits
    ? new TileDetailKernel(global.grid.gpu, samples, pages, { ...kernelOpts, edits: flatEdits })
    : null;
  const out = global.grid.gpu.storage(SLOT_BYTES, 'cost.slot');

  interface Row {
    site: string;
    tile: string;
    level: number;
    edited: boolean;
    /** Whether a berm reaches the tile, and the times with the berms (0 without BERMS). */
    bermed: boolean;
    gpuBerms: number;
    cpuBerms: number;
    gpuEdits: number;
    /** The times with the organic surface off (0 without ORGANIC_COST). */
    gpuFlat: number;
    cpuFlat: number;
    gpuPlain: number;
    cpuEdits: number;
    cpuPlain: number;
  }
  const rows: Row[] = [];
  let loaded = '';
  for (const { key, site } of [...tiles.values()].sort(
    (a, b) =>
      tileKeyString(dataTileFor(a.key)).localeCompare(tileKeyString(dataTileFor(b.key))) ||
      a.key.level - b.key.level,
  )) {
    const dk = dataTileFor(key);
    const dks = tileKeyString(dk);
    const [res] = await synth.synthesize(
      [{ key: dk, page: null, cpu: true, samples: 0 }],
      pages,
      samples,
    );
    loaded = dks;
    const data = res!.data!;
    const src = { dataKey: dk, dataSlot: 0, parentPage: null };
    const edited = edits.forTile(key) !== null;
    const time = async (k: TileDetailKernel) => {
      await k.build(key, src, out, 0);
      await k.build(key, src, out, 0);
      const ts: number[] = [];
      for (let r = 0; r < reps; r++) {
        const a = performance.now();
        await k.build(key, src, out, 0);
        ts.push(performance.now() - a);
      }
      return median(ts);
    };
    const meshOpts: MeshOptions = {
      radius: R,
      reliefScale: params.reliefScale,
      mode: 'biome',
      detail,
      lakeShore: true,
    };
    const cpu = (o: MeshOptions) => {
      buildTileMesh(key, { data, parentData: null }, o);
      const ts: number[] = [];
      for (let r = 0; r < Math.max(1, Math.floor(reps / 2)); r++) {
        const a = performance.now();
        buildTileMesh(key, { data, parentData: null }, o);
        ts.push(performance.now() - a);
      }
      return median(ts);
    };
    // The organic pair timed in turns, each rep's first alternating, so neither gains from
    // the other's warm caches (the second of two settings timed one after the other ran about
    // 8% faster on lavapipe).
    const pairGpu = async (a: TileDetailKernel, b: TileDetailKernel) => {
      for (const k of [a, b, a, b]) await k.build(key, src, out, 0);
      const ta: number[] = [];
      const tb: number[] = [];
      for (let r = 0; r < 2 * reps; r++) {
        for (const [k, ts] of r % 2 === 0
          ? ([
              [a, ta],
              [b, tb],
            ] as const)
          : ([
              [b, tb],
              [a, ta],
            ] as const)) {
          const t = performance.now();
          await k.build(key, src, out, 0);
          ts.push(performance.now() - t);
        }
      }
      return [median(ta), median(tb)] as const;
    };
    const pairCpu = (a: MeshOptions, b: MeshOptions) => {
      for (const o of [a, b]) buildTileMesh(key, { data, parentData: null }, o);
      const ta: number[] = [];
      const tb: number[] = [];
      for (let r = 0; r < Math.max(2, reps); r++) {
        for (const [o, ts] of r % 2 === 0
          ? ([
              [a, ta],
              [b, tb],
            ] as const)
          : ([
              [b, tb],
              [a, ta],
            ] as const)) {
          const t = performance.now();
          buildTileMesh(key, { data, parentData: null }, o);
          ts.push(performance.now() - t);
        }
      }
      return [median(ta), median(tb)] as const;
    };
    const gpuPair = withFlat ? await pairGpu(withEdits, withFlat) : null;
    const cpuPair = flatEdits
      ? pairCpu({ ...meshOpts, edits }, { ...meshOpts, edits: flatEdits })
      : null;
    const row: Row = {
      site,
      tile: tileKeyString(key),
      level: key.level,
      edited,
      bermed: false,
      gpuEdits: gpuPair ? gpuPair[0] : await time(withEdits),
      gpuBerms: withBerms ? await time(withBerms) : 0,
      gpuFlat: gpuPair ? gpuPair[1] : 0,
      gpuPlain: await time(plain),
      cpuEdits: cpuPair ? cpuPair[0] : cpu({ ...meshOpts, edits }),
      cpuBerms: bermEdits ? cpu({ ...meshOpts, edits: bermEdits }) : 0,
      cpuFlat: cpuPair ? cpuPair[1] : 0,
      cpuPlain: cpu(meshOpts),
    };
    if (bermEdits) {
      // A berm reaches the tile where its lists hold a landform operator.
      const lists = bermEdits.tileLists(key);
      row.bermed =
        lists !== null &&
        Array.from(lists.pieces).some(
          (p) => bermEdits.stack.opLayer[bermEdits.stack.pieceOp[p]!]! === 1,
        );
    }
    rows.push(row);
    say(
      `${site} ${row.tile} L${row.level}${edited ? '' : ' (no edits)'}${row.bermed ? ' (berms)' : ''}: ` +
        `GPU ${row.gpuEdits.toFixed(1)} / ${row.gpuPlain.toFixed(1)} ms` +
        (withBerms ? `, with the berms ${row.gpuBerms.toFixed(1)} ms` : '') +
        (withFlat ? `, organic off ${row.gpuFlat.toFixed(1)} ms` : '') +
        `, CPU ${row.cpuEdits.toFixed(1)} / ${row.cpuPlain.toFixed(1)} ms` +
        (bermEdits ? `, with the berms ${row.cpuBerms.toFixed(1)} ms` : '') +
        (flatEdits ? `, organic off ${row.cpuFlat.toFixed(1)} ms` : ''),
    );
  }
  void loaded;
  out.destroy();
  withEdits.dispose();
  plain.dispose();
  withBerms?.dispose();
  withFlat?.dispose();

  const ed = rows.filter((r) => r.edited);
  const sum = (f: (r: Row) => number) => ed.reduce((s, r) => s + f(r), 0);
  const summary = {
    seed,
    tag,
    generator: GENERATOR_VERSION,
    tiles: rows.length,
    edited: ed.length,
    assemblyMs: Math.round(assembly),
    bermed: ed.filter((r) => r.bermed).length,
    bermAssemblyMs: Math.round(bermMs),
    gpuBermsMs: sum((r) => r.gpuBerms),
    cpuBermsMs: sum((r) => r.cpuBerms),
    gpuEditsBermedMs: ed.filter((r) => r.bermed).reduce((s, r) => s + r.gpuEdits, 0),
    gpuBermsBermedMs: ed.filter((r) => r.bermed).reduce((s, r) => s + r.gpuBerms, 0),
    flatAssemblyMs: Math.round(flatMs),
    gpuFlatMs: sum((r) => r.gpuFlat),
    cpuFlatMs: sum((r) => r.cpuFlat),
    gpuEditsMs: sum((r) => r.gpuEdits),
    gpuPlainMs: sum((r) => r.gpuPlain),
    cpuEditsMs: sum((r) => r.cpuEdits),
    cpuPlainMs: sum((r) => r.cpuPlain),
    byLevel: Object.fromEntries(
      levels.map((L) => {
        const at = ed.filter((r) => r.level === L);
        return [
          L,
          {
            tiles: at.length,
            gpuEdits: at.reduce((s, r) => s + r.gpuEdits, 0),
            gpuPlain: at.reduce((s, r) => s + r.gpuPlain, 0),
            gpuFlat: at.reduce((s, r) => s + r.gpuFlat, 0),
            cpuFlat: at.reduce((s, r) => s + r.cpuFlat, 0),
            cpuEdits: at.reduce((s, r) => s + r.cpuEdits, 0),
            cpuPlain: at.reduce((s, r) => s + r.cpuPlain, 0),
          },
        ];
      }),
    ),
  };
  say(
    `edited tiles ${ed.length} of ${rows.length}: GPU ${summary.gpuEditsMs.toFixed(0)} ms with edits, ${summary.gpuPlainMs.toFixed(0)} ms without; CPU ${summary.cpuEditsMs.toFixed(0)} / ${summary.cpuPlainMs.toFixed(0)} ms` +
      (flatEdits
        ? `; organic off GPU ${summary.gpuFlatMs.toFixed(0)} ms, CPU ${summary.cpuFlatMs.toFixed(0)} ms`
        : ''),
  );
  writeFileSync(
    join(outDir, `edits-cost-${seed}-${tag}.json`),
    JSON.stringify({ summary, rows }, null, 2) + '\n',
  );
}, 7_200_000);
