/**
 * A cached world with everything the water tools ask of it: the river index, the tile
 * synthesizer, the edits and their CPU twin, set up as the app sets them up (openWorld.ts),
 * without roads. `WATER=0` leaves the water stage out, so a tool can measure and draw the ground
 * as it was before it, `FORESHORE=0` the flats between the tides; `POOLS=0` its ponds, crater lakes and hot springs (the old kettles then).
 */
import { buildWorld } from '../src/world/worldBuild';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { terrainEditsFor } from '../src/world/edits/assemble';
import type { TerrainEdits } from '../src/world/edits/terrainEdits';
import { globalMapSampler } from '../src/world/edits/samplers';
import type { GlobalWorld } from '../src/world/globalPipeline';
import type { GpuContext } from '../src/world/gpu/gpuContext';
import { TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import { sitedWonders, tileWonders, wonderWet } from '../src/world/gpu/tileWonders';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import type { PlanetParams } from '../src/world/params';
import type { World } from '../src/world/pipeline';
import { RiverIndex } from '../src/world/riverIndex';
import type { Vec3d } from '../src/core/vec3d';
import { testGpu } from '../tests/gpu/device';
import { riverTerrain } from '../src/world/water/worldRivers';
import { keptGround } from './keptGround';
import type { WaterIndex } from '../src/world/water/waterIndex';
import { EditsTwin } from './editsTwin';
import { previewWorld } from './previewWorld';

export interface WaterWorld {
  gpu: GpuContext;
  params: PlanetParams;
  world: World;
  global: GlobalWorld;
  index: RiverIndex;
  /** The water plan's index, the same object as `index`; null with `WATER=0`. */
  water: WaterIndex | null;
  synth: TileSynthesizer;
  edits: TerrainEdits;
  twin: EditsTwin;
  /** The drawn water's level (m) on a river at `d`: today's rivers are painted on the ground itself. */
  level(d: Readonly<Vec3d>): number;
  /** Counts of the water stage's features by kind. */
  counts(): Record<string, number>;
}

export async function waterWorld(
  // A number, as the render preview gives it, so both read one cached world.
  seed = Number(process.env.SEED ?? 1983),
): Promise<WaterWorld> {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed });
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  const gres = Number(process.env.GRES ?? DEFAULT_GLOBAL_RESOLUTION);
  const { world, global } = await previewWorld(gpu, params, COARSE_RESOLUTION, gres);
  const f = global.finish;
  const wonders = sitedWonders(
    built.graph,
    params.radius,
    globalMapSampler(global.height, global.n),
    wonderWet(global),
  );
  const settlements = tileSettlements(built.graph.settlements);
  const make = (index: RiverIndex, water: 'planned' | undefined) =>
    new TileSynthesizer(global.grid, {
      seed: params.seed,
      reliefScale: params.reliefScale,
      radius: params.radius,
      biome: f.biome,
      lakeDepth: f.drainage.lakeDepth,
      height: global.height,
      forest: f.forest,
      treeline: f.treeline,
      windEast: world.maps.windEast,
      windNorth: world.maps.windNorth,
      valleyFloor: f.display.valleyFloor,
      lithology: f.lithology,
      geology: global.geology,
      province: f.province,
      basinCell: f.drainage.basinCell,
      basinLevel: f.drainage.basinLevel,
      index,
      water,
      tuning: process.env.FORESHORE === '0' ? { foreshore: 0 } : undefined,
      wonders: tileWonders(wonders),
      settlements,
    });
  const { index, water, synth } = await riverTerrain(global, params, make, {
    planned: process.env.WATER !== '0',
    settlements,
    ...keptGround(params.seed, global.n),
  });
  const edits = terrainEditsFor({
    radius: params.radius,
    channels: index,
  });
  const twin = new EditsTwin(synth, edits, params);
  return {
    gpu,
    params,
    world,
    global,
    index,
    water,
    synth,
    edits,
    twin,
    level: (d) => twin.final(d),
    counts: () => ({}),
  };
}
