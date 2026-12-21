/**
 * The shell: WebGPU checks, the renderer, the world and map scenes, the start screen
 * (seed, Generate, progress), the world built or loaded from the browser's cache, the
 * world map to pick a spot, a walker on the ground with a chase camera, a free camera
 * from standing height to orbit, and a debug panel for time of day, weather and the look.
 *
 * URL: ?seed=, ?gres=512|1024|2048, ?mode=map|walk|fly, ?lat=&lon= (degrees), ?tod= (hours),
 * ?weather=<preset>, ?hud=off|data|on (the orientation HUD, WP-2.100: on by default, `data`
 * without the moving map inset, `off` — and off under ?bench unless it says otherwise), ?dev (the debug panel and `window.wanderglobe`), ?bench=all|walk,summit,…
 * (the terrain benchmark, bench/browserBench.ts; ?benchSettle= seconds, ?benchOff=cover,trees
 * switches layers off, ?benchTry=prepass switches trials on, ?timestamps=0 runs without GPU
 * timestamp queries), ?prepass=0 (and ?prepassPush=, ?prepassSlope=, ?prepassUnits=), ?singleSided=0, ?holes=0 and ?lists=old
 * (WP-2.11b's terrain changes, each switchable), ?grass=off|g1|g1d|g2|mix (the grass carpet, the mix by default since
 * D-332; ?grassTips= its tip contrast, 0 the study's), ?saga=air,glow (the painted saga's
 * prototypes, WP-2.49's revised scope; `saga` for both), ?vegetation=off (the trees and the forest
 * floor before WP-2.54a; or a list of the parts on: bark, leaves, light, floor), ?paintCover=off (the ground
 * cover, bushes and rocks before WP-2.54b; or a list of the parts on: roots, up, bushes, more, rocks,
 * wood), ?light=lambert (today's light before WP-2.51's painted ramp, for comparison),
 * ?paintObjects=off (the built world's material textures before WP-2.55a), ?softForms=off (the
 * objects' flat facets and per-face colors before WP-2.55b).
 */
import { EditsDebugView } from '@nickelm/wanderglobe/internal/dev/editsDebugView';
import { SEGMENT_LIST_LEVELS } from '@nickelm/wanderglobe/internal/render/common/water/riverTables';
import type { BuildScheduler } from '@nickelm/wanderglobe/internal/render/common/buildScheduler';
import '@nickelm/wanderglobe/internal/dev/style.css';
import './app.css';
import { Vector2, WebGPURenderer } from 'three/webgpu';
import {
  daysPerYear,
  defaultEpoch,
  formatLocalDate,
  localDayOfYear,
  localSolarTime,
  seasonPhase,
  stepTime,
  sunDirection,
  withLocalTime,
  latLonToDirection,
  DEG,
  HOUR,
  KM,
  PLANET_SCALE,
  Vec3d,
  CubeGrid,
  tileKeyString,
  Noise3,
  rng,
} from '@nickelm/wanderglobe/core';
import type { WorldCalendar, OrbitParams, WorldTime } from '@nickelm/wanderglobe/core';
import { FOREST_TIERS } from '@nickelm/wanderglobe/internal/render/world/forest/impostorMaterial';
import { CROWN_SPACING, OPEN_SPACING } from '@nickelm/wanderglobe/internal/render/world/forest/forestLayer';
import { makeZoneShift } from '@nickelm/wanderglobe/internal/render/common/zoneLook';
import { recordsOf } from '@nickelm/wanderglobe/internal/render/world/city/cityLayer';
import { WeatherFeed, WorldMapScene, WorldScene } from '@nickelm/wanderglobe/render';
import { parseSoftForms, setSoftForms } from '@nickelm/wanderglobe/internal/render/common/models/softForms';
import { GRASS_MODES } from '@nickelm/wanderglobe/internal/render/world/ground/grassLayer';
import type { GrassMode } from '@nickelm/wanderglobe/internal/render/world/ground/grassLayer';
import { INFRA_LAYERS } from '@nickelm/wanderglobe/internal/render/map/infra/infraModel';
import { PATH_LAYERS } from '@nickelm/wanderglobe/internal/render/map/infra/pathModel';
import { buildFontAtlas } from '@nickelm/wanderglobe/internal/render/map/labels/fontAtlas';
import { fetchLabelFonts } from '@nickelm/wanderglobe/internal/render/map/labels/fonts';
import { farmlandOf } from '@nickelm/wanderglobe/internal/render/world/terrain/furlongTable';
import { InfraScene } from '@nickelm/wanderglobe/internal/render/world/infra/infraScene';
import {
  roadStations,
  wonderStations,
} from '@nickelm/wanderglobe/internal/render/world/camera/observerStations';
import type { ObserverStation } from '@nickelm/wanderglobe/internal/render/world/camera/observerStations';
import {
  sitedWonders,
  tileWonders,
  wonderWet,
} from '@nickelm/wanderglobe/internal/render/common/terrain/tileWonders';
import { VIEW_MODES } from '@nickelm/wanderglobe/internal/render/common/globeMesh';
import type { ViewMode } from '@nickelm/wanderglobe/internal/render/common/globeMesh';
import { runComputeSmokeTest } from '@nickelm/wanderglobe/internal/render/common/computeSmokeTest';
import { QualityGovernor } from '@nickelm/wanderglobe/internal/render/common/qualityGovernor';
import { RenderScaleController } from '@nickelm/wanderglobe/internal/render/common/renderScale';
import {
  describeAdapter,
  isOnWebGpuBackend,
  isSoftwareAdapter,
  probeWebGpu,
  requestRendererDevice,
  rendererDevice,
  showFatalError,
  showSoftwareAdapterNotice,
  showWebGpuRequired,
  softwareAdapterNotice,
} from '@nickelm/wanderglobe/internal/render/common/webgpuSupport';
import {
  RENDER_DETAIL,
  renderDetailOctaves,
} from '@nickelm/wanderglobe/internal/render/common/terrain/tileMesh';
import { parseDetailProbes } from '@nickelm/wanderglobe/internal/render/common/terrain/detailKernel';
import type { TileViewMode } from '@nickelm/wanderglobe/internal/render/common/terrain/tileMesh';
import { DEFAULT_LOD } from '@nickelm/wanderglobe/internal/render/common/terrain/quadtree';
import { DEFAULT_TILE_MEMORY_MIB } from '@nickelm/wanderglobe/internal/render/common/terrain/terrainBudget';
import { GpuContext } from '@nickelm/wanderglobe/internal/world/gpu/gpuContext';
import {
  LANDFORM_STAMPS_GENERATOR_21,
  MICRO_RELIEF_GENERATOR_20,
  TileSynthesizer,
  tileSettlements,
} from '@nickelm/wanderglobe/internal/world/gpu/tileSynth';
import { GPU_SELF_TESTS, runSelfTest } from '@nickelm/wanderglobe/internal/world/gpu/selfTests';
import { RiverIndex } from '@nickelm/wanderglobe/internal/world/riverIndex';
import { zoneSettlements } from '@nickelm/wanderglobe/internal/world/zones';
import {
  buildGlobalWorld,
  GlobalPassCancelled,
  restoreGlobalWorld,
} from '@nickelm/wanderglobe/internal/world/globalPipeline';
import type { GlobalWorld } from '@nickelm/wanderglobe/internal/world/globalPipeline';
import {
  DEFAULT_PLANET_PARAMS,
  GENERATOR_VERSION,
  GenerationCancelled,
  WorldgenClient,
  WorldStore,
  worldKey,
} from '@nickelm/wanderglobe/world';
import type { PlanetParams } from '@nickelm/wanderglobe/world';
import {
  DEFAULT_PROFILE,
  newSaveId,
  SAVE_FORMAT,
  SAVE_STORE,
  SaveStore,
  saveIsStale,
  saveWorldKey,
} from './saves';
import type { SaveRecord } from './saves';
import { COARSE_RESOLUTION } from '@nickelm/wanderglobe/internal/world/coarsePass';
import {
  coarsePhase,
  formatTimingReport,
  globalPhase,
  mainThreadPhase,
  timingReport,
} from '@nickelm/wanderglobe/internal/world/timingReport';
import type { StageTiming } from '@nickelm/wanderglobe/internal/world/pipeline';
import type { TimingPhase } from '@nickelm/wanderglobe/internal/world/timingReport';
import type { World } from '@nickelm/wanderglobe/internal/world/pipeline';
import type { GraphWorld } from '@nickelm/wanderglobe/internal/world/worldBuild';
import type { WorldGraph } from '@nickelm/wanderglobe/internal/world/graph/graph';
import { CITY_POPULATION } from '@nickelm/wanderglobe/internal/world/settlements/tiers';
import {
  ALIGNMENT_VERSION,
  alignmentCorridors,
  alignmentStats,
  archSites,
  matchBridges,
  mouthTerraform,
} from '@nickelm/wanderglobe/internal/world/networks/alignments';
import { nameArches } from '@nickelm/wanderglobe/internal/world/names/index';
import {
  ORGANIC_SWITCHES,
  organicSwitches,
} from '@nickelm/wanderglobe/internal/world/networks/organicRoads';
import type { Alignments } from '@nickelm/wanderglobe/internal/world/networks/alignments';
import { alignmentBerms, bermLine, bermsWanted } from '@nickelm/wanderglobe/internal/world/networks/berms';
import type { BermEdit } from '@nickelm/wanderglobe/internal/world/networks/berms';
import {
  checkLines,
  editsChecks,
  WORLD_CHECKS,
} from '@nickelm/wanderglobe/internal/world/networks/worldChecks';
import type { CheckRow } from '@nickelm/wanderglobe/internal/world/networks/worldChecks';
import { AlignmentCancelled, buildAlignments } from '@nickelm/wanderglobe/internal/world/networks/build';
import { linkTasks } from '@nickelm/wanderglobe/internal/world/networks/tasks';
import { taskRivers } from '@nickelm/wanderglobe/internal/world/networks/riverCrossings';
import { drawnTileOf } from '@nickelm/wanderglobe/internal/world/networks/fineGround';
import { groundCover } from '@nickelm/wanderglobe/internal/world/networks/tileHeights';
import {
  globalMapSampler,
  HeightService,
  LayeredGround,
  RETAIN,
  terrainEditsFor,
  WONDER_SITE_RADIUS,
} from '@nickelm/wanderglobe/internal/world/edits/index';
import type { TerraceFlight, TerrainEdits } from '@nickelm/wanderglobe/internal/world/edits/index';
import {
  planWorldTerraces,
  terraceAvoid,
  terraceLine,
  TERRACE_PLAN,
} from '@nickelm/wanderglobe/internal/world/farmland/index';
import { settleBlocks } from '@nickelm/wanderglobe/internal/world/networks/settleBlocks';
import { layerZeroCheck, layerZeroLine } from '@nickelm/wanderglobe/internal/world/edits/checks';
import type { DeformOperator, DeformPin } from '@nickelm/wanderglobe/internal/world/edits/deform';
import { DEFORM_SAMPLES, deformSample } from '@nickelm/wanderglobe/internal/world/edits/deformStress';
import type { DeformSample } from '@nickelm/wanderglobe/internal/world/edits/deformStress';
import { roadExposure } from '@nickelm/wanderglobe/internal/world/edits/exposure';
import {
  bakeResidual,
  SettleKernel,
} from '@nickelm/wanderglobe/internal/render/common/terrain/settleKernel';
import {
  tunnelInteriors,
  tunnelMouthSegments,
  tunnelRecords,
  boreHolds,
  seamHoles,
} from '@nickelm/wanderglobe/internal/world/networks/tunnels';
import {
  bakeSeams,
  SEAM_BAKE,
  SeamBakeCancelled,
} from '@nickelm/wanderglobe/internal/world/networks/seamBake';
import type { SeamBakeStats, StoredSeams } from '@nickelm/wanderglobe/internal/world/networks/seamBake';
import { decodeSeams, encodeSeams } from '@nickelm/wanderglobe/internal/world/edits/seams';
import type { Seam } from '@nickelm/wanderglobe/internal/world/edits/seams';
import { buildWeatherClimate, meanGround } from '@nickelm/wanderglobe/internal/world/weather/climate';
import { WeatherGrid } from '@nickelm/wanderglobe/internal/world/weather/grid';
import { WEATHER_PRESETS } from '@nickelm/wanderglobe/internal/world/weather/presets';
import type { WeatherPreset } from '@nickelm/wanderglobe/internal/world/weather/presets';
import { AlignmentPool } from '@nickelm/wanderglobe/internal/workers/alignmentPool';
import { WeatherAudio } from '@nickelm/wanderglobe/internal/audio/weatherAudio';
import {
  applyAtmosphere,
  GOVERNOR_STEPS,
  governorStatus,
  readAtmosphere,
} from '@nickelm/wanderglobe/internal/dev/atmosphereSettings';
import { BuildScreen } from './buildScreen';
import { BuildStamp } from './buildStamp';
import { DebugGui, DEFAULT_GLOBAL_RESOLUTION, GLOBAL_RESOLUTIONS, TIME_RATES } from './debugGui';
import type {
  AppMode,
  AtmosphereGuiParams,
  LightingGuiParams,
  MapGuiParams,
  TimeGuiParams,
  ViewGuiParams,
  WorldGuiParams,
} from './debugGui';
import { FrameTimeOverlay } from '@nickelm/wanderglobe/internal/dev/frameTimeOverlay';
import { FixedStep } from './input/fixedStep';
import { InputManager } from './input/inputManager';
import { FreeCamera, parseCam, viewQuery } from './freeCamera';
import { OrientationHud, headingOf, hudModes, pitchOf } from './hud';
import type { HudSnapshot } from './hud';
import {
  nearestPlace,
  PLACE_LABELS,
  placeRegistry,
  resolveGoto,
  SIGHT_KINDS,
} from '@nickelm/wanderglobe/internal/dev/places';
import {
  findLandformSites,
  landformsOnTiles,
  summitOnTiles,
} from '@nickelm/wanderglobe/internal/world/geology/landformSites';
import {
  finalReliefOf,
  namedSummit,
  peaksOnTiles,
} from '@nickelm/wanderglobe/internal/world/geography/finalRelief';
import type { Place } from '@nickelm/wanderglobe/internal/dev/places';
import { PlacesPanel } from './placesPanel';
import type { PlaceFilter } from './placesPanel';
import { adapterFacts, adapterLine } from '@nickelm/wanderglobe/internal/dev/bench/adapter';
import { prepareTrials, switchOff, switchOn } from '@nickelm/wanderglobe/internal/dev/bench/benchStats';
import { enableSagaStudy, sagaTrialNames } from '@nickelm/wanderglobe/internal/render/world/sagaStudy';
import {
  FOREST_PAINT,
  FOREST_PAINT_PARTS,
  parseForestPaint,
  setForestPaint,
} from '@nickelm/wanderglobe/internal/render/world/forest/forestPaint';
import {
  coverPaintParts,
  PAINT_COVER_PARTS,
  parseCoverPaint,
  setCoverPaint,
} from '@nickelm/wanderglobe/internal/render/world/ground/coverPaint';
import {
  parseObjectPaint,
  setObjectPaint,
  setTunnelGrowth,
} from '@nickelm/wanderglobe/internal/render/common/models/materialPaint';
import { setObjectShadows } from '@nickelm/wanderglobe/internal/render/world/lighting/objectShadow';
import { StartScreen } from './startScreen';
import type { SaveSummary } from './startScreen';
import { Walker, WalkerFigure, WALKER_INSET, WALKER_RIG } from '@nickelm/wanderglobe/reference';
import { CharacterController } from '../game/character/controller';
import { weatherLine } from './weatherLine';
import { onPageClose } from './pageClose';

