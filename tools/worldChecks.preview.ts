/**
 * The build's cheap checks on the benchmark seeds (WP-2.99, `src/world/networks/worldChecks.ts`,
 * D-501): the same functions the app runs as its last stage, on a saved alignment record and the
 * seams `tools/seams.preview.ts` stored, with the edits built as the app builds them.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/worldChecks.preview.ts
 *
 * Env: SEEDS (1983,4,7,27), ALIGN_DIR (align-<seed>.v8 records; tools/out/wp2099/records),
 *   SEAMS_DIR (seams-<seed>.bin; tools/out/wp2099/seams), GRES, OUT (tools/out/wp2099/checks),
 *   BERMS=1 (the berms drawn and their balance checked, D-721; every berm with BERMS_ALL=1).
 *
 * Output: OUT/checks-<seed>.md and OUT/checks.json (every seed's rows), and the table on the
 * console.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { RETAIN, terrainEditsFor } from '../src/world/edits';
import { globalMapSampler } from '../src/world/edits/samplers';
import { alignmentCorridors, mouthTerraform } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { alignmentBerms, bermsWanted } from '../src/world/networks/berms';
import { organicSwitchesFromEnv } from '../src/world/networks/organicRoads';
import { boreHolds, tunnelInteriors, tunnelRecords } from '../src/world/networks/tunnels';
import {
  checkLines,
  editsChecks,
  recordChecks,
  WORLD_CHECKS,
} from '../src/world/networks/worldChecks';
import type { CheckRow } from '../src/world/networks/worldChecks';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { buildWorld } from '../src/world/worldBuild';
import { GENERATOR_VERSION } from '../src/world/worldStore';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';

const env = process.env;
// The retaining walls over the mouths (WP-2.134, off by default, D-745): RETAINING_WALLS=1 builds them.
RETAIN.enabled = env.RETAINING_WALLS === '1';

it('runs the build’s cheap checks on the benchmark seeds', async () => {
  const seeds = (env.SEEDS ?? '1983,4,7,27').split(',');
  const out = env.OUT ?? join(import.meta.dirname!, 'out', 'wp2099', 'checks');
  const alignDir = env.ALIGN_DIR ?? join(import.meta.dirname!, 'out', 'wp2099', 'records');
  const seamsDir = env.SEAMS_DIR ?? join(import.meta.dirname!, 'out', 'wp2099', 'seams');
  mkdirSync(out, { recursive: true });
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter');
  if (env.BERMS_ALL === '1')
    (WORLD_CHECKS as { bermSample: number }).bermSample = Number.MAX_SAFE_INTEGER;
  const all: Record<string, { rows: CheckRow[]; buildMs: number }> = {};
  for (const seed of seeds) {
    const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed });
    const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
    const R = params.radius;
    const { global } = await previewWorld(
      gpu,
      params,
      COARSE_RESOLUTION,
      Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION),
    );
    const al = deserialize(readFileSync(join(alignDir, `align-${seed}.v8`))) as Alignments;
    const seamFile = join(seamsDir, `seams-${seed}.bin`);
    const seams = existsSync(seamFile)
      ? (() => {
          const b = readFileSync(seamFile);
          return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
        })()
      : null;
    // The edits as the app builds them (src/app/main.ts, `editsOf`).
    const t0 = performance.now();
    const riverIndex = new RiverIndex(global.finish.rivers, {
      height: global.height,
      radius: R,
      lakeDepth: global.finish.drainage.lakeDepth,
      channels: global.finish.channels,
    });
    const records = tunnelRecords(al);
    const geology = global.geology ?? null;
    const corridors = alignmentCorridors(al, params.seed, geology, organicSwitchesFromEnv(env));
    const berms = bermsWanted(env.BERMS) ? alignmentBerms(al, corridors, geology).berms : null;
    const edits = terrainEditsFor({
      radius: R,
      channels: riverIndex,
      corridors,
      berms: berms ?? undefined,
      mouths: mouthTerraform(al),
      bores: boreHolds(records),
      interiors: tunnelInteriors(records, R),
    });
    const buildMs = performance.now() - t0;
    const rows = [
      ...recordChecks({ alignments: al, seams }),
      ...editsChecks({
        alignments: al,
        edits,
        channels: riverIndex.segments,
        base: globalMapSampler(global.height, global.n),
        deform: edits.deform,
        berms,
      }),
    ];
    all[seed] = { rows, buildMs };
    const lines = checkLines(rows);
    console.log(
      `seed ${seed} (edits built in ${(buildMs / 1000).toFixed(1)} s)\n${lines.join('\n')}`,
    );
    const md = [
      `# The build's cheap checks, seed ${seed}`,
      '',
      `Generator ${GENERATOR_VERSION}; record \`${join(alignDir, `align-${seed}.v8`)}\`` +
        (seams ? `, seams \`${seamFile}\`` : ', no seams') +
        (berms ? `; berms drawn (${berms.length})` : '') +
        `. Written by \`tools/worldChecks.preview.ts\` (WP-2.99).`,
      '',
      '| check | measure | value | threshold | pass | ms |',
      '| --- | --- | --- | --- | --- | --- |',
      ...rows.map(
        (r) =>
          `| ${r.check} | ${r.measure} | ${r.value} | ${r.threshold} | ${r.pass ? 'pass' : '**fail**'} | ${r.ms.toFixed(0)} |`,
      ),
      '',
    ];
    writeFileSync(join(out, `checks-${seed}${berms ? '-berms' : ''}.md`), md.join('\n'));
  }
  writeFileSync(
    join(out, `checks${bermsWanted(env.BERMS) ? '-berms' : ''}.json`),
    JSON.stringify(all, null, 1),
  );
}, 7_200_000);
