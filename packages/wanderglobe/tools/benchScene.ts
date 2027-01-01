/**
 * The world view as the app draws it, for the terrain benchmark (tools/terrainBench.preview.ts):
 * a world from the tools' disk cache (previewWorld.ts), the scene with the app's defaults
 * (terrain, trees, ground cover, props, settlements, infrastructure, shadows, volumetrics), a
 * clock and a weather preset. It mirrors the setup of tools/render.preview.ts without that
 * tool's switches; folding the two into one module is a follow-up.
 */
import { readKit } from './grownKit.scene';
import { roadExposure } from '../src/world/edits/exposure';
import { RENDER_DETAIL } from '../src/render/common/terrain/tileMesh';
import { defaultEpoch, seasonPhase, sunDirection, withLocalTime } from '../src/core/calendar';
import type { WorldCalendar } from '../src/core/calendar';
import { CubeGrid } from '../src/core/cubeGrid';
import { DAY, HOUR } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { GROUND_PROFILE } from '../src/profiles';
import type { EngineProfile } from '../src/profiles';
import { sitedWonders, tileWonders, wonderWet } from '../src/world/gpu/tileWonders';
import { makeZoneShift } from '../src/render/common/zoneLook';
import { recordsOf, hamletRecords } from '../src/render/world/city/cityLayer';
import type { PathRoom } from '../src/render/world/infra/pathTables';
import { InfraScene } from '../src/render/world/infra/infraScene';
import { farmlandOf } from '../src/render/world/terrain/furlongTable';
import { WorldScene } from '../src/render/world/worldScene';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { fineReliefOf } from '../src/world/fineRelief';
import { globalMapSampler, terrainEditsFor, WONDER_SITE_RADIUS } from '../src/world/edits';
import { planWorldTerraces, terraceAvoid, terraceLine, TERRACE_PLAN } from '../src/world/farmland';
import { drawnTileOf } from '../src/world/networks/fineGround';
import { alignmentCorridors, mouthTerraform } from '../src/world/networks/alignments';
import { organicSwitchesFromEnv } from '../src/world/networks/organicRoads';
import type { Alignments } from '../src/world/networks/alignments';
import { boreHolds, tunnelInteriors, tunnelRecords } from '../src/world/networks/tunnels';
import type { GlobalWorld } from '../src/world/globalPipeline';
import type { GpuContext } from '../src/world/gpu/gpuContext';
import { TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import type { PlanetParams } from '../src/world/params';
import type { World } from '../src/world/pipeline';
import { RiverIndex } from '../src/world/riverIndex';
import { buildWeatherClimate, meanGround } from '../src/world/weather/climate';
import { WeatherView } from '../src/world/weather/frame';
import { WeatherGrid } from '../src/world/weather/grid';
import { trailDrawn } from '../src/world/walk';
import type { LaidTrail } from '../src/world/walk';
import { WeatherModel } from '../src/world/weather/model';
import { applyPreset } from '../src/world/weather/presets';
import type { WeatherPreset } from '../src/world/weather/presets';
import { buildWorld } from '../src/world/worldBuild';
import type { BuiltWorld } from '../src/world/worldBuild';
import { riverTerrain } from '../src/world/water/worldRivers';
import { raiseForms } from './previewForms';
import { headlessRenderer } from '../tests/gpu/renderer';
import { setHostSites } from './hostSites';
import { previewGiven, previewWorld } from './previewWorld';
import { tileTuningFromEnv } from './tileTuning';
import { keptGround } from './keptGround';
import { readTrees } from './treeKitFile';

export interface BenchScene {
  scene: WorldScene;
  head: Awaited<ReturnType<typeof headlessRenderer>>;
  params: PlanetParams;
  built: BuiltWorld;
  world: World;
  global: GlobalWorld;
  /** The roads, settlements and clearings the scene draws. */
  infra: InfraScene;
  calendar: WorldCalendar;
  /** Sets the clock (world time, s): sun, season, clouds and the weather. */
  setTime(t: number): void;
  dispose(): void;
}

export interface BenchSceneOptions {
  seed: string;
  width: number;
  height: number;
  globalResolution?: number;
  /** A preset of src/world/weather/presets.ts, or `live` for the model's weather. */
  weather?: WeatherPreset;
  /**
   * The roads' alignments (tools/alignment.preview.ts, SAVE): their corridors cut into the
   * terrain, the bridges and the carved tunnels, as the app has them once aligned. Without
   * them the roads lie on the graph's lines and there are no tunnels.
   */
  alignments?: Alignments | null;
  /** Trails up the peaks the world has from the start (`trailsNear.ts`). */
  trails?: readonly LaidTrail[];
  /** Room the tables keep for what is laid later (`InfraScene.pathRoom`). */
  pathRoom?: PathRoom | null;
  /** The view's profile (the ground profile by default). */
  profile?: EngineProfile;
}

export async function benchScene(gpu: GpuContext, o: BenchSceneOptions): Promise<BenchScene> {
  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: o.seed }, { given: previewGiven });
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  const { world, global } = await previewWorld(
    gpu,
    params,
    COARSE_RESOLUTION,
    o.globalResolution ?? DEFAULT_GLOBAL_RESOLUTION,
    built.graph,
  );
  const alignments = o.alignments ?? null;
  const infra = new InfraScene(built.graph, params.radius, alignments);
  infra.pathRoom = o.pathRoom ?? null;
  if (o.trails) infra.addWalks(o.trails.filter(trailDrawn));
  // Four samples, as the app (`antialias: true`).
  const head = await headlessRenderer(gpu.device, o.width, o.height, 4);
  const scene = new WorldScene(head.renderer, {
    radius: params.radius,
    grid: new CubeGrid(COARSE_RESOLUTION),
    input: false,
    profile: o.profile,
  });
  // The grown trees, as in the app (WP-2.248c); TREES=simple without them, `standins` or a kit's file.
  const trees = process.env.TREES ?? 'grown';
  if (trees !== 'simple') scene.forest.grow(Promise.resolve(readTrees(trees)), head.renderer);
  scene.resize(o.width, o.height);
  scene.globe.setWorld(world);
  scene.climate.setWorld(world);
  scene.climate.setValleyFloor(global.finish.display.valleyFloor ?? null, world.maps.height);
  // The app's default (GUI → Tile memory).
  scene.terrain.budgetMiB = (o.profile ?? GROUND_PROFILE).budgets.tileMemoryMiB;
  const wonders = sitedWonders(
    built.graph,
    params.radius,
    globalMapSampler(global.height, global.n),
    wonderWet(global),
  );
  const settlements = tileSettlements(built.graph.settlements);
  const make = (index: RiverIndex, water: 'planned' | undefined) =>
    new TileSynthesizer(global.grid, {
      water,
      seed: params.seed,
      reliefScale: params.reliefScale,
      radius: params.radius,
      biome: global.finish.biome,
      lakeDepth: global.finish.drainage.lakeDepth,
      height: global.height,
      forest: global.finish.forest,
      treeline: global.finish.treeline,
      // The prevailing wind of the climate stage, for the tree line's lee shelter (WP-2.108, D-559).
      windEast: world.maps.windEast,
      windNorth: world.maps.windNorth,
      valleyFloor: global.finish.display.valleyFloor,
      lithology: global.finish.lithology,
      geology: global.geology,
      province: global.finish.province,
      basinCell: global.finish.drainage.basinCell,
      basinLevel: global.finish.drainage.basinLevel,
      index,
      wonders: tileWonders(wonders),
      settlements,
      // TILE_TUNING: an earlier generator's tiles or overrides (tools/tileTuning.ts).
      tuning: tileTuningFromEnv(),
    });
  // The rivers the app draws; WATER=0 those of before the water plan.
  const rivers = await riverTerrain(global, params, make, {
    planned: process.env.WATER !== '0',
    settlements,
    ...keptGround(params.seed, global.n),
  });
  const { index: riverIndex, synth, water } = rivers;
  await raiseForms({ params, global, graph: built.graph, ...rivers });
  // CDLOD=0: a mesh per tile, with skirts, as before WP-2.13c.
  scene.terrain.useCut = process.env.CDLOD !== '0';
  // DETAIL=0: the finest levels and the tiles with edits built on the CPU, as before WP-2.14b.
  scene.terrain.useDetailKernel = process.env.DETAIL !== '0';
  // DETAIL_LEVEL=12: the render detail's octaves down to the finest level's (D-175; 9 by default).
  if (process.env.DETAIL_LEVEL) RENDER_DETAIL.finestLevel = Number(process.env.DETAIL_LEVEL);
  // MAX_LEVEL=9: the selection's deepest level (12 since WP-2.14c).
  if (process.env.MAX_LEVEL) scene.terrain.lod.maxLevel = Number(process.env.MAX_LEVEL);
  // The terraces (WP-2.64b), as the app plans them; TERRACES=0 plans none.
  TERRACE_PLAN.enabled = process.env.TERRACES !== '0';
  const terraces = await planWorldTerraces({
    graph: built.graph,
    maps: { ...built.world.maps, resolution: built.world.info.resolution },
    radius: params.radius,
    seed: params.seed,
    synthesize: async (keys) => {
      water?.trimStreams(65_536);
      return (await synth.generate(keys)).map(drawnTileOf);
    },
    rivers: riverIndex.segments,
    avoid: terraceAvoid(
      alignments ? mouthTerraform(alignments) : [],
      wonders.map((w) => ({ dir: w.dir, radius: WONDER_SITE_RADIUS[w.kind] ?? 0 })),
    ),
  });
  console.log(terraceLine(terraces));
  // As `openWorld` does before the edits.
  water?.trimStreams(0, 65_536);
  const edits = terrainEditsFor({
    radius: params.radius,
    channels: riverIndex,
    terraces: terraces.flights,
    // The roads' banks carved by the ground (WP-2.95a); CARVE=0 keeps the plain runs.
    corridors: alignments
      ? alignmentCorridors(
          alignments,
          params.seed,
          process.env.CARVE === '0' ? null : (global.geology ?? null),
          organicSwitchesFromEnv(process.env),
        )
      : [],
    mouths: alignments ? mouthTerraform(alignments) : [],
    bores: alignments ? boreHolds(tunnelRecords(alignments)) : undefined,
    interiors: alignments ? tunnelInteriors(tunnelRecords(alignments), params.radius) : undefined,
  });
  // The banks' exposure (WP-2.95b); EXPOSURE=0 leaves it out, for comparison.
  if (alignments && process.env.EXPOSURE !== '0')
    infra.setExposure(roadExposure(alignments.design.length, edits.corridors, params.radius));
  scene.terrain.setWorld({
    synth,
    seed: params.seed,
    radius: params.radius,
    reliefScale: params.reliefScale,
    rivers: riverIndex,
    infra,
    edits,
    anchorGround: globalMapSampler(global.height, global.n),
    // The fine relief by kind of ground (WP-2.145); FINE_RELIEF=0 builds the world without it.
    fineRelief:
      process.env.FINE_RELIEF === '0'
        ? undefined
        : fineReliefOf({
            seed: params.seed,
            radius: params.radius,
            geology: synth.geology,
            maps: built.world.maps,
            mapsN: built.world.info.resolution,
            settlements: built.graph.settlements,
            tunnels: alignments ? tunnelRecords(alignments) : [],
          }),
    zoneShift: global.finish.zones ? makeZoneShift(global.finish.zones, global.n) : undefined,
    // The open field's furlongs (WP-2.64a); OFF=furlongs leaves them out.
    farmland: farmlandOf(
      built.graph,
      built.world.maps,
      built.world.info.resolution,
      params.radius,
      params.seed,
      infra,
      riverIndex.segments,
    ),
  });
  scene.setInfrastructure(infra);
  if (alignments) {
    scene.bridges.setAlignments(alignments, { road: built.graph.bridges });
    scene.tunnels.setAlignments(alignments, params.seed);
  }
  // SITES=<module>: a host's sites (P-079), laid under the frame's own budget as in the app.
  await setHostSites(scene, built.graph.settlements);
  // The kit from the disk: Node does not fetch a file.
  scene.grown.readKit = async (id) => readKit(id)?.kit ?? null;
  scene.cities.setWorld({
    graph: built.graph,
    radius: params.radius,
    seed: params.seed,
    height: global.height,
    lake: global.finish.drainage.lakeDepth,
    n: global.n,
    freeboard: (i, keys) => synth.freeboard(keys, synth.highWater(i)),
    highWater: (i) => synth.highWater(i),
    biomeOf: (i) => built.world.maps.biome[built.graph.settlements.cells[i]!] ?? 0,
    rivers: riverIndex.segments,
    recordOf: recordsOf(infra.sites, hamletRecords(infra)),
    roads: infra.roadLines,
  });
  scene.terrainReady = true;
  scene.shadows.setHeights(global.height, global.n);
  scene.forest.enabled = scene.structures.enabled = true;

  // The clock and the weather, as the app runs them.
  const main = new Vec3d(...world.info.mainContinent);
  const calendar = defaultEpoch(main, params);
  const climate = buildWeatherClimate(
    { ...world.maps, resolution: world.info.resolution, reliefScale: world.info.reliefScale },
    new WeatherGrid(),
    params.radius,
  );
  const config = { seed: params.seed, radius: params.radius, orbit: params, calendar, climate };
  let model = new WeatherModel(config);
  let modelTime = 0;
  const presetView = new WeatherView(new WeatherGrid());
  scene.weather.setGround(meanGround(new WeatherGrid(), globalMapSampler(global.height, global.n)));
  const preset = o.weather ?? 'fair';
  scene.planetOrbit = params;
  scene.calendar = calendar;
  const setTime = (t: number) => {
    scene.gameTime = t;
    sunDirection(t, params, calendar, scene.sun);
    scene.terrain.land.seasonPhase.value = seasonPhase(t, params, calendar);
    scene.clouds.time.value = t;
    if (t < modelTime) model = new WeatherModel(config);
    while (model.hour <= Math.floor(t / HOUR)) model.advance();
    modelTime = t;
    let view = model.view();
    if (preset !== 'live') {
      applyPreset(preset, view, presetView);
      view = presetView;
    }
    scene.weather.setFrames(view);
    scene.weather.update(view, t);
    scene.weatherView = view;
  };
  return {
    scene,
    head,
    params,
    built,
    world,
    global,
    infra,
    calendar,
    setTime,
    dispose: () => {
      scene.dispose();
      synth.dispose();
      head.dispose();
    },
  };
}

/** World time two days after the epoch at local hour `hours` at longitude `lon` (rad). */
export function benchTime(b: BenchScene, lon: number, hours: number): number {
  return withLocalTime(2 * DAY, lon, hours * HOUR, b.params, b.calendar);
}