declare global {
  interface Window {
    wanderglobe?: unknown;
  }
}

/** A save's clock and heading, restored on entering the walk. */
interface SavedPlace {
  heading: number;
  time: WorldTime;
}

/** Where the walk starts once the terrain is ready: a URL's spot, or a save's place. */
interface PendingWalk {
  dir: Vec3d;
  at?: SavedPlace;
}

/** The chase camera's snapback after an orbit, kept in the browser (F8 and the debug panel). */
const FOLLOW_KEY = 'wanderglobe.cameraFollow';
function storedFollow(): ViewGuiParams['cameraFollow'] {
  try {
    const v = window.localStorage.getItem(FOLLOW_KEY);
    if (v === 'always' || v === 'moving' || v === 'never') return v;
  } catch {
    // No storage: the default.
  }
  return 'moving';
}
function storeFollow(v: ViewGuiParams['cameraFollow']): void {
  try {
    window.localStorage.setItem(FOLLOW_KEY, v);
  } catch {
    // No storage: the choice lasts for this page.
  }
}

/** The map camera's altitude over a spot when the map opens. */
const MAP_ALTITUDE = 350 * KM * PLANET_SCALE;

/**
 * Names the GPU in the console at start (D-120): the adapter the app runs on, asked for with
 * the high-performance preference, and what the low-power preference offers. When both name
 * the same GPU, the browser offers only one, and the operating system chose it.
 */
async function logAdapters(adapter: GPUAdapter): Promise<void> {
  const used = adapterLine(adapterFacts(adapter.info, isSoftwareAdapter(adapter)));
  console.info(`%cWanderglobe GPU: ${used}`, 'font-weight: bold');
  const low = await navigator.gpu
    .requestAdapter({ powerPreference: 'low-power' })
    .catch(() => null);
  if (!low) return;
  const other = adapterLine(adapterFacts(low.info, isSoftwareAdapter(low)));
  console.info(
    other === used
      ? 'The low-power preference names the same GPU: the browser offers only one, and the operating system chose it.'
      : `The low-power preference names another GPU: ${other}`,
  );
}

