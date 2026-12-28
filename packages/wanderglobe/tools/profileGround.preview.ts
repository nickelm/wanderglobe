/**
 * Which ground should the profile read (WP-2.93a, D-554, D-560)? At points of road on the
 * ground spread over a record, the drawn ground before the edits (level 12 with the render
 * detail, `tools/editsTwin.ts`) against the candidates: the router's level-5 relief (bilinear,
 * what generator 27's profile read), the level-6 data tiles alone (Catmull-Rom), the level-6
 * data with the render detail's default octaves (`networks/fineGround.ts`, what the profile
 * reads from generator 28) and the level-9 mesh's facets (24 m, before the edits). And the
 * cost: the data tiles under every plan's points (PLANS), against the level-5 tiles the router
 * reads, and the synthesis time of a batch of each on this machine's GPU.
 *
 *   npx vitest run tools/profileGround.preview.ts --config vitest.tools.config.ts --disable-console-intercept
 *
 * Env: ALIGNMENTS (required), SEED (1983), GRES, N (300 points), PLANS (the plans of
 * tools/alignment.preview.ts: tile counts), OUT (tools/out/wp293a), TAG.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { tileForDirection, tileKeyString } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { TerrainEdits } from '../src/world/edits';
import { TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';
import { alignedPoint } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import {
  drawnGroundSampler,
  planGroundTiles,
  PROFILE_GROUND_LEVEL,
  renderDetailNoise,
} from '../src/world/networks/fineGround';
import type { LinkPlan } from '../src/world/networks/link';
import { ALIGN_LEVEL, tileHeightSampler } from '../src/world/networks/tileHeights';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { dataHeight } from '../src/world/tileSurface';
import { directionToCubeFace } from '../src/core/coords';
import { TILE_TEXELS } from '../src/core/tiles';
import { buildWorld } from '../src/world/worldBuild';
import { facetSampler } from '../src/render/common/terrain/tileMesh';
import type { MeshOptions } from '../src/render/common/terrain/tileMesh';
import { testGpu } from '../tests/gpu/device';
import { EditsTwin } from './editsTwin';
import { previewWorld } from './previewWorld';

const env = process.env;

it('measures the candidates for the profile’s ground', async () => {
  if (!env.ALIGNMENTS) throw new Error('ALIGNMENTS=path to a saved record is required');
  const seed = env.SEED ?? '1983';
  const tag = env.TAG ?? 'ground';
  const outDir = env.OUT ?? join(import.meta.dirname!, 'out', 'wp293a');
  const N = Number(env.N ?? 300);
  mkdirSync(outDir, { recursive: true });
  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed });
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  const R = params.radius;
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter');
  const { global } = await previewWorld(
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
  // The alignment stage's synthesizer (tools/alignment.preview.ts): the settlements' folds too.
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
    settlements: tileSettlements(built.graph.settlements),
  });
  const twin = new EditsTwin(synth, new TerrainEdits({ radius: R }), params);
  const noise = renderDetailNoise(params.seed);
  const plain = {
    radius: R,
    reliefScale: params.reliefScale,
    mode: 'height',
    detail: noise,
  } as MeshOptions;

  const tiles = new Map<string, TileData>();
  const tileAt = async (d: Readonly<Vec3d>, level: number): Promise<[TileKey, TileData]> => {
    const k = tileForDirection(d, level);
    const s = tileKeyString(k);
    if (!tiles.has(s)) tiles.set(s, (await synth.generate([k]))[0]!);
    return [k, tiles.get(s)!];
  };

  // Points of road on the ground, spread evenly over the record (crossSection's SAMPLE).
  const open: number[] = [];
  for (let k = 0; k < al.count; k++)
    for (let i = al.offsets[k]!; i < al.offsets[k + 1]!; i++)
      if (al.structure[i] === 0 && al.cls[i] !== 255) open.push(k, i);
  const stride = Math.max(1, Math.floor(open.length / 2 / N));
  const names = [
    'level 5, bilinear (the router’s; generator 27’s profile)',
    'level 6 data, Catmull-Rom, no detail',
    'level 6 data + render detail (generator 28’s profile)',
    'level 9 mesh facets (24 m), before the edits',
  ];
  const diffs: number[][] = names.map(() => []);
  const uv = { face: 0 as const, u: 0, v: 0 };
  let n = 0;
  for (let q = 0; q < open.length / 2 && n < N; q += stride, n++) {
    const [k, i] = [open[q * 2]!, open[q * 2 + 1]!];
    const d = alignedPoint(al, k, i);
    await twin.load([d]);
    const base = twin.base(d);
    const [k5, t5] = await tileAt(d, ALIGN_LEVEL);
    const l5 = tileHeightSampler(new Map([[tileKeyString(k5), { height: t5.height }]])).height(d);
    const [k6, t6] = await tileAt(d, PROFILE_GROUND_LEVEL);
    directionToCubeFace(d, uv);
    const n6 = TILE_TEXELS << PROFILE_GROUND_LEVEL;
    const l6 = dataHeight(t6, uv.u * n6 - k6.x * TILE_TEXELS, uv.v * n6 - k6.y * TILE_TEXELS);
    const l6d = drawnGroundSampler(new Map([[tileKeyString(k6), t6.height]]), R, noise).height(d);
    const l9 = facetSampler(tileForDirection(d, 9), t6, plain)(d);
    [l5, l6, l6d, l9].forEach((v, j) => diffs[j]!.push(base - v));
  }
  const stat = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b);
    const at = (f: number) => s[Math.min(s.length - 1, Math.floor(f * s.length))]!;
    const mean = s.reduce((a, v) => a + v, 0) / s.length;
    const rms = Math.sqrt(s.reduce((a, v) => a + v * v, 0) / s.length);
    return `${mean.toFixed(2)} | ${rms.toFixed(2)} | ${at(0.05).toFixed(2)} | ${at(0.5).toFixed(2)} | ${at(0.95).toFixed(2)} | ${s.filter((v) => Math.abs(v) > 4).length}`;
  };
  const lines = [
    `# The profile's ground: seed ${seed}, ${tag}`,
    '',
    `Record ${env.ALIGNMENTS}: ${n} points of road on the ground. The drawn ground before the edits (level 12 with the render detail) less each candidate (m).`,
    '',
    '| candidate | mean | RMS | 5% | median | 95% | more than 4 m off |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...names.map((name, j) => `| ${name} | ${stat(diffs[j]!)} |`),
  ];

  // Cost: the tiles under the plans' points, and a batch's synthesis time per level.
  if (env.PLANS) {
    const plans = deserialize(readFileSync(env.PLANS)) as LinkPlan[];
    const k6 = new Set<string>();
    const k5 = new Set<string>();
    let points = 0;
    for (const p of plans) {
      for (const k of planGroundTiles(p.points)) k6.add(tileKeyString(k));
      points += p.s.length;
      const d = new Vec3d();
      for (let i = 0; i < p.points.length; i += 3) {
        d.set(p.points[i]!, p.points[i + 1]!, p.points[i + 2]!);
        k5.add(tileKeyString(tileForDirection(d, ALIGN_LEVEL)));
      }
    }
    const time = async (level: number) => {
      const keys: TileKey[] = [];
      const d = new Vec3d();
      const p = plans[Math.floor(plans.length / 2)]!;
      const seen = new Set<string>();
      for (let i = 0; i < p.points.length && keys.length < 16; i += 3) {
        d.set(p.points[i]!, p.points[i + 1]!, p.points[i + 2]!);
        const k = tileForDirection(d, level);
        if (!seen.has(tileKeyString(k))) keys.push(k);
        seen.add(tileKeyString(k));
      }
      await synth.generate(keys.slice(0, 1));
      const t0 = performance.now();
      for (let i = 0; i < keys.length; i += 8) await synth.generate(keys.slice(i, i + 8));
      return (performance.now() - t0) / keys.length;
    };
    const ms5 = await time(ALIGN_LEVEL);
    const ms6 = await time(PROFILE_GROUND_LEVEL);
    lines.push(
      '',
      `Tiles: ${plans.length} plans, ${points} points; level-6 data tiles under the points ${k6.size}, level-5 tiles under the points ${k5.size} (the router reads ${al.tiles} level-5 tiles under its bands). Synthesis on this machine's GPU: ${ms5.toFixed(0)} ms a level-5 tile, ${ms6.toFixed(0)} ms a level-6 tile (batches of 8). The synthesizer bakes no level past 6 (MAX_BAKED_LEVEL; its shortest wavelength is 100 m): a level-9 surface is the level-6 data with the render detail, as level 12's is.`,
    );
  }
  writeFileSync(join(outDir, `ground-${seed}-${tag}.md`), lines.join('\n') + '\n');
  console.log(lines.join('\n'));
}, 3_600_000);
