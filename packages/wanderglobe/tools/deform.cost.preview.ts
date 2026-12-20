/**
 * Layer 0's cost in the detail kernel (WP-2.101a): how long the GPU detail kernel takes to write
 * an edited tile (two corridors and a pad round the highest peak of a small world) at levels 8,
 * 10 and 12, and with `DEFORM=1` the same tiles with the deformation stress set over the edits.
 * Run once on the code before the change and once after, on the same machine: the package's
 * bound is the edited tiles' cost without records (D-645).
 *
 *   npx vitest run --config vitest.tools.config.ts tools/deform.cost.preview.ts
 *
 * Env: REPS (15: timed builds per tile, the median kept), LEVELS (8,10,12), TAG (a label),
 *   DEFORM=1 (the stress set too), OUT (tools/out/wp2101).
 *
 * Output: OUT/deform-cost-<TAG>.json and a table on the log.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { cubeFaceUvToDirection } from '../src/core/coords';
import type { CubeFace } from '../src/core/coords';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import { tileForDirection, tileKeyString } from '../src/core/tiles';
import type { Vec3d } from '../src/core/vec3d';
import { offsetPoint, globalMapSampler, TerrainEdits } from '../src/world/edits';
import type { TerrainEditsOptions } from '../src/world/edits';
import { finishWorld } from '../src/world/finishWorld';
import { buildGlobalWorld } from '../src/world/globalPipeline';
import { TileSynthesizer } from '../src/world/gpu/tileSynth';
import { TilePagePool, TileSamplePool } from '../src/world/gpu/tilePages';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { generateWorld } from '../src/world/pipeline';
import { RiverIndex } from '../src/world/riverIndex';
import { renderDetailOctaves } from '../src/render/common/terrain/tileMesh';
import { TileDetailKernel } from '../src/render/common/terrain/detailKernel';
import { SLOT_BYTES } from '../src/render/common/terrain/cutGrid';
import { testGpu } from '../tests/gpu/device';

const env = process.env;
const REPS = Number(env.REPS ?? 15);
const LEVELS = (env.LEVELS ?? '8,10,12').split(',').map(Number);
const OUT = env.OUT ?? 'tools/out/wp2101';
const TAG = env.TAG ?? 'run';

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;

it('times the detail kernel on edited tiles', async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('no GPU adapter');
  const params = { ...DEFAULT_PLANET_PARAMS, erosionStrength: 0.3 };
  const R = params.radius;
  const world = generateWorld(params, { resolution: 64 });
  const g = await buildGlobalWorld(gpu, params, world, {
    n: 256,
    finish: async (input) => finishWorld(input),
  });
  const index = new RiverIndex(g.finish.rivers, {
    height: g.height,
    radius: R,
    lakeDepth: g.finish.drainage.lakeDepth,
  });
  const synth = new TileSynthesizer(g.grid, {
    seed: params.seed,
    reliefScale: params.reliefScale,
    radius: R,
    biome: g.finish.biome,
    lakeDepth: g.finish.drainage.lakeDepth,
    height: g.height,
    forest: g.finish.forest,
    treeline: g.finish.treeline,
    lithology: g.finish.lithology,
    geology: g.geology,
    province: g.finish.province,
    basinCell: g.finish.drainage.basinCell,
    basinLevel: g.finish.drainage.basinLevel,
    index,
  });
  const pages = new TilePagePool(g.grid.gpu, 8, R);
  const samples = new TileSamplePool(g.grid.gpu, 8);
  const detail = new Noise3(rng(params.seed, 'render-detail'));

  const n = g.n;
  let best = 0;
  for (let c = 0; c < g.height.length; c++)
    if (g.height[c]! > g.height[best]! && g.finish.drainage.lakeDepth[c]! <= 0) best = c;
  const top: Vec3d = cubeFaceUvToDirection(
    Math.floor(best / (n * n)) as CubeFace,
    ((best % n) + 0.5) / n,
    ((Math.floor(best / n) % n) + 0.5) / n,
  );
  const d6 = tileForDirection(top, 6);
  const [data] = (
    await synth.synthesize([{ key: d6, page: null, cpu: true, samples: 0 }], pages, samples)
  ).map((r) => r.data!);
  const h0 = data!.height[0]!;
  const line = (heading: number, len: number, dz: number) => {
    const a = offsetPoint(top, heading, -len / 2, 0, R);
    const b = offsetPoint(top, heading, len / 2, 0, R);
    return {
      points: Float64Array.from([a.x, a.y, a.z, b.x, b.y, b.z]),
      elevation: Float64Array.from([h0 + dz, h0 + dz]),
    };
  };
  const pad = offsetPoint(top, 1.0, 60, -40, R);
  const base: TerrainEditsOptions = {
    radius: R,
    corridors: [
      {
        ...line(0.3, 1400, -9),
        halfWidth: 4,
        fillRun: 1.5,
        cutRun: 1,
        reach: 40,
        fade: 10,
        priority: 1,
      },
      {
        ...line(1.9, 1200, 6),
        halfWidth: 3,
        fillRun: 1.5,
        cutRun: 1,
        reach: 35,
        fade: 10,
        priority: 2,
      },
    ],
    pads: [
      {
        center: pad,
        heading: 0.4,
        along0: -20,
        along1: 20,
        across0: -10,
        across1: 12,
        elevation: h0,
        margin: 12,
      },
    ],
  };
  const settings: [string, TerrainEdits][] = [['edits', new TerrainEdits(base)]];
  if (env.DEFORM === '1') {
    // Resolved at run time, so the file also runs on the code before layer 0 existed.
    const path = '../src/world/edits/deformStress';
    const { deformStressSet } = (await import(/* @vite-ignore */ path)) as {
      deformStressSet: (c: Vec3d, R: number) => { ops: unknown[]; pins: unknown[] };
    };
    const { ops, pins } = deformStressSet(top, R);
    settings.push([
      'edits+layer0',
      new TerrainEdits({ ...base, deform: ops, pins } as TerrainEditsOptions),
    ]);
  }

  const rows: { tile: string; setting: string; ms: number }[] = [];
  for (const [name, edits] of settings) {
    const kernel = new TileDetailKernel(g.grid.gpu, samples, pages, {
      radius: R,
      reliefScale: params.reliefScale,
      detail,
      edits,
      anchorGround: globalMapSampler(g.height, g.n),
      octaves: (level) => renderDetailOctaves(level, R).length,
      geology: g.geology,
    });
    const out = g.grid.gpu.storage(SLOT_BYTES, 'cost.slot');
    for (const level of LEVELS) {
      const t = tileForDirection(top, level);
      const src = { dataKey: d6, dataSlot: 0, parentPage: null };
      await kernel.build(t, src, out, 0, null);
      const times: number[] = [];
      for (let r = 0; r < REPS; r++) {
        const t0 = performance.now();
        await kernel.build(t, src, out, 0, null);
        times.push(performance.now() - t0);
      }
      rows.push({ tile: tileKeyString(t), setting: name, ms: median(times) });
    }
    out.destroy();
    kernel.dispose();
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(
    join(OUT, `deform-cost-${TAG}.json`),
    JSON.stringify({ tag: TAG, REPS, rows }, null, 2),
  );
  console.log(
    [
      '| tile | setting | median ms |',
      '| --- | --- | --- |',
      ...rows.map((r) => `| ${r.tile} | ${r.setting} | ${r.ms.toFixed(2)} |`),
    ].join('\n'),
  );
});
