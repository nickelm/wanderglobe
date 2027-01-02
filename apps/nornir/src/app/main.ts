/**
 * The shell: WebGPU checks, the renderer, the world and map scenes, the start screen
 * (seed, Generate, progress), the world built or loaded from the browser's cache, the
 * world map to pick a spot, a walker on the ground with a chase camera, a free camera
 * from standing height to orbit, and a debug panel for time of day, weather and the look.
 *
 * URL: ?seed=, ?gres=512|1024|2048, ?mode=map|walk|fly, ?lat=&lon= (degrees), ?tod= (hours),
 * ?weather=<preset>, ?history=0 (the engine's own towns, roads and names in place of those the
 * world's history left, P-059), ?hud=off|data|on (the orientation HUD, WP-2.100: on by default, `data`
 * without the moving map inset, `off` — and off under ?bench unless it says otherwise), ?ui=interim (that HUD in
 * place of the game's interface over the walk, P-084), ?skin=, ?first (the first screen, whatever else is asked, P-094), ?dev (the debug panel and `window.wanderglobe`), ?bench=all|walk,summit,…
 * (the terrain benchmark, bench/browserBench.ts; ?benchSettle= seconds, ?benchOff=cover,trees
 * switches layers off, ?benchTry=prepass switches trials on, ?timestamps=0 runs without GPU
 * timestamp queries, ?renderScale=0.35..1 pins its render scale there in place of 100 %,
 * ?benchSplit=n times three's own path for each drawn object in one frame of n, 7 without it
 * and 0 for none; the timed frames are slower by their timers, and the summary's `untimed` is
 * over the others), ?msaa=0 (one sample a pixel in place of four, to measure what the samples
 * cost; WebGPU has no count between),
 * ?crowd=test (how many animals the machine carries, WP-3.42: a table after some two minutes),
 * ?prepass=0 (and ?prepassPush=, ?prepassSlope=, ?prepassUnits=), ?singleSided=0, ?holes=0 and ?lists=old
 * (WP-2.11b's terrain changes, each switchable), ?grass=off|g1|g1d|g2|mix (the grass carpet, the mix by default since
 * D-332; ?grassTips= its tip contrast, 0 the study's), ?saga=air,glow (the painted saga's
 * prototypes, WP-2.49's revised scope; `saga` for both), ?vegetation=off (the trees and the forest
 * floor before WP-2.54a; or a list of the parts on: bark, leaves, light, floor), ?paintCover=off (the ground
 * cover, bushes and rocks before WP-2.54b; or a list of the parts on: roots, up, bushes, more, rocks,
 * wood), ?light=lambert (today's light before WP-2.51's painted ramp, for comparison),
 * ?paintObjects=off (the built world's material textures before WP-2.55a), ?softForms=off (the
 * objects' flat facets and per-face colors before WP-2.55b), ?creator (the character creator
 * alone, P-051), ?challenge (begins or goes on with the world's challenge, WP-2.125a), ?touch
 * (the walk's touch controls without a touch screen; ?touch=0 hides them), ?device=1|0 (the device
 * budget, WP-2.153: smaller pools and targets, on by itself on a phone or a tablet,
 * `deviceBudget.ts`), ?waterSurface=1|0 (the water's own surface over the painted water, on by
 * itself on a computer), ?waterMist=1|0 (the waterfalls' mist, spray and rainbows, drawn with that
 * surface unless the switch says otherwise), ?memory (what the page has asked of the GPU, in a
 * corner).
 */
import '@nickelm/wanderglobe/dev/style.css';
import './app.css';
import { Vector2, setConsoleFunction } from 'three/webgpu';
import { Engine } from '@nickelm/wanderglobe';
import { defineProfile, DEVICE_PROFILE, GROUND_PROFILE } from '@nickelm/wanderglobe/profiles';
import {
  daysPerYear,
  defaultEpoch,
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
  MAX_TILE_LEVEL,
  PLANET_SCALE,
  Vec3d,
} from '@nickelm/wanderglobe/core';
import type { WorldCalendar, OrbitParams, WorldTime } from '@nickelm/wanderglobe/core';
import type { HeightService } from '@nickelm/wanderglobe/edits';
import {
  attachWaterfallMist,
  attachWaterSurface,
  describeAdapter,
  isSoftwareAdapter,
  loadLabelFonts,
  parchmentMap,
  QualityGovernor,
  RenderScaleController,
  showFatalError,
  showSoftwareAdapterNotice,
  showWebGpuRequired,
  softwareAdapterNotice,
  WeatherFeed,
  worldSceneDefaults,
} from '@nickelm/wanderglobe/render';
import type {
  BuildScheduler,
  GrassMode,
  ObserverStation,
  ShownWorld,
  TileViewMode,
  ViewMode,
} from '@nickelm/wanderglobe/render';
import {
  buildCancelled,
  COARSE_RESOLUTION,
  DEFAULT_PLANET_PARAMS,
  endAlignmentWorkers,
  GENERATOR_VERSION,
  WorldgenClient,
  worldKey,
  WorldStore,
  worldSwitches,
} from '@nickelm/wanderglobe/world';
import type {
  GlobalWorld,
  OpenedWorld,
  PlanetParams,
  World,
  WorldReport,
} from '@nickelm/wanderglobe/world';
import type { WorldGraph } from '@nickelm/wanderglobe/contract';
import { buildWeatherClimate, WEATHER_PRESETS, WeatherAudio } from '@nickelm/wanderglobe/weather';
import type { WeatherPreset } from '@nickelm/wanderglobe/weather';
import {
  adapterFacts,
  adapterLine,
  applyAtmosphere,
  clockTime,
  EditsDebugView,
  enableSagaStudy,
  FOREST_PAINT_PARTS,
  FrameTimeOverlay,
  GOVERNOR_STEPS,
  governorStatus,
  GPU_SELF_TESTS,
  GRASS_MODES,
  INFRA_LAYERS,
  loadBrowserBench,
  meterGpuMemory,
  nearestPlace,
  PAINT_COVER_PARTS,
  parseCoverPaint,
  parseDetailProbes,
  parseFineScales,
  parseForestPaint,
  parseObjectPaint,
  parseSoftForms,
  PATH_LAYERS,
  PLACE_LABELS,
  PlaceTrip,
  prepareTrials,
  readAtmosphere,
  resolveGoto,
  reviewsOfOther,
  runComputeSmokeTest,
  runSelfTest,
  sagaTrialNames,
  PATH_KINDS,
  SIGHT_KINDS,
  switchOff,
  switchOn,
  townStop,
  typedArrayParts,
  VIEW_MODES,
  worldPlaces,
} from '@nickelm/wanderglobe/dev';
import type { Place } from '@nickelm/wanderglobe/dev';
import {
  DEFAULT_PROFILE,
  newSaveId,
  readWorldSave,
  SAVE_FORMAT,
  SAVE_STORE,
  SaveStore,
  saveIsStale,
  saveWorldKey,
} from './saves';
import type { SaveEntry, SaveRecord } from './saves';
import { defaultGameState, fullVitals } from '../game/save';
import type { GameState, VitalsRecord } from '../game/save';
import { CombatDrive } from '../game/animation';
import { playerOf, recordOf } from '../game/character/player';
import {
  characterIsMade,
  currentCharacter,
  recallCharacter,
  rememberSaved,
  setCurrentCharacter,
} from './character/current';
import { ActionMenu } from './character/actionMenu';
import { PlayerFigure } from './character/player';
import { rigFor } from './character/playerBody';
import { sharedSurface } from './character/sharedSurface';
import type { PlayerBody } from './character/playerBody';
import { changed, wardrobeOf } from './character/wardrobe';
import { worldSurface } from './character/worldSurface';
import { BuildScreen } from './buildScreen';
import { explores, First, PORTRAITS, WORLD_LIST } from './first';
import { globePicture } from './first/globePicture';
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
import { FixedStep } from './input/fixedStep';
import { InputManager, stillOf } from './input/inputManager';
import { FreeCamera, parseCam, viewQuery } from './freeCamera';
import { ChaseControls } from './input/chaseControls';
import { OrientationHud, headingOf, hudCopyBlock, hudModes, pitchOf } from './hud';
import type { HudSnapshot } from './hud';
import { PlacesPanel } from './placesPanel';
import type { PlaceFilter } from './placesPanel';
import { tellHistory } from './worldHistory';
import { roadHost } from '../history/writer/oldRoads';
import { remainsOn } from '../history/writer/remains';
import { aqueductSites } from '../history/writer/aqueducts';
import { sitesOf } from '../history/writer/sites';
import { WorldLevels } from './levels';
import { MapPace } from './mapPace';
import { MARK_STORE, WorldMarks } from './worldMarks';
import { worldName } from '../naming/worldName';
import { historyKey } from '../history/version';
import { StartScreen } from './startScreen';
import type { SaveSummary } from './startScreen';
import {
  EYE_REF,
  Walker,
  WalkerFigure,
  WALKER_INSET,
  WALKER_RIG,
} from '@nickelm/wanderglobe/reference';
import { CharacterController } from '../game/character/controller';
import { parseBodyGoto, bodyGoto, troubleGround, TroubleLog } from '../game/character/trouble';
import { downloadJson, downloadText, troubleReview } from './troubleReport';
import { ChallengeGame, PLAYER, slotOf } from './challenge';
import { Heroes } from './hero';
import type { ClassAsked } from './hero';
import { byTheWell } from './hero/byTheWell';
import { CLOCK_STORE, WorldClocks } from './hero/worldClock';
import { COPY_STORE, HERO_STORE, HeroStore } from './hero/store';
import { heroWords } from './hero/heroBox';
import { NOTE_STORE, Notes } from './notes';
import {
  LEARNED_VERSION,
  nearest,
  pagesOf,
  townsNear,
  placeTitle,
  placeWords,
  townNear,
  trainingOf,
} from '../game/hero';
import type { HeroRecord, Realm } from '../game/hero';
import { classOf, levelOf } from './proving/classRow';
import { ClassStore } from './proving/classStore';
import { foesOf } from './proving/provingFoes';
import { CrowdCard, CrowdTest } from './world/crowdTest';
import { ProvingTouch } from './proving/touch';
import { hasTouch, TouchControls } from './touchControls';
import { PlayerLight } from './playerLight';
import { TouchMenu } from './touchMenu';
import { WalkGround } from './walkGround';
import { RoundMapView } from './world/roundMapView';
import { WorldFight } from './world/worldFight';
import { Landmarks } from './world/landmarks';
import { Standing } from './world/standing';
import { WorldInterface } from './world/worldInterface';
import type { KeyLine } from './interface/keyList';
import { browserStorage } from './interface/stores';
import { weatherLine } from './weatherLine';
import { dateWords, skyAt } from './world/sky';
import type { SkyView } from './interface/view';
import { deviceBudget, drawsWaterSurface, showMemory, thisDevice } from './deviceBudget';
import { showDeviceLost } from './deviceLost';
import { followGraphics, showLastVisit, VisitLog, visitSentence, visitStorage } from './lastVisit';
import { onPageClose } from './pageClose';

declare global {
  interface Window {
    wanderglobe?: unknown;
  }
}

/** A save's clock, heading and feet (m over the sea), restored on entering the walk. */
interface SavedPlace {
  heading: number;
  time: WorldTime;
  feet: number;
  /** Put where there is room about the body, near the place: a village's middle may be its well. */
  clear?: boolean;
  /** A save's health and challenge (WP-2.125a); a walk afresh without it. */
  game?: GameState;
  /** The hero's own way (WP-3.37): its beginning in a realm, or on from where it was. */
  journey?: { realm?: Realm; anew?: boolean };
}

/** How many towns a find may be called after. */
const TOWNS_ROUND = 12;

/** Where the walk starts once the terrain is ready: a URL's spot, or a save's place. */
interface PendingWalk {
  dir: Vec3d;
  at?: SavedPlace;
}

/** Under this sine of the sun's height a review place's clock goes on, by touch, to REVIEW_HOUR there. */
const REVIEW_SUN = 0.17;
const REVIEW_HOUR = 15;
/** A landform checked on the drawn ground is the one asked for within this distance (m); two of a kind are 25 km apart. */
const SAME_SIGHT = 10 * KM;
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