async function main(): Promise<void> {
  // First, so the deployed version shows even if WebGPU is missing.
  new BuildStamp(__BUILD_COMMIT__, __BUILD_TIME__);
  const probe = await probeWebGpu();
  if ('problem' in probe) {
    showWebGpuRequired(probe.problem);
    return;
  }
  const query = new URLSearchParams(location.search);
  // The organic roads' parts (WP-2.104a, D-726): `?organic=0` switches them all off and
  // `organic=1` all on, `?roadWobble=1` (off by default), `?roadUndulation=0`, `?roadCamber=0`
  // and `?roadWidth=0` one each.
  const organic = organicSwitches((k) =>
    query.get(k === 'all' ? 'organic' : 'road' + k[0]!.toUpperCase() + k.slice(1)),
  );
  // A software adapter cannot generate the world (the tab hangs and eats memory): the app
  // does not start on one unasked.
  void logAdapters(probe.adapter);
  if (softwareAdapterNotice(probe.adapter, query)) {
    console.warn(`WebGPU software adapter: ${describeAdapter(probe.adapter)}`);
    await showSoftwareAdapterNotice(describeAdapter(probe.adapter));
  }

  // The terrain benchmark (P-017): its paths name the world; loaded only when asked for.
  const benchParam = query.get('bench');
  const benchModule =
    benchParam !== null ? await import('@nickelm/wanderglobe/internal/dev/bench/browserBench') : null;
  const benchPaths = benchModule ? await benchModule.loadBenchPaths(benchParam!) : null;

  const container = document.getElementById('app')!;
  const device = await requestRendererDevice(probe.adapter, probe.limits);
  // A lost device (driver reset, GPU process crash, out of memory) otherwise shows only as
  // the next readback's AbortError; log the reason the browser gives.
  void device.lost.then((info) =>
    console.error(`WebGPU device lost (${info.reason}): ${info.message || 'no message'}`),
  );
  // Reversed depth: the observer camera needs a near plane under a meter with the horizon
  // thousands of kilometers away.
  const renderer = new WebGPURenderer({
    antialias: true,
    device,
    reversedDepthBuffer: true,
    // GPU time by pass, for the benchmark where the adapter has timestamp queries.
    trackTimestamp: benchModule !== null && query.get('timestamps') !== '0',
  });
  renderer.setPixelRatio(window.devicePixelRatio);
  container.appendChild(renderer.domElement);
  await renderer.init();
  if (!isOnWebGpuBackend(renderer)) {
    renderer.dispose();
    renderer.domElement.remove();
    showWebGpuRequired('The renderer could not start a WebGPU device and fell back to WebGL 2.');
    return;
  }
  // Adaptive resolution: the canvas backing store follows the frame time.
  const renderScale = new RenderScaleController();
  const applyRenderScale = (scale: number, now: number) => {
    renderScale.set(scale, now);
    renderer.setPixelRatio(window.devicePixelRatio * renderScale.scale);
    onResize();
  };

  // ---- URL and parameters
  /** A meters switch from the URL, clamped to a range; the fallback when absent or not a number. */
  const spacingParam = (v: string | null, fallback: number, min: number, max: number): number => {
    const n = Number(v);
    return v !== null && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  };
  const gresWanted = Number(query.get('gres') ?? benchPaths?.[0]?.globalResolution);
  const worldParams: WorldGuiParams = {
    seed: query.get('seed') ?? benchPaths?.[0]?.seed ?? String(DEFAULT_PLANET_PARAMS.seed),
    resolution: COARSE_RESOLUTION,
    globalResolution: (GLOBAL_RESOLUTIONS as readonly number[]).includes(gresWanted)
      ? gresWanted
      : DEFAULT_GLOBAL_RESOLUTION,
    plateCount: DEFAULT_PLANET_PARAMS.plateCount,
    oceanFraction: DEFAULT_PLANET_PARAMS.oceanFraction,
    reliefScale: DEFAULT_PLANET_PARAMS.reliefScale,
    temperatureOffset: DEFAULT_PLANET_PARAMS.temperatureOffset,
    moistureScale: DEFAULT_PLANET_PARAMS.moistureScale,
    erosionStrength: DEFAULT_PLANET_PARAMS.erosionStrength,
  };
  const viewParams: ViewGuiParams = {
    mode: 'map',
    color: 'biome',
    exaggeration: 1,
    wireframe: false,
    tiles: true,
    geomorph: true,
    sse: DEFAULT_LOD.sseThreshold,
    tileMemory: DEFAULT_TILE_MEMORY_MIB,
    buildBudget: 8,
    prefetch: true,
    trees: true,
    groundCover: true,
    treeRange: FOREST_TIERS.meshRange / KM,
    edgeTreeRange: FOREST_TIERS.impostorRange / KM,
    crownSpacing: spacingParam(query.get('crowns'), CROWN_SPACING, 8, 14),
    openSpacing: spacingParam(query.get('open'), OPEN_SPACING, 12, 24),
    canopyShell: true,
    canopyRange: 12,
    buildings: true,
    softForms: parseSoftForms(query.get('softForms')),
    nightLights: 1,
    renderScale: 'auto',
    targetFps: 30,
    cameraFollow: storedFollow(),
  };
  const urlWeather = query.get('weather') as WeatherPreset | null;
  const weatherPreset: WeatherPreset =
    urlWeather && WEATHER_PRESETS.includes(urlWeather) ? urlWeather : 'fair';
  const dev = query.has('dev') || import.meta.env.DEV;

  // ---- The clock
  const orbitParams: OrbitParams = DEFAULT_PLANET_PARAMS;
  let calendar: WorldCalendar = defaultEpoch(new Vec3d(0, 0.6, 0.8), orbitParams);
  let gameTime: WorldTime = 0;
  const timeParams: TimeGuiParams = { rate: 1, day: 0, hours: 0, date: '', weather: '—' };

  // ---- Scenes
  let grid = new CubeGrid(worldParams.resolution);
  const radius = DEFAULT_PLANET_PARAMS.radius;
  // The grass carpet is on by default as the mix (D-332); ?grass=off|g1|g1d|g2|mix picks a
  // treatment.
  prepareTrials(query.get('benchTry'));
  // The painted saga's prototypes (WP-2.49): ?saga=air,glow builds the air's shaders with the
  // scene and switches them on. Off by default.
  const sagaTrials = sagaTrialNames(query.get('saga'));
  enableSagaStudy(sagaTrials.join(','));
  const globe = new WorldScene(renderer, { radius, grid, input: false });
  if (sagaTrials.length > 0)
    console.info('Saga prototypes:', switchOn(globe, sagaTrials.join(',')).join(', '));
  // WP-2.51: ?light=lambert draws today's light, before the painted ramp.
  if (query.get('light') === 'lambert') globe.lighting.painted.value = 0;
  // WP-2.54a: ?vegetation=off draws the trees and the forest floor as before the package;
  // ?vegetation=bark,leaves,light,floor keeps the parts listed (all on by default).
  if (query.has('vegetation'))
    setForestPaint(globe.terrain.land.forestFloor, parseForestPaint(query.get('vegetation')));
  // WP-2.54b: ?paintCover=off draws the ground cover, bushes and rocks as before the package;
  // ?paintCover=roots,up,bushes,more,rocks,wood,water keeps the parts listed (all on by default).
  if (query.has('paintCover')) setCoverPaint(parseCoverPaint(query.get('paintCover')));
  // WP-2.55a: ?paintObjects=off draws houses, walls, the settlement kit and bridges without
  // their material textures, as before the package.
  if (query.has('paintObjects')) setObjectPaint(parseObjectPaint(query.get('paintObjects')));
  // WP-2.54b: ?growth=off draws the tunnels' lichen and moss out (the bore's and the throats'),
  // to tell their shimmer under motion apart from the mouths' rim in the inside flicker.
  if (query.has('growth')) setTunnelGrowth(query.get('growth') !== 'off');
  // WP-2.55b: ?softForms=off draws the objects' flat facets and per-face colors, as before.
  setSoftForms(viewParams.softForms);
  // WP-2.78: ?shadows=off draws no objects' shadows; ?shadows=trees,buildings,cover,walker
  // lets the kinds listed cast (all by default).
  if (query.has('shadows')) {
    try {
      setObjectShadows(globe.objectShadows, query.get('shadows'));
    } catch (err) {
      console.warn(err);
    }
  }
  const grassWanted = query.get('grass') as GrassMode | null;
  if (grassWanted && GRASS_MODES.includes(grassWanted)) globe.grass.mode = grassWanted;
  const grassTips = Number(query.get('grassTips') ?? NaN);
  if (Number.isFinite(grassTips)) globe.grass.contrast.value = grassTips;
  globe.planetOrbit = orbitParams;
  globe.calendar = calendar;
  globe.globe.setFaceSeed(worldParams.seed);
  globe.terrain.budgetMiB = viewParams.tileMemory;
  globe.builds.budgetMs = viewParams.buildBudget;
  // ?pages=0 builds every terrain mesh on the CPU from read-back tiles, as before WP-2.12c.
  globe.terrain.usePages = query.get('pages') !== '0';
  // ?cdlod=0 draws a mesh per tile, with skirts, as before WP-2.13c (until it is signed off).
  globe.terrain.useCut = query.get('cdlod') !== '0';
  // The finest levels and the tiles with edits are built by the GPU detail kernel (WP-2.14b,
  // WP-2.92a); ?detail=0 builds them on the CPU. Its pipelines compile asynchronously: a
  // blocking compile during loading killed Chrome's GPU process on Windows (D-565). ?detail=1
  // also logs what it does ([detail] lines); ?detailWork=n sets the most edit visits per
  // submission (D-564) and ?detailCull=0 walks every spline segment as before WP-2.92a.
  globe.terrain.useDetailKernel = query.get('detail') !== '0';
  if (query.has('detailWork')) globe.terrain.detailWork = Number(query.get('detailWork'));
  globe.terrain.detailCull = query.get('detailCull') !== '0';
  // D-565's ladder for the crash: ?detailWgsl=flat compiles the edits' flat walk, and
  // ?detailProbe=a,b isolates a part of the kernel (DETAIL_PROBES: compile, noedits, deep, a
  // footprint, a layer, nochannels, nocover). With the kernel on, it says in the console what
  // it is doing ([detail] lines), so the last line before a crash names the step.
  if (query.get('detail') === '1') {
    const { probes, unknown } = parseDetailProbes(query.get('detailProbe'));
    globe.terrain.detailWgsl = query.get('detailWgsl') === 'flat' ? 'flat' : 'current';
    globe.terrain.detailProbes = probes;
    globe.terrain.detailLog = (line) => console.info(`[detail] ${line}`);
    console.info(
      `[detail] kernel on: wgsl ${globe.terrain.detailWgsl}, probes ${probes.join(',') || 'none'}` +
        `${unknown.length ? ` (unknown, ignored: ${unknown.join(',')})` : ''}, ` +
        `work ${globe.terrain.detailWork ?? 'default'}, cull ${globe.terrain.detailCull ? 'on' : 'off'}; ` +
        `adapter ${describeAdapter(probe.adapter)}`,
    );
  }
  // ?detailLevel=12: the render detail's octaves down to the finest level's (D-175; 9 by default).
  if (query.has('detailLevel')) RENDER_DETAIL.finestLevel = Number(query.get('detailLevel'));
  // ?nodeError=k: how much of a node's error from its data counts (WP-2.13a, D-144; 0 is the
  // fixed error alone).
  if (query.has('nodeError')) globe.terrain.lod.dataErrorScale = Number(query.get('nodeError'));
  // WP-2.11b's terrain changes, each switchable: the pre-pass (?prepass=0, ?prepassPush= scales
  // its push) and single-sided terrain (?singleSided=0) are on, and ?lists=old builds the road
  // and river lists of before.
  // The pre-pass is on again since D-236 (2026-12-03), with its depth bias by slope.
  globe.terrain.prepass = query.get('prepass') !== '0';
  // ?holes=0: the terrain without the tunnel mouths' discard, to measure what it costs.
  globe.terrain.mouthHoles = query.get('holes') !== '0';
  // ?cutBoxes=1: every cutting box before a portal opens with its plug, as before WP-2.97a (D-637).
  globe.terrain.cuttingBoxesAlways = query.get('cutBoxes') === '1';
  // ?mouthBacks=0: the tiles with openings drawn single-sided, as before WP-2.97a (D-637).
  globe.terrain.mouthBacks = query.get('mouthBacks') !== '0';
  if (query.has('prepassPush')) globe.terrain.prepassPush.value = Number(query.get('prepassPush'));
  // ?prepassSlope=, ?prepassUnits=: the pre-pass's depth bias by slope and constant (D-236);
  // 0 and 0 draw it without, as before.
  if (query.has('prepassSlope')) globe.terrain.prepassSlope = Number(query.get('prepassSlope'));
  if (query.has('prepassUnits')) globe.terrain.prepassUnits = Number(query.get('prepassUnits'));
  globe.terrain.singleSided = query.get('singleSided') !== '0';
  // WP-2.64c: the fields' walls, hedges, gates, stiles, cairns and the terraces' stone faces.
  globe.fieldBoundaries.enabled = query.get('boundaries') !== '0';
  // The terraces' draped stone faces, off by default (D-772).
  globe.fieldBoundaries.stoneFaces = query.get('terraceFaces') === '1';
  if (query.get('lists') === 'old') {
    SEGMENT_LIST_LEVELS.fine = [6];
    SEGMENT_LIST_LEVELS.coarse = [3];
  }
  const audio = new WeatherAudio();
  audio.attach();
  globe.lightning.onThunder = (e) => {
    if (viewParams.mode !== 'map') audio.thunder(e);
  };
  const map = new WorldMapScene(renderer, { radius, grid, input: false, weather: globe.clouds });
  map.setFaceSeed(worldParams.seed);
  void fetchLabelFonts()
    .then((fonts) => map.setLabelFonts(buildFontAtlas(fonts)))
    .catch((e: unknown) => console.warn('Label fonts failed to load; the map has no names.', e));
  const weatherGrid = new WeatherGrid();
  const weatherFeed = new WeatherFeed(globe.weather, weatherPreset);
  const gpu = new GpuContext(rendererDevice(renderer));

  // ---- The walker, its figure and the cameras
  // The engine's walker and figure, moved by the game's controller on the engine's body (WP-2.115).
  const walker = new Walker(radius, (ground) => new CharacterController(radius, ground));
  const figure = new WalkerFigure(globe.lighting, globe.actorLight);
  figure.group.visible = false;
  globe.actors.add(figure.group);
  globe.chase.rig = WALKER_RIG;
  globe.chase.stickyLook = true;
  /** The one height function for the walker: the drawn surface, else the height service. */
  let heights: HeightService | null = null;
  // The edits' debug view (WP-2.91, `?debug=edits`): round the eye, once a world's roads are aligned.
  const editsDebugWanted = query.get('debug') === 'edits';
  let editsView: EditsDebugView | null = null;
  walker.groundAt = (d) => {
    const drawn = globe.terrainReady ? globe.terrain.displaySurfaceAt(d) : null;
    if (drawn !== null) return drawn;
    return heights
      ? Math.max(0, heights.height(d)) * globe.terrain.exaggerationUniform.value
      : null;
  };
  walker.waterAt = (d) => (globe.terrainReady ? (globe.terrain.groundAt(d)?.water ?? null) : null);
  // The input layer (P-019, WP-2.20): keys and the mouse as an intent the frame loop samples.
  const input = new InputManager({
    window,
    element: renderer.domElement,
    document,
  });
  input.enabled = false;
  /** The free camera (WP-2.22) on the observer; bookmarks live in the browser, per world. */
  const free = new FreeCamera(
    globe.observer,
    () => {
      try {
        return window.localStorage;
      } catch {
        return null;
      }
    },
    () => worldParams.seed,
  );
  const freeLine = document.createElement('div');
  freeLine.className = 'wg-panel wg-free-camera';
  freeLine.hidden = true;
  document.body.appendChild(freeLine);
  /** A short line above the help for a moment (a toggle's new state). */
  let noticeTimer = 0;
  const notice = (text: string) => {
    freeLine.textContent = text;
    freeLine.hidden = false;
    window.clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(() => {
      if (viewParams.mode !== 'fly') freeLine.hidden = true;
    }, 2000);
  };
  /** Whether T moved the character while the camera was free: the way back starts afresh. */
  let teleported = false;
  /** A camera from the URL (`cam=`, a copied view), taken once the walk has started. */
  let pendingCam = query.get('mode') === 'fly' ? parseCam(query.get('cam')) : null;
  /** Leaves the free camera: glides back to the character's camera, or cuts if it is far. */
  const returnToCharacter = () => {
    const ch = globe.chase;
    if (teleported) {
      // The character moved: its camera starts behind it as on a new walk.
      ch.resetView();
      ch.reset();
      walker.update(0, ch.target);
      ch.update(0);
      teleported = false;
    }
    if (!free.returnTo(() => ({ eye: ch.eye, forward: ch.forward, fov: ch.fov }))) setMode('walk');
  };
  /** The walker steps at a fixed rate and is drawn between its steps. */
  const walkSteps = new FixedStep();
  /** When the last left-drag orbit ended (ms), for the camera's follow. */
  let orbitLeftAt = 0;
  const radPerPixel = () => (globe.camera.fov * DEG) / Math.max(1, window.innerHeight);
  let picked: Vec3d | null = null;

  const narrowWindow = () => window.matchMedia('(max-width: 640px)').matches;
  const setMode = (mode: AppMode) => {
    const was = viewParams.mode;
    if (mode === was) return;
    viewParams.mode = mode;
    if (mode === 'map') {
      // The place left behind, for a save made from the map.
      lastPlace = { dir: walker.spot.clone(), heading: walker.heading };
      // The view the map marks (WP-2.88): the free camera's or the character's.
      mapFrom = was === 'fly' || was === 'walk' ? was : null;
      const here = viewOnMap();
      if (was === 'fly') leaveFree();
      // The world view's render targets are not kept while the map shows.
      globe.pipeline?.release();
      audio.cancelThunder();
      input.enabled = false;
      figure.group.visible = false;
      // The map opens centered on the view's place, else over the camera.
      const from = was === 'fly' ? globe.observer : globe.chase;
      map.orbit.lat = here ? Math.asin(Math.max(-1, Math.min(1, here.dir.y))) : from.lat;
      map.orbit.lon = here ? Math.atan2(here.dir.x, here.dir.z) : from.lon;
      map.setHere(here?.dir ?? null, here?.heading);
      map.orbit.heading = 0;
      map.orbit.targetAltitude = Math.max(map.orbit.targetAltitude, MAP_ALTITUDE);
      globe.inputEnabled = false;
      map.inputEnabled = true;
      start.visible = true;
      help.hidden = true;
      // On a narrow window the start screen sits under the debug panel's title bar.
      if (dev && narrowWindow()) gui.gui.close();
      updateSaveable();
    } else {
      if (was === 'map') {
        globe.resetAtmosphere();
        renderScale.reset(performance.now());
      }
      map.inputEnabled = false;
      start.visible = false;
      help.hidden = false;
      if (mode === 'walk') {
        // Back from the free camera the character has not moved, and its camera is where it
        // was left (returnToCharacter starts it afresh after a T).
        if (was === 'fly') leaveFree();
        globe.cameraMode = 'chase';
        globe.inputEnabled = false;
        if (was !== 'fly') {
          globe.chase.resetView();
          globe.chase.reset();
          walker.update(0, globe.chase.target);
        }
        walkSteps.reset();
        input.enabled = true;
        figure.group.visible = true;
        helpKeys.innerHTML =
          '<kbd>W S</kbd> move · <kbd>A D</kbd> sidestep · <kbd>Q E</kbd> turn · <kbd>Space</kbd> jump · left drag orbits · right drag looks · <kbd>Shift</kbd> walk/run · <kbd>Num Lock</kbd> autorun · <kbd>Backspace</kbd> camera back · <kbd>F8</kbd> snapback · <kbd>F9</kbd> fly · <kbd>M</kbd> map · <kbd>L</kbd> places · <kbd>H</kbd> HUD · <kbd>P</kbd> copy view · <kbd>Ctrl S</kbd> save';
      } else {
        // The free camera (WP-2.22): from the character's camera, which stays put, or over
        // the character when the walk has not drawn yet.
        figure.group.visible = true;
        // The character stops where it stands.
        const w = walker.input;
        w.forward = w.right = w.turn = 0;
        w.jump = false;
        if (was === 'walk') {
          globe.chase.update(0);
          free.enter({ eye: globe.chase.eye, forward: globe.chase.forward, fov: globe.chase.fov });
        } else {
          globe.observer.place(walker.spot, walker.heading, 0, 2);
          free.enter(null);
        }
        teleported = false;
        globe.cameraMode = 'observer';
        // Touch still looks and pinches through the scene; the mouse and keys are the input layer's.
        globe.inputTouchOnly = true;
        globe.inputEnabled = true;
        input.enabled = true;
        input.rightButtonOnly = true;
        freeLine.hidden = false;
        helpKeys.innerHTML =
          '<kbd>W A S D</kbd> move · <kbd>Space X</kbd> up, down · <kbd>Q E</kbd> turn · right drag looks · wheel speed · <kbd>Shift</kbd> ×10 · <kbd>T</kbd> bring the character · <kbd>G</kbd> collision · <kbd>P</kbd> copy view · <kbd>H</kbd> HUD · <kbd>1–9</kbd> bookmarks, <kbd>Shift</kbd> stores · <kbd>L</kbd> places · <kbd>F9</kbd> back';
      }
    }
    writeUrl();
  };

  /** The free camera hands the observer, the mouse and the scene's input back. */
  function leaveFree(): void {
    free.leave();
    input.rightButtonOnly = false;
    freeLine.hidden = true;
    const listening = globe.inputEnabled;
    globe.inputEnabled = false;
    globe.inputTouchOnly = false;
    globe.inputEnabled = listening;
  }

  const writeUrl = () => {
    const url = new URL(location.href);
    url.searchParams.set('seed', worldParams.seed);
    url.searchParams.set('gres', String(worldParams.globalResolution));
    url.searchParams.set('mode', viewParams.mode);
    if (viewParams.mode !== 'map') {
      url.searchParams.set('lat', (walker.place.lat / DEG).toFixed(4));
      url.searchParams.set('lon', (walker.place.lon / DEG).toFixed(4));
      url.searchParams.set('tod', String(start.options.timeOfDay));
      url.searchParams.set('weather', weatherFeed.preset);
    } else {
      for (const k of ['lat', 'lon', 'tod']) url.searchParams.delete(k);
    }
    history.replaceState(null, '', url);
  };

  /**
   * Enters the walk at `dir`: the clock set to the chosen local hour there, or to a save's
   * world time and heading (`at`), the weather ready.
   */
  const enterWalk = (dir: Readonly<Vec3d>, at?: SavedPlace, heading?: number) => {
    const lon = Math.atan2(dir.x, dir.z);
    gameTime =
      at?.time ??
      withLocalTime(
        2 * orbitParams.solarDay,
        lon,
        start.options.timeOfDay * HOUR,
        orbitParams,
        calendar,
      );
    weatherFeed.preset = start.options.weather;
    atmosphere.weather = start.options.weather;
    weatherFeed.finish(gameTime);
    walker.setPlace(dir, at?.heading ?? heading ?? 0);
    walked = true;
    setMode('walk');
    globe.resetAtmosphere();
  };

  // ---- Saves (./saves.ts, SaveStore, in the world database's `saves` store)
  const saves = new SaveStore();
  /** The world on screen: its key and what built it, once its terrain is ready. */
  let shown: { key: string; params: PlanetParams; tectonicN: number; globalN: number } | null =
    null;
  /** Whether this world has been walked, and where the walk was left for the map. */
  let walked = false;
  let lastPlace: { dir: Vec3d; heading: number } | null = null;
  /** The view the map was opened from (WP-2.88): its mark follows that camera or the walker. */
  let mapFrom: 'fly' | 'walk' | null = null;
  /**
   * Where the view is, for the map's mark: the ground under the free camera and its heading, or
   * the walker's place and facing (the chase camera follows it); none before a walk.
   */
  const viewOnMap = (): { dir: Vec3d; heading: number } | null => {
    if (!walked || !shown || !mapFrom) return null;
    return mapFrom === 'fly'
      ? { dir: globe.observer.spot.clone(), heading: globe.observer.heading }
      : { dir: walker.spot.clone(), heading: walker.heading };
  };
  /** The world graph and radius the benchmark's interest metric reads (WP-2.61). */
  let benchWorld: {
    graph: WorldGraph;
    radius: number;
    height?: (dir: Readonly<Vec3d>) => number;
  } | null = null;
  /** The save loaded or last written in this world; Ctrl S and its name overwrite it. */
  let currentSave: { id: string; name: string } | null = null;
  const latLonText = (dir: Readonly<Vec3d>) => {
    const lat = Math.asin(Math.max(-1, Math.min(1, dir.y))) / DEG;
    const lon = Math.atan2(dir.x, dir.z) / DEG;
    return `${Math.abs(lat).toFixed(2)}° ${lat < 0 ? 'S' : 'N'}, ${Math.abs(lon).toFixed(2)}° ${lon < 0 ? 'W' : 'E'}`;
  };
  /** Where the character stands now: the walker, the free camera's ground, or the walk left. */
  const currentPlace = (): { dir: Vec3d; heading: number } | null => {
    if (!walked || !shown) return null;
    // The free camera leaves the character where it stands.
    if (viewParams.mode !== 'map') return { dir: walker.spot.clone(), heading: walker.heading };
    return lastPlace;
  };
  const defaultSaveName = (dir: Readonly<Vec3d>) =>
    `World ${worldParams.seed}, ${formatLocalDate(gameTime, Math.atan2(dir.x, dir.z), orbitParams, calendar)}`;
  const updateSaveable = () => {
    const place = currentPlace();
    start.setSaveable(
      place
        ? `Saves the walk at ${latLonText(place.dir)}` +
            (currentSave ? `; the name “${currentSave.name}” overwrites that save.` : '.')
        : null,
      place ? (currentSave?.name ?? defaultSaveName(place.dir)) : undefined,
    );
  };
  const refreshSaves = async () => {
    const list = await saves.list(DEFAULT_PROFILE).catch((err: unknown) => {
      console.warn('Saves unavailable', err);
      return [] as SaveRecord[];
    });
    start.setSaves(
      list.map((sv): SaveSummary => ({
        id: sv.id,
        name: sv.name,
        detail: `seed ${String(sv.world.params.seed)} · ${latLonText(new Vec3d(...sv.character.position).normalize())} · ${new Date(sv.savedAt * 1000).toLocaleString()}`,
        stale: saveIsStale(sv),
      })),
    );
  };
  const toast = document.createElement('div');
  toast.className = 'wg-panel wg-toast';
  toast.hidden = true;
  document.body.appendChild(toast);
  let toastTimer = 0;
  const notify = (text: string) => {
    toast.textContent = text;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => (toast.hidden = true), 2500);
  };
  /** Saves where the character stands: over `currentSave` when the name is its, else anew. */
  const saveGame = async (name?: string): Promise<SaveRecord | null> => {
    const place = currentPlace();
    if (!place || !shown) return null;
    const dir = place.dir.clone().normalize();
    const ground = heights ? Math.max(0, heights.height(dir)) : 0;
    const position = dir.clone().scale(radius + ground);
    const label = name || currentSave?.name || defaultSaveName(dir);
    const now = Date.now() / 1000;
    const rec: SaveRecord = {
      id: currentSave && currentSave.name === label ? currentSave.id : newSaveId(now),
      format: SAVE_FORMAT,
      name: label,
      profile: DEFAULT_PROFILE,
      world: {
        params: shown.params,
        tectonicN: shown.tectonicN,
        globalN: shown.globalN,
        generatorVersion: GENERATOR_VERSION,
      },
      character: { position: [position.x, position.y, position.z], heading: place.heading },
      worldTime: gameTime,
      weather: weatherFeed.preset,
      savedAt: now,
    };
    try {
      await saves.put(rec);
    } catch (err) {
      console.warn('Could not save', err);
      notify('Could not save (see the console).');
      return null;
    }
    currentSave = { id: rec.id, name: rec.name };
    notify(`Saved “${rec.name}”.`);
    updateSaveable();
    void refreshSaves();
    return rec;
  };
  /** Loads a save: its world from the cache or its seed, then the walk where it stood. */
  const loadSave = async (id: string) => {
    const sv = await saves.get(id).catch(() => null);
    if (!sv) {
      notify('That save is gone or unreadable.');
      void refreshSaves();
      return;
    }
    const dir = new Vec3d(...sv.character.position).normalize();
    const at: SavedPlace = { heading: sv.character.heading, time: sv.worldTime };
    start.setWeather(sv.weather);
    const key = saveWorldKey(sv);
    if (shown?.key === key && globe.terrainReady) {
      currentSave = { id: sv.id, name: sv.name };
      enterWalk(dir, at);
      return;
    }
    const p = sv.world.params;
    worldParams.seed = String(p.seed);
    worldParams.resolution = sv.world.tectonicN;
    worldParams.globalResolution = sv.world.globalN;
    worldParams.plateCount = p.plateCount;
    worldParams.oceanFraction = p.oceanFraction;
    worldParams.reliefScale = p.reliefScale;
    worldParams.temperatureOffset = p.temperatureOffset;
    worldParams.moistureScale = p.moistureScale;
    worldParams.erosionStrength = p.erosionStrength;
    start.seed = worldParams.seed;
    gui.refresh();
    await regenerate({ params: p, walk: { dir, at }, save: { id: sv.id, name: sv.name } });
  };

  // ---- The start screen and the help line
  const start = new StartScreen(
    {
      generate: (seed) => {
        worldParams.seed = seed;
        gui.refresh();
        void regenerate();
      },
      save: (name) => void saveGame(name),
      load: (id) => void loadSave(id),
      remove: (id) => {
        if (currentSave?.id === id) currentSave = null;
        saves
          .delete(id)
          .catch((err: unknown) => console.warn('Could not delete the save', err))
          .finally(() => {
            updateSaveable();
            void refreshSaves();
          });
      },
      walk: () => {
        if (picked && globe.terrainReady) enterWalk(picked);
      },
      walkAt: (place) => {
        if (globe.terrainReady) enterWalk(place.walk.spot, undefined, place.walk.heading);
      },
      weatherChanged: (preset) => {
        weatherFeed.preset = preset;
        atmosphere.weather = preset;
      },
    },
    worldParams.seed,
  );
  start.options.weather = weatherPreset;
  if (query.has('tod')) start.options.timeOfDay = Number(query.get('tod'));
  const help = document.createElement('div');
  help.className = 'wg-panel wg-help';
  help.hidden = true;
  const helpKeys = document.createElement('div');
  const helpClock = document.createElement('div');
  helpClock.className = 'wg-help-clock';
  help.append(helpKeys, helpClock);
  document.body.appendChild(help);
  /** The clock line under the keys: local date and time, the rate, and the time keys. */
  const clockText = () =>
    `${formatLocalDate(gameTime, cameraLon(), orbitParams, calendar)} · clock ×${timeParams.rate}`;
  const showClock = () => {
    helpClock.innerHTML = `${clockText()} · <kbd>[ ]</kbd> an hour, with <kbd>Shift</kbd> a day, <kbd>Ctrl</kbd> a month · <kbd>, .</kbd> clock rate`;
  };
  /** Sets the world clock (a key, a slider or a jump): the sky and weather catch up at once. */
  const jumpTime = (t: WorldTime) => {
    gameTime = t;
    globe.resetAtmosphere();
    showClock();
    if (help.hidden) notify(clockText());
  };
  /** Steps the clock rate through TIME_RATES (`dir` ±1). */
  const stepRate = (dir: number) => {
    const rates = TIME_RATES as readonly number[];
    let i = rates.indexOf(timeParams.rate);
    if (i < 0) i = rates.findIndex((r) => r >= timeParams.rate);
    if (i < 0) i = rates.length - 1;
    timeParams.rate = rates[Math.max(0, Math.min(rates.length - 1, i + dir))]!;
    showClock();
    if (help.hidden) notify(clockText());
  };
  map.onGroundPick = (dir) => {
    picked = dir.clone();
    start.setSpot(
      { lat: Math.asin(dir.y) / DEG, lon: Math.atan2(dir.x, dir.z) / DEG },
      globe.terrainReady,
    );
  };

  // ---- Keys and the mouse in the world view
  const typing = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    return !!t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.isContentEditable);
  };
  window.addEventListener('keydown', (e) => {
    // Time (WP-1.12): [ ] an hour back and forth, with Shift a day, with Ctrl a month; , . the clock rate.
    if (!typing(e) && (e.code === 'BracketLeft' || e.code === 'BracketRight') && !e.metaKey) {
      e.preventDefault();
      const step = e.ctrlKey ? 'month' : e.shiftKey ? 'day' : 'hour';
      jumpTime(stepTime(gameTime, step, e.code === 'BracketRight' ? 1 : -1, orbitParams));
      return;
    }
    if (!typing(e) && (e.code === 'Comma' || e.code === 'Period') && !e.ctrlKey && !e.metaKey) {
      stepRate(e.code === 'Period' ? 1 : -1);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') {
      e.preventDefault();
      if (viewParams.mode !== 'map') void saveGame();
      return;
    }
    // Movement, the free camera (F9, V) and the map (M) are the input layer's actions.
  });

  // ---- World generation
  const worldgen = new WorldgenClient();
  let generation = 0;
  let globalWorld: GlobalWorld | null = null;
  let synth: TileSynthesizer | null = null;
  let stations: ObserverStation[] = [];
  /** The world's sightseeing places (`places.ts`): the Places panel, `?goto=`, the start screen. */
  let places: Place[] = [];
  /** The place jumped to last, for Next. */
  let lastJump = -1;
  /** `?goto=<kind>[:n]`, an index or a name: a place to jump to once the world is ready. */
  let pendingGoto = query.get('goto');
  /** Whether the summit and the landforms are still being checked on the tiles (WP-2.85). */
  let sightsPending = false;
  /** `?goto=` once the world is ready; the summit and the landforms once they are checked. */
  const jumpPending = () => {
    if (!pendingGoto) return;
    const p = resolveGoto(pendingGoto, places);
    const sight = (k: string) => SIGHT_KINDS.some((x) => k.toLowerCase().startsWith(x));
    if (sightsPending && (!p || SIGHT_KINDS.includes(p.kind) || sight(pendingGoto))) return;
    pendingGoto = null;
    if (p) goToPlace(p);
    else notice('No such place in this world (?goto=)');
  };
  /** Jumps the free camera to a place's view. */
  const goToPlace = (p: Place) => {
    if (!globe.terrainReady) return;
    lastJump = places.indexOf(p);
    panel.list.select(p);
    if (viewParams.mode !== 'fly') setMode('fly');
    const v = p.view;
    const ob = globe.observer;
    if (v.altitude !== undefined) {
      // A portal: the eye where the road is, under the terrain mesh's coarse ground there.
      ob.setPose({
        lat: Math.asin(Math.max(-1, Math.min(1, v.spot.y))),
        lon: Math.atan2(v.spot.x, v.spot.z),
        altitude: v.altitude,
        heading: v.heading,
        pitch: v.pitch,
        fov: ob.fov,
      });
      ob.collide = false;
    } else {
      ob.place(v.spot, v.heading, v.pitch, v.height);
      ob.collide = true;
    }
    free.announce(
      `${p.label} · ${PLACE_LABELS[p.kind]}: ${p.description}${ob.collide ? '' : ' (collision off: G)'}`,
    );
  };
  /** The place of a kind (or any) nearest the camera, or the next one after the last jumped to. */
  const goToKind = (kind: PlaceFilter, which: 'nearest' | 'next') => {
    const list = places.filter((p) => kind === 'all' || p.kind === kind);
    if (list.length === 0) {
      notice('No such places in this world yet');
      return;
    }
    const here = viewParams.mode === 'fly' ? globe.observer.spot : walker.spot;
    const at = list.indexOf(places[lastJump]!);
    const p = which === 'nearest' ? list[nearestPlace(list, here)]! : list[(at + 1) % list.length]!;
    goToPlace(p);
  };
  const panel = new PlacesPanel({
    pick: (p) => goToPlace(p),
    nearest: (kind) => goToKind(kind, 'nearest'),
    next: (kind) => goToKind(kind, 'next'),
  });
  // The world cache, which creates the saves' store with it in a new database (WP-2.116).
  const store = new WorldStore(indexedDB, [SAVE_STORE]);
  const buildScreen = new BuildScreen();
  /** Whether any world has reached the scenes; until then the frame loop draws nothing. */
  let worldShown = false;
  /** Stops the build in progress; the start screen (and its saves) shows again. */
  const cancelBuild = () => {
    generation++;
    worldgen.cancel();
    buildScreen.finish();
    pendingWalk = null;
    gui.status.generation = 'cancelled';
    start.setStatus('Generation cancelled: generate again, or load a save.');
  };
  buildScreen.onCancel = cancelBuild;
  /** The last build's checks (WP-2.99), for the debug panel's Build checks. */
  let lastChecks: { title: string; text: string } | null = null;
  /** The berms of the last edits built (`?berms=1`), for the checks. */
  let lastBerms: readonly BermEdit[] | null = null;
  /** The last build's stage timings, for the debug panel's Build timings (?dev). */
  let lastTimings: { title: string; text: string } | null = null;
  const recordTimings = (title: string, phases: TimingPhase[]) => {
    const text = formatTimingReport(timingReport(phases));
    lastTimings = { title, text };
    console.info(`${title}\n${text}`);
  };
  /** The size of the last alignment pool, for the report. */
  let alignWorkers = 0;
  /**
   * Time the last alignment spent in the main thread's two services to the pool: the GPU's
   * tile synthesis (one call at a time) for the router and for the profile's ground
   * (WP-2.93a), and the river lookups for each task; and the workers' time on the profile's
   * ground and the profile, with the slowest link's.
   */
  const alignService = {
    synthMs: 0,
    groundSynthMs: 0,
    riversMs: 0,
    groundMs: 0,
    profileMs: 0,
    slowestMs: 0,
  };
  const alignmentPhase = (al: Alignments | null | undefined): TimingPhase[] =>
    al
      ? [
          {
            phase: `Roads (${alignWorkers} workers)`,
            stages: [
              {
                stage: "paths' level-5 tiles (GPU, one call at a time)",
                ms: alignService.synthMs,
              },
              {
                stage: "roads' data tiles: routing and profile (GPU, same chain)",
                ms: alignService.groundSynthMs,
              },
              { stage: 'river lookups (main thread)', ms: alignService.riversMs },
              {
                stage: 'routing in the workers, not overlapped',
                ms: Math.max(
                  0,
                  al.ms - alignService.synthMs - alignService.groundSynthMs - alignService.riversMs,
                ),
              },
              {
                stage: 'profile ground in the workers (summed over the pool)',
                ms: alignService.groundMs,
              },
              {
                stage: 'profile and structures in the workers (summed over the pool)',
                ms: alignService.profileMs,
              },
              { stage: 'slowest link: ground and profile', ms: alignService.slowestMs },
            ],
            totalMs: al.ms,
          },
        ]
      : [];
  /** The last seam trace's figures, for the report (WP-2.96b). */
  let seamStats: (SeamBakeStats & { workers: number }) | null = null;
  const seamPhase = (): TimingPhase[] =>
    seamStats
      ? [
          {
            phase: `Tunnel seams (${seamStats.workers} workers, ${seamStats.seams} of ${seamStats.portals} portals)`,
            stages: [
              { stage: 'data tiles round the portals (GPU)', ms: seamStats.synthMs },
              {
                stage: 'tracing in the workers, not overlapped',
                ms: Math.max(0, seamStats.ms - seamStats.synthMs),
              },
              { stage: 'tracing in the workers (summed over the pool)', ms: seamStats.workerMs },
              { stage: 'slowest portal', ms: seamStats.slowestMs },
            ],
            totalMs: seamStats.ms,
          },
        ]
      : [];
  void navigator.storage?.persist?.().catch(() => false);

  /**
   * Builds or loads the world of `worldParams`, or of a save's exact parameters
   * (`from.params`), then walks to `from.walk` if given.
   */
  const regenerate = async (from?: {
    params: PlanetParams;
    walk: PendingWalk;
    save: { id: string; name: string };
  }) => {
    const token = ++generation;
    pendingWalk = from?.walk ?? (pendingWalk?.at ? null : pendingWalk);
    shown = null;
    walked = false;
    lastPlace = null;
    currentSave = from?.save ?? null;
    updateSaveable();
    const params: PlanetParams = from?.params ?? {
      ...DEFAULT_PLANET_PARAMS,
      seed: worldParams.seed,
      plateCount: worldParams.plateCount,
      oceanFraction: worldParams.oceanFraction,
      reliefScale: worldParams.reliefScale,
      temperatureOffset: worldParams.temperatureOffset,
      moistureScale: worldParams.moistureScale,
      erosionStrength: worldParams.erosionStrength,
    };
    const resolution = worldParams.resolution;
    const globalN = Math.max(worldParams.globalResolution, resolution);
    globe.terrainReady = false;
    heights = null;
    picked = null;
    start.setSpot(null, false);
    if (viewParams.mode !== 'map') setMode('map');
    writeUrl();
    gui.status.generation = 'starting';
    const t0 = performance.now();
    const status = (stage: string, f: number, phase = -1, note = stage) => {
      if (token !== generation) return;
      gui.status.generation = `${stage} (${Math.round(f * 100)}%)`;
      start.setStatus(`World ${worldParams.seed}: ${stage} (${Math.round(f * 100)}%)`);
      if (phase >= 0) buildScreen.progress(phase, f, stage, note);
    };
    const showTectonic = (world: World) => {
      worldShown = true;
      if (grid.n !== resolution) {
        grid = new CubeGrid(resolution);
        globe.globe.setGrid(grid);
        map.setGrid(grid);
      }
      globe.globe.setFaceSeed(worldParams.seed);
      globe.globe.setWorld(world);
      map.setFaceSeed(worldParams.seed);
      map.setWorld(world);
      globe.climate.setWorld(world);
      calendar = defaultEpoch(new Vec3d(...world.info.mainContinent), orbitParams);
      globe.calendar = calendar;
      gameTime = 0;
      globe.weather.fill(0);
      globe.resetAtmosphere();
      // The map opens over the main continent.
      const c = world.info.mainContinent;
      map.orbit.lat = Math.asin(Math.max(-1, Math.min(1, c[1])));
      map.orbit.lon = Math.atan2(c[0], c[2]);
      map.orbit.targetAltitude = MAP_ALTITUDE * 3;
      // The weather model from the coarse climate, until the eroded ground refines it.
      const climate = buildWeatherClimate(
        { ...world.maps, resolution: world.info.resolution, reliefScale: world.info.reliefScale },
        weatherGrid,
        radius,
      );
      globe.weather.setGround(climate.ground.slice());
      globe.lightning.seed = worldParams.seed;
      weatherFeed.setWorld({
        seed: worldParams.seed,
        radius,
        orbit: orbitParams,
        calendar,
        climate,
      });
    };
    /** The river index, the sited wonders and the tile synthesizer of a global world. The
     * tectonic world lends its climate maps' prevailing wind to the tree line's shelter. */
    const terrainOf = (
      global: GlobalWorld,
      params: PlanetParams,
      gw: GraphWorld,
      tectonic: World,
    ) => {
      const riverIndex = new RiverIndex(global.finish.rivers, {
        height: global.height,
        radius: params.radius,
        lakeDepth: global.finish.drainage.lakeDepth,
        channels: global.finish.channels,
      });
      const wonders = sitedWonders(
        gw.graph,
        params.radius,
        globalMapSampler(global.height, global.n),
        wonderWet(global),
      );
      const tiles = new TileSynthesizer(global.grid, {
        seed: params.seed,
        reliefScale: params.reliefScale,
        radius: params.radius,
        biome: global.finish.biome,
        lakeDepth: global.finish.drainage.lakeDepth,
        height: global.height,
        forest: global.finish.forest,
        treeline: global.finish.treeline,
        // The prevailing wind of the climate stage, on the tectonic grid where it was
        // computed, for the tree line's lee shelter (WP-2.108, D-559).
        windEast: tectonic.maps.windEast,
        windNorth: tectonic.maps.windNorth,
        valleyFloor: global.finish.display.valleyFloor,
        lithology: global.finish.lithology,
        geology: global.geology,
        province: global.finish.province,
        basinCell: global.finish.drainage.basinCell,
        basinLevel: global.finish.drainage.basinLevel,
        index: riverIndex,
        wonders: tileWonders(wonders),
        settlements: tileSettlements(gw.graph.settlements),
        // The benchmark's ?benchOff=microRelief (WP-2.62): the tiles without the relief at 50
        // to 500 m, as generator 20 drew them; ?benchOff=stamps (WP-2.63): without the landform
        // stamps, as generator 21 drew them (the tile kernel's switches, BENCH_LAYERS).
        tuning: tileTuningOff((query.get('benchOff') ?? '').split(',').map((n) => n.trim())),
      });
      return { riverIndex, synth: tiles, wonders };
    };
    /**
     * Every road aligned over the drawn ground of the level-6 data tiles (WP-2.112), every path
     * over level-5 tiles, by a worker pool; ?align=0 skips it.
     */
    const alignNetworks = async (
      gw: GraphWorld,
      params: PlanetParams,
      terrain: ReturnType<typeof terrainOf>,
      phase: number,
    ): Promise<Alignments | null> => {
      if (query.get('align') === '0') {
        buildScreen.done(phase, 'skipped (align=0): coarse roads, no corridors');
        return null;
      }
      // The paths route eagerly with the roads (D-582): one stage, one record.
      const tasks = linkTasks(gw.graph, params.radius, { paths: true });
      // ?alignWorkers=n sets the pool's size, for measuring (WP-1.5); the default caps it at 8 (D-085).
      const wanted = Math.floor(Number(query.get('alignWorkers')));
      const pool =
        wanted >= 1
          ? new AlignmentPool(params.radius, params.seed, Math.min(wanted, 64))
          : new AlignmentPool(params.radius, params.seed);
      pool.wobble = organic.wobble;
      alignWorkers = pool.size;
      alignService.synthMs = 0;
      alignService.groundSynthMs = 0;
      alignService.riversMs = 0;
      try {
        const al = await buildAlignments({
          tasks,
          radius: params.radius,
          workers: pool.size,
          synthesize: async (keys) => {
            const s0 = performance.now();
            const byKey = new Map(
              (await terrain.synth.generate(keys)).map((t) => [
                tileKeyString(t.key),
                { height: t.height, cover: groundCover(t.material) },
              ]),
            );
            alignService.synthMs += performance.now() - s0;
            return keys.map((k) => byKey.get(tileKeyString(k))!);
          },
          rivers: (keys) => {
            const s0 = performance.now();
            const r = taskRivers(terrain.riverIndex, keys, params.radius);
            alignService.riversMs += performance.now() - s0;
            return r;
          },
          plan: (task, tiles, rivers) => pool.plan(task, tiles, rivers),
          // The roads' ground: the data tiles under a road's search bands, which it routes over
          // (WP-2.112), and under the plan's points, which the profile reads (WP-2.93a).
          synthesizeGround: async (keys) => {
            const s0 = performance.now();
            const byKey = new Map(
              (await terrain.synth.generate(keys)).map((t) => [
                tileKeyString(t.key),
                drawnTileOf(t),
              ]),
            );
            alignService.groundSynthMs += performance.now() - s0;
            return keys.map((k) => byKey.get(tileKeyString(k))!);
          },
          profile: (plan, tiles) => pool.profile(plan, tiles),
          onProgress: (f, done, total) =>
            status(
              `aligning roads and paths: ${done} of ${total} links`,
              f,
              phase,
              `aligning ${total} roads and paths`,
            ),
          cancelled: () => token !== generation,
        });
        alignService.groundMs = pool.groundMs;
        alignService.profileMs = pool.profileMs;
        alignService.slowestMs = pool.slowestMs;
        al.wobble = pool.wobble;
        const m = matchBridges(al, { road: gw.graph.bridges });
        const s = alignmentStats(al);
        console.info(
          `Alignment: ${s.links} links, ${s.km.toFixed(0)} km in ${(al.ms / 1000).toFixed(1)} s on ` +
            `${pool.size} workers; ${m.crossings} river crossings, ${m.matched} of ${m.networkBridges} bridges matched`,
        );
        buildScreen.done(
          phase,
          `${s.links} links, ${s.km.toFixed(0)} km on ${pool.size} workers; ${m.crossings} bridges`,
        );
        return al;
      } finally {
        pool.dispose();
      }
    };
    /**
     * `?deform=stress|push|pinch|page&deformAt=lat,lon[&deformHeading=deg]` (WP-2.101b): layer 0's
     * sample records over the world's ground, for review; no world makes records of its own yet.
     */
    const deformQuery = (R: number): { deform?: DeformOperator[]; pins?: DeformPin[] } => {
      const kind = query.get('deform');
      const at = (query.get('deformAt') ?? '').split(',').map(Number);
      if (!kind || !(DEFORM_SAMPLES as readonly string[]).includes(kind)) return {};
      if (at.length !== 2 || !at.every(Number.isFinite)) return {};
      return deformSample(
        kind as DeformSample,
        latLonToDirection(at[0]! * DEG, at[1]! * DEG),
        R,
        Number(query.get('deformHeading') ?? 0) * DEG,
      );
    };
    /**
     * The terraces' flights (WP-2.64b): the terraced settlements' fields stepped along the contour,
     * planned on the level-6 data tiles round them; `?terraces=0` plans none.
     */
    const terracesOf = async (
      gw: GraphWorld,
      tectonic: World,
      params: PlanetParams,
      terrain: ReturnType<typeof terrainOf>,
      alignments: Alignments | null,
    ): Promise<TerraceFlight[]> => {
      TERRACE_PLAN.enabled = query.get('terraces') !== '0';
      if (!TERRACE_PLAN.enabled) return [];
      try {
        const plan = await planWorldTerraces({
          graph: gw.graph,
          maps: { ...tectonic.maps, resolution: tectonic.info.resolution },
          radius: params.radius,
          seed: params.seed,
          synthesize: async (keys) => (await terrain.synth.generate(keys)).map(drawnTileOf),
          rivers: terrain.riverIndex.segments,
          avoid: terraceAvoid(
            alignments ? mouthTerraform(alignments) : [],
            terrain.wonders.map((w) => ({ dir: w.dir, radius: WONDER_SITE_RADIUS[w.kind] ?? 0 })),
          ),
        });
        console.info(terraceLine(plan));
        return plan.flights;
      } catch (err) {
        console.warn('The terraces could not be planned: the slopes stay as they are', err);
        return [];
      }
    };
    /**
     * The one height function's edits: the aligned corridors, the mouths' terraform (D-475) and
     * the bores' rock holds (WP-2.89) over the global grid, river channels last; and the ground's
     * layers, the tunnels' interiors under it (D-111). The roads' banks are carved by the ground
     * from the geology record (WP-2.95a); `?carve=0` keeps the plain runs.
     */
    const editsOf = (
      params: PlanetParams,
      terrain: ReturnType<typeof terrainOf>,
      alignments: Alignments | null,
      geology: GlobalWorld['geology'],
      terraces: readonly TerraceFlight[] = [],
    ): TerrainEdits => {
      const corridors = alignments
        ? alignmentCorridors(
            alignments,
            params.seed,
            query.get('carve') === '0' ? null : (geology ?? null),
            organic,
          )
        : [];
      // The roads' berms (WP-2.103): the spoil of their cuts cast beside them; off by default
      // for their cost (D-721), `?berms=1` draws them.
      const berms =
        alignments && bermsWanted(query.get('berms'))
          ? alignmentBerms(
              alignments,
              corridors,
              query.get('carve') === '0' ? null : (geology ?? null),
            )
          : null;
      if (berms) console.info(bermLine(berms.stats));
      lastBerms = berms?.berms ?? null;
      // The retaining walls over the mouths (WP-2.134, off by default, D-745): `?retainingWalls=1` builds them.
      RETAIN.enabled = query.get('retainingWalls') === '1';
      const edits = terrainEditsFor({
        radius: params.radius,
        channels: terrain.riverIndex,
        corridors,
        berms: berms?.berms,
        terraces,
        mouths: alignments ? mouthTerraform(alignments) : [],
        bores: alignments ? boreHolds(tunnelRecords(alignments)) : undefined,
        interiors: alignments
          ? tunnelInteriors(tunnelRecords(alignments), params.radius)
          : undefined,
        ...deformQuery(params.radius),
      });
      // Layer 0's line (WP-2.101b); its check is one of the build's checks (`checkWorld`).
      if (edits.deform && edits.deform.count > 0)
        console.info(layerZeroLine(layerZeroCheck(edits.deform)));
      return edits;
    };
    /**
     * The build's cheap checks (WP-2.99, P-042's stage 8, D-501), its last stage: the record's
     * (grades, the seams) in a worker of their own while the main thread runs the edits' (the
     * channels, the bores' cover, layer 0, a sample of the berms' balance). A failure never stops
     * the build (D-510): the report goes to the console with `?dev` and to the debug panel's
     * _Build checks_. `?checks=0` leaves them out.
     */
    const checkWorld = (
      params: PlanetParams,
      terrain: ReturnType<typeof terrainOf>,
      alignments: Alignments | null,
      edits: TerrainEdits,
      seams: readonly Seam[],
      height: Float32Array,
      n: number,
    ): void => {
      lastChecks = null;
      const wanted = query.get('checks');
      if (!alignments || (wanted === null ? !WORLD_CHECKS.enabled : wanted === '0')) return;
      const t0 = performance.now();
      const pool = new AlignmentPool(params.radius, params.seed, 1);
      const fromWorker = pool.checks({
        alignments,
        seams: seams.length > 0 ? encodeSeams(seams) : null,
      });
      const handOff = performance.now() - t0;
      let main: CheckRow[] = [];
      try {
        main = editsChecks({
          alignments,
          edits,
          channels: terrain.riverIndex.segments,
          base: globalMapSampler(height, n),
          deform: edits.deform,
          berms: lastBerms,
        });
      } catch (err) {
        console.warn('The edits’ checks failed to run', err);
      }
      const mainMs = performance.now() - t0;
      const title = `World ${params.seed}: checks`;
      void fromWorker
        .then((rows) => {
          const all = [...rows, ...main];
          const lines = checkLines(all);
          lines.push(
            `  (main thread ${mainMs.toFixed(0)} ms, of it the hand-off to the worker ${handOff.toFixed(0)} ms; ` +
              `all done ${(performance.now() - t0).toFixed(0)} ms after the stage began)`,
          );
          lastChecks = { title, text: lines.join('\n') };
          if (query.has('dev')) console.info(`${title}\n${lastChecks.text}`);
        })
        .catch((err: unknown) => console.warn('The record’s checks failed to run', err))
        .finally(() => pool.dispose());
    };
    /**
     * The settle pass (WP-2.94b part 3, D-578): the residual over the world's banks, baked on the
     * GPU at load and set on the edits before the terrain reads them; not stored (part 4 stores
     * it). Off by default (D-580, Niklas 2026-12-14: 129 s on the G14); `?settle=1` runs it; a failure leaves the banks as the stack draws them.
     */
    const settleWorld = async (
      edits: TerrainEdits,
      terrain: ReturnType<typeof terrainOf>,
      alignments: Alignments | null,
      params: PlanetParams,
    ): Promise<void> => {
      if (!alignments || query.get('settle') !== '1') return;
      const R = params.radius;
      const t0 = performance.now();
      let kernel: SettleKernel | null = null;
      try {
        const records = tunnelRecords(alignments);
        const { bank, opened } = settleBlocks(alignments, R, tunnelMouthSegments(records, R));
        kernel = await SettleKernel.create(terrain.synth.gpu, {
          radius: R,
          reliefScale: params.reliefScale,
          detail: new Noise3(rng(params.seed, 'render-detail')),
          edits,
          octaves: (level) => renderDetailOctaves(level, R).length,
        });
        const { pages, stats } = await bakeResidual(kernel, terrain.synth, { bank, opened });
        edits.setResidual(pages);
        const sz = pages.sizes();
        console.info(
          `Settle: ${stats.ownBlocks} bank blocks in ${stats.patches} patches, ${stats.keptBlocks} kept ` +
            `(${(sz.coded / 1e6).toFixed(1)} MB coded) in ${((performance.now() - t0) / 1000).toFixed(1)} s`,
        );
      } catch (err) {
        console.warn('The settle pass failed: the banks stay as the edits draw them', err);
      } finally {
        kernel?.dispose();
      }
    };
    /**
     * The tunnel portals' seams (WP-2.96b, D-615 (a)): stored with the world, or traced on the
     * final surface after the roads by a worker pool (`bakeSeams`), before the settle pass, which
     * they do not read (D-580); then the mouths' openings are cut to them (`seamHoles`) in the
     * edits' ground. `?carve=0` traces them again and does not store them.
     */
    const seamsOf = async (
      stored: StoredSeams | undefined,
      alignments: Alignments | null,
      params: PlanetParams,
      terrain: ReturnType<typeof terrainOf>,
      edits: TerrainEdits,
      phase: number,
    ): Promise<{ seams: Seam[]; store: StoredSeams | null }> => {
      seamStats = null;
      if (!alignments) {
        buildScreen.done(phase, 'no roads aligned: no tunnels');
        return { seams: [], store: null };
      }
      const R = params.radius;
      const records = tunnelRecords(alignments);
      // The stored seams were traced on the default edits: other organic switches trace anew.
      const plain =
        query.get('carve') === '0' ||
        RETAIN.enabled ||
        // The stored seams were traced over the terraces (WP-2.64b): without them, trace anew.
        !TERRACE_PLAN.enabled ||
        (['undulation', 'camber', 'width'] as const).some(
          (k) => organic[k] !== ORGANIC_SWITCHES[k],
        );
      let seams: Seam[];
      let store: StoredSeams | null = null;
      if (
        !plain &&
        stored?.version === SEAM_BAKE.version &&
        stored.alignment === alignments.version
      ) {
        seams = decodeSeams(stored.buffer);
        buildScreen.done(phase, `${seams.length} stored with the world`);
      } else {
        const pool = new AlignmentPool(R, params.seed);
        try {
          const got = await bakeSeams({
            records,
            radius: R,
            seed: params.seed,
            edits,
            mouths: mouthTerraform(alignments),
            bores: boreHolds(records),
            channels: terrain.riverIndex,
            synthesize: async (keys) => {
              const byKey = new Map(
                (await terrain.synth.generate(keys)).map((t) => [tileKeyString(t.key), t.height]),
              );
              return keys.map((k) => byKey.get(tileKeyString(k))!);
            },
            trace: (task) => pool.seams(task),
            workers: pool.size,
            onProgress: (f, done, total) =>
              status(`tracing the tunnels' seams: ${done} of ${total} portals`, f, phase),
            cancelled: () => token !== generation,
          });
          seams = got.seams;
          seamStats = { ...got.stats, workers: pool.size };
          console.info(
            `Seams: ${got.stats.seams} of ${got.stats.portals} portals in ${(got.stats.ms / 1000).toFixed(1)} s on ` +
              `${pool.size} workers (${(got.stats.workerMs / 1000).toFixed(1)} s summed, ${got.stats.dataTiles} data tiles, ` +
              `${got.stats.missing} ground lookups outside them)`,
          );
          buildScreen.done(
            phase,
            `${seams.length} of ${got.stats.portals} portals in ${(got.stats.ms / 1000).toFixed(1)} s`,
          );
          if (!plain)
            store = {
              version: SEAM_BAKE.version,
              alignment: alignments.version,
              buffer: encodeSeams(seams),
            };
        } finally {
          pool.dispose();
        }
      }
      edits.setInteriors(tunnelInteriors(records, R, seamHoles(records, R, seams)));
      return { seams, store };
    };
    const showGlobal = (
      world: World,
      global: GlobalWorld,
      params: PlanetParams,
      gw: GraphWorld,
      alignments: Alignments | null,
      terrain: ReturnType<typeof terrainOf> = terrainOf(global, params, gw, world),
      settled: TerrainEdits = editsOf(params, terrain, alignments, global.geology),
      seams: readonly Seam[] = [],
    ) => {
      const old = globalWorld;
      const oldSynth = synth;
      const { riverIndex } = terrain;
      synth = terrain.synth;
      const infra = new InfraScene(
        gw.graph,
        params.radius,
        alignments,
        alignments ? seamHoles(tunnelRecords(alignments), params.radius, seams) : undefined,
      );
      // The banks' exposure from the corridors the edits carve (WP-2.95b, D-589 (c)).
      if (alignments)
        infra.setExposure(roadExposure(alignments.design.length, settled.corridors, params.radius));
      benchWorld = {
        graph: gw.graph,
        radius: params.radius,
        height: (d) => heights?.height(d) ?? 0,
      };
      // The one height function (`editsOf`), its residual settled at load (`settleWorld`).
      const edits = settled;
      heights = new HeightService(params.radius, global.height, global.n, edits);
      // The walker on the layered ground over its surface, its center kept off the walls.
      const ground = new LayeredGround(edits.layers, (d) => walker.groundAt(d), WALKER_INSET);
      walker.layersAt = edits.layers.empty ? null : (d, feet, reach) => ground.at(d, feet, reach);
      walker.aboveAt = edits.layers.empty ? null : (d, feet) => ground.above(d, feet);
      globe.terrain.setWorld({
        synth,
        seed: params.seed,
        radius: params.radius,
        reliefScale: params.reliefScale,
        rivers: riverIndex,
        infra,
        edits,
        anchorGround: globalMapSampler(global.height, global.n),
        zoneShift: global.finish.zones ? makeZoneShift(global.finish.zones, global.n) : undefined,
        // The settlements' field systems and the open field's furlongs (WP-2.64a).
        farmland: farmlandOf(
          gw.graph,
          world.maps,
          world.info.resolution,
          params.radius,
          params.seed,
          infra,
          riverIndex.segments,
        ),
      });
      globe.shadows.setHeights(global.height, global.n);
      globe.weather.setGround(meanGround(weatherGrid, globalMapSampler(global.height, global.n)));
      globe.setInfrastructure(infra);
      globe.cities.setWorld({
        graph: gw.graph,
        radius: params.radius,
        seed: params.seed,
        height: global.height,
        lake: global.finish.drainage.lakeDepth,
        n: global.n,
        biomeOf: (i) => world.maps.biome[gw.graph.settlements.cells[i]!] ?? 0,
        rivers: riverIndex.segments,
        recordOf: recordsOf(infra.sites),
        roads: infra.roadLines,
      });
      let urbanFlushed = 0;
      globe.cities.onPlan = (i, plan) => {
        map.relief.urban.applyPlan(i, plan, params.radius);
        if (performance.now() - urbanFlushed > 3000) {
          urbanFlushed = performance.now();
          map.relief.urban.flush();
        } else setTimeout(() => map.relief.urban.flush(), 3100);
      };
      globe.cities.prefetch(
        [...gw.graph.settlements.population.keys()].filter(
          (i) => gw.graph.settlements.population[i]! >= CITY_POPULATION,
        ),
      );
      globe.tunnels.setAlignments(alignments, params.seed, seams);
      editsView?.dispose();
      editsView =
        editsDebugWanted && alignments
          ? new EditsDebugView(globe, alignments, params.radius, params.seed)
          : null;
      globe.bridges.setAlignments(alignments, {
        road: gw.graph.bridges,
        arches: alignments ? nameArches(archSites(alignments), gw.graph, params.seed) : [],
      });
      globe.terrainReady = true;
      governor.warmUp(performance.now());
      stations = wonderStations(
        gw.graph.features,
        gw.graph.wonders,
        params.radius,
        globalMapSampler(global.height, global.n),
        new Map(terrain.wonders.map((w) => [w.feature, w.dir])),
      );
      if (alignments) stations.push(...roadStations(alignments, params.radius));
      // The highest summit (WP-2.85), the highest named peak on the final world (WP-2.87), and
      // the layered rock's landforms near the roads, from the geology record and the global grid;
      // the summit's viewpoint and the landforms' from a few tiles once they are read.
      const sights0 = performance.now();
      const summit = namedSummit(gw.graph, global.height, global.n, params.radius);
      const landforms = global.geology
        ? findLandformSites({
            radius: params.radius,
            height: global.height,
            n: global.n,
            lakeDepth: global.finish.drainage.lakeDepth,
            basinCell: global.finish.drainage.basinCell,
            forest: global.finish.forest,
            geology: global.geology,
            roads: gw.graph.roads,
          })
        : [];
      console.info(
        `Places: the highest summit and ${landforms.length} landforms in ${(performance.now() - sights0).toFixed(0)} ms`,
      );
      const placeWorld = {
        radius: params.radius,
        seed: params.seed,
        alignments,
        bridges: alignments
          ? {
              road: gw.graph.bridges,
              arches: nameArches(archSites(alignments), gw.graph, params.seed),
            }
          : null,
        graph: gw.graph,
        heightAt: globalMapSampler(global.height, global.n),
        wonderSites: new Map(terrain.wonders.map((w) => [w.feature, w.dir])),
        summit,
        landforms,
      };
      // The summit's top and viewpoint, and the landforms' viewpoints, checked on a few tiles
      // (the global grid misses the kernel's ridges, a road's sidehill and the forest); a
      // `?goto=` of those kinds waits for them.
      const sightSynth = synth;
      sightsPending = !!sightSynth;
      if (sightSynth)
        void (async () => {
          const t0 = performance.now();
          const s = summit ? await summitOnTiles(sightSynth, summit, params.radius) : null;
          const seen = await landformsOnTiles(sightSynth, landforms, params.radius);
          if (synth !== sightSynth) return;
          console.info(
            `Places: the summit and ${seen.length} of ${landforms.length} landforms checked on the tiles in ${(performance.now() - t0).toFixed(0)} ms`,
          );
          places = placeRegistry({ ...placeWorld, summit: s, landforms: seen });
          lastJump = -1;
          panel.setPlaces(places);
          start.setPlaces(places);
          sightsPending = false;
          jumpPending();
        })().catch((e: unknown) => {
          sightsPending = false;
          console.warn('Places on the tiles:', e);
        });
      places = placeRegistry(placeWorld);
      lastJump = -1;
      panel.setPlaces(places);
      start.setPlaces(places);
      globe.climate.setValleyFloor(global.finish.display.valleyFloor ?? null, world.maps.height);
      map.setValleyFloor(global.finish.display.valleyFloor ?? null);
      map.setZones(global.finish.zones?.records ?? null);
      map.setTerrainWorld({
        synth,
        seed: params.seed,
        radius: params.radius,
        reliefScale: params.reliefScale,
        biome: global.finish.biome,
        biomeResolution: global.n,
        height: global.height,
        rivers: riverIndex,
      });
      if (old || oldSynth) {
        setTimeout(() => {
          oldSynth?.dispose();
          old?.grid.dispose();
        }, 3000);
      }
      globalWorld = global;
      const d = global.finish.display;
      let maxHeight = -Infinity;
      for (const h of d.height) maxHeight = Math.max(maxHeight, h);
      const display: World = {
        maps: {
          ...world.maps,
          height: d.height,
          biome: d.biome,
          discharge: d.discharge,
          lakeDepth: d.lakeDepth,
        },
        info: { ...world.info, maxHeight },
      };
      globe.globe.setWorld(display);
      map.setWorld(display);
      map.setGraph(gw.graph);
      // The paths' own lines on the map (WP-2.6 part E), from the eager record.
      map.setAlignments(alignments);
      start.setSpot(
        picked
          ? { lat: Math.asin(picked.y) / DEG, lon: Math.atan2(picked.x, picked.z) / DEG }
          : null,
        true,
      );
      start.setStatus(`World ${worldParams.seed} is ready: click the map, then Walk here.`);
      shown = { key, params, tectonicN: resolution, globalN };
      // A spot in the URL or a loaded save starts the walk at once.
      if (pendingWalk) {
        const p = pendingWalk;
        pendingWalk = null;
        enterWalk(p.dir, p.at);
        // A copied view (`cam=`): the free camera there.
        const cam = pendingCam;
        pendingCam = null;
        if (cam) {
          setMode('fly');
          globe.observer.setPose(cam);
        }
      }
      // `?goto=`: the free camera at a place.
      jumpPending();
    };
    map.setGraph(null);
    const key = worldKey(params, resolution, globalN);
    buildScreen.begin(`World ${worldParams.seed}`, [
      'Planet and its graph',
      `Terrain at ${globalN}²: detail, erosion, rivers`,
      'Roads',
      'Tunnel seams',
    ]);
    /** The main thread's work between the phases, for the timing report. */
    const laps: StageTiming[] = [];
    const timed = <T>(stage: string, fn: () => T): T => {
      const s0 = performance.now();
      try {
        return fn();
      } finally {
        laps.push({ stage, ms: performance.now() - s0 });
      }
    };
    try {
      const read0 = performance.now();
      const stored = await store.load(key).catch((err: unknown) => {
        console.warn('World cache unavailable', err);
        return null;
      });
      laps.push({ stage: 'world cache read', ms: performance.now() - read0 });
      if (token !== generation) return;
      if (stored?.map) {
        const graphWorld = stored.map;
        buildScreen.begin(`World ${worldParams.seed}`, ['Stored world', 'Roads', 'Tunnel seams']);
        buildScreen.done(0, "loaded from the browser's world cache");
        timed('show the coarse world', () => showTectonic(stored.tectonic));
        const restored = timed('restore the global maps', () =>
          restoreGlobalWorld(gpu, stored.global, stored.tectonic.info.geology),
        );
        const terrain = timed('river index, wonders, tile synthesizer', () =>
          terrainOf(restored, params, graphWorld, stored.tectonic),
        );
        const current =
          stored.alignments?.version === ALIGNMENT_VERSION &&
          (stored.alignments.wobble ?? false) === organic.wobble
            ? stored.alignments
            : undefined;
        if (current) buildScreen.done(1, 'stored with the world');
        const alignments = current ?? (await alignNetworks(graphWorld, params, terrain, 1));
        if (token !== generation) return;
        const terraces0 = performance.now();
        const terraces = await terracesOf(graphWorld, stored.tectonic, params, terrain, alignments);
        laps.push({ stage: 'terraces (data tiles and plan)', ms: performance.now() - terraces0 });
        if (token !== generation) return;
        const edits = timed("edits: the stack's assembly", () =>
          editsOf(params, terrain, alignments, restored.geology, terraces),
        );
        const seams0 = performance.now();
        const sealed = await seamsOf(
          current ? stored.seams : undefined,
          alignments,
          params,
          terrain,
          edits,
          2,
        );
        laps.push({ stage: 'tunnel seams (stored or traced)', ms: performance.now() - seams0 });
        if (token !== generation) return;
        const settle0 = performance.now();
        await settleWorld(edits, terrain, alignments, params);
        laps.push({ stage: 'settle the banks (GPU)', ms: performance.now() - settle0 });
        if (token !== generation) return;
        timed('scenes: terrain, settlements, roads, map', () =>
          showGlobal(
            stored.tectonic,
            restored,
            params,
            graphWorld,
            alignments,
            terrain,
            edits,
            sealed.seams,
          ),
        );
        timed("checks: the edits' here, the record's in a worker", () =>
          checkWorld(params, terrain, alignments, edits, sealed.seams, restored.height, restored.n),
        );
        buildScreen.finish();
        const wall = performance.now() - t0;
        gui.status.generation = `cached (${(wall / 1000).toFixed(1)} s)`;
        const aligned = [...(current ? [] : alignmentPhase(alignments)), ...seamPhase()];
        recordTimings(
          `World ${worldParams.seed}: loaded from the cache in ${(wall / 1000).toFixed(1)} s`,
          [mainThreadPhase('Loading on the main thread', laps, wall, aligned), ...aligned],
        );
        if ((!current && alignments) || (sealed.store && sealed.store !== stored.seams))
          store
            .save({
              ...stored,
              alignments: alignments ?? undefined,
              seams: sealed.store ?? undefined,
            })
            .catch((err: unknown) => console.warn('Could not cache the alignments', err));
        return;
      }
      // 1. The coarse pass (the tectonic world and its graph) in the worker, shown at once.
      const generated = await worldgen.generate(params, resolution, (stage, f) =>
        status(stage, f, 0),
      );
      if (token !== generation) return;
      const { map, ...world } = generated;
      buildScreen.done(
        0,
        `${(world.info.landFraction * 100).toFixed(0)}% land, ${world.info.landmassCount} landmasses, ` +
          `${map.graph.settlements.cells.length} settlements, ${map.graph.roads.count} roads`,
      );
      timed('show the coarse world', () => showTectonic(world));
      // 2. The global pass: GPU detail and erosion here, drainage and rivers in the worker.
      const global = await buildGlobalWorld(gpu, params, world, {
        n: globalN,
        // The zones read the graph's settlements: every settled zone holds a village (D-141).
        finish: (input) => worldgen.finish({ ...input, settlements: zoneSettlements(map.graph) }),
        rockMap: (geology, n) => worldgen.rockMap(geology, n),
        onProgress: (stage, f) => status(stage, f, 1),
        cancelled: () => token !== generation,
      });
      if (token !== generation) {
        global.grid.dispose();
        return;
      }
      buildScreen.done(1, `${global.finish.rivers.count} rivers`);
      // The named relief on the final world (WP-2.87): found before the synthesizer, which
      // shapes the wonders by their feature ids; the peaks' tops then read from the tiles.
      const relief = timed('named relief on the final grid', () =>
        finalReliefOf(map.graph, global, params),
      );
      const terrain = timed('river index, wonders, tile synthesizer', () =>
        terrainOf(global, params, map, world),
      );
      const peaks0 = performance.now();
      await peaksOnTiles(map.graph, terrain.synth, params.radius);
      laps.push({
        stage: `named peaks on the tiles (${relief.peaks.length})`,
        ms: performance.now() - peaks0,
      });
      if (token !== generation) {
        global.grid.dispose();
        return;
      }
      // 3. Roads aligned on the eroded world.
      const alignments = await alignNetworks(map, params, terrain, 2);
      if (token !== generation) {
        global.grid.dispose();
        return;
      }
      const terraces0 = performance.now();
      const terraces = await terracesOf(map, world, params, terrain, alignments);
      laps.push({ stage: 'terraces (data tiles and plan)', ms: performance.now() - terraces0 });
      if (token !== generation) {
        global.grid.dispose();
        return;
      }
      const edits = timed("edits: the stack's assembly", () =>
        editsOf(params, terrain, alignments, global.geology, terraces),
      );
      // 4. The tunnel portals' seams on the final surface (WP-2.96b).
      const sealed = await seamsOf(undefined, alignments, params, terrain, edits, 3);
      if (token !== generation) {
        global.grid.dispose();
        return;
      }
      const settle0 = performance.now();
      await settleWorld(edits, terrain, alignments, params);
      laps.push({ stage: 'settle the banks (GPU)', ms: performance.now() - settle0 });
      if (token !== generation) {
        global.grid.dispose();
        return;
      }
      timed('scenes: terrain, settlements, roads, map', () =>
        showGlobal(world, global, params, map, alignments, terrain, edits, sealed.seams),
      );
      timed("checks: the edits' here, the record's in a worker", () =>
        checkWorld(params, terrain, alignments, edits, sealed.seams, global.height, global.n),
      );
      buildScreen.finish();
      const wall = performance.now() - t0;
      gui.status.generation = `done in ${(wall / 1000).toFixed(1)} s`;
      const phases = [
        coarsePhase(map.timings),
        globalPhase(global.timings, global.finish.timings, global.n),
        ...alignmentPhase(alignments),
        ...seamPhase(),
      ];
      recordTimings(`World ${worldParams.seed}: generated in ${(wall / 1000).toFixed(1)} s`, [
        ...phases,
        mainThreadPhase('Main thread between the phases', laps, wall, phases),
      ]);
      // 5. Cache it, so this world loads instantly next time.
      store
        .save({
          key,
          version: GENERATOR_VERSION,
          savedAt: Date.now(),
          tectonic: world,
          map,
          global: {
            n: global.n,
            height: global.height,
            uplift: global.uplift,
            finish: global.finish,
          },
          alignments: alignments ?? undefined,
          seams: sealed.store ?? undefined,
        })
        .catch((err: unknown) => console.warn('Could not cache the world', err));
    } catch (err) {
      if (token !== generation) return;
      buildScreen.finish();
      if (
        err instanceof GenerationCancelled ||
        err instanceof GlobalPassCancelled ||
        err instanceof AlignmentCancelled ||
        err instanceof SeamBakeCancelled
      ) {
        gui.status.generation = 'cancelled';
        start.setStatus('Generation cancelled.');
      } else {
        gui.status.generation = 'error (see console)';
        start.setStatus('Generation failed (see the console).');
        console.error(err);
      }
    }
  };
  /** A spot from the URL or a save, walked to as soon as the terrain exists. */
  let pendingWalk: PendingWalk | null =
    query.has('lat') && query.has('lon') && query.get('mode') !== 'map'
      ? {
          dir: latLonToDirection(Number(query.get('lat')) * DEG, Number(query.get('lon')) * DEG),
        }
      : null;

  // ---- The debug panel
  const TILE_MODE_FOR: Record<string, TileViewMode> = {
    biome: 'biome',
    rivers: 'biome',
    height: 'height',
    'tile level': 'level',
    'tile borders': 'borders',
    forest: 'forest',
  };
  const COLOR_MODES = [...VIEW_MODES, 'forest', 'tile level', 'tile borders'];
  let tilesBlocked = false;
  const gui = new DebugGui(worldParams, viewParams, COLOR_MODES, {
    regenerate: () => void regenerate(),
    clearCache: () => {
      store
        .clear()
        .then(() => (gui.status.generation = 'world cache cleared'))
        .catch((err: unknown) => console.warn('Could not clear the world cache', err));
    },
    cancel: () => cancelBuild(),
    timings: () => {
      if (lastTimings) buildScreen.report(lastTimings.title, lastTimings.text);
      else gui.status.generation = 'no build timed yet';
    },
    checks: () => {
      if (lastChecks) buildScreen.report(lastChecks.title, lastChecks.text);
      else gui.status.generation = 'no build checked yet (?checks=0, or still running)';
    },
    viewChanged: (v) => {
      storeFollow(v.cameraFollow);
      const tileMode = TILE_MODE_FOR[v.color];
      tilesBlocked = tileMode === undefined;
      const gridMode = (
        (VIEW_MODES as readonly string[]).includes(v.color) ? v.color : 'biome'
      ) as ViewMode;
      globe.globe.setViewMode(gridMode);
      map.setViewMode(gridMode);
      globe.globe.wireframe = v.wireframe;
      globe.useTiles = v.tiles && !tilesBlocked;
      map.useTiles = v.tiles && !tilesBlocked;
      if (tileMode) {
        globe.terrain.setMode(tileMode);
        map.relief.setMode(tileMode);
      }
      globe.terrain.geomorph = v.geomorph;
      globe.terrain.lod.sseThreshold = v.sse;
      globe.terrain.budgetMiB = v.tileMemory;
      globe.builds.budgetMs = v.buildBudget;
      globe.terrain.prefetch.enabled = v.prefetch;
      globe.forest.enabled = v.trees;
      globe.groundCover.enabled = v.groundCover;
      globe.forest.meshRange.value = v.treeRange * KM;
      globe.forest.impostorRange.value = Math.max(v.edgeTreeRange, v.treeRange) * KM;
      globe.forest.setSpacing(v.crownSpacing, v.openSpacing);
      globe.terrain.canopy.enabled.value = v.canopyShell ? 1 : 0;
      globe.terrain.canopy.range.value = v.canopyRange * KM;
      globe.structures.enabled = v.buildings;
      setSoftForms(v.softForms);
      globe.structures.lightBrightness.value = v.nightLights;
      renderScale.targetMs = 1000 / v.targetFps;
      const fixed = RenderScaleController.fixed(v.renderScale);
      applyRenderScale(fixed ?? renderScale.scale, performance.now());
    },
    shapeChanged: (v) => {
      globe.globe.setExaggeration(v.exaggeration);
      globe.terrain.setExaggeration(v.exaggeration);
    },
    modeChanged: (m) => {
      if (m !== 'map' && !globe.terrainReady) {
        viewParams.mode = 'map';
        return;
      }
      if (m !== 'map' && viewParams.mode === 'map' && picked) enterWalk(picked);
      else setMode(m);
      if (m === 'fly' && viewParams.mode === 'walk') setMode('fly');
    },
  });
  gui.status.backend = `WebGPU on ${describeAdapter(probe.adapter)}`;
  gui.addTimeControls(timeParams, daysPerYear(orbitParams), {
    rateChanged: (r) => (timeParams.rate = r),
    dayChanged: (d) => {
      const lon = cameraLon();
      const days = Math.round(d - localDayOfYear(gameTime, lon, orbitParams, calendar));
      jumpTime(gameTime + days * orbitParams.solarDay);
    },
    hoursChanged: (h) => {
      jumpTime(withLocalTime(gameTime, cameraLon(), h * HOUR, orbitParams, calendar));
    },
  });
  const relief = map.relief;
  const mapParams: MapGuiParams = {
    exaggeration: relief.exaggeration.value,
    hillshade: relief.hillshadeStrength.value,
    lightElevation: Math.round(relief.hillshadeElevation.value / DEG),
    ambient: relief.ambient.value,
    patterns: true,
    night: 1,
    twilight: 1,
    seasons: true,
    weather: true,
    cloudOpacity: 1,
    graticule: false,
    distanceRings: true,
    finish: 1,
    glyphs: false,
    labels: true,
    towns: true,
    roads: true,
    paths: true,
    sites: true,
  };
  gui.addMapControls(mapParams, (m) => {
    if (m.exaggeration !== relief.exaggeration.value) {
      relief.exaggeration.value = m.exaggeration;
      map.globe.setExaggeration(m.exaggeration);
    }
    relief.hillshadeStrength.value = m.hillshade;
    relief.hillshadeElevation.value = m.lightElevation * DEG;
    relief.ambient.value = m.ambient;
    relief.patterns.value = m.patterns ? 1 : 0;
    relief.nightStrength.value = m.night;
    relief.twilightStrength.value = m.twilight;
    relief.seasons.value = m.seasons ? 1 : 0;
    relief.weatherOn.value = m.weather ? 1 : 0;
    relief.cloudOpacity.value = m.cloudOpacity;
    map.showGraticule = m.graticule;
    map.showRings = m.distanceRings;
    map.showGlyphs = m.glyphs;
    map.showLabels = m.labels;
    map.showTowns = m.towns;
    for (const layer of [...INFRA_LAYERS, ...PATH_LAYERS]) map.setInfraVisible(layer, m[layer]);
    relief.finish.value = m.finish;
  });
  const lighting = globe.lighting;
  const lightParams: LightingGuiParams = {
    atmosphere: true,
    airDensity: lighting.atmosphere.params.density,
    exposure: renderer.toneMappingExposure,
    skyLight: lighting.skyLight.value,
    nightLight: lighting.nightLight.value,
    waves: globe.terrain.water.waveStrength.value,
    foam: globe.terrain.water.foamStrength.value,
    temperatureShift: 0,
    detail: globe.terrain.land.detail.value,
    microFacets: globe.terrain.micro.strength.value,
    farmland: globe.terrain.land.farmland.value > 0,
    riverLegibility: globe.terrain.riverStyle.legibility.value,
    riverWhiteWater: true,
    riverBanks: true,
    roads: true,
    roadProfile: true,
    roadLegibility: globe.terrain.roadStyle.legibility.value,
    nightLights: globe.terrain.roadStyle.lights.value,
    clouds: true,
    cloudCover: 0,
  };
  gui.addLightingControls(lightParams, (l) => {
    lighting.atmosphere.enabled.value = l.atmosphere ? 1 : 0;
    if (l.airDensity !== lighting.atmosphere.params.density)
      lighting.atmosphere.setDensity(l.airDensity);
    renderer.toneMappingExposure = l.exposure;
    lighting.skyLight.value = l.skyLight;
    lighting.nightLight.value = l.nightLight;
    globe.terrain.water.waveStrength.value = l.waves;
    globe.terrain.water.foamStrength.value = l.foam;
    globe.terrain.land.detail.value = l.detail;
    globe.terrain.micro.strength.value = l.microFacets;
    globe.terrain.land.farmland.value = l.farmland ? 1 : 0;
    globe.terrain.riverStyle.legibility.value = l.riverLegibility;
    globe.terrain.riverStyle.whiteWater.value = l.riverWhiteWater ? 1 : 0;
    globe.terrain.riverStyle.bank.value = l.riverBanks ? 1 : 0;
    globe.terrain.roadStyle.enabled.value = l.roads ? 1 : 0;
    globe.terrain.roadStyle.profile.value = l.roadProfile ? 1 : 0;
    globe.terrain.roadStyle.legibility.value = l.roadLegibility;
    globe.terrain.roadStyle.lights.value = l.nightLights;
    globe.clouds.enabled.value = l.clouds ? 1 : 0;
    globe.clouds.coverageBias.value = l.cloudCover;
  });
  const atmosphere: AtmosphereGuiParams = readAtmosphere(globe, audio, weatherPreset);
  const governor = new QualityGovernor(GOVERNOR_STEPS);
  let governed = atmosphere.autoQuality;
  const applyAtmosphereSettings = () => {
    const now = performance.now();
    if (atmosphere.autoQuality && !governed) governor.reset(now);
    governed = atmosphere.autoQuality;
    if (applyAtmosphere(atmosphere, globe, audio, governor.level)) renderScale.reset(now);
    atmosphere.status = governorStatus(atmosphere, governor.level);
  };
  applyAtmosphereSettings();
  globe.onCut = () => {
    governor.warmUp(performance.now());
    audio.cancelThunder();
  };
  gui.addAtmosphereControls(atmosphere, applyAtmosphereSettings, (preset) => {
    weatherFeed.preset = preset;
    start.options.weather = preset;
    globe.resetAtmosphere();
  });
  const study = {
    grass: globe.grass.mode,
    grassTips: globe.grass.contrast.value,
  };
  gui.addStudyControls(study, (s) => {
    globe.grass.mode = s.grass;
    globe.grass.contrast.value = s.grassTips;
  });
  // WP-2.54a's parts, each a uniform: bark, leaf clusters, the forest's light and its floor.
  const vegetation = {
    bark: FOREST_PAINT.bark.value > 0.5,
    leaves: FOREST_PAINT.leaves.value > 0.5,
    light: FOREST_PAINT.light.value > 0.5,
    floor: globe.terrain.land.forestFloor.value > 0.5,
  };
  gui.addVegetationControls(vegetation, (v) =>
    setForestPaint(
      globe.terrain.land.forestFloor,
      FOREST_PAINT_PARTS.filter((p) => v[p]),
    ),
  );
  // WP-2.54b's parts: roots, up normals, bushes, more bushes and the understory, rock, wood, water.
  const on = coverPaintParts();
  const paintCover = Object.fromEntries(
    PAINT_COVER_PARTS.map((p) => [p, on.includes(p)]),
  ) as Record<(typeof PAINT_COVER_PARTS)[number], boolean>;
  gui.addCoverPaintControls(paintCover, (v) =>
    setCoverPaint(PAINT_COVER_PARTS.filter((p) => v[p])),
  );
  let audioHeld = false;
  const holdAudio = () => {
    if (!audio.started) return;
    const hold = document.hidden || globe.paused || viewParams.mode === 'map';
    if (hold === audioHeld) return;
    audioHeld = hold;
    if (hold) audio.suspend();
    else audio.resume();
  };
  document.addEventListener('visibilitychange', () => {
    holdAudio();
    governor.hold(performance.now());
  });
  // The page closing (D-642): let go of everything at once and wait for nothing — the frame
  // loop, the build in progress and its workers, the audio, the world cache.
  onPageClose(window, [
    ['frame loop', () => renderer.setAnimationLoop(null)],
    [
      'build',
      () => {
        generation++;
        worldgen.dispose();
        AlignmentPool.disposeAll();
      },
    ],
    ['audio', () => audio.dispose()],
    ['world cache', () => store.close()],
  ]);
  gui.addPlaces(() => panel.toggle());
  gui.addSelfTests(
    GPU_SELF_TESTS.map((t) => t.name),
    async (report) => {
      for (const t of GPU_SELF_TESTS) {
        report(t.name, 'running');
        const failure = await runSelfTest(gpu, t);
        report(t.name, failure ?? 'ok');
        if (failure) console.error(`GPU self-test "${t.name}" failed: ${failure}`);
      }
    },
  );
  if (!dev) gui.gui.hide();
  else {
    // The start screen keeps clear of the debug panel (app.css, .wg-debug).
    document.body.classList.add('wg-debug');
    if (viewParams.mode === 'map' && narrowWindow()) gui.gui.close();
  }
  const overlay = new FrameTimeOverlay();
  runComputeSmokeTest(renderer)
    .then((ok) => (gui.status.compute = ok ? 'ok' : 'WRONG RESULT'))
    .catch((err: unknown) => {
      gui.status.compute = 'error';
      console.error('GPU compute smoke test failed', err);
    });

  const onResize = () => {
    globe.resize(window.innerWidth, window.innerHeight);
    map.resize(window.innerWidth, window.innerHeight);
    const size = renderer.getDrawingBufferSize(new Vector2());
    gui.status.resolution = `${size.x}×${size.y} (${Math.round(renderScale.scale * 100)}% of ${window.devicePixelRatio}×)`;
  };
  window.addEventListener('resize', onResize);
  onResize();
  /** The longitude under the view's camera. */
  const cameraLon = () =>
    viewParams.mode === 'map'
      ? map.orbit.lon
      : viewParams.mode === 'fly'
        ? globe.observer.lon
        : walker.place.lon;
  map.inputEnabled = true;
  gui.gui.controllersRecursive().forEach((c) => c.updateDisplay());
  // Apply the View folder's starting values.
  gui.refresh();
  if (dev) {
    window.wanderglobe = {
      globe,
      map,
      walker,
      weatherFeed,
      renderScale,
      governor,
      audio,
      atmosphere,
      stations: () => stations,
      mode: () => viewParams.mode,
      setMode,
      enterWalk,
      saveGame,
      loadSave,
      time: () => gameTime,
      rate: () => timeParams.rate,
    };
  }
  // The scene keeps its layers' own defaults until a View control changes; apply ours once.
  // (This line once reassigned the panel's values to themselves and applied nothing, so the
  // structure layer stayed off and no planned settlement drew its buildings: WP-2.4a.)
  gui.applyView();
  // ?off=prepass,shine: layers off for finding what draws an artifact, by the terrain
  // benchmark's names (src/app/bench/benchStats.ts). The debug panel may turn some back on.
  if (query.has('off')) {
    try {
      console.info('Layers off:', switchOff(globe, query.get('off')).join(', '));
    } catch (err) {
      console.warn(err);
    }
  }
  void refreshSaves();
  void regenerate();

  // ---- The terrain benchmark
  const bench =
    benchModule && benchPaths
      ? new benchModule.BrowserBench(
          {
            renderer,
            globe,
            enter: (dir, heading, hours) => {
              const lon = Math.atan2(dir.x, dir.z);
              gameTime = withLocalTime(
                2 * orbitParams.solarDay,
                lon,
                hours * HOUR,
                orbitParams,
                calendar,
              );
              weatherFeed.preset = weatherPreset;
              atmosphere.weather = weatherPreset;
              weatherFeed.finish(gameTime);
              walker.setPlace(dir, heading);
              setMode('fly');
              // The benchmark drives the observer itself, at the observer's own pace and floor.
              leaveFree();
              input.enabled = false;
              figure.group.visible = false;
              globe.inputEnabled = false;
              globe.resetAtmosphere();
              return gameTime;
            },
            setTime: (t) => (gameTime = t),
            pin: () => {
              viewParams.renderScale = '100%';
              applyRenderScale(1, performance.now());
              atmosphere.autoQuality = false;
              applyAtmosphereSettings();
            },
            generatorVersion: GENERATOR_VERSION,
            weather: weatherPreset,
            adapter: describeAdapter(probe.adapter),
            adapterFacts: adapterFacts(probe.adapter.info, isSoftwareAdapter(probe.adapter)),
            lowPowerAdapter: async () => {
              const a = await navigator.gpu.requestAdapter({ powerPreference: 'low-power' });
              return a ? adapterFacts(a.info, isSoftwareAdapter(a)) : null;
            },
            interestWorld: () => benchWorld,
          },
          benchPaths,
          {
            settleSeconds: Number(query.get('benchSettle') ?? 120),
            off: query.get('benchOff'),
            trials: query.get('benchTry'),
            interest: query.get('benchInterest') !== '0',
          },
        )
      : null;

  // ---- The orientation HUD (WP-2.100): the compass, the readouts, the moving map inset.
  const hud = new OrientationHud({
    root: document.body,
    renderer,
    map,
    seed: worldParams.seed,
    modes: hudModes(query.get('hud'), bench !== null),
  });
  /**
   * The HUD's frame of the active camera. `withUrl` adds the copy block's view link —
   * built only on a copy (P), so the per-frame snapshot stays a handful of fields.
   */
  const hudState = (withUrl = false): HudSnapshot => {
    const fly = viewParams.mode === 'fly';
    const cam = fly ? globe.observer : globe.chase;
    return {
      mode: viewParams.mode === 'map' ? 'map' : fly ? 'fly' : 'walk',
      lat: cam.lat,
      lon: cam.lon,
      altitude: cam.altitude,
      groundHeight: fly ? null : walker.groundHeight,
      eye: cam.eye,
      forward: cam.forward,
      seed: worldParams.seed,
      url: withUrl
        ? viewQuery(worldParams.seed, {
            lat: cam.lat,
            lon: cam.lon,
            altitude: cam.altitude,
            heading: headingOf(cam.eye, cam.forward),
            pitch: pitchOf(cam.eye, cam.forward),
            fov: fly ? globe.observer.fov : globe.chase.fov,
          })
        : '',
    };
  };
  /** Copies the view block and toasts how it went. */
  const copyTheView = () => {
    void hud
      .copy(hudState(true))
      .then((r) =>
        notice(r === 'copied' ? 'View copied' : 'Could not copy: the clipboard refused'),
      );
  };

  // ---- The frame loop
  let last = performance.now();
  let lastClockText = 0;
  const here = new Vec3d();
  await renderer.setAnimationLoop((now) => {
    const frameMs = now - last;
    last = now;
    // Nothing to draw before the first world: the map without one loses the device on lavapipe.
    if (buildScreen.active || !worldShown) return;
    overlay.record(frameMs, now);
    if (viewParams.renderScale === 'auto') {
      const scale = renderScale.record(frameMs, now);
      if (scale !== null) applyRenderScale(scale, now);
    }
    if (atmosphere.autoQuality && viewParams.mode !== 'map' && globe.terrainReady) {
      const warming = governor.warming;
      const level = governor.record({
        frameMs,
        nowMs: now,
        targetMs: renderScale.targetMs,
        scale: renderScale.scale,
        minScale: renderScale.minScale,
        maxScale: renderScale.maxScale,
        adaptive: viewParams.renderScale === 'auto',
        loading: globe.terrain.stats.pending > 0,
      });
      if (warming && !governor.warming) renderScale.reset(now);
      if (level !== null) {
        applyAtmosphereSettings();
        renderScale.reset(now);
      }
    } else governor.hold(now);
    const dt = Math.min(frameMs, 100) / 1000;
    gameTime += dt * timeParams.rate;
    if (bench) {
      if (globe.terrainReady && shown) bench.start(now);
      bench.beforeFrame(now, frameMs);
    }
    globe.gameTime = gameTime;
    globe.paused = timeParams.rate === 0;
    holdAudio();
    sunDirection(gameTime, orbitParams, calendar, globe.sun);
    globe.terrain.land.seasonPhase.value = seasonPhase(gameTime, orbitParams, calendar);
    map.sun.copy(globe.sun);
    map.relief.seasonPhase.value = globe.terrain.land.seasonPhase.value;
    globe.clouds.time.value = gameTime;
    // The weather the scene reads at the camera.
    const weather = viewParams.mode === 'map' ? null : weatherFeed.update(gameTime);
    globe.weatherView = weather?.ready ? weather : null;
    // The input layer's intent: the free camera and the map keys in any view, movement and the
    // mouse in the walk.
    const intent = input.sample(
      viewParams.mode === 'walk' ? 'ground' : viewParams.mode === 'fly' ? 'freeCamera' : 'ui',
    );
    if (intent.pressed.has('freeCamera') && globe.terrainReady) {
      if (viewParams.mode === 'walk') setMode('fly');
      else if (viewParams.mode === 'fly' && !free.returning) returnToCharacter();
    } else if (intent.pressed.has('map')) setMode('map');
    if (intent.pressed.has('places')) panel.toggle();
    // The orientation HUD (WP-2.100): H toggles it in both the walk and the free camera;
    // P copies the view block everywhere (below, in each mode's branch).
    if (intent.pressed.has('hud')) hud.toggle();
    if (viewParams.mode === 'fly' && !bench) {
      if (free.returning) {
        if (free.updateGlide(dt)) setMode('walk');
      } else {
        const ev = free.apply(intent, radPerPixel(), dt);
        if (ev.teleport) {
          // On the highest floor under the camera: a tunnel's from inside its bore.
          walker.setPlace(globe.observer.spot, globe.observer.heading, globe.observer.altitude);
          walker.update(0, globe.chase.target);
          teleported = true;
        }
        if (ev.copy) copyTheView();
      }
      freeLine.textContent = free.status();
    }
    if (viewParams.mode === 'walk') {
      const w = walker.input;
      w.forward = intent.forward;
      w.right = intent.sidestep;
      w.turn = intent.turn;
      w.run = intent.run;
      if (intent.pressed.has('jump')) w.jump = true;
      if (intent.pressed.has('copyView')) copyTheView();
      const rpp = radPerPixel();
      // Right drag: mouselook, the heading follows (first swinging to where an orbit left the
      // camera, as in the reference game); left drag orbits the camera alone.
      if (intent.look.dx || intent.look.dy) {
        if (globe.chase.lookYaw !== 0) {
          walker.turn(globe.chase.lookYaw);
          globe.chase.lookYaw = 0;
        }
        walker.turn(intent.look.dx * rpp);
        globe.chase.look(0, intent.look.dy, rpp);
      }
      if (intent.orbit.dx || intent.orbit.dy)
        globe.chase.look(intent.orbit.dx, intent.orbit.dy, rpp);
      if (intent.zoom) globe.chase.zoomBy(intent.zoom);
      if (intent.pressed.has('resetCamera')) globe.chase.resetView();
      if (intent.pressed.has('snapback')) {
        viewParams.cameraFollow = viewParams.cameraFollow === 'never' ? 'moving' : 'never';
        storeFollow(viewParams.cameraFollow);
        notice(
          viewParams.cameraFollow === 'never'
            ? 'Camera snapback off'
            : 'Camera snapback on: it swings back behind as you move',
        );
      }
      // An orbit left in place eases back behind the walker (the pitch stays): once it moves,
      // or a moment after the drag ends too, or never (the debug panel's camera follow).
      if (input.orbiting) orbitLeftAt = now;
      const moving = w.forward !== 0 || w.right !== 0;
      const follow =
        viewParams.cameraFollow === 'always'
          ? moving || now - orbitLeftAt > 1500
          : viewParams.cameraFollow === 'moving' && moving;
      if (!input.orbiting && follow && globe.chase.lookYaw !== 0) {
        globe.chase.lookYaw *= Math.exp(-dt / 0.3);
        if (Math.abs(globe.chase.lookYaw) < 1e-4) globe.chase.lookYaw = 0;
      }
      for (let n = walkSteps.advance(dt); n > 0; n--) walker.step(walkSteps.dt);
      walker.pose(walkSteps.alpha, globe.chase.target);
      globe.chase.lookHeld = input.orbiting;
    }
    if (viewParams.mode !== 'map') {
      globe.beforeDraw = (eye) => {
        figure.place(walker, eye);
        editsView?.update(eye, now);
      };
    } else globe.beforeDraw = null;
    if (viewParams.mode === 'map') {
      // The view's mark follows its camera or the walker (redrawn only when it moves).
      const v = viewOnMap();
      map.setHere(v?.dir ?? null, v?.heading);
      map.render(dt);
    } else {
      globe.render(dt);
      // The map's here-mark follows the active camera's ground place, as the map view's
      // does (WP-2.88), so the inset's dot sits where the camera stands.
      if (hud.visible) {
        const flying = viewParams.mode === 'fly';
        map.setHere(
          flying ? globe.observer.spot : walker.spot,
          flying ? globe.observer.heading : walker.heading,
        );
      }
    }
    // The orientation HUD over the world view: the compass, the readouts and the moving
    // map inset (WP-2.100); it hides itself while the whole map shows (the snapshot's mode).
    if (hud.visible) hud.update(now, dt, hudState());
    bench?.afterFrame(now);
    const listening = viewParams.mode !== 'map';
    const falling = globe.precipitation?.levels;
    const state = globe.weatherState;
    // In a tunnel the weather is heard faintly, through the mouth (WP-2.36a).
    const heard = listening ? 1 - 0.85 * globe.tunnels.enclosure : 0;
    audio.update({
      rain: heard * (falling?.rain ?? state.rain.value),
      snow: heard * (falling?.snow ?? state.snow.value),
      dust: heard * (falling?.dust ?? state.dust.value),
      wind: heard * state.wind.value.length(),
    });
    const lon = cameraLon();
    // A held slider keeps its value: the clock would overwrite the drag every frame.
    if (!gui.timeHeld) {
      timeParams.day = localDayOfYear(gameTime, lon, orbitParams, calendar);
      timeParams.hours = localSolarTime(gameTime, lon, orbitParams, calendar) / HOUR;
    }
    timeParams.date = formatLocalDate(gameTime, lon, orbitParams, calendar);
    if (now - lastClockText > 200) {
      lastClockText = now;
      if (!help.hidden) showClock();
      if (viewParams.mode === 'walk') here.copy(walker.spot);
      else if (viewParams.mode === 'fly') here.copy(globe.observer.spot);
      else latLonToDirection(map.orbit.lat, map.orbit.lon, here);
      timeParams.weather = weatherLine(weather?.ready ? weather : null, here, gameTime);
      // Snow lies where the preset makes it snow: the land takes the preset's temperature shift.
      globe.terrain.land.temperatureOffset.value =
        lightParams.temperatureShift +
        (globe.terrainReady ? weatherFeed.temperatureShift(here, gameTime) : 0);
    }
    const o =
      viewParams.mode === 'map'
        ? map.orbit
        : viewParams.mode === 'fly'
          ? globe.observer
          : globe.chase;
    gui.status.altitudeKm = o.altitude / KM;
    gui.status.latDeg = o.lat / DEG;
    gui.status.lonDeg = o.lon / DEG;
    gui.status.band = viewParams.mode === 'map' ? map.bands.band : '—';
    const ts = globe.terrain.stats;
    const fs = globe.forest.stats;
    gui.status.trees = globe.forest.group.visible
      ? `${fs.instances} trees in ${fs.tiles} tiles${fs.pending ? `, ${fs.pending} loading` : ''}`
      : 'off';
    const bs = globe.structures.stats;
    gui.status.buildings = globe.structures.group.visible
      ? `${bs.instances} in ${bs.tiles} tiles${bs.pending ? `, ${bs.pending} loading` : ''}`
      : 'off';
    gui.status.builds =
      viewParams.mode === 'map' ? '—' : buildsStatus(globe.builds.spentMs, globe.builds.stats());
    gui.status.walker =
      viewParams.mode === 'walk'
        ? `${walker.speed.toFixed(1)} m/s, ground ${(walker.groundHeight ?? 0).toFixed(0)} m, heading ${((walker.heading / DEG + 360) % 360).toFixed(0)}°`
        : '—';
    gui.status.tiles = !globe.terrainReady
      ? 'waiting for the global pass'
      : viewParams.mode === 'map'
        ? `map: ${map.relief.stats.drawn} drawn, L${map.relief.stats.deepest} deepest, ${map.relief.stats.pending} loading`
        : `${ts.drawn} drawn, L${ts.deepest} deepest, ${ts.meshes} meshes, ${ts.pending} loading`;
  });
}

/** The shared build budget's last frame in a line: ms per layer that built, a star on those turned away. */
function buildsStatus(spent: number, layers: ReturnType<BuildScheduler['stats']>): string {
  const parts = layers
    .filter((l) => l.stats.items > 0 || l.stats.denied)
    .map((l) => `${l.layer} ${l.stats.spent.toFixed(1)}${l.stats.denied ? '*' : ''}`);
  return parts.length ? `${spent.toFixed(1)} ms: ${parts.join(', ')}` : 'idle';
}

main().catch((err: unknown) => {
  console.error(err);
  showFatalError(String(err));
});

/** The tile kernel's switches among the benchmark's ?benchOff layers (WP-2.62, WP-2.63). */
function tileTuningOff(off: readonly string[]) {
  if (!off.includes('microRelief') && !off.includes('stamps')) return undefined;
  return {
    ...(off.includes('microRelief') ? MICRO_RELIEF_GENERATOR_20 : {}),
    ...(off.includes('stamps') ? LANDFORM_STAMPS_GENERATOR_21 : {}),
  };
}
