/**
 * The detail kernel's edit work per job (WP-2.92a): for the tiles the app builds near roads
 * and portals, how many operator headers, spline segments, ring corners and channel segments
 * the GPU detail kernel's edit stack visits, as `anchorWork` bounds it from the packed lists
 * (every vertex, every `editHeight` and `editCover` call), and for the worst jobs as the kernel
 * counts it on the GPU (`DetailOptions.tally`), with the dispatch's time and its split into
 * submissions (`DISPATCH_WORK`). Run once before a change to the kernel's edits and once after.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/edits.work.preview.ts
 *
 * Env: SEEDS (1983,4,27,7), RECORDS (a folder of tools/alignment.preview.ts records named
 *   align-<seed>.v8; tools/out/wp293a/after), SITES (tools/bench/edits.json), SITE_KINDS
 *   (portal,junction,switchback,abutment,rock,town,path), PER_KIND (40), LEVELS (5..12 for the
 *   sites; the tile holding a site and, from level 7, its eight neighbors), WORLD (1: every
 *   edited tile of levels 5 and 6, world-wide), GPU_JOBS (8: the worst jobs counted and timed
 *   on the GPU), REPS (3), OUT (tools/out/wp292a), TAG (a label: before, after), GRES.
 *
 * Output: OUT/edits-work-<seed>-<TAG>.json and .md, and a line per seed on the log.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import type { CubeFace } from '../src/core/coords';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import { neighborTile, tileForDirection, tileKey, tileKeyString } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { globalMapSampler, terrainEditsFor } from '../src/world/edits';
import { TileSynthesizer } from '../src/world/gpu/tileSynth';
import { TilePagePool, TileSamplePool } from '../src/world/gpu/tilePages';
import { alignmentCorridors, mouthTerraform } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { boreHolds, tunnelInteriors, tunnelRecords } from '../src/world/networks/tunnels';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { buildWorld } from '../src/world/worldBuild';
import { GENERATOR_VERSION } from '../src/world/worldStore';
import { dataTileFor, renderDetailOctaves } from '../src/render/common/terrain/tileMesh';
import {
  detailJobWork,
  dispatchRanges,
  DISPATCH_WORK,
  TileDetailKernel,
} from '../src/render/common/terrain/detailKernel';
import { SLOT_BYTES } from '../src/render/common/terrain/cutGrid';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';

const env = process.env;
const DEG = Math.PI / 180;

interface Site {
  kind: string;
  name: string;
  lat: number;
  lon: number;
}

interface Job {
  tile: string;
  level: number;
  from: string;
  /** anchorWork's bound over the job (visits). */
  bound: number;
  /** The most of any vertex. */
  vertexBound: number;
  /** The job buffer's words. */
  words: number;
  dispatches: number;
  gpu?: {
    visits: number;
    vertexMax: number;
    whole: number;
    split: number;
    dispatches: number;
    /** FNV-1a of the slot's words, whole and split (the same bits before and after a change). */
    hash: string;
    splitHash: string;
  };
}

const quantile = (xs: number[], q: number) => {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))]!;
};
const median = (xs: number[]) => quantile(xs, 0.5);
const sci = (x: number) => (x === 0 ? '0' : x.toExponential(2));

