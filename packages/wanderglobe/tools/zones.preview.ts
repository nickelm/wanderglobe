/**
 * The zones of a world as its peoples settled it, for the level map's tool (P-089):
 *
 *   GIVEN=<file> SEED=1983 STARTS=<json> OUT=<file> npx vitest run --config vitest.tools.config.ts tools/zones.preview.ts
 *
 * Writes (`node:v8`) the graph's lists the director reads, the zones, and for each direction in STARTS
 * (`[x, y, z][]`) the ground's mean slope within 500 m on the 48 m tiles.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { serialize } from 'node:v8';
import { it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { RiverIndex } from '../src/world/riverIndex';
import { groundSlopes } from '../src/world/gpu/groundSlopes';
import { TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { buildWorld } from '../src/world/worldBuild';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { finalReliefOf } from '../src/world/geography/finalRelief';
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
  );
  finalReliefOf(graph, global, params, previewGiven);
  const { finish } = global;
  const index = new RiverIndex(finish.rivers, {
    height: global.height,
    radius: params.radius,
    lakeDepth: finish.drainage.lakeDepth,
    channels: finish.channels,
  });
  const synth = new TileSynthesizer(global.grid, {
    seed: params.seed,
    reliefScale: params.reliefScale,
    radius: params.radius,
    biome: finish.biome,
    lakeDepth: finish.drainage.lakeDepth,
    height: global.height,
    forest: finish.forest,
    treeline: finish.treeline,
    windEast: world.maps.windEast,
    windNorth: world.maps.windNorth,
    lithology: finish.lithology,
    geology: global.geology,
    province: finish.province,
    basinCell: finish.drainage.basinCell,
    basinLevel: finish.drainage.basinLevel,
    index,
    settlements: tileSettlements(graph.settlements),
  });
  const starts = JSON.parse(readFileSync(STARTS!, 'utf8')) as [number, number, number][];
  const slopes = await groundSlopes(
    synth,
    params.radius,
    starts.map((s) => new Vec3d(...s)),
    500,
  );
  const { settlements, roads, tracks, features } = graph;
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
