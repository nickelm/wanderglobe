/**
 * The zones of a world as its peoples settled it, for the level map's tool (P-089):
 *
 *   GIVEN=<file> SEED=1983 STARTS=<json> OUT=<file> npx vitest run --config vitest.tools.config.ts tools/zones.preview.ts
 *
 * Writes (`node:v8`) the graph's lists the director reads, the zones, and for each settlement in STARTS
 * (`number[]`, its index in what the history gave) the ground's mean slope within 500 m on the 48 m tiles.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { serialize } from 'node:v8';
import { it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { groundSlopes } from '../src/world/gpu/groundSlopes';
import { TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import { tileWonders } from '../src/world/gpu/tileWonders';
import { groundOptions, wondersOn } from '../src/world/open/foundAshore';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { buildWorld } from '../src/world/worldBuild';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { finalReliefOf } from '../src/world/geography/finalRelief';
import { dryIndex } from '../src/world/water/worldRivers';
import { testGpu } from '../tests/gpu/device';
import { previewGiven, previewWorld } from './previewWorld';

it('writes the zones of a world', async () => {
  const { SEED = '1983', STARTS, OUT } = process.env;
  const gpu = (await testGpu())!;
  const params = { ...DEFAULT_PLANET_PARAMS, seed: SEED };
  const { graph } = buildWorld(params, { resolution: COARSE_RESOLUTION, given: previewGiven });
  const { world, global } = await previewWorld(
    gpu,
    params,
    COARSE_RESOLUTION,
    DEFAULT_GLOBAL_RESOLUTION,
    graph,
  );
  finalReliefOf(graph, global, params, previewGiven);
  const synth = new TileSynthesizer(global.grid, {
    ...groundOptions(global, world, params),
    index: dryIndex(global, params),
    water: 'planned',
    wonders: tileWonders(wondersOn(graph, global, params.radius)),
    settlements: tileSettlements(graph.settlements),
  });
  const starts = JSON.parse(readFileSync(STARTS!, 'utf8')) as number[];
  const { settlements, roads, tracks, features } = graph;
  const { given, points } = settlements;
  // Where the settlement stands in the end: some are moved to dry land.
  const at = starts.map((s) => 3 * given!.indexOf(s));
  const slopes = await groundSlopes(
    synth,
    params.radius,
    at.map((i) => new Vec3d(points[i], points[i + 1], points[i + 2]).normalize()),
    500,
  );
  const { zone, records } = global.finish.zones!;
  writeFileSync(
    OUT!,
    serialize({
      graph: { settlements, roads, tracks, features },
      zones: { zone, records },
      slopes,
      height: global.height,
    }),
  );
  console.log(SEED, records.length, 'zones; slopes', slopes.map((s) => s.toFixed(3)).join(' '));
}, 3_000_000);