it('counts the detail kernel’s edit work per job', async () => {
  const seeds = (env.SEEDS ?? '1983,4,27,7').split(',');
  const records = env.RECORDS ?? join(import.meta.dirname!, 'out', 'wp293a', 'after');
  const tag = env.TAG ?? `g${GENERATOR_VERSION}`;
  const outDir = env.OUT ?? join(import.meta.dirname!, 'out', 'wp292a');
  mkdirSync(outDir, { recursive: true });
  const kinds = (env.SITE_KINDS ?? 'portal,junction,switchback,abutment,rock,town,path').split(',');
  const perKind = Number(env.PER_KIND ?? 40);
  const levels = (env.LEVELS ?? '5,6,7,8,9,10,11,12').split(',').map(Number);
  const world = (env.WORLD ?? '1') === '1';
  const gpuJobs = Number(env.GPU_JOBS ?? 8);
  const reps = Number(env.REPS ?? 3);
  const sitesFile = env.SITES ?? join(import.meta.dirname!, 'bench', 'edits.json');
  const file = JSON.parse(readFileSync(sitesFile, 'utf8')) as {
    seeds: Record<string, { sites: Site[] }>;
  };
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter');
  const log: string[] = [];
  const say = (s: string) => {
    console.log(s);
    log.push(s);
    writeFileSync(join(outDir, `edits-work-${tag}.log`), log.join('\n') + '\n');
  };

  for (const seed of seeds) {
    const t0 = performance.now();
    const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed });
    const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
    const R = params.radius;
    const { global } = await previewWorld(
      gpu,
      params,
      COARSE_RESOLUTION,
      Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION),
      built.graph,
    );
    const al = deserialize(readFileSync(join(records, `align-${seed}.v8`))) as Alignments;
    const riverIndex = new RiverIndex(global.finish.rivers, {
      height: global.height,
      radius: R,
      lakeDepth: global.finish.drainage.lakeDepth,
      channels: global.finish.channels,
    });
    const tr = tunnelRecords(al);
    const edits = terrainEditsFor({
      radius: R,
      channels: riverIndex,
      corridors: alignmentCorridors(al, params.seed),
      mouths: mouthTerraform(al),
      bores: boreHolds(tr),
      interiors: tunnelInteriors(tr, R),
    });
    const detail = new Noise3(rng(params.seed, 'render-detail'));
    const kernelOpts = {
      radius: R,
      reliefScale: params.reliefScale,
      detail,
      octaves: (level: number) => renderDetailOctaves(level, R).length,
      geology: global.geology,
      edits,
      anchorGround: globalMapSampler(global.height, global.n),
    };

    // The tiles: round the sites, and every edited tile of levels 5 and 6.
    const tiles = new Map<string, { key: TileKey; from: string }>();
    const add = (key: TileKey, from: string) => {
      const k = tileKeyString(key);
      if (!tiles.has(k)) tiles.set(k, { key, from });
    };
    const sites = file.seeds[seed]?.sites ?? [];
    for (const kind of kinds)
      for (const s of sites.filter((x) => x.kind === kind).slice(0, perKind)) {
        const d = latLonToDirection(s.lat * DEG, s.lon * DEG);
        for (const L of levels) {
          const t = tileForDirection(d, L);
          add(t, s.name);
          if (L >= 7)
            for (let dy = -1; dy <= 1; dy++)
              for (let dx = -1; dx <= 1; dx++)
                if (dx !== 0 || dy !== 0) add(neighborTile(t, dx, dy), s.name);
        }
      }
    if (world)
      for (const L of [5, 6])
        for (let face = 0; face < 6; face++)
          for (let y = 0; y < 2 ** L; y++)
            for (let x = 0; x < 2 ** L; x++) {
              const t = tileKey(face as CubeFace, L, x, y);
              if (edits.tileLists(t)) add(t, 'world');
            }

    const jobs: Job[] = [];
    for (const { key, from } of tiles.values()) {
      const lists = edits.tileLists(key);
      if (!lists) continue;
      const src = { dataKey: dataTileFor(key), dataSlot: 0, parentPage: null };
      const { words, work } = detailJobWork(key, src, 0, kernelOpts, lists, null);
      let bound = 0;
      let vertexBound = 0;
      for (const w of work) {
        bound += w;
        vertexBound = Math.max(vertexBound, w);
      }
      jobs.push({
        tile: tileKeyString(key),
        level: key.level,
        from,
        bound,
        vertexBound,
        words: words.length,
        dispatches: dispatchRanges(work, DISPATCH_WORK).length,
      });
    }
    jobs.sort((a, b) => b.bound - a.bound);
    say(
      `seed ${seed}: ${jobs.length} edited jobs of ${tiles.size} tiles (${((performance.now() - t0) / 1000).toFixed(0)} s)`,
    );

    // The worst jobs, counted and timed on the GPU.
    if (gpuJobs > 0) {
      const synth = new TileSynthesizer(global.grid, {
        seed: params.seed,
        reliefScale: params.reliefScale,
        radius: R,
        biome: global.finish.biome,
        lakeDepth: global.finish.drainage.lakeDepth,
        height: global.height,
        forest: global.finish.forest,
        treeline: global.finish.treeline,
        lithology: global.finish.lithology,
        geology: global.geology,
        province: global.finish.province,
        basinCell: global.finish.drainage.basinCell,
        basinLevel: global.finish.drainage.basinLevel,
        index: riverIndex,
      });
      const pages = new TilePagePool(global.grid.gpu, 4, R);
      const samples = new TileSamplePool(global.grid.gpu, 4);
      const whole = new TileDetailKernel(global.grid.gpu, samples, pages, {
        ...kernelOpts,
        tally: true,
        dispatchWork: Infinity,
      });
      const split = new TileDetailKernel(global.grid.gpu, samples, pages, {
        ...kernelOpts,
        tally: true,
      });
      const out = global.grid.gpu.storage(SLOT_BYTES, 'work.slot');
      const worst = jobs.slice(0, gpuJobs);
      // And the worst job of each level, for the spread.
      for (const L of levels) {
        const j = jobs.find((x) => x.level === L);
        if (j && !worst.includes(j)) worst.push(j);
      }
      for (const job of worst) {
        const [f, l, x, y] = job.tile.split('/').map(Number) as [number, number, number, number];
        const key = tileKey(f as CubeFace, l, x, y);
        const dk = dataTileFor(key);
        await synth.synthesize([{ key: dk, page: null, cpu: false, samples: 0 }], pages, samples);
        const src = { dataKey: dk, dataSlot: 0, parentPage: null };
        const time = async (k: TileDetailKernel) => {
          let sum = await k.build(key, src, out, 0);
          const ts: number[] = [];
          for (let r = 0; r < reps; r++) {
            const a = performance.now();
            sum = await k.build(key, src, out, 0);
            ts.push(performance.now() - a);
          }
          return { ms: median(ts), sum };
        };
        const hash = async () => {
          const u = new Uint32Array(await global.grid.gpu.read(out, SLOT_BYTES));
          let h = 0x811c9dc5;
          for (const x of u) h = Math.imul(h ^ x, 0x01000193) >>> 0;
          return h.toString(16).padStart(8, '0');
        };
        const w = await time(whole);
        const wh = await hash();
        const s = await time(split);
        const sh = await hash();
        job.gpu = {
          visits: w.sum.tally!.visits,
          vertexMax: w.sum.tally!.vertexMax,
          whole: w.ms,
          split: s.ms,
          dispatches: s.sum.tally!.dispatches,
          hash: wh,
          splitHash: sh,
        };
        say(
          `  ${job.tile} L${job.level} (${job.from}): bound ${sci(job.bound)}, GPU ${sci(job.gpu.visits)} visits (vertex max ${job.gpu.vertexMax}), ${job.gpu.whole.toFixed(0)} ms whole, ${job.gpu.split.toFixed(0)} ms in ${job.gpu.dispatches} submissions, slot ${wh}${sh === wh ? '' : ` (split ${sh})`}`,
        );
      }
      out.destroy();
      whole.dispose();
      split.dispose();
    }

    // The distribution per level.
    const rows: string[] = [
      `# The detail kernel's edit work, seed ${seed} (${tag})`,
      '',
      `Generator ${GENERATOR_VERSION}; ${jobs.length} edited jobs; budget per submission ${sci(DISPATCH_WORK)} visits (anchorWork's bound).`,
      '',
      '| level | jobs | median bound | 90 % | 99 % | worst | worst vertex | jobs over budget | most submissions |',
      '| ----: | ---: | -----------: | ---: | ---: | ----: | -----------: | ---------------: | ---------------: |',
    ];
    for (const L of levels) {
      const at = jobs.filter((j) => j.level === L);
      const b = at.map((j) => j.bound);
      rows.push(
        `| ${L} | ${at.length} | ${sci(median(b))} | ${sci(quantile(b, 0.9))} | ${sci(quantile(b, 0.99))} | ${sci(Math.max(0, ...b))} | ${sci(Math.max(0, ...at.map((j) => j.vertexBound)))} | ${at.filter((j) => j.bound > DISPATCH_WORK).length} | ${Math.max(0, ...at.map((j) => j.dispatches))} |`,
      );
    }
    rows.push('', '## The worst jobs', '');
    rows.push(
      '| tile | from | bound | GPU visits | vertex max | whole (ms) | split (ms) | submissions | slot |',
    );
    rows.push(
      '| ---- | ---- | ----: | ---------: | ---------: | ---------: | ---------: | ----------: | ---- |',
    );
    for (const j of jobs.filter((x) => x.gpu))
      rows.push(
        `| ${j.tile} | ${j.from} | ${sci(j.bound)} | ${sci(j.gpu!.visits)} | ${j.gpu!.vertexMax} | ${j.gpu!.whole.toFixed(0)} | ${j.gpu!.split.toFixed(0)} | ${j.gpu!.dispatches} | ${j.gpu!.hash}${j.gpu!.splitHash === j.gpu!.hash ? '' : ' ≠'} |`,
      );
    writeFileSync(join(outDir, `edits-work-${seed}-${tag}.md`), rows.join('\n') + '\n');
    writeFileSync(
      join(outDir, `edits-work-${seed}-${tag}.json`),
      JSON.stringify({ seed, tag, generator: GENERATOR_VERSION, budget: DISPATCH_WORK, jobs }) +
        '\n',
    );
    say(rows.slice(4, 4 + 2 + levels.length).join('\n'));
  }
}, 14_400_000);
