/**
 * The settle pass's cost on the GPU (WP-2.94b part 3, D-577): `bakeResidual` over a seeded sample
 * of the world's patches (level-9 tiles holding bank blocks), timed, and the whole world's time
 * extrapolated from it by the blocks it evaluates and the data tiles it synthesizes.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/settleBake.preview.ts
 *   env: ALIGNMENTS (a saved record, required), SEED (1983), GRES, PATCHES (24), OUT
 *        (tools/out/wp294b/part3/bake), FACTOR (the GPU's speed over this adapter's, for the
 *        extrapolation; D-577 takes 50 to 100 over lavapipe: FACTOR_LO, FACTOR_HI), PROFILE=1 (waits
 *        for the GPU after the input pass and after the steps, to time them apart)
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { rng } from '../src/core/rng';
import { tileKey, tileKeyString } from '../src/core/tiles';
import type { CubeFace } from '../src/core/coords';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { terrainEditsFor, globalMapSampler } from '../src/world/edits';
import { blockOf, patchBlocks, SETTLE } from '../src/world/edits/settle';
import { encodePages } from '../src/world/edits/residual';
import { TileSynthesizer } from '../src/world/gpu/tileSynth';
import { alignmentCorridors, mouthTerraform } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { settleBlocks } from '../src/world/networks/settleBlocks';
import {
  boreHolds,
  tunnelInteriors,
  tunnelMouthSegments,
  tunnelRecords,
} from '../src/world/networks/tunnels';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { buildWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';
import { settleAround } from './settleBake';

const env = process.env;

it(
  'times the settle pass on the GPU',
  async () => {
    if (!env.ALIGNMENTS) throw new Error('ALIGNMENTS=path to a saved record is required');
    const seed = env.SEED ?? '1983';
    const outDir = env.OUT ?? join(import.meta.dirname!, 'out', 'wp294b', 'part3', 'bake');
    mkdirSync(outDir, { recursive: true });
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
    const holes = tunnelMouthSegments(records, R);
    const edits = terrainEditsFor({
      radius: R,
      channels: riverIndex,
      corridors: alignmentCorridors(al, params.seed),
      mouths: mouthTerraform(al),
      bores: boreHolds(records),
      interiors: tunnelInteriors(records, R),
    });
    const synth = new TileSynthesizer(global.grid, {
      seed: params.seed,
      reliefScale: params.reliefScale,
      radius: R,
      biome: global.finish.biome,
      lakeDepth: global.finish.drainage.lakeDepth,
      height: global.height,
      forest: global.finish.forest,
      treeline: global.finish.treeline,
      windEast: world.maps.windEast,
      windNorth: world.maps.windNorth,
      lithology: global.finish.lithology,
      geology: global.geology,
      province: global.finish.province,
      basinCell: global.finish.drainage.basinCell,
      basinLevel: global.finish.drainage.basinLevel,
      index: riverIndex,
    });

    // The world's patches, their evaluated blocks (own and halo) and data tiles.
    const t0 = performance.now();
    const { bank } = settleBlocks(al, R, holes);
    const selectMs = performance.now() - t0;
    const per9 = SETTLE.cells / SETTLE.block / 512;
    const per6 = SETTLE.cells / SETTLE.block / 64;
    const patches = new Map<string, [number, number][]>();
    const faceOf = new Map<string, number>();
    const data6 = new Set<string>();
    const tiles8 = new Set<number>();
    const per8 = SETTLE.cells / SETTLE.block / 256;
    for (const key of bank) {
      const { face, bx, by } = blockOf(key);
      const k = `${face}/${Math.floor(bx / per9)}/${Math.floor(by / per9)}`;
      let e = patches.get(k);
      if (!e) {
        patches.set(k, (e = []));
        faceOf.set(k, face);
      }
      e.push([bx, by]);
      tiles8.add((face * 256 + Math.floor(by / per8)) * 256 + Math.floor(bx / per8));
      data6.add(
        tileKeyString(tileKey(face as CubeFace, 6, Math.floor(bx / per6), Math.floor(by / per6))),
      );
    }
    let worldEvaluated = 0;
    for (const [k, own] of patches)
      worldEvaluated += patchBlocks(faceOf.get(k)!, own, () => false, R).count;

    // A seeded sample of whole patches, baked.
    const want = Number(env.PATCHES ?? 24);
    const keys = [...patches.keys()].sort();
    const pick = rng(params.seed, 'settle-bake-sample');
    const chosen = new Set<string>();
    while (chosen.size < Math.min(want, keys.length)) chosen.add(pick.pick(keys));
    const lines: string[] = [];
    const say = (s: string) => {
      lines.push(s);
      console.log(s);
    };
    const blockKeyOf = (face: number, bx: number, by: number) =>
      (face * (SETTLE.cells / SETTLE.block) + by) * (SETTLE.cells / SETTLE.block) + bx;
    // The pipelines' compile, once, outside the timing: one block of the first patch, baked.
    const first = keys.find((k) => chosen.has(k))!;
    const [fx, fy] = patches.get(first)![0]!;
    const warm = blockKeyOf(faceOf.get(first)!, fx, fy);
    await settleAround(
      synth,
      edits,
      al,
      holes,
      params,
      globalMapSampler(global.height, global.n),
      null,
      0,
      () => {},
      (key) => key === warm,
    );
    const sampleKeys = new Set<number>();
    for (const k of chosen) {
      const face = faceOf.get(k)!;
      for (const [bx, by] of patches.get(k)!) sampleKeys.add(blockKeyOf(face, bx, by));
    }
    const out = await settleAround(
      synth,
      edits,
      al,
      holes,
      params,
      globalMapSampler(global.height, global.n),
      null,
      0,
      say,
      (key) => sampleKeys.has(key),
      env.PROFILE === '1',
    );
    const s = out.stats;
    const bytes = encodePages(out.pages).length;
    const factorLo = Number(env.FACTOR_LO ?? 50);
    const factorHi = Number(env.FACTOR_HI ?? 100);
    const gpuPerBlock = s.gpuMs / Math.max(1, s.evaluatedBlocks);
    const synthPerTile = s.synthMs / Math.max(1, s.dataTiles);
    // The CPU's share is mostly the jobs (the edits packed per level-8 tile), one per tile a patch touches.
    const cpuPerJob = s.cpuMs / Math.max(1, s.jobs);
    const worldGpu = gpuPerBlock * worldEvaluated;
    const worldSynth = synthPerTile * data6.size;
    const worldCpu = cpuPerJob * tiles8.size;
    const summary = {
      seed,
      bankBlocks: bank.size,
      patches: patches.size,
      worldEvaluated,
      dataTiles6: data6.size,
      tiles8: tiles8.size,
      selectMs,
      sample: s,
      sampleBytes: bytes,
      perBlockGpuMs: gpuPerBlock,
      perTileSynthMs: synthPerTile,
      worldGpuMs: worldGpu,
      worldSynthMs: worldSynth,
      worldCpuMs: worldCpu,
      onGpuLo: (worldGpu + worldSynth) / factorHi + worldCpu,
      onGpuHi: (worldGpu + worldSynth) / factorLo + worldCpu,
    };
    say(
      `world: ${bank.size} bank blocks in ${patches.size} patches, ${worldEvaluated} evaluated with their halo ` +
        `(${((worldEvaluated * 256) / 1e9).toFixed(2)} G nodes), ${data6.size} level-6 data tiles, ${tiles8.size} level-8 tiles; selected in ${(selectMs / 1000).toFixed(1)} s`,
    );
    say(
      `sample: ${s.patches} patches, ${s.ownBlocks} own and ${s.evaluatedBlocks} evaluated blocks, ${s.dataTiles} data tiles, ` +
        `${s.keptBlocks} kept (${bytes} B coded); GPU ${(s.gpuMs / 1000).toFixed(1)} s, synthesis ${(s.synthMs / 1000).toFixed(1)} s, CPU ${(s.cpuMs / 1000).toFixed(1)} s`,
    );
    say(
      `here: ${gpuPerBlock.toFixed(2)} ms per evaluated block on the GPU, ${synthPerTile.toFixed(0)} ms per data tile, ` +
        `${cpuPerJob.toFixed(1)} ms per job (${s.jobs}) on the CPU; input ${(s.inputMs / 1000).toFixed(1)} s, steps ${(s.stepsMs / 1000).toFixed(1)} s; the world ${(worldGpu / 1000).toFixed(0)} s GPU + ${(worldSynth / 1000).toFixed(0)} s synthesis + ${(worldCpu / 1000).toFixed(1)} s CPU`,
    );
    say(
      `on a GPU ${factorLo}–${factorHi}× this adapter (D-577): ${(summary.onGpuLo / 1000).toFixed(1)}–${(summary.onGpuHi / 1000).toFixed(1)} s a world (the CPU's share not scaled)`,
    );
    writeFileSync(
      join(outDir, `bake-${seed}${env.TAG ?? ''}.json`),
      JSON.stringify(summary, null, 2),
    );
    writeFileSync(
      join(outDir, `bake-${seed}${env.TAG ?? ''}.md`),
      `# The settle pass's cost, seed ${seed}\n\n` + lines.map((l) => `- ${l}`).join('\n') + '\n',
    );
  },
  6 * 3600_000,
);