/** What of the history's marks the compass shows; its graves, mines and battlefields are to be found. */
const RUINS: ReadonlySet<string> = new Set(['ruin', 'villa']);
/** The world's own keys, for the interface's list of them. */
const WORLD_KEYS: readonly KeyLine[] = [
  [['map'], 'The world map'],
  [['playerLight'], 'Your light'],
  ['C', 'Another character'],
  [['actionMenu'], 'Emotes'],
  [['hud'], 'Coordinates, with a button that copies the view'],
  [['places'], 'Places'],
  ['Ctrl S', 'Save'],
  ['F2', 'A note'],
  ['[ and ]', 'The clock an hour; Shift a day, Ctrl a month'],
  [', and .', 'How fast the clock goes'],
];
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
  // ?creator (or ?creator=<seed>): the character creator alone, without a world.
  const creatorSeed = new URLSearchParams(location.search).get('creator');
  if (creatorSeed !== null) {
    const { creatorPage } = await import('./character/creator');
    return creatorPage(new SaveStore(), creatorSeed);
  }
  const probe = await Engine.probe();
  if ('problem' in probe) {
    showWebGpuRequired(probe.problem);
    return;
  }
  const query = new URLSearchParams(location.search);
  // The world's assembly's switches (`worldSwitches`, the engine's `openWorld`): the organic
  // roads' parts (WP-2.104a, D-726: `?organic=0` switches them all off and `organic=1` all on,
  // `?roadWobble=1` (off by default), `?roadUndulation=0`, `?roadCamber=0` and `?roadWidth=0` one
  // each), `?align=0`, `?alignWorkers=`, `?streamWorkers=`, `?terraces=0`, `?carve=0`, `?berms=1`,
  // `?retainingWalls=1`, `?deform=`, `?settle=1`, `?checks=`, `?benchOff=`'s tile switches.
  const switches = worldSwitches((k) => query.get(k));
  // A software adapter cannot generate the world (the tab hangs and eats memory): the app
  // does not start on one unasked.
  void logAdapters(probe.adapter);
  if (softwareAdapterNotice(probe.adapter, query)) {
    console.warn(`WebGPU software adapter: ${describeAdapter(probe.adapter)}`);
    await showSoftwareAdapterNotice(describeAdapter(probe.adapter));
  }

  // The terrain benchmark (P-017): its paths name the world; loaded only when asked for.
  const benchParam = query.get('bench');
  const benchModule = benchParam !== null ? await loadBrowserBench() : null;
  const benchPaths = benchModule ? await benchModule.loadBenchPaths(benchParam!) : null;
  // It measures the whole world, and nothing is laid beside it (WP-2.174b).
  if (benchPaths) switches.latePaths = false;

  // The last step reached, kept across a reset (WP-2.153): `visit.last` says where the last
  // visit ended if it did not close in the ordinary way.
  const visit = new VisitLog(await visitStorage());
  visit.reach('starting', query.get('seed') ?? String(DEFAULT_PLANET_PARAMS.seed));
  visit.follow(window, document);
  window.addEventListener('error', (e) => visit.fail(e.message));
  window.addEventListener('unhandledrejection', (e) => visit.fail(String(e.reason)));
  // The renderer tells why a pipeline failed on the console alone, which a phone does not show.
  setConsoleFunction((type, message, ...rest) => {
    console[type](message, ...rest);
    if (type === 'error') visit.fail(String(message), true);
  });
  // The device budget (WP-2.153): the engine's smaller profile on a phone or a tablet.
  const onDevice = deviceBudget(query.get('device'), thisDevice());
  const budget = onDevice ? DEVICE_PROFILE : GROUND_PROFILE;
  // `?beside=0` draws as before WP-2.175's follow-up: each material compiled where it is first drawn.
  const profile =
    query.get('beside') === '0'
      ? defineProfile(budget, budget.id, { budgets: { memory: { pipelinesBeside: false } } })
      : budget;
  if (onDevice) switches.alignWorkers ??= profile.budgets.memory.buildWorkers;

  const container = document.getElementById('app')!;
  /** Ends the frame loop, once there is one. */
  let stopDrawing = () => {};
  // `?msaa=0` draws one sample a pixel in place of four, to measure what the samples cost
  // (2027-01-01). WebGPU has one sample or four, so any other count is refused.
  const msaa = query.get('msaa');
  if (msaa !== null && !['0', '1', '4'].includes(msaa))
    console.warn(`?msaa=${msaa}: WebGPU draws one sample a pixel or four; four are drawn.`);
  // The engine (WP-2.136): the renderer on the probed adapter's device, its canvas in the page,
  // after the backend check (Rule 7); GPU time by pass for the benchmark where the adapter has
  // timestamp queries.
  const engine = await Engine.create({
    ...probe,
    container,
    profile,
    onDeviceLost: (info) => {
      visit.lose();
      stopDrawing();
      showDeviceLost(`${info.reason}: ${info.message || 'no message'}`);
    },
    trackTimestamp:
      (benchModule !== null || query.get('crowd') === 'test') && query.get('timestamps') !== '0',
    // `?uniforms=split` sends each changed uniform in a write of its own, as three does, to
    // measure what one write an object saves (2027-01-01).
    splitUniformWrites: query.get('uniforms') === 'split',
    antialias: msaa !== '0' && msaa !== '1',
  });
  if ('problem' in engine) {
    showWebGpuRequired(engine.problem);
    return;
  }
  const renderer = engine.renderer;
  engine.gpu.device.addEventListener('uncapturederror', (e) => visit.fail(e.error.message));
  stopDrawing = () => engine.stop();
  const meter = onDevice || query.has('memory') ? meterGpuMemory(engine.gpu.device) : null;
  if (meter) visit.memory = () => ({ bytes: meter.bytes, peak: meter.peak });
  const drawn = meter ? followGraphics(engine.gpu.device, visit) : null;
  if (meter && query.has('memory')) showMemory(meter, profile.id);
  // Adaptive resolution: the canvas backing store follows the frame time.
  const renderScale = new RenderScaleController();
  const applyRenderScale = (scale: number, now: number) => {
    renderScale.set(scale, now);
    renderer.setPixelRatio(engine.pixelRatio * renderScale.scale);
    onResize();
  };
  // `?renderScale=0.35..1`: the scale the benchmark pins in place of 100 %, to measure what the
  // pixels cost (2027-01-01); null without it. Once pinned, the view's settings leave it alone.
  const askedScale = Number(query.get('renderScale') || NaN);
  const benchScale = Number.isFinite(askedScale)
    ? Math.min(renderScale.maxScale, Math.max(renderScale.minScale, askedScale))
    : null;
  let pinnedScale: number | null = null;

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
  /** Asks the browser to keep what the page stores when the disk runs short, once there is a world. */
  const keepStorage = async (): Promise<void> => {
    try {
      const { storage } = navigator;
      if ((await storage.persisted()) || (await storage.persist())) return;
      console.info(
        'The browser may delete the stored worlds when the disk runs short (persist refused)',
      );
    } catch {
      // A browser without the call keeps to its own rules.
    }
  };
  // The kernels start to compile before anything else is built (WP-2.175), a new world's own once its
  // seed is about to be typed. Not on a phone.
  const warmKernels = (fresh: boolean) => {
    if (onDevice) return;
    const { reliefScale, resolution, globalResolution } = worldParams;
    const params = { ...DEFAULT_PLANET_PARAMS, reliefScale };
    void engine.warmKernels({ params, resolution, globalResolution, switches }, fresh);
  };
  warmKernels(false);
  const sceneDefaults = worldSceneDefaults(profile);
  const viewParams: ViewGuiParams = {
    mode: 'map',
    color: 'biome',
    exaggeration: 1,
    wireframe: false,
    tiles: true,
    geomorph: true,
    sse: sceneDefaults.sseThreshold,
    tileMemory: sceneDefaults.tileMemoryMiB,
    buildBudget: sceneDefaults.buildBudgetMs,
    prefetch: true,
    trees: true,
    groundCover: true,
    treeRange: sceneDefaults.treeRange / KM,
    edgeTreeRange: sceneDefaults.impostorRange / KM,
    crownSpacing: spacingParam(query.get('crowns'), sceneDefaults.crownSpacing, 8, 14),
    openSpacing: spacingParam(query.get('open'), sceneDefaults.openSpacing, 12, 24),
    canopyShell: true,
    canopyRange: sceneDefaults.canopyRange / KM,
    buildings: true,
    softForms: parseSoftForms(query.get('softForms')),
    nightLights: 1,
    renderScale: 'auto',
    targetFps: 30,
    cameraFollow: storedFollow(),
  };
  const urlWeather = query.get('weather') as WeatherPreset | null;
  // The model's own weather (D-1427); the benchmark keeps one sky, so that its runs compare.
  const weatherPreset: WeatherPreset =
    urlWeather && WEATHER_PRESETS.includes(urlWeather)
      ? urlWeather
      : query.has('bench')
        ? 'fair'
        : 'live';
  const dev = query.has('dev') || import.meta.env.DEV;

  // ---- The clock
  const orbitParams: OrbitParams = DEFAULT_PLANET_PARAMS;
  let calendar: WorldCalendar = defaultEpoch(new Vec3d(0, 0.6, 0.8), orbitParams);
  let gameTime: WorldTime = 0;
  const timeParams: TimeGuiParams = { rate: 1, day: 0, hours: 0, date: '', weather: '—' };

  // ---- Scenes
  const radius = engine.radius;
  // The grass carpet is on by default as the mix (D-332); ?grass=off|g1|g1d|g2|mix picks a
  // treatment.
  prepareTrials(query.get('benchTry'));
  // The painted saga's prototypes (WP-2.49): ?saga=air,glow builds the air's shaders with the
  // scene and switches them on. Off by default.
  const sagaTrials = sagaTrialNames(query.get('saga'));
  enableSagaStudy(sagaTrials.join(','));
  const globe = engine.createView({ resolution: worldParams.resolution });
  if (sagaTrials.length > 0)
    console.info('Saga prototypes:', switchOn(globe, sagaTrials.join(',')).join(', '));
  // WP-2.51: ?light=lambert draws today's light, before the painted ramp.
  if (query.get('light') === 'lambert') globe.lighting.painted.value = 0;
  // WP-2.54a: ?vegetation=off draws the trees and the forest floor as before the package;
  // ?vegetation=bark,leaves,light,floor keeps the parts listed (all on by default).
  if (query.has('vegetation'))
    globe.settings.forestPaint = parseForestPaint(query.get('vegetation'));
  // WP-2.54b: ?paintCover=off draws the ground cover, bushes and rocks as before the package;
  // ?paintCover=roots,up,bushes,more,rocks,wood,water keeps the parts listed (all on by default).
  if (query.has('paintCover')) globe.settings.coverPaint = parseCoverPaint(query.get('paintCover'));
  // WP-2.55a: ?paintObjects=off draws houses, walls, the settlement kit and bridges without
  // their material textures, as before the package.
  if (query.has('paintObjects'))
    globe.settings.objectPaint = parseObjectPaint(query.get('paintObjects'));
  // WP-2.54b: ?growth=off draws the tunnels' lichen and moss out (the bore's and the throats'),
  // to tell their shimmer under motion apart from the mouths' rim in the inside flicker.
  if (query.has('growth')) globe.settings.tunnelGrowth = query.get('growth') !== 'off';
  // WP-2.55b: ?softForms=off draws the objects' flat facets and per-face colors, as before.
  globe.settings.softForms = viewParams.softForms;
  // The water's own surface over the terrain's painted water (docs/water/water-surface.md): on by
  // default on a computer, off on a phone or a tablet; ?waterSurface=1|0 says otherwise.
  const waterSurface = drawsWaterSurface(query.get('waterSurface'), onDevice)
    ? attachWaterSurface(globe)
    : null;
  // The waterfalls' mist, spray and rainbows (docs/water/waterfall-mist.md): with that surface;
  // ?waterMist=1|0 says otherwise.
  const waterMist = drawsWaterSurface(query.get('waterMist') ?? query.get('waterSurface'), onDevice)
    ? attachWaterfallMist(globe)
    : null;
  // WP-2.78: ?shadows=off draws no objects' shadows; ?shadows=trees,buildings,cover,walker
  // lets the kinds listed cast (all by default).
  if (query.has('shadows')) {
    try {
      globe.settings.objectShadows = query.get('shadows');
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
  // While the kernel compiles (450.9 s on the G14 on 2026-12-30) its tiles wait under the cover
  // and the CPU builds none of them; ?detailWait=0 has the CPU build them meanwhile, as before.
  globe.terrain.detailWaits = query.get('detailWait') !== '0';
  // The flat walk is the kernel's text since 2026-12-30: the same heights, and on the G14 it
  // compiled in 27.2 s where the other took 544.5 s. ?detailWgsl=current compiles that one.
  globe.terrain.detailWgsl = query.get('detailWgsl') === 'current' ? 'current' : 'flat';
  if (query.has('detailWork')) globe.terrain.detailWork = Number(query.get('detailWork'));
  globe.terrain.detailCull = query.get('detailCull') !== '0';
  // D-565's ladder for the crash: ?detailWgsl=flat compiles the edits' flat walk, and
  // ?detailProbe=a,b isolates a part of the kernel (DETAIL_PROBES: compile, noedits, deep, a
  // footprint, a layer, nochannels, nocover). With the kernel on, it says in the console what
  // it is doing ([detail] lines), so the last line before a crash names the step.
  if (query.get('detail') === '1') {
    const { probes, unknown } = parseDetailProbes(query.get('detailProbe'));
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
  if (query.has('detailLevel')) globe.settings.renderDetailLevel = Number(query.get('detailLevel'));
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
  // The profile's layers (WP-2.138, D-814): the URL switches write `settings.layers`, the object
  // the bench's ?benchOff= and the debug panel write too. WP-2.64c: the fields' walls, hedges,
  // gates, stiles, cairns (?boundaries=0); the terraces' draped stone faces, off by default
  // (D-772; ?terraceFaces=1); ?layersOff=grass,cover (or `all`) switches any layer off.
  const layers = globe.settings.layers;
  layers.fieldBoundaries.enabled = query.get('boundaries') !== '0';
  layers.terraceFaces.enabled = query.get('terraceFaces') === '1';
  if (query.has('layersOff')) {
    try {
      layers.off(query.get('layersOff'));
    } catch (err) {
      console.warn(err);
    }
  }
  // ?fineScale=1.5, ?fineScale=limestone:2,scree:1.5: the fine relief's heights (D-895).
  const fine = parseFineScales(query.get('fineScale'));
  if (fine.unknown.length) console.warn(`?fineScale: not read: ${fine.unknown.join(', ')}`);
  globe.settings.fineScales = fine.scales;
  if (query.get('lists') === 'old') globe.settings.segmentLists = 'old';
  const audio = new WeatherAudio();
  audio.attach();
  globe.lightning.onThunder = (e) => {
    if (viewParams.mode !== 'map') audio.thunder(e);
    walk.events?.thunder(e);
  };
  const map = engine.createMap();
  map.setFaceSeed(worldParams.seed);
  void loadLabelFonts(map).catch((e: unknown) =>
    console.warn('Label fonts failed to load; the map has no names.', e),
  );
  const weatherGrid = engine.weatherGrid;
  const weatherFeed = new WeatherFeed(globe.weather, weatherPreset);
  const gpu = engine.gpu;

  // ---- The walker, its figure and the cameras
  // The engine's walker and figure, moved by the game's controller on the engine's body (WP-2.115).
  // Its ground is the world queries' (WP-2.122): the drawn surface, the tunnels, the water.
  const walk = new WalkGround(globe, WALKER_INSET);
  const walker = new Walker(radius, () => new CharacterController(radius, walk.ground));
  walker.body.obstacles = globe.obstacles;
  walk.follow(walker.body);
  // The character, its figure and the cameras follow the tide the world queries answer with.
  walker.seaAt = (d) => walk.seaAt(d);
  globe.tideSurface = (d) => walk.tideSurface(d);
  // A swimmer rides the drawn waves; the water that carries the body is flat.
  if (waterSurface) walker.waveAt = (d) => waterSurface.ride(d, walker.body.swimming);
  /** Where the ground troubles the walk, in development builds (D-715). */
  let trouble: TroubleLog | null = null;
  const figure = new WalkerFigure(globe.lighting, globe.actorLight);
  globe.actors.add(figure.group);
  // The player's character (P-051), in the scene's entity layer; the plain figure walks until it
  // is there. `?figure=plain` keeps that one; `?people=`, `?weapon=` and `?armor=` change it.
  const dressed = changed(currentCharacter(), wardrobeOf(query));
  if (dressed !== currentCharacter()) setCurrentCharacter(dressed);
  /** One surface for the player and whoever it meets. */
  const surface = sharedSurface((assets) => worldSurface(assets, globe.lighting, renderer));
  /** The fight in the walk (WP-3.22b), where the game's interface is. */
  let fight: WorldFight | null = null;
  const hero = new PlayerFigure(
    {
      radius,
      floorAt: (d, feet, reach) => walk.query?.floorAt(d, feet, reach)?.floor ?? null,
      surface,
      add: (f) => void f.addTo(globe.entities),
      place: (f, feet, up, forward) => {
        f.place(feet, up, forward);
        fight?.stood(f, feet, up, forward);
      },
      turn: (heading) => void (walker.body.heading = heading),
    },
    { standIn: figure.group },
  );
  /** The player's light, on T: a wisp over the shoulder (playerLight.ts). */
  const playerLight = new PlayerLight();
  /** Moves the light on with the drawn character, `dt` s after the last frame. */
  const carryLight = (dt: number) => {
    const height = walker.renderBase;
    const ceiling = playerLight.on && walk.query?.floorAt(walker.renderSpot, height, 0.5)?.ceiling;
    playerLight.update(
      dt,
      {
        spot: walker.renderSpot,
        height,
        heading: walker.renderHeading,
        eye: hero.eye,
        radius,
        ceiling: ceiling || Infinity,
      },
      globe.carriedLight,
    );
  };
  const heroPose = { spot: walker.renderSpot, heading: 0, height: 0, radius };
  const heroView = {
    eye: globe.chase.eye as Readonly<Vec3d>,
    forward: globe.chase.forward,
    follows: true,
    target: null as Readonly<Vec3d> | null,
  };
  /** Emotes, sitting and lying down, on Y. */
  const actionMenu = new ActionMenu(hero, (text) => notice(text));
  /** The time the walk was stepped through in this frame (s). */
  let walkedTime = 0;
  const loadHero = () => {
    if (query.get('figure') !== 'plain') hero.load();
  };
  // The camera and the walk's numbers follow the body's size.
  const fitBody = (b: PlayerBody) => {
    walker.body.tuning = b.tuning;
    globe.chase.rig = rigFor(WALKER_RIG, b);
  };
  hero.onBody = fitBody;
  fitBody(hero.body);
  /** The camera's target is over a man's feet; another stature, or who sits, has its head elsewhere. */
  const raiseTarget = () => globe.chase.target.pos.addScaled(walker.renderSpot, hero.eye - EYE_REF);
  const standWalker = () => {
    walker.update(0, globe.chase.target);
    raiseTarget();
    hero.snap();
  };
  globe.chase.stickyLook = true;
  /** The one height function away from the drawn tiles: the benchmark's and a save's from the map. */
  let heights: HeightService | null = null;
  // The edits' debug view (WP-2.91, `?debug=edits`): round the eye, once a world's roads are aligned.
  const editsDebugWanted = query.get('debug') === 'edits';
  let editsView: EditsDebugView | null = null;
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
    if (ui && viewParams.mode === 'walk') return ui.say(text);
    freeLine.textContent = text;
    freeLine.hidden = false;
    window.clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(() => {
      if (viewParams.mode !== 'fly') freeLine.hidden = true;
    }, 2000);
  };
  /** The way to a place: one that shows a trail up a peak waits until it is laid, unless the player goes elsewhere. */
  const trip = new PlaceTrip(
    () => engine.trailFollower,
    (line) => {
      notice(line);
      free.announce(line, 2);
    },
  );
  /** Whether T moved the character while the camera was free: the way back starts afresh. */
  let teleported = false;
  /** A camera from the URL (`cam=`, a copied view), taken once the walk has started. */
  let pendingCam = query.get('mode') === 'fly' ? parseCam(query.get('cam')) : null;
  /** Leaves the free camera: glides back to the character's camera, or cuts if it is far. */
  const returnToCharacter = () => {
    trip.cancel();
    const ch = globe.chase;
    if (teleported) {
      // The character moved: its camera starts behind it as on a new walk.
      ch.resetView();
      ch.reset();
      standWalker();
      ch.update(0);
      teleported = false;
    }
    if (!free.returnTo(() => ({ eye: ch.eye, forward: ch.forward, fov: ch.fov }))) setMode('walk');
  };
  /** The walker steps at a fixed rate and is drawn between its steps. */
  const walkSteps = new FixedStep();
  /** A touch screen's stick and buttons in the walk, as on the proving ground (D-840). */
  const touch = (query.has('touch') ? query.get('touch') !== '0' : hasTouch())
    ? new ProvingTouch(renderer.domElement, document.body, 'Map')
    : null;
  if (touch) touch.visible = false;
  document.body.classList.toggle('wg-touch', touch !== null);
  /** The free camera's stick and height slider on a touch screen. */
  const flyStick = { forward: 0, right: 0, climb: 0, boost: 0 };
  const flyTouch = touch ? new TouchControls(flyStick) : null;
  /** The boulders, fallen giants and ruins somebody may live at (WP-3.43). */
  const standing = new Standing(globe.forestFloor, globe.sites, radius);
  /** The world's ruins, each with where it may have been laid: the site's seat and reach (m). */
  let ruins: readonly { key: string; name: string; seat: Vec3d; reach: number }[] = [];
  /**
   * The game's interface over the walk (P-084, WP-2.275): not by touch, nor in a benchmark, and
   * `?ui=interim` has the explorer's own lines in its place.
   */
  const ui =
    touch || benchPaths || query.get('ui') === 'interim'
      ? null
      : new WorldInterface(
          input,
          browserStorage,
          query.get('skin'),
          new RoundMapView(renderer, map, radius),
          {
            KeyC: 'your character',
            BracketLeft: 'the clock',
            BracketRight: 'the clock',
            Comma: 'the clock',
            Period: 'the clock',
          },
          WORLD_KEYS,
          new Landmarks(
            radius,
            (at, reach) => globe.cities.townsNear(at, reach),
            (at, reach) =>
              ruins.flatMap(({ key, name, seat, reach: about }) => {
                if (at.distanceTo(seat) * radius > reach + about) return [];
                const laid = globe.sites.answer(key);
                return laid && typeof laid !== 'string'
                  ? [{ name, at: new Vec3d(...laid.dir) }]
                  : [];
              }),
          ),
        );
  document.body.classList.toggle('wg-ui', ui !== null);
  /** The character's controls in the chase view, the proving page's too (WP-2.121). */
  const controls = new ChaseControls();
  if (ui) {
    const classes = new ClassStore(browserStorage);
    fight = new WorldFight({
      onJourney: () => heroes.keeper.onJourney,
      rose: (level) => {
        notify(`Level ${level}`);
        heroes.keeper.soon();
      },
      tries: (c) => heroes.tries(c),
      found: (gear) => {
        for (const { name } of gear) notify(`${name}: in your bag`);
        heroes.keeper.soon();
      },
      towns: () => townsRound(),
      globe,
      renderer,
      radius,
      seed: worldParams.seed,
      walk,
      walker,
      hero,
      surface,
      input,
      controls,
      bars: ui,
      classes,
      trained: classOf(query, classes.read()),
      say: (text, kind) => ui.say(text, kind),
    });
    fight.onEvent = (e) => {
      fight!.act(e);
      ui.take(e);
    };
    ui.join(fight);
  }
  /** The towns nearest to the hero, by name: what is called after a town is called after one of these. */
  const townsRound = (): string[] => {
    const at = currentPlace()?.dir;
    return at && benchWorld ? townsNear(benchWorld.graph.settlements, at, TOWNS_ROUND) : [];
  };
  const radPerPixel = () => (globe.camera.fov * DEG) / Math.max(1, window.innerHeight);
  let picked: Vec3d | null = null;

  const narrowWindow = () => window.matchMedia('(max-width: 640px)').matches;
  /** The player's first screen (P-094); null where the explorer's panel stands in its place. */
  let first: First | null = null;
  const setMode = (mode: AppMode) => {
    trip.cancel();
    const was = viewParams.mode;
    if (mode === was) return;
    viewParams.mode = mode;
    if (shown) visit.reach(mode);
    if (mode === 'map') {
      // The place left behind, for a save made from the map.
      lastPlace = walkerPlace();
      // Whoever leaves for the map may close the page there: the challenge is written now.
      if (challenge.playing) void saveGame(undefined, true);
      void heroes.keeper.keep();
      // The view the map marks (WP-2.88): the free camera's or the character's.
      mapFrom = was === 'fly' || was === 'walk' ? was : null;
      const here = viewOnMap();
      if (was === 'fly') leaveFree();
      // The world view's render targets are not kept while the map shows.
      globe.pipeline?.release();
      audio.cancelThunder();
      input.enabled = false;
      hero.visible = false;
      // The map opens centered on the view's place, else over the camera.
      const from = was === 'fly' ? globe.observer : globe.chase;
      map.orbit.lat = here ? Math.asin(Math.max(-1, Math.min(1, here.dir.y))) : from.lat;
      map.orbit.lon = here ? Math.atan2(here.dir.x, here.dir.z) : from.lon;
      map.setHere(here?.dir ?? null, here?.heading);
      map.orbit.heading = 0;
      map.orbit.targetAltitude = Math.max(map.orbit.targetAltitude, MAP_ALTITUDE);
      globe.inputEnabled = false;
      map.inputEnabled = true;
      start.visible = first === null;
      first?.show('heroes');
      help.hidden = true;
      // On a narrow window the start screen sits under the debug panel's title bar.
      if (dev && narrowWindow()) gui.gui.close();
      updateSaveable();
    } else {
      if (was === 'map') {
        globe.resetAtmosphere();
        renderScale.reset(performance.now());
        // A phone walks without the map's tiles; it loads them again when the map opens.
        if (onDevice) map.release();
      }
      map.inputEnabled = false;
      start.visible = false;
      first?.show('walk');
      help.hidden = touch !== null || (ui !== null && mode === 'walk');
      if (mode === 'walk') {
        // Back from the free camera the character has not moved, and its camera is where it
        // was left (returnToCharacter starts it afresh after a T).
        if (was === 'fly') leaveFree();
        globe.cameraMode = 'chase';
        globe.inputEnabled = false;
        if (was !== 'fly') {
          globe.chase.resetView();
          globe.chase.reset();
          standWalker();
        }
        walkSteps.reset();
        input.enabled = true;
        hero.visible = true;
        loadHero();
        helpKeys.innerHTML =
          '<kbd>W S</kbd> move · <kbd>A D</kbd> sidestep · <kbd>Q E</kbd> turn · <kbd>Space</kbd> jump · left drag orbits · right drag looks · <kbd>Shift</kbd> walk/run · <kbd>Num Lock</kbd> autorun · <kbd>Backspace</kbd> camera back · <kbd>F8</kbd> snapback · <kbd>F9</kbd> fly · <kbd>M</kbd> map · <kbd>L</kbd> places · <kbd>H</kbd> HUD · <kbd>C</kbd> character · <kbd>Y</kbd> emotes · <kbd>Z</kbd> weapon · <kbd>T</kbd> light · <kbd>P</kbd> copy view · <kbd>Ctrl S</kbd> save · <kbd>F2</kbd> a note';
      } else {
        // The free camera (WP-2.22): from the character's camera, which stays put, or over
        // the character when the walk has not drawn yet.
        hero.visible = true;
        loadHero();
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
        if (ui)
          helpKeys.innerHTML = helpKeys.innerHTML
            .replace('<kbd>P</kbd>', '<kbd>Alt P</kbd>')
            .replace('<kbd>L</kbd>', '<kbd>Alt O</kbd>');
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

  // Whether the world on screen, or being built, is one its history settled: the box, as it was at Generate.
  let told = false;
  const writeUrl = () => {
    const url = new URL(location.href);
    url.searchParams.set('seed', worldParams.seed);
    url.searchParams.set('gres', String(worldParams.globalResolution));
    url.searchParams.set('mode', viewParams.mode);
    if (told) url.searchParams.delete('history');
    else url.searchParams.set('history', '0');
    // A challenge comes back from its slot, not from a place in the URL.
    if (challenge.playing) url.searchParams.set('challenge', '');
    else if (shown) url.searchParams.delete('challenge');
    // A hero on its way comes back from its own record.
    const { hero, keeper } = heroes;
    if (keeper.onJourney) url.searchParams.set('hero', hero!.id);
    else if (shown) url.searchParams.delete('hero');
    if (viewParams.mode !== 'map' && !challenge.playing && !keeper.onJourney && !first) {
      url.searchParams.set('lat', (walker.place.lat / DEG).toFixed(4));
      url.searchParams.set('lon', (walker.place.lon / DEG).toFixed(4));
      url.searchParams.set('tod', String(start.options.timeOfDay));
      url.searchParams.set('weather', weatherFeed.preset);
    } else {
      for (const k of ['lat', 'lon', 'tod']) url.searchParams.delete(k);
    }
    history.replaceState(null, '', url);
  };

  /** The hour chosen on the start screen, at a place. */
  const chosenTime = (dir: Readonly<Vec3d>): WorldTime =>
    withLocalTime(
      2 * orbitParams.solarDay,
      Math.atan2(dir.x, dir.z),
      start.options.timeOfDay * HOUR,
      orbitParams,
      calendar,
    );
  /**
   * Starts the walk at `dir`: the clock set to the chosen local hour there, or to a save's
   * world time and heading (`at`), the weather ready.
   */
  const startWalk = (dir: Readonly<Vec3d>, at?: SavedPlace, heading?: number, feet?: number) => {
    gameTime = at?.time ?? chosenTime(dir);
    weatherFeed.preset = start.options.weather;
    atmosphere.weather = start.options.weather;
    weatherFeed.finish(gameTime);
    const faces = at?.heading ?? heading ?? 0;
    putWalker(dir, faces, at?.feet ?? feet, at?.clear);
    walk.events?.jump(gameTime, eventPlace());
    walked = true;
    if (viewParams.mode === 'walk') {
      // From one place to another within the walk: the camera starts behind the character.
      globe.chase.resetView();
      globe.chase.reset();
      standWalker();
      walkSteps.reset();
    } else setMode('walk');
    globe.resetAtmosphere();
    const there = opened;
    if (!first || !there || walk.ready(dir)) return;
    const near = nearest(there.graphWorld.graph.settlements, dir, radius) ?? undefined;
    first.arrival.begin(placeTitle(near), faces, (asked) =>
      parchmentMap(globe, there, {
        center: dir,
        size: asked.size,
        signal: asked.signal,
        onStep: (_, picture) => asked.onStep(picture),
      }),
    );
  };
  /** `?foes=rovare:2,varg:3` and `?foeLevel=`: groups ahead of where a walk begins, to try a fight with. */
  const askedFoes = foesOf(query.get('foes'));
  const askedLevel = query.has('foeLevel') ? levelOf(query.get('foeLevel')) : null;
  /** Enters the walk: a save's challenge goes on where it stood; any other walk has none. */
  const enterWalk = (dir: Readonly<Vec3d>, at?: SavedPlace, heading?: number, feet?: number) => {
    // `?class=` and `?level=` try something: they never touch the player's own.
    const tried = ['class', 'level', 'line'].some((k) => query.has(k));
    const journey = heroes.hero && !tried ? at?.journey : undefined;
    if (journey) heroes.arm();
    else heroes.visit();
    startWalk(dir, at, heading, feet);
    const known = at?.game || heroes.hero?.training || query.has('level');
    const begins = known ? null : levels.beginsAt(dir);
    if (fight && begins !== null) fight.train({ ...fight.playerClass, level: begins });
    if (shown) fight?.sets(journey ? heroes.hero : null, String(shown.params.seed));
    const { challenge: saved } = at?.game ?? {};
    const vitals = journey ? vitalsOf(heroes.hero?.place) : at?.game?.vitals;
    if (saved && walk.events) challenge.play.resume(saved, walk.events, vitals);
    else challenge.play.walk(dir, at?.heading ?? heading ?? 0, vitals);
    fight?.groups.ahead(
      askedFoes,
      dir,
      at?.heading ?? heading ?? 0,
      askedLevel ?? fight.playerClass.level,
    );
    if (journey) heroes.setOut(journey.realm, journey.anew);
    writeUrl();
  };
  /** A hero's health and vigor, whose record has the shares of them that are left. */
  const vitalsOf = (place: HeroRecord['place']): VitalsRecord | undefined =>
    place && {
      ...fullVitals(),
      health: place.health * challenge.play.player.full,
      vigor: place.vigor * fullVitals().vigor,
    };

  // ---- Saves (./saves.ts, SaveStore, in the world database's `saves` store)
  const saves = new SaveStore();
  /** The world on screen: its key and what built it, once its terrain is ready. */
  /** What lays the open world's footpaths, game trails and tracks. */
  let laying: OpenedWorld['paths'] = null;
  /** The open world itself, for the map of the land round a hero who enters it. */
  let opened: OpenedWorld | null = null;
  let shown: {
    key: string;
    params: PlanetParams;
    tectonicN: number;
    globalN: number;
    history?: string;
  } | null = null;
  /** Whether this world has been walked, and where the walk was left for the map. */
  let walked = false;
  let lastPlace: { dir: Vec3d; heading: number; feet: number } | null = null;
  const walkerPlace = () => ({
    dir: walker.spot.clone(),
    heading: walker.heading,
    feet: walker.body.height,
  });
  /** Puts the character down once the ground there is ready (WP-2.122); the log starts over. */
  const putWalker = (dir: Readonly<Vec3d>, heading: number, feet?: number, clear?: boolean) => {
    trip.cancel();
    walk.put(walker, dir, heading, feet, clear);
    trouble?.reset();
  };
  /** The character's feet, or the sea's level where it swims under it (m). */
  const standHeight = () => Math.max(walk.seaAt(walker.spot), walker.body.height);
  /** Where the world's events are watched from: the character's eyes. */
  const eventPlace = () => ({ dir: walker.spot, height: standHeight() + hero.body.eye });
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
  const currentPlace = (): { dir: Vec3d; heading: number; feet: number } | null => {
    if (!walked || !shown) return null;
    // The free camera leaves the character where it stands.
    return viewParams.mode !== 'map' ? walkerPlace() : lastPlace;
  };
  const defaultSaveName = (dir: Readonly<Vec3d>) =>
    `World ${worldParams.seed}, ${dateWords(gameTime, Math.atan2(dir.x, dir.z), orbitParams, calendar)}`;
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
    const list = await saves.entries(DEFAULT_PROFILE, readWorldSave).catch((err: unknown) => {
      console.warn('Saves unavailable', err);
      return [] as SaveEntry<SaveRecord>[];
    });
    start.setSaves(
      list.map((e): SaveSummary => {
        if (!e.ok)
          // A save this build cannot read (a newer build's, say) is listed with the reason.
          return { id: e.id, name: e.name, detail: '', stale: false, problem: e.reason };
        const sv = e.save;
        return {
          id: sv.id,
          name: sv.name,
          detail: `seed ${String(sv.world.params.seed)} · ${latLonText(new Vec3d(...sv.character.position).normalize())} · ${new Date(sv.savedAt * 1000).toLocaleString()}`,
          stale: saveIsStale(sv),
        };
      }),
    );
  };
  const toast = document.createElement('div');
  toast.className = 'wg-panel wg-toast';
  toast.hidden = true;
  document.body.appendChild(toast);
  let toastTimer = 0;
  const notify = (text: string) => {
    if (first?.visible) return first.say(text);
    toast.textContent = text;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => (toast.hidden = true), 2500);
  };
  /**
   * Saves where the character stands: over `currentSave` when the name is its, else anew. A
   * challenge has one slot, whatever the name (D-712). `quiet` says nothing where it went well.
   */
  const saveGame = async (name?: string, quiet = false): Promise<SaveRecord | null> => {
    const place = currentPlace();
    if (!place || !shown) return null;
    // Its foes would be gone from what is written.
    if (!quiet && challenge.play.player.inCombat) {
      notify('Not in a fight.');
      return null;
    }
    const dir = place.dir.clone().normalize();
    // The feet, so a tunnel's floor, a deck and the water's depth come back (WP-2.122).
    const position = dir.clone().scale(radius + place.feet);
    const game = challenge.play.state;
    const slot = game.challenge ? slotOf(shown.key) : null;
    const c = game.challenge?.challenge;
    // A walk that left a challenge does not write over its slot.
    const over = currentSave?.id === slotOf(shown.key) ? null : currentSave;
    const label = c
      ? `Challenge: ${c.village.name} to ${c.peak.name}`
      : name || over?.name || defaultSaveName(dir);
    const now = Date.now() / 1000;
    const rec: SaveRecord = {
      id: slot ?? (over && over.name === label ? over.id : newSaveId(now)),
      format: SAVE_FORMAT,
      name: label,
      profile: DEFAULT_PROFILE,
      world: {
        params: shown.params,
        tectonicN: shown.tectonicN,
        globalN: shown.globalN,
        generatorVersion: GENERATOR_VERSION,
        ...(shown.history ? { history: shown.history } : {}),
      },
      character: { position: [position.x, position.y, position.z], heading: place.heading },
      worldTime: gameTime,
      weather: weatherFeed.preset,
      savedAt: now,
      game: {
        ...defaultGameState(),
        ...game,
        ...(characterIsMade() ? { character: recordOf(currentCharacter()) } : {}),
      },
    };
    try {
      await saves.put(rec);
    } catch (err) {
      console.warn('Could not save', err);
      notify('Could not save (see the console).');
      return null;
    }
    currentSave = { id: rec.id, name: rec.name };
    if (!quiet) notify(`Saved “${rec.name}”.`);
    updateSaveable();
    void refreshSaves();
    return rec;
  };
  /** Loads a save: its world from the cache or its seed, then the walk where it stood. */
  const loadSave = async (id: string) => {
    heroes.visit(true);
    const read = await saves.load(id).catch((err: unknown) => {
      console.warn('Could not read the save', err);
      return null;
    });
    if (!read || !read.ok) {
      // Gone, or of a format this build cannot read: the reason, and nothing changes.
      notify(read ? read.reason : 'That save is gone or unreadable.');
      void refreshSaves();
      return;
    }
    const sv = read.save;
    // Its character comes along; one from before there were any keeps the player's.
    if (sv.game.character) {
      setCurrentCharacter(playerOf(sv.game.character, read.notes));
      void rememberSaved(saves, sv.savedAt).catch(() => {});
    }
    if (read.notes.length) console.info(`Save “${sv.name}”: ${read.notes.join('; ')}.`);
    const position = new Vec3d(...sv.character.position);
    const at: SavedPlace = {
      heading: sv.character.heading,
      time: sv.worldTime,
      feet: position.length() - radius,
      game: sv.game,
    };
    if (sv.game.challenge && saveIsStale(sv)) {
      // Another generator's village and peak may not stand in this one's world.
      delete sv.game.challenge;
      notify('The world is generated anew since: its challenge begins afresh.');
    }
    const dir = position.normalize();
    await openAt(sv, { dir, at }, { id: sv.id, name: sv.name });
  };
  /** Opens a stored place's world, unless it is there, and walks to `walk` in it. */
  const openAt = async (
    sv: Pick<SaveRecord, 'world' | 'weather'>,
    walk: PendingWalk | null,
    save: { id: string; name: string } | null = null,
  ) => {
    start.setWeather(sv.weather);
    const key = saveWorldKey(sv);
    if (shown?.key === key && globe.terrainReady) {
      currentSave = save;
      if (walk) enterWalk(walk.dir, walk.at);
      return;
    }
    // It is being built already: the walk begins as soon as it stands.
    if (building === key) {
      pendingWalk = walk;
      currentSave = save;
      notify('Once the world is ready…');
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
    start.setHistory(!!sv.world.history);
    gui.refresh();
    await regenerate({ params: p, walk, save });
  };

  // ---- The character (P-051): made or changed in the creator, over the page
  /** Whether the creator is open: the world and the map rest, and draw nothing. */
  let creatorOpen = false;
  const changeCharacter = async (
    accept: string,
    of?: ClassAsked,
  ): Promise<'taken' | 'back' | 'failed'> => {
    if (creatorOpen || buildScreen.active) return 'back';
    creatorOpen = engine.resting = true;
    const listening = input.enabled;
    // A key held down now is let go in the creator, where the input layer does not hear it.
    input.releaseAll();
    input.enabled = false;
    try {
      const creator = await import('./character/creator');
      const c = await creator.changeCharacter(saves, { accept, device: gpu.device, ...of });
      if (c && currentSave)
        await saves.setCharacter(currentSave.id, recordOf(c)).catch((err: unknown) => {
          console.warn('The save keeps its old character', err);
          notify('The save keeps its old character: it could not be written.');
        });
      return c ? 'taken' : 'back';
    } catch (err) {
      console.warn('The character creator', err);
      notify('The character creator did not open (see the console).');
      return 'failed';
    } finally {
      creatorOpen = engine.resting = false;
      input.enabled = listening;
    }
  };
  const recalled = recallCharacter(saves);
  /**
   * A walk from the start screen: whoever has no character makes one first (not under ?dev). If
   * the creator does not open, the default adventurer walks.
   */
  const withCharacter = async (enter: () => void) => {
    await heroes.ready;
    if ((!query.has('dev') || heroes.hero) && !(await heroes.walks())) return;
    enter();
  };

  /** Begins the challenge of the world on screen, or goes on with the one its slot holds. */
  const startChallenge = () =>
    void withCharacter(() => {
      void (async () => {
        if (!shown || !globe.terrainReady) return;
        trip.cancel();
        heroes.visit();
        const { play } = challenge;
        if (!play.attempt) {
          const slot = slotOf(shown.key);
          const read = await saves.load(slot).catch(() => null);
          if (read?.ok && read.save.game.challenge) await loadSave(slot);
          else return challenge.begin();
        }
        if (!play.attempt) return;
        if (play.attempt.open) setMode('walk');
        else play.again();
      })().catch((err: unknown) => {
        console.warn('The challenge', err);
        notify('The challenge could not begin (see the console).');
      });
    });

  // ---- The start screen and the help line
  const start = new StartScreen(
    {
      generate: (seed) => {
        worldParams.seed = seed;
        gui.refresh();
        void regenerate();
      },
      seedTouched: () => warmKernels(true),
      save: (name) => void saveGame(name),
      load: (id) => void loadSave(id),
      remove: (id) => {
        if (currentSave?.id === id) currentSave = null;
        if (shown && id === slotOf(shown.key)) challenge.setSaved(null);
        saves
          .delete(id)
          .catch((err: unknown) => console.warn('Could not delete the save', err))
          .finally(() => {
            updateSaveable();
            void refreshSaves();
          });
      },
      walk: () => {
        void withCharacter(() => {
          if (picked && globe.terrainReady) enterWalk(picked);
        });
      },
      placesOpened: () => void checkSights(),
      walkAt: (place) => {
        // By touch a review place is its view, as in the Places panel.
        if (touch && place.kind === 'review') {
          goToPlace(place);
          return;
        }
        void withCharacter(() => {
          whenChecked(place, (p) =>
            trip.to(p, ({ walk: at }) => {
              if (globe.terrainReady) enterWalk(at.spot, undefined, at.heading);
            }),
          );
        });
      },
      weatherChanged: (preset) => {
        weatherFeed.preset = preset;
        atmosphere.weather = preset;
      },
    },
    worldParams.seed,
    touch !== null,
  );
  /** The realms to begin in, the areas' titles and the levels on the map (P-089). */
  const levels = new WorldLevels({
    map,
    offer: start.realms,
    radius,
    begin: (spot, ahead, realm) => {
      const enter = async () => {
        // One clock for all who play in a world; the first to come sets it.
        const time = (await clocks.at(worldParams.seed).catch(() => null)) ?? chosenTime(spot);
        if (!globe.terrainReady) return;
        trip.cancel();
        enterWalk(spot, {
          heading: headingOf(spot, ahead.clone().sub(spot)),
          time,
          feet: Infinity,
          clear: true,
          journey: { realm },
        });
      };
      void withCharacter(() => void enter());
    },
    // The crowd test has the land to itself.
    marks: (at, reach) => standing.near(at, reach),
    populate: (haunts) => fight?.populate(crowdTest ? null : haunts),
  });
  /** `?crowd=test`: how many animals this machine carries (WP-3.42), measured where the walk begins. */
  const crowdTest =
    fight && query.get('crowd') === 'test'
      ? new CrowdTest({
          gather: (n) => fight!.crowd.gather(n, walker.spot, walker.heading),
          get standing() {
            return fight!.crowd.standing;
          },
          get complete() {
            return fight!.crowd.complete;
          },
        })
      : null;
  const crowdCard = crowdTest && new CrowdCard();
  let cardMs: number | null = null;
  let asksCard = false;
  /** One frame of it: `pageMs` is what the page's own thread took. */
  const testCrowd = (now: number, frameMs: number, pageMs: number) => {
    if (!crowdTest || !crowdCard || crowdTest.done || viewParams.mode !== 'walk') return;
    if (!globe.terrainReady) return;
    if (!asksCard) {
      asksCard = true;
      void renderer
        .resolveTimestampsAsync('render')
        .then((ms) => (cardMs = ms || null))
        .catch(() => undefined)
        .finally(() => (asksCard = false));
    }
    crowdTest.frame({
      now: now / 1000,
      frameMs,
      pageMs,
      rulesMs: fight!.wolves.ms,
      cardMs,
      still: globe.terrain.stats.pending === 0,
    });
    // From its first part on every frame has the same size: it is the frame's time that is measured.
    if (crowdTest.running) pinnedScale ??= renderScale.scale;
    crowdCard.say(crowdTest.says);
    if (!crowdTest.done) return;
    const size = renderer.getDrawingBufferSize(new Vector2());
    const on = [
      new Date().toISOString().slice(0, 10),
      `${size.x} × ${size.y} (${Math.round(renderScale.scale * 100)}%)`,
      describeAdapter(probe.adapter),
    ];
    pinnedScale = null;
    crowdCard.show(crowdTest.table(on));
  };
  /** The time each world has come to (WP-3.38). */
  const clocks = new WorldClocks();
  /** The player's heroes (P-097): the one that walks is kept as it goes, apart from any world. */
  const heroes: Heroes = new Heroes(
    new HeroStore(),
    clocks,
    {
      box: start.heroes,
      look: () => {
        const at = currentPlace();
        const { player } = challenge.play;
        if (!at || !shown || challenge.playing || player.dead || player.inCombat) return null;
        const dir = at.dir.clone().normalize();
        const p = dir.clone().scale(radius + at.feet);
        const near = benchWorld && nearest(benchWorld.graph.settlements, dir, radius);
        const { params, tectonicN, globalN, history } = shown;
        return {
          ...(fight
            ? {
                training: trainingOf(fight.playerClass),
                learned: { v: LEARNED_VERSION, ...fight.learning.learned },
                ...(fight.finds.carried ? { pack: fight.finds.carried } : {}),
                log: fight.log.part,
                bars: { v: 1, ...fight.hud.bars.store.all },
              }
            : {}),
          place: {
            v: 1,
            world: {
              params: { ...params, seed: String(params.seed) },
              tectonicN,
              globalN,
              generatorVersion: GENERATOR_VERSION,
              ...(history ? { history } : {}),
            },
            position: [p.x, p.y, p.z],
            heading: at.heading,
            ...(near ? { near } : {}),
            time: gameTime,
            weather: weatherFeed.preset,
            health: player.health / player.full,
            vigor: player.vigor / fullVitals().vigor,
          },
        };
      },
      pack: () => fight?.finds.carried,
      visits: () => fight?.sets(null, ''),
      train: (training, points, bars) => {
        if (!fight) return;
        fight.hud.bars.store.all = bars ?? { sets: {}, hidden: [] };
        const { class: id, level, trains } = training ?? fight.playerClass;
        fight.train({ class: id, level, trains, given: points?.given });
      },
      before: () =>
        fight
          ? { training: trainingOf(fight.playerClass), bars: { v: 1, ...fight.hud.bars.store.all } }
          : {},
      creator: (accept, of) => changeCharacter(accept, of),
      enter: ({ place }, anew) => {
        if (!place) return;
        const { time, heading, position } = place;
        const at = new Vec3d(...position);
        const feet = at.length() - radius;
        void openAt(
          {
            world: place.world as unknown as SaveRecord['world'],
            weather: place.weather as WeatherPreset,
          },
          anew ? null : { dir: at.normalize(), at: { heading, time, feet, journey: {} } },
        );
        // The new world may be on the screen already.
        if (anew && shown && benchWorld) heroes.wake(benchWorld.graph.settlements, levels.starts);
      },
      put: (dir, { place }) =>
        enterWalk(dir, {
          heading: 0,
          time: place!.time,
          feet: Infinity,
          clear: true,
          journey: { anew: true },
        }),
      save: (name, text) => downloadText(name, text),
      say: notify,
    },
    recalled,
  );
  /** Where the picture of the open world's globe is taken from: over its largest continent. */
  let mainland: Vec3d | null = null;
  if (!explores(query) && !touch) {
    first = new First(
      {
        heroes,
        levels,
        open: async (seed) => {
          const open = () => shown !== null && String(shown.params.seed) === seed;
          if (!open() || !globe.terrainReady) {
            pendingWalk = null;
            worldParams.seed = start.seed = seed;
            gui.refresh();
            await regenerate();
          }
          return open() && globe.terrainReady;
        },
        drop: async (seed) => {
          // A key is the seed and a hash of sixteen digits.
          for (const key of await store.keys())
            if (key.slice(0, -17) === seed) await store.delete(key);
        },
        picture: () =>
          mainland && globe.terrainReady
            ? globePicture(renderer, map, mainland, radius)
            : Promise.resolve(null),
        painter: async () => (await import('./character/portrait')).portraitPainter(gpu.device),
        busy: () => creatorOpen || buildScreen.active,
        walk: () => setMode('walk'),
        settings: () => input.ask('tabGame'),
        leave: () => {
          setMode('map');
          void heroes.keeper.leave().then(() => {
            writeUrl();
            return heroes.list();
          });
        },
        held: () => (challenge.play.player.inCombat ? 'You are in a fight.' : null),
        say: notify,
      },
      query.get('skin'),
      query.get('seed'),
    );
    start.visible = false;
    const { arrival } = first;
    engine.onCover = (line) => arrival.say(line);
  }
  start.options.weather = weatherPreset;
  // The world's history settles it unless the address says no (`?history=0`, the engine's own towns);
  // a benchmark path says which of the two it was laid out on.
  start.setHistory(
    query.has('history') || !benchPaths
      ? query.get('history') !== '0'
      : benchPaths.some((p) => p.given),
  );
  if (query.has('tod')) start.options.timeOfDay = Number(query.get('tod'));
  const help = document.createElement('div');
  help.className = 'wg-panel wg-help';
  help.hidden = true;
  const helpKeys = document.createElement('div');
  const helpClock = document.createElement('div');
  helpClock.className = 'wg-help-clock';
  help.append(helpKeys, helpClock);
  document.body.appendChild(help);
  // ---- The challenge (WP-2.125a): a village, a peak, nightfall; and the walker's health
  const challenge = new ChallengeGame({
    view: globe,
    radius,
    offer: start.offer,
    sun: () => walk.events,
    after: 2 * orbitParams.solarDay,
    ground: (d) => {
      const g = walk.query?.ground(d);
      return g && g.level >= MAX_TILE_LEVEL ? g.surface : null;
    },
    put: (spot, heading, time = gameTime) => {
      timeParams.rate = 1;
      startWalk(spot, { heading, time, feet: Infinity, clear: true });
      writeUrl();
    },
    save: () => void saveGame(undefined, true),
    wakes: () => {
      if (!heroes.keeper.onJourney || !benchWorld) return null;
      const { spot } = walker;
      const village = levels.villageAt(spot) ?? townNear(benchWorld.graph.settlements, spot);
      return village && byTheWell(village, globe.cities.townsNear(village.dir, 500), radius);
    },
    start: startChallenge,
    body: fight,
    lineElsewhere: ui !== null,
  });
  const acts = new CombatDrive({ id: PLAYER });
  challenge.play.onEvent = (e) => acts.take(e, hero.actor);
  /** `?challenge`: once the world is ready. */
  let challengeWanted = query.has('challenge');
  /** Whether the clock's keys, the free camera and the places rest: an attempt runs (not ?dev). */
  const fair = () => {
    if (!challenge.playing || dev) return false;
    notice('Not during a challenge');
    return true;
  };
  /** The clock line under the keys: local date and time, the rate, and the time keys. */
  const clockText = () =>
    `${dateWords(gameTime, cameraLon(), orbitParams, calendar)} · clock ×${timeParams.rate}`;
  const showClock = () => {
    helpClock.innerHTML = `${clockText()} · <kbd>[ ]</kbd> an hour, with <kbd>Shift</kbd> a day, <kbd>Ctrl</kbd> a month · <kbd>, .</kbd> clock rate`;
  };
  /** Sets the world clock (a key, a slider or a jump): the sky and weather catch up at once. */
  const jumpTime = (t: WorldTime) => {
    gameTime = t;
    walk.events?.jump(t, eventPlace());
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
      if (fair()) return;
      const step = e.ctrlKey ? 'month' : e.shiftKey ? 'day' : 'hour';
      jumpTime(stepTime(gameTime, step, e.code === 'BracketRight' ? 1 : -1, orbitParams));
      return;
    }
    if (!typing(e) && (e.code === 'Comma' || e.code === 'Period') && !e.ctrlKey && !e.metaKey) {
      if (!fair()) stepRate(e.code === 'Period' ? 1 : -1);
      return;
    }
    if (e.code === 'F2' && !e.repeat && shown) {
      e.preventDefault();
      notes.begin();
      return;
    }
    if (!typing(e) && e.code === 'KeyC' && !e.ctrlKey && !e.metaKey && !e.repeat) {
      void changeCharacter('Keep', heroes.calling);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') {
      e.preventDefault();
      if (heroes.keeper.onJourney) void heroes.keep();
      else if (viewParams.mode !== 'map') void saveGame();
      return;
    }
    // Movement, the free camera (F9, V) and the map (M) are the input layer's actions.
  });

  // ---- World generation
  const worldgen = new WorldgenClient();
  let generation = 0;
  /** The key of the world being built or loaded, null once it is shown. */
  let building: string | null = null;
  let globalWorld: GlobalWorld | null = null;
  let synth: OpenedWorld['synth'] | null = null;
  let stations: ObserverStation[] = [];
  /** The world's sightseeing places (`places.ts`): the Places panel, `?goto=`, the start screen. */
  let places: Place[] = [];
  /** The place jumped to last, for Next. */
  let lastJump = -1;
  /** `?goto=<kind>[:n]`, an index or a name: a place to jump to once the world is ready. */
  let pendingGoto = query.get('goto');
  /** Whether the summit and the landforms are not yet checked on the tiles (WP-2.85). */
  let sightsPending = false;
  /**
   * Checks them, once a world: only when the places are looked at or one of those kinds is asked for,
   * never by itself after the opening. False where there is no such result for the world shown.
   */
  let checkSights = (): Promise<boolean> => Promise.resolve(false);
  /** Goes to a place once it is known to be there: `act` gets it as the drawn ground has it. */
  const whenChecked = (p: Place, act: (p: Place) => void) => {
    if (!sightsPending || !SIGHT_KINDS.includes(p.kind)) return act(p);
    notice(`Looking over ${p.label} first…`);
    void checkSights().then((known) => {
      if (!known) return;
      // The kind's places are numbered anew: the nearest is the one meant.
      const kind = places.filter((q) => q.kind === p.kind);
      const q = kind[nearestPlace(kind, p.position)];
      if (q && q.position.distanceTo(p.position) * radius < SAME_SIGHT) act(q);
      else notice(`The ground has no such ${p.kind} there`);
    });
  };
  /** Whether footpaths are still being laid, and their fords and footbridges not listed (WP-2.174b). */
  let pathsPending = false;
  /** `?goto=` once the world is ready; the summit and the landforms once they are checked. */
  const jumpPending = () => {
    if (!pendingGoto) return;
    // `body:lat,lon,heading,feet`: the character itself, as the trouble log writes it (D-715).
    const body = parseBodyGoto(pendingGoto);
    if (body) {
      pendingGoto = null;
      enterWalk(body.spot, undefined, body.heading, body.feet);
      return;
    }
    const p = resolveGoto(pendingGoto, places);
    const oneOf = (kinds: typeof SIGHT_KINDS) =>
      p ? kinds.includes(p.kind) : kinds.some((x) => pendingGoto!.toLowerCase().startsWith(x));
    if (sightsPending && (!p || oneOf(SIGHT_KINDS))) {
      void checkSights();
      return;
    }
    if (pathsPending && oneOf(PATH_KINDS)) return;
    pendingGoto = null;
    if (p) goToPlace(p);
    else notice('No such place in this world (?goto=)');
  };
  /** Jumps the free camera to a place's view. */
  const goToPlace = (p: Place) => {
    if (!globe.terrainReady) return;
    whenChecked(p, (q) => {
      lastJump = places.indexOf(q);
      panel.list.select(q);
      trip.to(q, showPlace);
    });
  };
  /** Stands the free camera at a view. */
  const placeCamera = (v: Place['view']) => {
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
  };
  /** The wait for a settlement's plan, in which a place finds its door or its street. */
  let townTimer = 0;
  const aimInTown = (p: Place) => {
    window.clearInterval(townTimer);
    const { town } = p;
    if (!town) return;
    const ob = globe.observer;
    const from = ob.spot.clone();
    townTimer = window.setInterval(() => {
      const away = viewParams.mode !== 'fly' || ob.spot.distanceTo(from) * radius > 2;
      const near = globe.cities
        .townsNear(from, 500)
        .sort((a, b) => a.center.distanceTo(from) - b.center.distanceTo(from))[0];
      const plan = near?.plan;
      if (!away && !plan) return;
      window.clearInterval(townTimer);
      if (away || !plan?.grown) return;
      const view = townStop(plan.grown, radius, town, from, p.view.heading);
      if (view) placeCamera(view);
    }, 250);
  };
  const showPlace = (p: Place) => {
    // A place may bring its time (a coast at low tide). Another review place across the globe is
    // often in the dark, and a phone has no [ ] at hand: its clock goes on to mid-afternoon there.
    const lon = Math.atan2(p.view.spot.x, p.view.spot.z);
    if (p.view.clock) jumpTime(clockTime(p.view.clock, lon, orbitParams, calendar));
    else if (touch && p.kind === 'review' && globe.sun.dot(p.view.spot) < REVIEW_SUN) {
      const day = orbitParams.solarDay;
      const on = REVIEW_HOUR * HOUR - localSolarTime(gameTime, lon, orbitParams, calendar);
      jumpTime(gameTime + (((on % day) + day) % day));
    }
    if (viewParams.mode !== 'fly') setMode('fly');
    placeCamera(p.view);
    const ob = globe.observer;
    aimInTown(p);
    free.announce(
      touch
        ? `${p.label}: ${p.description}`
        : `${p.label} · ${PLACE_LABELS[p.kind]}: ${p.description}${ob.collide ? '' : ' (collision off: G)'}`,
      touch ? 20 : undefined,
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
  const panel = new PlacesPanel(
    {
      open: () => void checkSights(),
      pick: (p) => goToPlace(p),
      nearest: (kind) => goToKind(kind, 'nearest'),
      next: (kind) => goToKind(kind, 'next'),
    },
    touch !== null,
  );
  /** A touch screen's way to the places, the free camera's exits and the clock (`touchMenu.ts`). */
  const touchMenu = touch
    ? new TouchMenu((act) => {
        if (act === 'map') setMode('map');
        else if (act === 'back') {
          if (!free.returning) returnToCharacter();
        } else if (act === 'stand') {
          if (free.returning) return;
          standUnderCamera();
          returnToCharacter();
        } else if (act === 'light') playerLight.toggle();
        else if (fair()) return;
        else if (act === 'places') panel.toggle();
        else if (act === 'next') goToKind(panel.list.kind, 'next');
        else jumpTime(stepTime(gameTime, 'hour', act === 'later' ? 1 : -1, orbitParams));
      })
    : null;
  /** Brings the character under the free camera (T): on the highest floor there, a tunnel's from inside its bore. */
  const standUnderCamera = () => {
    if (heroes.keeper.onJourney) notice('A visit from here: your hero stays where you left it');
    heroes.visit();
    putWalker(globe.observer.spot, globe.observer.heading, globe.observer.altitude);
    standWalker();
    teleported = true;
  };
  // The world cache, which creates the saves' store with it in a new database (WP-2.116).
  const store = new WorldStore(indexedDB, [
    SAVE_STORE,
    MARK_STORE,
    HERO_STORE,
    COPY_STORE,
    NOTE_STORE,
    CLOCK_STORE,
    WORLD_LIST,
    PORTRAITS,
  ]);
  /** The ruins and mounds of the worlds' histories (P-079). */
  const marks = new WorldMarks();
  globe.sites.onRefused = (site, why) =>
    console.info(`[history] nothing is left of ${site.key} above the ground: ${why}`);
  const buildScreen = new BuildScreen();
  /** The start screen's word on the last visit, until a world is built. */
  let lastVisit: HTMLElement | null = null;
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
    visit.end();
  };
  buildScreen.onCancel = cancelBuild;
  /** The last build's checks (WP-2.99), for the debug panel's Build checks. */
  let lastChecks: WorldReport | null = null;
  /** The last build's stage timings, for the debug panel's Build timings (?dev). */
  let lastTimings: WorldReport | null = null;
  void navigator.storage?.persist?.().catch(() => false);

  /**
   * Builds or loads the world of `worldParams`, or of a save's exact parameters
   * (`from.params`), then walks to `from.walk` if given: the engine's `openWorld`, shown in the
   * view and the map, with the build screen, the status lines and the shell's own state here.
   */
  const regenerate = async (from?: {
    params: PlanetParams;
    walk: PendingWalk | null;
    save: { id: string; name: string } | null;
  }) => {
    heroes.worldGoes(from !== undefined);
    first?.worldGoes();
    opened = null;
    const token = ++generation;
    lastVisit?.remove();
    pendingWalk = from ? from.walk : pendingWalk?.at ? null : pendingWalk;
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
    told = start.options.history;
    const history = told ? historyKey() : undefined;
    const key = worldKey(params, resolution, worldParams.globalResolution, undefined, history);
    building = key;
    globe.terrainReady = false;
    heights = null;
    walk.close();
    challenge.close();
    fight?.empty();
    trouble = null;
    picked = null;
    start.setSpot(null, false);
    if (viewParams.mode !== 'map') setMode('map');
    writeUrl();
    gui.status.generation = 'starting';
    const status = (stage: string, f: number, phase = -1, note = stage) => {
      if (token !== generation) return;
      gui.status.generation = `${stage} (${Math.round(f * 100)}%)`;
      start.setStatus(`World ${worldParams.seed}: ${stage} (${Math.round(f * 100)}%)`);
      if (phase >= 0) buildScreen.progress(phase, f, stage, note);
      if (phase >= 0) visit.progress(f);
    };
    const showTectonic = (world: World) => {
      worldShown = true;
      // Under the device budget the figure loads with the first walk, not beside the build.
      if (!query.has('bench') && !onDevice) loadHero();
      engine.showCoarse(world, worldParams.seed, resolution);
      calendar = defaultEpoch(new Vec3d(...world.info.mainContinent), orbitParams);
      globe.calendar = calendar;
      gameTime = 0;
      globe.weather.fill(0);
      globe.resetAtmosphere();
      // The map opens over the main continent.
      const c = world.info.mainContinent;
      mainland = new Vec3d(...c);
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
    /**
     * The shell's part of showing a world, after the engine has shown it in the view and the map
     * (`showWorld`): the walker's ground, queries and events (`WalkGround`), the edits'
     * debug view, the governor's warm-up, the places and stations, the old world let go, the
     * start screen, and a pending walk or `?goto=`.
     */
    const showGlobal = (w: OpenedWorld, s: ShownWorld) => {
      const old = globalWorld;
      const oldSynth = synth;
      const { params, alignments } = w;
      synth = w.synth;
      benchWorld = {
        graph: w.graphWorld.graph,
        radius: params.radius,
        height: (d) => heights?.height(d) ?? 0,
      };
      heights = s.heights;
      // The world's queries and events, and the character's ground from them.
      walk.open(
        w,
        {
          orbit: orbitParams,
          calendar,
          weather: (d, t) => {
            const v = weatherFeed.update(t);
            return v?.ready ? v.report(d, t) : null;
          },
          now: () => gameTime,
        },
        (d) => (heights ? heights.height(d) * globe.terrain.exaggerationUniform.value : null),
      );
      ui?.open(w.graphWorld.graph);
      trouble = null;
      if (dev) {
        trouble = new TroubleLog(troubleGround(walk.query!, walker.body));
        trouble.onNew = (t) => {
          console.info(`[trouble] ${t.kind}: ${t.note}; ?goto=${bodyGoto(t)}`);
          notice(`Trouble: ${t.kind}, ${t.note}`);
        };
        walk.events!.on('phase', (e) => console.info(`[events] ${e.phase}`));
        walk.events!.on('weather', (e) =>
          console.info(`[events] ${e.kind} ${e.strength.toFixed(2)}`),
        );
      }
      editsView?.dispose();
      editsView =
        editsDebugWanted && alignments
          ? new EditsDebugView(globe, alignments, params.radius, params.seed)
          : null;
      governor.warmUp(performance.now());
      // The world's places and stations (`worldPlaces`): the summit's top and viewpoint, and the
      // landforms' viewpoints, checked on a few tiles once the list is opened or a `?goto=` names one.
      const sights = worldPlaces(w, () => globe.quiet(), history);
      // The review places that need this land with its other towns, and the way there.
      const otherReviews = (): [number, boolean, string] => [
        reviewsOfOther(params.seed, !!history),
        !!history,
        `?seed=${encodeURIComponent(String(params.seed))}${history ? '&history=0' : ''}`,
      ];
      stations = sights.stations;
      const sightSynth = synth;
      /** Takes a longer list; the place jumped to last stays so, for Next, by its label. */
      const relist = (all: Place[]) => {
        const last = places[lastJump]?.label;
        places = all;
        lastJump = places.findIndex((p) => p.label === last);
        panel.setPlaces(places, otherReviews);
        start.setPlaces(places, otherReviews);
        jumpPending();
      };
      sightsPending = true;
      let looked: Promise<boolean> | null = null;
      checkSights = () =>
        (looked ??= sights
          .onTiles()
          .then((seen) => {
            if (synth !== sightSynth) return false;
            console.info(seen.line);
            sightsPending = false;
            relist(seen.places);
            return true;
          })
          .catch((e: unknown) => {
            if (synth === sightSynth) sightsPending = false;
            console.warn('Places on the tiles:', e);
            return false;
          }));
      pathsPending = sights.onPaths !== null;
      void sights.onPaths?.then((all) => {
        if (synth !== sightSynth) return;
        pathsPending = false;
        relist(all);
      });
      places = sights.places;
      lastJump = -1;
      panel.setPlaces(places, otherReviews);
      start.setPlaces(places, otherReviews);
      if (old || oldSynth) {
        setTimeout(() => {
          oldSynth?.dispose();
          old?.grid.dispose();
        }, 3000);
      }
      globalWorld = w.global;
      start.setSpot(
        picked
          ? { lat: Math.asin(picked.y) / DEG, lon: Math.atan2(picked.x, picked.z) / DEG }
          : null,
        true,
      );
      // The rivers' fingerprint, where a phone can show it: the same on every device (D-1010).
      const { rivers } = w;
      const mark = rivers
        ? ` · rivers ${rivers.print.slice(0, 8)}, generator ${rivers.generator}` +
          (rivers.kernels === 'guarded' ? '' : `, ${rivers.kernels} kernels`)
        : '';
      start.setStatus(
        `World ${worldParams.seed} is ready${mark}. Choose a realm, or click the map and Walk here.`,
      );
      ruins = [];
      standing.clear();
      shown = { key: w.key, params, tectonicN: w.tectonicN, globalN: w.globalN, history };
      building = null;
      laying = w.paths ?? null;
      opened = w;
      challenge.open(w, params.seed);
      // The history's ruins, mounds and old roads, laid as the player comes near (P-079).
      const left = history ? marks.of(w, () => shown?.key !== w.key) : null;
      const { settlements } = w.graphWorld.graph;
      heroes.wake(settlements, null);
      void first
        ?.opened(String(params.seed))
        .catch((e: unknown) => console.warn('The list of worlds', e));
      void levels.open(w, left).then(() => {
        if (shown?.key === w.key) heroes.wake(settlements, levels.starts);
      });
      if (left)
        void left
          .then(({ marks: found, roads, land, aqueducts }) => {
            if (shown?.key !== w.key) return;
            const told = String(params.seed);
            const sites = sitesOf(found, told, params.radius);
            ruins = found.flatMap(({ kind, name }, i) =>
              RUINS.has(kind)
                ? [
                    {
                      key: sites[i].key,
                      name,
                      seat: new Vec3d(...sites[i].at),
                      reach: sites[i].reach,
                    },
                  ]
                : [],
            );
            globe.sites.setSites(sites);
            // The water of its towns, from the hills round them (WP-3.14).
            globe.sites.addSites(
              aqueductSites(aqueducts, told, params.radius, globe.sites.settlements, found, (key) =>
                globe.sites.answer(key),
              ),
            );
            // The farms and shrines of the past, only near the player (WP-3.12).
            const field = remainsOn(land, told, params.radius, sites, (key) =>
              globe.sites.answer(key),
            );
            globe.sites.setField(field);
            standing.set(
              field,
              found.flatMap(({ kind, base }, i) =>
                RUINS.has(kind)
                  ? [{ key: sites[i].key, kind: 'ruin', base, seat: new Vec3d(...sites[i].at) }]
                  : [],
              ),
            );
            // The roads nobody keeps up, from ruin to ruin and to the towns of today (WP-3.8b).
            return engine.setOldWays(
              w,
              roads,
              roadHost(roads, told, params.radius, (key) => globe.sites.want(key)),
            );
          })
          .catch((err: unknown) => {
            if (shown?.key === w.key) console.warn('The ruins of this world are missing', err);
          });
      void saves
        .load(slotOf(w.key))
        .then((read) => {
          if (read?.ok && shown?.key === w.key && !challenge.play.attempt)
            challenge.setSaved(read.save.game.challenge ?? null);
        })
        .catch(() => {});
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
      if (challengeWanted) {
        challengeWanted = false;
        startChallenge();
      }
    };
    map.setGraph(null);
    levels.close();
    try {
      await engine.openWorld({
        params,
        resolution,
        globalResolution: worldParams.globalResolution,
        store,
        worldgen,
        switches,
        label: worldName(worldParams.seed),
        history: history
          ? {
              key: history,
              settle: async (land) => {
                const told = await tellHistory(land, {
                  // The coarse pass has reached 0.85 of its bar when the land is known.
                  progress: (f, year) =>
                    status(`its history: year ${year}`, 0.85 + 0.15 * f, 0, 'its history'),
                  cancelled: () => token !== generation,
                });
                await marks
                  .keep(key, told)
                  .catch((err: unknown) => console.warn('Could not keep the ruins', err));
                return told.given;
              },
            }
          : undefined,
        cancelled: () => token !== generation,
        onStep: (step) => {
          if (token === generation) visit.reach(step, String(params.seed), key);
        },
        onPart: (part) => {
          if (token === generation) visit.part(part);
        },
        onBegin: (title, phases) => buildScreen.begin(title, phases),
        onProgress: status,
        onPhaseDone: (phase, note) => buildScreen.done(phase, note),
        onCoarse: showTectonic,
        shown: showGlobal,
        onChecks: (report) => (lastChecks = report),
        onDone: ({ fromCache, ms }) => {
          visit.reach(viewParams.mode);
          buildScreen.finish();
          gui.status.generation = fromCache
            ? `cached (${(ms / 1000).toFixed(1)} s)`
            : `done in ${(ms / 1000).toFixed(1)} s`;
          if (!fromCache) void keepStorage();
        },
        onTimings: (report) => (lastTimings = report),
      });
    } catch (err) {
      if (token !== generation) return;
      buildScreen.finish();
      visit.end();
      if (buildCancelled(err)) {
        gui.status.generation = 'cancelled';
        start.setStatus('Generation cancelled.');
      } else {
        gui.status.generation = 'error (see console)';
        first?.say('The world could not be made (see the console).');
        start.setStatus(
          told
            ? 'Generation failed (see the console). Without its own history the world may still open: untick the box and generate again.'
            : 'Generation failed (see the console).',
        );
        console.error(err);
      }
    }
  };
  /** The spot the URL names, by `lat` and `lon` or as the first two numbers of `cam`. */
  const spotOfUrl = (): Vec3d | null => {
    if (query.has('lat') && query.has('lon'))
      return latLonToDirection(Number(query.get('lat')) * DEG, Number(query.get('lon')) * DEG);
    const cam = query.get('mode') === 'fly' ? parseCam(query.get('cam')) : null;
    return cam && latLonToDirection(cam.lat, cam.lon);
  };
  const urlSpot = query.get('mode') !== 'map' && !query.has('challenge') ? spotOfUrl() : null;
  /** A spot from the URL or a save, walked to as soon as the terrain exists. */
  let pendingWalk: PendingWalk | null = urlSpot && { dir: urlSpot };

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
    trouble: () => {
      if (!trouble?.entries.length) {
        gui.status.generation = 'no trouble logged in this world yet';
        return;
      }
      const seed = worldParams.seed;
      const date = new Date().toISOString().slice(0, 10);
      downloadJson(`trouble-${seed}.json`, troubleReview(seed, trouble.entries, date));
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
      // The panel's layers write the profile's (`settings.layers`, WP-2.138).
      const layers = globe.settings.layers;
      layers.trees.enabled = v.trees;
      layers.cover.enabled = v.groundCover;
      layers.trees.range = [layers.trees.range[0], v.treeRange * KM];
      layers.impostors.range = [
        layers.impostors.range[0],
        Math.max(v.edgeTreeRange, v.treeRange) * KM,
      ];
      globe.forest.setSpacing(v.crownSpacing, v.openSpacing);
      layers.canopy.enabled = v.canopyShell;
      layers.canopy.range = [layers.canopy.range[0], v.canopyRange * KM];
      layers.buildings.enabled = v.buildings;
      globe.settings.softForms = v.softForms;
      globe.structures.lightBrightness.value = v.nightLights;
      renderScale.targetMs = 1000 / v.targetFps;
      const fixed = pinnedScale ?? RenderScaleController.fixed(v.renderScale);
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
  gui.addFineReliefControls(fine.scales, (s) => (globe.settings.fineScales = s));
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
  const forestOn = globe.settings.forestPaint;
  const vegetation = {
    bark: forestOn.includes('bark'),
    leaves: forestOn.includes('leaves'),
    light: forestOn.includes('light'),
    floor: forestOn.includes('floor'),
  };
  gui.addVegetationControls(
    vegetation,
    (v) => (globe.settings.forestPaint = FOREST_PAINT_PARTS.filter((p) => v[p])),
  );
  // WP-2.54b's parts: roots, up normals, bushes, more bushes and the understory, rock, wood, water.
  const on = globe.settings.coverPaint;
  const paintCover = Object.fromEntries(
    PAINT_COVER_PARTS.map((p) => [p, on.includes(p)]),
  ) as Record<(typeof PAINT_COVER_PARTS)[number], boolean>;
  gui.addCoverPaintControls(
    paintCover,
    (v) => (globe.settings.coverPaint = PAINT_COVER_PARTS.filter((p) => v[p])),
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
    // A browser may end a hidden page without another word.
    if (document.hidden) heroes.leaving();
    holdAudio();
    governor.hold(performance.now());
  });
  // The page closing (D-642): let go of everything at once and wait for nothing — the frame
  // loop, the build in progress and its workers, the audio, the world cache.
  onPageClose(window, [
    ['hero', () => heroes.leaving()],
    ['frame loop', () => renderer.setAnimationLoop(null)],
    [
      'build',
      () => {
        generation++;
        worldgen.dispose();
        endAlignmentWorkers();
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
  let waterTold = '';
  let waterAsked = 0;
  /** The water's state in the panel once a second, and in the console when its mirror's changes. */
  const reportWater = (water: NonNullable<typeof waterSurface>) => {
    const now = performance.now();
    if (now - waterAsked < 1000) return;
    waterAsked = now;
    gui.status.water = water.report();
    const mirror = `${/no mirror: [^;]*/.exec(gui.status.water)?.[0]}/${globe.volumetrics.quality}`;
    if (mirror === waterTold) return;
    waterTold = mirror;
    console.info(`Water: ${gui.status.water}`);
  };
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
    gui.status.resolution = `${size.x}×${size.y} (${Math.round(renderScale.scale * 100)}% of ${engine.pixelRatio}×)`;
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
      walk,
      hero,
      challenge,
      fight,
      heroes,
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
      memory: () =>
        meter && {
          bytes: meter.bytes,
          peak: meter.peak,
          parts: meter.parts(),
          arrays: typedArrayParts({ globe, map, hero, world: globalWorld }),
        },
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
  // A visit that ended without closing is told on the start screen, and its world waits for a
  // click: a page that resets as it loads must not load itself into the same reset (WP-2.153).
  if (first) {
    // A hero's way goes on after a reload; else nothing is opened before the player says what.
    const on = query.get('hero');
    await heroes.ready;
    if (visit.last) first.say(visitSentence(visit.last, Date.now()));
    else if (on !== null && heroes.hero) {
      first.fillLater();
      await heroes.goOn(on);
    }
  } else if (visit.last && !benchPaths) {
    const last = visit.last;
    const held = last.seed === worldParams.seed;
    const cached =
      last.key !== null &&
      (await store.keys().catch((): string[] => [])).includes(last.key) &&
      held;
    lastVisit = showLastVisit(start.el, last, held ? cached : null, () => void regenerate());
    if (held) start.setStatus(`World ${worldParams.seed} is not loaded yet.`);
    else void regenerate();
  } else {
    // `?hero=`: the page was loaded again on a hero's way, which goes on.
    const on = query.get('hero');
    if (on !== null && !benchPaths) {
      await heroes.ready;
      if (heroes.keeper.hero) await heroes.goOn(on);
    }
    if (!building) void regenerate();
  }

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
              hero.visible = false;
              globe.inputEnabled = false;
              globe.resetAtmosphere();
              return gameTime;
            },
            setTime: (t) => (gameTime = t),
            pin: () => {
              viewParams.renderScale = '100%';
              pinnedScale = benchScale;
              applyRenderScale(benchScale ?? 1, performance.now());
              atmosphere.autoQuality = false;
              applyAtmosphereSettings();
            },
            renderScale: () => renderScale.scale,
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
            split: query.has('benchSplit') ? Number(query.get('benchSplit')) : undefined,
          },
        )
      : null;

  // ---- The orientation HUD (WP-2.100): the compass, the readouts, the moving map inset.
  /** Whether the HUD shares the walk's screen with the touch controls: asked for by `?hud` or H. */
  let hudOnTouch = query.has('hud');
  const hud = new OrientationHud({
    root: document.body,
    renderer,
    map,
    seed: worldParams.seed,
    // The interface has a compass and a map: the coordinates alone come on H.
    modes: ui
      ? { data: query.has('hud') && query.get('hud') !== 'off', map: false }
      : hudModes(query.get('hud'), bench !== null),
    copyKey: ui ? 'Alt P' : 'P',
    copy: () => copyTheView(),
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
  /** F2: a note with a picture and the place (P-097). */
  let heard = false;
  const notes = new Notes({
    device: gpu.device,
    canvas: renderer.domElement,
    told: () => {
      const { hero } = heroes;
      const at = viewParams.mode === 'fly' ? globe.observer.spot : currentPlace()?.dir;
      const near = at && benchWorld && nearest(benchWorld.graph.settlements, at, radius);
      return {
        view: hudCopyBlock(hudState(true)),
        where: [levels.area?.name, near && placeWords({ near })].filter(Boolean).join(', '),
        hour: dateWords(gameTime, cameraLon(), orbitParams, calendar),
        hero: hero ? `${heroWords(hero).who}${heroes.keeper.onJourney ? '' : ' (on a visit)'}` : '',
      };
    },
    log: () => (heroes.hero?.log ? pagesOf(heroes.hero.log) : []),
    listen: (on) => {
      if (on) {
        heard = input.enabled;
        input.releaseAll();
        input.enabled = false;
      } else input.enabled = heard;
    },
    save: downloadText,
    say: notify,
    box: start.notes,
  });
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
  let sky: SkyView | null = null;
  const here = new Vec3d();
  // What holds the page's thread for longer than 50 ms, where the browser tells (Chrome).
  let heldMs = 0;
  try {
    new PerformanceObserver((list) => {
      for (const task of list.getEntries()) heldMs += task.duration;
    }).observe({ type: 'longtask' });
  } catch {
    heldMs = NaN;
  }
  const mapPace = new MapPace({
    done: () => engine.gpu.device.queue.onSubmittedWorkDone(),
    beside: (ms) => {
      const held = Number.isFinite(heldMs) ? `${Math.round((100 * heldMs) / ms)}%` : 'unknown';
      heldMs *= 0;
      const size = renderer.getDrawingBufferSize(new Vector2());
      const { pending, drawn: tiles } = map.relief.stats;
      const busy = [
        laying?.busy && `${laying.unlaid().length} footpaths and tracks still to lay`,
        pending > 0 && `${pending} map tiles loading`,
        globe.groundCompiling && 'the ground compiling',
      ].filter(Boolean);
      return `${size.x}×${size.y} (${Math.round(renderScale.scale * 100)}%), ${tiles} tiles; long tasks of the page ${held}; behind it ${busy.join(', ') || 'nothing'}`;
    },
    say: (line) => console.info(line),
  });
  let wasOnMap = false;
  /** Whether the main window is open: the game waits while it is read (WP-2.290). */
  let reads = false;
  await engine.start((now) => {
    const began = performance.now();
    const frameMs = now - last;
    last = now;
    // Nothing to draw before the first world: the map without one loses the device on lavapipe.
    if (creatorOpen || buildScreen.active || !worldShown || first?.covers) {
      if (ui) ui.shown = false;
      return;
    }
    first?.frame(now);
    overlay.record(frameMs, now);
    if (viewParams.renderScale === 'auto' && pinnedScale === null) {
      const scale = renderScale.record(frameMs, now);
      if (scale !== null) applyRenderScale(scale, now);
    }
    if (
      atmosphere.autoQuality &&
      viewParams.mode !== 'map' &&
      globe.terrainReady &&
      !crowdTest?.running
    ) {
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
    // A card holds the clock and the character (WP-2.125a), and so does the main window.
    if (!challenge.play.holding && !reads) gameTime += dt * timeParams.rate;
    if (bench) {
      if (globe.terrainReady && shown) bench.start(now);
      bench.beforeFrame(now, frameMs);
    }
    globe.gameTime = gameTime;
    globe.paused = timeParams.rate === 0 || reads;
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
      viewParams.mode === 'walk'
        ? walker.body.swimming
          ? 'swim'
          : 'ground'
        : viewParams.mode === 'fly'
          ? 'freeCamera'
          : 'ui',
    );
    // Under the first screen the map is drawn for the globe's picture alone.
    if (first?.visible) intent.pressed.clear();
    if (viewParams.mode !== 'map') walk.events?.update(gameTime, eventPlace());
    // The touch controls' (WP-2.125a); their first button opens the map.
    const fingers = touch?.take() ?? null;
    if (touch) touch.visible = viewParams.mode === 'walk' && !challenge.play.holding;
    if (fingers?.reset && viewParams.mode === 'walk') setMode('map');
    if (flyTouch) flyTouch.visible = viewParams.mode === 'fly' && !bench;
    touchMenu?.show(challenge.play.holding || bench ? 'map' : viewParams.mode);
    if (touch && viewParams.mode === 'map') panel.el.hidden = true;
    if (intent.pressed.has('freeCamera') && globe.terrainReady) {
      if (viewParams.mode === 'walk') {
        if (!fair()) setMode('fly');
      } else if (viewParams.mode === 'fly' && !free.returning) returnToCharacter();
    } else if (first && viewParams.mode === 'map') {
      if (intent.pressed.has('map') || intent.pressed.has('clearTarget')) {
        setMode('walk');
        intent.pressed.clear();
      }
    } else if (intent.pressed.has('map')) {
      setMode('map');
      first?.show('map');
    }
    if (intent.pressed.has('places') && !fair()) panel.toggle();
    const arriving = first?.arrival.covers ?? false;
    if (ui) ui.shown = viewParams.mode === 'walk' && !challenge.play.holding && !arriving;
    if (first?.menu.open) {
      if (intent.pressed.has('clearTarget')) first.menu.open = false;
    } else if (viewParams.mode === 'walk') {
      if (first && ui?.idle && intent.pressed.has('clearTarget')) first.menu.open = true;
      ui?.act(intent.pressed);
    }
    reads = ui?.reading === true || notes.open || first?.menu.open === true;
    if (reads) input.halt();
    if (viewParams.mode !== 'walk' || reads) actionMenu.open = false;
    else if (intent.pressed.has('actionMenu') || fingers?.actions) actionMenu.toggle();
    else if (intent.pressed.has('drawWeapon')) hero.toggleWeapon();
    if (intent.pressed.has('playerLight')) playerLight.toggle();
    // The orientation HUD (WP-2.100): H toggles it in both the walk and the free camera;
    // P copies the view block everywhere (below, in each mode's branch).
    if (intent.pressed.has('hud')) {
      if (touch && hud.resting && !hudOnTouch) hudOnTouch = true;
      else hud.toggle();
    }
    // Under a card, and where the walk's touch controls stand, the HUD rests (WP-2.125a).
    hud.resting =
      viewParams.mode !== 'map' &&
      ((viewParams.mode === 'walk' && challenge.play.holding) || (touch !== null && !hudOnTouch));
    if (viewParams.mode === 'fly' && !bench) {
      if (free.returning) {
        if (free.updateGlide(dt)) setMode('walk');
      } else {
        const ev = free.apply(intent, radPerPixel(), dt, flyTouch ? flyStick : null);
        if (ev.teleport) standUnderCamera();
        if (ev.copy) copyTheView();
      }
      freeLine.textContent = touch ? free.briefStatus() : free.status();
    }
    walkedTime = reads ? 0 : Math.min(dt, walkSteps.dt * walkSteps.maxSteps);
    if (viewParams.mode === 'walk' && !document.hidden) heroes.keeper.play(Math.min(dt, 1));
    /** Whether the hero waits for the ground, under the cover or before the first tiles. */
    let standing = false;
    if (viewParams.mode === 'walk') {
      const w = walker.input;
      const led = fight?.pursuing.now != null;
      // The camera's follow is the debug panel's and F8's (D-097), kept in the browser.
      controls.follow = viewParams.cameraFollow;
      const steer = controls.frame(
        reads ? stillOf(intent) : intent,
        {
          dt,
          radPerPixel: radPerPixel(),
          orbiting: input.orbiting || (led && input.dragging),
          touch: fingers,
          still: challenge.play.still,
          led,
        },
        walker,
        globe.chase,
      );
      w.forward = steer.forward;
      w.right = steer.sidestep;
      w.turn = steer.turn;
      w.run = steer.run;
      if (steer.jump) w.jump = true;
      if (reads) fight?.pursuing.end();
      fight?.steer(dt, steer, intent.pressed);
      fight?.take(reads ? new Set() : intent.pressed, reads ? [] : steer.picks);
      if (intent.pressed.has('copyView')) copyTheView();
      if (steer.followChanged) {
        viewParams.cameraFollow = steer.followChanged;
        storeFollow(viewParams.cameraFollow);
        notice(
          viewParams.cameraFollow === 'never'
            ? 'Camera snapback off'
            : 'Camera snapback on: it swings back behind as you move',
        );
      }
      // Under the cover, while the paths of the place are laid, the character stands (WP-2.174b).
      const covered = engine.trailFollower?.covered ?? false;
      standing = walk.waiting(walker, now / 1000, covered) || covered;
      first?.arrival.frame(now, { standing, pending: globe.terrain.stats.pending });
      standing ||= first?.arrival.covers ?? false;
      if (standing) {
        walkSteps.reset();
        walkedTime = 0;
        hero.snap();
      } else if (!challenge.play.holding && !reads)
        for (let n = walkSteps.advance(dt); n > 0; n--) {
          walker.step(walkSteps.dt);
          if (walker.body.landed) challenge.play.landed(walker.body.landed);
          trouble?.watch(walker.body, walkSteps.dt, gameTime);
        }
      walker.pose(walkSteps.alpha, globe.chase.target);
      raiseTarget();
    }
    if (fight) fight.paused = viewParams.mode === 'map' || reads || arriving;
    if (shown && walked)
      challenge.frame(
        dt,
        gameTime,
        { spot: walker.spot, feet: standHeight(), eye: hero.body.eye },
        headingOf(globe.chase.eye, globe.chase.forward),
        viewParams.mode === 'walk',
      );
    // The challenge has its own words over the world.
    levels.frame(
      dt,
      viewParams.mode === 'walk' && !standing && !challenge.play.attempt ? walker.spot : null,
    );
    if (viewParams.mode !== 'map') {
      globe.beforeDraw = (eye) => {
        heroPose.heading = walker.renderHeading;
        heroPose.height = walker.renderGround;
        heroView.eye = eye;
        heroView.forward = globe.chase.forward;
        heroView.follows = viewParams.mode === 'walk';
        heroView.target = fight?.looksAt ?? null;
        hero.update(walker.body, heroPose, heroView, walkedTime);
        fight?.place(eye);
        if (hero.figure) {
          editsView?.update(eye, now);
          return;
        }
        figure.place(walker, eye);
        // A swimmer at sea hangs in the water; the walker's figure stands on the sea's level.
        const under = walker.renderGround - walker.renderBase;
        if (under < 0) {
          const up = walker.renderSpot;
          const p = figure.group.position;
          p.set(p.x + up.x * under, p.y + up.y * under, p.z + up.z * under);
        }
        editsView?.update(eye, now);
      };
      if (waterSurface) {
        const figures = globe.beforeDraw;
        globe.beforeDraw = (eye) => {
          figures(eye);
          waterSurface.update(eye);
          if (dev) reportWater(waterSurface);
        };
      } else {
        // No surface of its own over the painted sea: the paint follows the tide, as the walk does.
        const figures = globe.beforeDraw;
        globe.beforeDraw = (eye) => {
          figures(eye);
          globe.paintTide(eye);
        };
      }
      if (waterMist) {
        const placed = globe.beforeDraw;
        globe.beforeDraw = (eye) => {
          placed(eye);
          waterMist.update(eye);
        };
      }
    } else globe.beforeDraw = null;
    if (viewParams.mode === 'map') {
      // The view's mark follows its camera or the walker (redrawn only when it moves).
      const v = viewOnMap();
      map.setHere(v?.dir ?? null, v?.heading);
      map.render(dt);
      if (wasOnMap && shown) mapPace.frame(frameMs, performance.now() - began);
      wasOnMap = true;
    } else {
      wasOnMap = false;
      carryLight(dt);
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
    fight?.after(globe.chase.eye, viewParams.mode === 'walk' && !challenge.play.holding);
    if (ui && viewParams.mode === 'walk') {
      ui.frame(
        {
          eye: globe.chase.eye,
          spot: walker.spot,
          wet: walker.body.swimming,
          area: levels.area,
          goal: challenge.goal,
          sky,
        },
        globe.chase.forward,
        now,
      );
    }
    visit.frame();
    drawn?.();
    notes.drawn();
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
    timeParams.date = dateWords(gameTime, lon, orbitParams, calendar);
    if (now - lastClockText > 200) {
      lastClockText = now;
      if (!help.hidden) showClock();
      if (viewParams.mode === 'walk') here.copy(walker.spot);
      else if (viewParams.mode === 'fly') here.copy(globe.observer.spot);
      else latLonToDirection(map.orbit.lat, map.orbit.lon, here);
      timeParams.weather = weatherLine(weather?.ready ? weather : null, here, gameTime);
      sky =
        weather?.ready && viewParams.mode === 'walk'
          ? skyAt(
              here,
              weather.report(here, gameTime),
              weather.wind(here, 10, gameTime),
              gameTime,
              orbitParams,
              calendar,
            )
          : null;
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
    testCrowd(now, frameMs, performance.now() - began);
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
