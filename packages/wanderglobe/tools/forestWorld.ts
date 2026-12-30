/**
 * A world's ground as the plants' rules read it, without a renderer: the level-6 bake on demand,
 * the climate, the rivers and the clearings along the graph's roads, for the tools that place the
 * trees, the cover and the forest floors headless.
 */
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import { tileForDirection, tileKeyString } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { ClimateTexture } from '../src/render/common/climateTexture';
import { habitabilityAt } from '../src/render/common/habitabilityTexture';
import type { MeshOptions } from '../src/render/common/terrain/tileMesh';
import { InfraScene } from '../src/render/world/infra/infraScene';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { terrainEditsFor } from '../src/world/edits';
import { fineReliefOf } from '../src/world/fineRelief';
import type { GpuContext } from '../src/world/gpu/gpuContext';
import { TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { canopySeed } from '../src/world/canopy';
import type { CoverContext } from '../src/world/placement/cover';
import { riverStretches } from '../src/world/placement/rivers';
import { treeDataTile } from '../src/world/placement/trees';
import { RiverIndex } from '../src/world/riverIndex';
import { buildWorld } from '../src/world/worldBuild';
import { previewGiven, previewWorld } from './previewWorld';

export async function forestWorld(gpu: GpuContext, seedName: string) {
  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: seedName }, { given: previewGiven });
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  const R = params.radius;
  const { world, global } = await previewWorld(
    gpu,
    params,
    COARSE_RESOLUTION,
    DEFAULT_GLOBAL_RESOLUTION,
    built.graph,
  );
  const f = global.finish;
  const rivers = new RiverIndex(f.rivers, {
    height: global.height,
    radius: R,
    lakeDepth: f.drainage.lakeDepth,
    channels: f.channels,
  });
  const synth = new TileSynthesizer(global.grid, {
    seed: params.seed,
    reliefScale: params.reliefScale,
    radius: R,
    biome: f.biome,
    lakeDepth: f.drainage.lakeDepth,
    height: global.height,
    forest: f.forest,
    treeline: f.treeline,
    windEast: world.maps.windEast,
    windNorth: world.maps.windNorth,
    lithology: f.lithology,
    geology: global.geology,
    province: f.province,
    basinCell: f.drainage.basinCell,
    basinLevel: f.drainage.basinLevel,
    index: rivers,
    settlements: tileSettlements(built.graph.settlements),
  });
  const climate = new ClimateTexture();
  climate.setWorld(world);
  climate.setValleyFloor(f.display.valleyFloor ?? null, world.maps.height);
  const infra = new InfraScene(built.graph, R, null);
  const opts: MeshOptions = {
    radius: R,
    reliefScale: params.reliefScale,
    mode: 'biome',
    detail: new Noise3(rng(params.seed, 'render-detail')),
    lakeShore: true,
    // The rivers' channels, as the view's ground has them; no road is aligned here.
    edits: terrainEditsFor({ radius: R, channels: rivers }),
    fineRelief: fineReliefOf({
      seed: params.seed,
      radius: R,
      geology: global.geology,
      maps: built.world.maps,
      mapsN: built.world.info.resolution,
      settlements: built.graph.settlements,
    }),
  };
  const ctx: CoverContext = {
    climate: (d, out) => climate.sampleAt(d, out),
    clear: (d, extra = 0, cover) => infra.isClear(d, false, extra, cover),
    clearNear: (c, reach) => infra.clearTester(c, reach),
    habitability: (d) => habitabilityAt(infra.habitability, infra.habitabilityResolution, d),
    rivers: (k) => riverStretches(rivers, k, R),
    fieldSeed: canopySeed(params.seed),
    understory: 1,
  };
  const tiles = new Map<string, TileData>();
  return {
    built,
    params,
    R,
    world,
    global,
    infra,
    opts,
    ctx,
    /** Bakes the level-6 tiles under `ds`. */
    async load(ds: readonly Readonly<Vec3d>[]): Promise<void> {
      const want = new Map<string, TileKey>();
      for (const d of ds) {
        const k = tileForDirection(d, 6);
        if (!tiles.has(tileKeyString(k))) want.set(tileKeyString(k), k);
      }
      if (want.size === 0) return;
      for (const t of await synth.generate([...want.values()])) tiles.set(tileKeyString(t.key), t);
    },
    /** The bake under a level-9 tile, once loaded. */
    data: (t: TileKey): TileData | undefined => tiles.get(tileKeyString(treeDataTile(t))),
    dispose: () => synth.dispose(),
  };
}

export type ForestWorld = Awaited<ReturnType<typeof forestWorld>>;
