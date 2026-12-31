/**
 * Opening a world (WP-2.136, P-049 Section 1, D-788): the assembly that the app's shell did
 * itself until WP-2.136, moved into the engine as it was. From the browser's world cache, or
 * generated: the coarse pass and its graph in the worker, the global pass (GPU detail and
 * erosion here, drainage and rivers in the worker), the named relief on the final grid, the river
 * index, the sited wonders and the tile synthesizer, every road and path aligned by a worker
 * pool, the terraces, the one height function's edits (corridors, berms, mouths, bores,
 * interiors, layer 0's samples), the tunnel portals' seams, the settle pass, the build's cheap
 * checks, the timing report and the cache. A game calls it once per world; `Engine.openWorld`
 * calls it and shows the world in the view and the map. The trails up the peaks are laid later, on
 * demand (`OpenedWorld.trails`, WP-2.124a).
 *
 * The order, the stages and their timings are the shell's of WP-2.116 exactly; the hooks are
 * where the shell drew its build screen, its status line and its scenes.
 */
import { EARTHEN_BY_DEFAULT } from '../settlements/grown/dryLands';
import { DEG } from '../../core/units';
import { latLonToDirection } from '../../core/coords';
import type { Vec3d } from '../../core/vec3d';
import { tileKeyString } from '../../core/tiles';
import type { TileKey } from '../../core/tiles';
import { GpuTally } from '../gpu/gpuContext';
import type { GpuContext } from '../gpu/gpuContext';
import {
  LANDFORM_STAMPS_GENERATOR_21,
  MAX_BAKED_LEVEL,
  MICRO_RELIEF_GENERATOR_20,
  TileSynthesizer,
  tileSettlements,
  warmTileKernels,
} from '../gpu/tileSynth';
import { prepareExact, releaseExact } from '../gpu/exact/exactKernel';
import type { ExactMode } from '../gpu/exact/exactLib';
import { tileWonders } from '../gpu/tileWonders';
import type { RiverIndex } from '../riverIndex';
import type { BuiltDam } from '../water/dams';
import { damWalls } from '../water/damWalls';
import { waterInputOf } from '../water/waterIndex';
import type { WaterIndex } from '../water/waterIndex';
import { stampLayout } from '../graph/landforms';
import type { WaterFeature } from '../water/features';
import { waterOnGraph } from '../water/onGraph';
import { riverFingerprint } from '../water/fingerprint';
import type { PackedGround, UnpackedGround } from '../water/packedWater';
import { riverTerrain, waterVersion } from '../water/worldRivers';
import { finalReliefOf, peaksOnTiles, topsOfPeaks } from '../geography/finalRelief';
import type { PeakTops } from '../geography/finalRelief';
import type { WorldGiven } from '../graph/given';
import { nameZones } from '../names/country';
import { pairGround, peakTrails } from '../graph/peakTrails';
import type { WorldGraph } from '../graph/graph';
import { DRAWN_GROUND, DrawnGround } from '../water/drawnGround';
import { zoneSettlements } from '../zones';
import { RockFunction } from '../geology/rockAt';
import { buildRockMap } from '../geology/rockMap';
import { buildGlobalWorld, GlobalPassCancelled, restoreGlobalWorld } from '../globalPipeline';
import type { GlobalWorld } from '../globalPipeline';
import type { PlanetParams } from '../params';
import { GENERATOR_VERSION, worldKey } from '../worldStore';
import type { StoredWorld, WorldStore } from '../worldStore';
import {
  coarsePhase,
  FINISH_LAP_STAGE,
  formatTimingReport,
  globalPhase,
  kernelLine,
  mainThreadPhase,
  PartLaps,
  riverLine,
  timingReport,
} from '../timingReport';
import type { BigForms } from '../forms/bigForms';
import { bigFormsLine, worldBigForms } from '../forms/worldForms';
import type { RiverMark, TimingPhase } from '../timingReport';
import type { StageTiming, World } from '../pipeline';
import type { GraphWorld } from '../worldBuild';
import {
  ALIGNMENT_VERSION,
  alignmentCorridors,
  alignmentStats,
  matchBridges,
  mouthTerraform,
  packAlignments,
} from '../networks/alignments';
import type { Alignments } from '../networks/alignments';
import { ORGANIC_SWITCHES, organicSwitches } from '../networks/organicRoads';
import type { OrganicSwitches } from '../networks/organicRoads';
import { alignmentBerms, bermLine, bermsWanted } from '../networks/berms';
import type { BermEdit } from '../networks/berms';
import { checkLines, editsChecksBeside } from '../networks/worldChecks';
import type { CheckRow } from '../networks/worldChecks';
import { AlignmentCancelled, buildAlignments, isFirst } from '../networks/build';
import { NETWORK } from '../networks/link';
import type { AlignedLink, LinkTask, Network } from '../networks/link';
import { LinkClock } from '../networks/linkClock';
import { linkTasks } from '../networks/tasks';
import { oldWaysBetweenFrames, OLD_WAYS, placedPiece } from '../networks/oldWays';
import type { EndAt, OldWay, OldWayPiece } from '../networks/oldWays';
import { PathLayer } from '../networks/pathLayer';
import { TaskRiverLookup } from '../networks/riverCrossings';
import { drawnTileOf } from '../networks/fineGround';
import type { DrawnTile } from '../networks/fineGround';
import { Calls } from '../networks/tileCache';
import { groundCover } from '../networks/tileHeights';
import { globalMapSampler, RETAIN, terrainEditsFor, WONDER_SITE_RADIUS } from '../edits';
import type { SitedWonder, TerraceFlight, TerrainEdits } from '../edits';
import { planWorldTerraces, terraceAvoid, terraceLine, TERRACE_PLAN } from '../farmland';
import { layerZeroCheck, layerZeroLine } from '../edits/checks';
import { DEFORM_SAMPLES, deformSample } from '../edits/deformStress';
import type { DeformSample } from '../edits/deformStress';
import { tunnelInteriors, tunnelRecords, boreHolds, seamHoles } from '../networks/tunnels';
import { bakeSeams, SEAM_BAKE, SeamBakeCancelled } from '../networks/seamBake';
import type { SeamBakeStats, StoredSeams } from '../networks/seamBake';
import { decodeSeams, encodeSeams } from '../edits/seams';
import type { Seam } from '../edits/seams';
import type { PeakTrailLayer } from '../walk/trailLayer';
import { ashoreLine, foundAshore, groundOptions, wondersOn } from './foundAshore';
import { LinkShelf, linkSet } from './linkShelf';
import { saveFirst } from './saveFirst';
import {
  flightsOf,
  formRoadsKey,
  formsOf,
  checksKey,
  groundKey,
  shoresKey,
  storedForms,
  terracesVersion,
} from './storedParts';
import type { StoredGround, StoredRoads, StoredTerraces } from './storedParts';
import { settlementWorld } from '../settlements/fromGraph';
import { shoresOf } from '../settlements/storedShore';
import type { PackedShores } from '../settlements/storedShore';
import { megabytes, olderWorlds, whyGenerated } from './olderWorlds';
import { packSights, SIGHTS_VERSION, unpackSights } from '../geology/storedSights';
import type { SightShelf } from '../geology/storedSights';
import { trailLayerOf } from './worldTrails';
import { AlignmentPool, alignPoolSize } from '../../workers/alignmentPool';
import { StreamWorkers, streamWorkersFor } from '../../workers/streamClient';
import { waterRequest } from '../../workers/waterProtocol';
import { endWaterWorkers, openStoredGround, planInWorker } from '../../workers/waterClient';
import { GenerationCancelled, WorldgenClient } from '../../workers/worldgenClient';
import type { GeneratedWorld, SettleLand } from '../../workers/worldgenClient';

/**
 * The switches of a world's assembly, as the app's URL names them (`worldSwitches`). Every one
 * leaves the world record alone but `align`; the defaults are the engine's.
 */
export interface WorldSwitches {
  /** `?align=0`: no roads aligned (the coarse roads, no corridors). */
  align: boolean;
  /**
   * `?streamWorkers=n`: the workers that make the data tiles' streams beside the roads (at most 8, 0
   * for none: the main thread makes them); null the default (`streamWorkersFor`, WP-2.175).
   */
  streamWorkers: number | null;
  /** `?alignWorkers=n`: the size of the alignment's and the seams' pools (at most 64); null the default (D-085). */
  alignWorkers: number | null;
  /**
   * `?water=0`: the rivers of before the water plan (`world/water/`), without streams and carved
   * valleys. The roads are aligned on the rivers drawn, so the switch aligns a stored world anew.
   */
  water: boolean;
  /** The organic roads' parts (WP-2.104a, D-726): `?organic=`, `?roadWobble=`, `?roadUndulation=`, `?roadCamber=`, `?roadWidth=`. */
  organic: OrganicSwitches;
  /**
   * `?latePaths=0`: the footpaths and game trails are laid before the world opens, not after it
   * (WP-2.174b), as for a host that does not lay them (`OpenWorldOptions.latePaths`).
   */
  latePaths: boolean;
  /** `?trails=0`: no trails up the peaks are laid (WP-2.124a); the pairs stay in the graph. */
  trails: boolean;
  /** `?terraces=0`: no terraces planned (WP-2.64b). */
  terraces: boolean;
  /** `?carve=0`: the roads' banks as plain runs, not carved from the geology record (WP-2.95a). */
  carve: boolean;
  /** `?berms=1`: the roads' berms (WP-2.103; off by default, D-721). */
  berms: boolean;
  /** `?retainingWalls=1`: the retaining walls over the mouths (WP-2.134; off by default, D-745). */
  retainingWalls: boolean;
  /**
   * `?bigForms=1`: the mesa countries (WP-2.155; off until the look is approved). The roads round
   * them are laid once and kept beside the world's own (`StoredRoads`, WP-2.175).
   */
  bigForms: boolean;
  /**
   * Settlements stand in the pack of their style region, the dry lands' in the earthen one and the
   * wet tropics' in the raised-timber one (WP-2.210, WP-2.211, `regionPacks`); `?earthen=0`: in the
   * northern one or the older planner's. Read where the world is shown (`Engine.openWorld`).
   */
  earthen: boolean;
  /**
   * `?trees=grown`: the grown trees in the woods (P-078, WP-2.248c), where the profile has the memory
   * for them; off until they are approved. Read where a world is opened (`Engine.openWorld`), once a page.
   */
  grownTrees: boolean;
  /** `?deform=…&deformAt=lat,lon[&deformHeading=deg]` (WP-2.101b): layer 0's sample records, for review. */
  deform: { kind: DeformSample; at: Vec3d; heading: number } | null;
  /** `?settle=1`: the settle pass over the banks (D-580; off by default). */
  settle: boolean;
  /** `?checks=0` off, any other value on; null with `logChecks` alone, for a developer (WP-2.99, D-1405). */
  checks: boolean | null;
  /** `?dev`: the checks' report to the console as well. */
  logChecks: boolean;
  /** `?benchOff=`: the benchmark's layers off; the tile kernel's switches among them (WP-2.62, WP-2.63). */
  tileOff: readonly string[];
}

/** The switches from a lookup of the app's URL parameters (absent: null). */
export function worldSwitches(get: (name: string) => string | null): WorldSwitches {
  const hands = get('streamWorkers');
  const wanted = Math.floor(Number(get('alignWorkers')));
  const kind = get('deform');
  const at = (get('deformAt') ?? '').split(',').map(Number);
  const deform =
    kind &&
    (DEFORM_SAMPLES as readonly string[]).includes(kind) &&
    at.length === 2 &&
    at.every(Number.isFinite)
      ? {
          kind: kind as DeformSample,
          at: latLonToDirection(at[0]! * DEG, at[1]! * DEG),
          heading: Number(get('deformHeading') ?? 0) * DEG,
        }
      : null;
  const checks = get('checks');
  return {
    align: get('align') !== '0',
    streamWorkers: hands === null ? null : Math.max(0, Math.min(Math.floor(Number(hands)) || 0, 8)),
    alignWorkers: wanted >= 1 ? Math.min(wanted, 64) : null,
    water: get('water') !== '0',
    organic: organicSwitches((k) =>
      get(k === 'all' ? 'organic' : 'road' + k[0]!.toUpperCase() + k.slice(1)),
    ),
    latePaths: get('latePaths') !== '0',
    trails: get('trails') !== '0',
    terraces: get('terraces') !== '0',
    carve: get('carve') !== '0',
    berms: bermsWanted(get('berms')),
    retainingWalls: get('retainingWalls') === '1',
    bigForms: get('bigForms') === '1',
    earthen: get('earthen') === null ? EARTHEN_BY_DEFAULT : get('earthen') !== '0',
    grownTrees: get('trees') === 'grown',
    deform,
    settle: get('settle') === '1',
    checks: checks === null ? null : checks !== '0',
    logChecks: get('dev') !== null,
    tileOff: (get('benchOff') ?? '').split(',').map((n) => n.trim()),
  };
}

/** A report of the build, for a panel or the console: a title and its lines. */
export interface WorldReport {
  title: string;
  text: string;
}

/** The same of a stored world: the plan taken up, and the wait for the kernel that draws the tiles. */
const STORED_GROUND_STAGE = 'water plan (stored), tile kernel';

/** The stage timings: the report and the phases it lists. */
export interface WorldTimings extends WorldReport {
  phases: readonly TimingPhase[];
}

/** A world opened: the record, its terrain's services and the one height function's edits. */
export interface OpenedWorld {
  /** The cache's key (`worldKey`). */
  key: string;
  params: PlanetParams;
  /** The coarse pass's resolution and the global pass's. */
  tectonicN: number;
  globalN: number;
  /** The coarse world (the tectonic pass). */
  tectonic: World;
  /** The world graph and the coarse pass's timings. */
  graphWorld: GraphWorld;
  /** The global pass. */
  global: GlobalWorld;
  /** The river index over the global pass's rivers. */
  riverIndex: RiverIndex;
  /** The water plan's fingerprint, to compare with another machine's; null without a plan. */
  rivers: RiverMark | null;
  /** The water plan behind it, whose small streams are built as tiles ask for them; null without one. */
  water: WaterIndex | null;
  /** The tile synthesizer of the world (GPU). */
  synth: TileSynthesizer;
  /** The chosen wonders, sited on the eroded ground. */
  wonders: SitedWonder[];
  /**
   * Roads and paths aligned on the eroded world; null with `align` off. While `paths` is laying
   * these are the roads alone, and from then on the whole record.
   */
  readonly alignments: Alignments | null;
  /**
   * What lays the footpaths, game trails and tracks (WP-2.174b, WP-2.191a), for the host to pace. A
   * view takes them from it in parts near the place (`TrailFollower`), in a finished world too, for
   * all of a world's are more than the drawing tables hold. Null with `align` off.
   */
  paths: PathLayer | null;
  /**
   * Finds the lines of roads nobody keeps up any more, as the host knows them, and gives what lays
   * them where a player goes (P-079, WP-3.8b). Null with `align` off.
   */
  oldWays: ((ways: readonly OldWay[], endAt: EndAt) => Promise<OldWaysLaid>) | null;
  /** The shore round the settlements laid out in wards, by settlement; null where the kernel is asked. */
  shores: PackedShores | null;
  /** Keeps the sights checked on the tiles with the world; null where they are not this world's usual ones. */
  sights: SightShelf | null;
  /** The one height function's edits, the seams' openings cut and the residual settled. */
  edits: TerrainEdits;
  /** The tunnel portals' seams. */
  seams: readonly Seam[];
  /** The trails up the peaks, laid on demand; null with `trails` off or where none can be laid. */
  trails: PeakTrailLayer | null;
  /** Whether the world came from the cache. */
  fromCache: boolean;
}

/** The old ways of a world: what lays them, and what each link of it (its `line`) is a piece of. */
export interface OldWaysLaid {
  paths: PathLayer;
  pieces: readonly OldWayPiece[];
}

/**
 * The steps of a build in order, for a host that keeps the last one reached (WP-2.153): the cache
 * read, the planet and its graph, the terrain's global pass, the roads, the terraces, the tunnels'
 * seams, the cache write (`saving`, once before the roads and once after the seams), the scenes
 * and the checks. A world from the cache skips what it holds.
 */
export const BUILD_STEPS = [
  'reading',
  'planet',
  'terrain',
  'roads',
  'terraces',
  'seams',
  'saving',
  'scenes',
  'checks',
] as const;
export type BuildStep = (typeof BUILD_STEPS)[number];

/** What `openWorld` needs: the world's parameters, the GPU, the cache and the worker. */
export interface OpenWorldOptions {
  params: PlanetParams;
  /** The coarse pass's resolution. */
  resolution: number;
  /** The global pass's resolution (at least `resolution`). */
  globalResolution: number;
  gpu: GpuContext;
  store: WorldStore;
  worldgen: WorldgenClient;
  /** The assembly's switches; the defaults where absent. */
  switches?: Partial<WorldSwitches>;
  /**
   * What settles the land in the engine's place (P-059): `settle` makes the towns, roads and names
   * out of the land the coarse pass ends its first half with, and `key` names it in the cache, so
   * it must change with anything that would change the answer. The seed decides when absent.
   */
  history?: { key: string; settle: SettleLand };
  /**
   * The host lays the footpaths and game trails after the world is open (`OpenedWorld.paths`), as
   * `Engine.openWorld` does; without it they are laid before.
   */
  latePaths?: boolean;
  /** Dams the world's peoples have built (`water/dams.ts`): the plan makes their lakes, the edits their walls. */
  dams?: readonly BuiltDam[];
  /** The build screen's and the reports' title (`World <seed>`). */
  label?: string;
  /**
   * The settle pass (WP-2.94b part 3, D-578), a kernel of the renderer's that the façade passes
   * in (`settleBanks` in `/render`): run when `switches.settle` is on and roads are aligned.
   */
  settle?: (input: SettleInput) => Promise<void>;
  /** Whether the caller gave up on this world: the build stops at its next stage and returns null. */
  cancelled?: () => boolean;
  /** The build's phases, named for a progress screen; called again when the world is in the cache. */
  onBegin?: (title: string, phases: string[]) => void;
  /** A stage's progress (0 to 1) in a phase (−1: none) with its note. */
  onProgress?: (stage: string, f: number, phase: number, note: string) => void;
  /** A phase done, with its summary. */
  onPhaseDone?: (phase: number, note: string) => void;
  /** A step of the build begins (`BUILD_STEPS`), before any of its work. */
  onStep?: (step: BuildStep) => void;
  /** The coarse world, as soon as it exists (from the cache or the worker): show it. */
  onCoarse?: (world: World) => void;
  /**
   * The world opened, before its checks: show it (timed as the build's scenes stage). `part` is
   * told each part as it starts, for the report's row of it.
   */
  show?: (world: OpenedWorld, part: (name: string) => void) => void;
  /** The checks' report: null when they start or are off, the report when the worker answers. */
  onChecks?: (report: WorldReport | null) => void;
  /** The build finished: from the cache or generated, in `ms` since the call. */
  onDone?: (done: { fromCache: boolean; ms: number }) => void;
  /** The stage timings' report (also written to the console). */
  onTimings?: (report: WorldTimings) => void;
}

/** What the settle pass reads. */
export interface SettleInput {
  edits: TerrainEdits;
  synth: TileSynthesizer;
  alignments: Alignments;
  params: PlanetParams;
}

/** Whether `err` is a build given up on (the worker, the global pass, the roads or the seams). */
export function buildCancelled(err: unknown): boolean {
  return (
    err instanceof GenerationCancelled ||
    err instanceof GlobalPassCancelled ||
    err instanceof AlignmentCancelled ||
    err instanceof SeamBakeCancelled
  );
}

/** Ends the workers of every alignment pool and water plan still running (the page closing, D-642). */
export function endAlignmentWorkers(): void {
  AlignmentPool.disposeAll();
  StreamWorkers.endAll();
  endWaterWorkers();
}

/** Whether the roads' ground is the default's; a record tells its wobble itself. */
const organicUsual = (organic: OrganicSwitches): boolean =>
  (['undulation', 'camber', 'width'] as const).every((k) => organic[k] === ORGANIC_SWITCHES[k]);

/**
 * Whether the ground is the one every visit has, for which trails are stored (WP-2.124a): not where a
 * switch or one of the `dams` changed it. The trails round the big forms have a place of their own.
 */
export const usualGround = (sw: WorldSwitches, dams = 0): boolean =>
  organicUsual(sw.organic) &&
  sw.carve &&
  sw.terraces &&
  !sw.berms &&
  !sw.retainingWalls &&
  !tileTuningOff(sw.tileOff) &&
  dams === 0;

/**
 * Starts the kernels of a world of this size compiling before it is opened (WP-2.175): the one that
 * draws the tiles, which every world needs, and then, for a `fresh` world, those that read its bare
 * ground. A world opened later takes them as they are, ready or on their way.
 */
export function warmWorldKernels(
  gpu: GpuContext,
  world: Required<Pick<OpenWorldOptions, 'params' | 'resolution' | 'globalResolution'>>,
  { fresh = false, switches = {} }: { fresh?: boolean; switches?: Partial<WorldSwitches> } = {},
): Promise<void> {
  if (switches.water === false) return Promise.resolve();
  const { radius, reliefScale } = world.params;
  const size = { n: world.globalResolution, radius, reliefScale, geologyN: world.resolution };
  const off = tileTuningOff(switches.tileOff ?? []);
  const drawing = warmTileKernels(gpu, size, { bare: [], drawing: true, after: null }, off);
  if (!fresh) return drawing;
  const bare = [MAX_BAKED_LEVEL, DRAWN_GROUND.level];
  return warmTileKernels(gpu, size, { bare, drawing: false, after: drawing }, off);
}

/** The tile kernel's switches among the benchmark's ?benchOff layers (WP-2.62, WP-2.63). */
function tileTuningOff(off: readonly string[]) {
  if (!off.includes('microRelief') && !off.includes('stamps')) return undefined;
  return {
    ...(off.includes('microRelief') ? MICRO_RELIEF_GENERATOR_20 : {}),
    ...(off.includes('stamps') ? LANDFORM_STAMPS_GENERATOR_21 : {}),
  };
}

/** A stored ground, opened (`StoredGround`). */
type OpenedGround = UnpackedGround & Pick<StoredGround, 'kernels'>;

/** The share of the terrain phase's bar that goes to the global pass; the rest is the water plan's. */
const BEFORE_WATER = 0.8;

type Terrain = {
  riverIndex: RiverIndex;
  places: readonly WaterFeature[];
  /** The rivers' version (`WorldRivers`), which a stored alignment must match. */
  water: number;
  synth: TileSynthesizer;
  wonders: SitedWonder[];
  /** The water plan whose streams the build lets go between its batches; null without one. */
  plan: WaterIndex | null;
  mark: RiverMark | null;
  /** The drawn ground before the water, which the peaks' pairs read; null without a plan. */
  drawn: DrawnGround | null;
  global: GlobalWorld;
  /** The big forms its tiles carry (`?bigForms=1`). */
  forms: BigForms | null;
  /** The named peaks' tops, found beside the plan of a fresh world; null where they still have to be. */
  tops: PeakTops | null;
};

/**
 * The most segments of small streams the build holds between two batches of tiles (14 MB): about
 * fourteen data tiles' worth. A batch of eight then fits in the room the first streams make.
 */
export const BUILD_STREAMS = 65_536;
/**
 * What the roads' and the terraces' tiles keep of the streams let go between batches, for each of
 * the pool's workers (bytes): 128 MB with eight, 32 MB with the two of a phone (`buildWorkers`).
 */
const STREAMS_KEPT = 16e6;
/** Data tiles per call for the terraces. */
const TERRACE_TILES = 8;

/** The links of a world whose roads are in `roads`: the roads, the footpaths and game trails, the tracks. */
const allTasks = (graph: WorldGraph, radius: number, roads: Alignments): LinkTask[] =>
  linkTasks(graph, radius, { paths: true, tracks: roads });

/** A stored record with the world's tasks; null where it is not the first of them, the roads at least. */
function firstOf(
  graph: WorldGraph,
  radius: number,
  record: Alignments,
): { record: Alignments; tasks: LinkTask[] } | null {
  const roads = linkTasks(graph, radius);
  if (record.count < roads.length) return null;
  const tasks = allTasks(graph, radius, record);
  return isFirst(record, tasks) ? { record, tasks } : null;
}

/**
 * Builds or loads the world of `options.params`: from the cache when it holds it, else generated.
 * Resolves to the world once shown and checked, or null when `cancelled` turned true; throws
 * when the build fails, or when a stage was cancelled mid-way (`buildCancelled`).
 */
export async function openWorld(options: OpenWorldOptions): Promise<OpenedWorld | null> {
  const t0 = performance.now();
  const sw: WorldSwitches = { ...worldSwitches(() => null), ...options.switches };
  const { params, gpu, store, worldgen } = options;
  const cancelled = options.cancelled ?? (() => false);
  const label = options.label ?? `World ${String(params.seed)}`;
  const resolution = options.resolution;
  const globalN = Math.max(options.globalResolution, resolution);
  const organic = sw.organic;
  const status = (stage: string, f: number, phase = -1, note = stage) => {
    if (cancelled()) return;
    options.onProgress?.(stage, f, phase, note);
  };
  /** Tells of the water plan, the last part of phase `phase`, which stands at `from` before it. */
  const planning = (phase: number, from: number) => {
    const note = 'planning the rivers, streams and lakes';
    status(note, from, phase);
    return (stage: string, share: number) =>
      status(`${note} (${stage} done)`, from + (1 - from) * share, phase, note);
  };
  const step = (s: BuildStep) => options.onStep?.(s);
  const phaseDone = (phase: number, note: string) => options.onPhaseDone?.(phase, note);

  /** The phases of the roads and the paths laid in this visit, for the report (`LinkClock`). */
  let aligned: TimingPhase[] = [];
  /** The links stored as they were laid; null where none were. */
  let links: LinkShelf | null = null;
  /** Lays the paths and gives them to the view; null with no roads aligned. */
  let paths: PathLayer | null = null;
  /** Lays old ways over the same ground, by workers of their own. */
  let laterLayer: ((pieces: readonly OldWayPiece[], endAt: EndAt) => PathLayer) | null = null;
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
                stage: 'waiting for the workers alone',
                ms: Math.max(0, seamStats.ms - seamStats.synthMs),
              },
            ],
            beside: [
              { stage: 'tracing', ms: seamStats.workerMs },
              { stage: 'of it, the slowest portal', ms: seamStats.slowestMs },
            ],
            totalMs: seamStats.ms,
          },
        ]
      : [];
  /** The berms of the last edits built (`?berms=1`), for the checks. */
  let lastBerms: readonly BermEdit[] | null = null;
  const recordTimings = (title: string, { mark }: Terrain, phases: TimingPhase[]) => {
    const text =
      (mark ? `${riverLine(mark)}\n${kernelLine(gpu.tally)}\n` : '') +
      formatTimingReport(timingReport(phases));
    const layer = paths;
    // What is laid after the opening is told as it stands when the report is read.
    options.onTimings?.({
      title,
      phases,
      get text() {
        return layer ? `${text}\n\n${layer.report()}` : text;
      },
    });
    console.info(`${title}\n${text}`);
  };

  /** The river index, the sited wonders and the tile synthesizer of a global world. The
   * tectonic world lends its climate maps' prevailing wind to the tree line's shelter. The water
   * plan is made in a worker; `planning` hears how far it is (0 to 1). The graph takes the plan's
   * places and widths (`waterOnGraph`). A `fresh` world's settlements first come ashore
   * (`foundAshore`); a stored one's graph has them there. */
  const terrainOf = async (
    global: GlobalWorld,
    params: PlanetParams,
    gw: GraphWorld,
    tectonic: World,
    planning: (stage: string, share: number) => void,
    fresh: boolean,
    /** The ground and the plan the cache had, and the forms. */
    kept: { ground: OpenedGround | null; forms: BigForms | null } = { ground: null, forms: null },
  ): Promise<Terrain> => {
    if (fresh) {
      const t = performance.now();
      const found = await timedWait('settlements ashore', () =>
        foundAshore(gw.graph, global, tectonic, params),
      );
      console.info(ashoreLine(found, performance.now() - t));
    }
    const settlements = tileSettlements(gw.graph.settlements);
    const wonders = wondersOn(gw.graph, global, params.radius);
    const make = (index: RiverIndex, water: 'planned' | undefined) =>
      new TileSynthesizer(global.grid, {
        ...groundOptions(global, tectonic, params),
        index,
        water,
        wonders: tileWonders(wonders),
        settlements,
        // The benchmark's ?benchOff=microRelief (WP-2.62): the tiles without the relief at 50
        // to 500 m, as generator 20 drew them; ?benchOff=stamps (WP-2.63): without the landform
        // stamps, as generator 21 drew them (the tile kernel's switches, BENCH_LAYERS).
        tuning: tileTuningOff(sw.tileOff),
      });
    const { ground } = kept;
    let print = ground?.print ?? null;
    let tops: Promise<PeakTops> | null = null;
    const rivers = await timedWait(
      ground ? STORED_GROUND_STAGE : 'drawn ground, water plan, tile kernel',
      () =>
        riverTerrain(global, params, make, {
          planned: sw.water,
          settlements,
          dams: options.dams,
          kept: ground ? () => new DrawnGround(ground.tiles) : undefined,
          // Nothing of a stored world waits for the tiles before its scenes do.
          soon: ground !== null,
          elsewhere: async (input, wanted) =>
            ground?.water ??
            planInWorker(
              input,
              wanted,
              cancelled,
              (p) => {
                print = p;
              },
              keepsGround
                ? { when: inTurn ? 'before' : 'after', packed: (p) => packing.resolve(p) }
                : undefined,
            ),
          onStage: planning,
          // The GPU has nothing to do while the plan is made.
          onGround: (synth) => {
            // The big forms change the ground after the plan.
            if (!fresh || sw.bigForms) return;
            tops = topsOfPeaks(gw.graph, synth, params.radius);
            tops.catch(() => undefined);
          },
        }),
    ).catch(async (err: unknown) => {
      // Nothing may still read the ground when the caller lets it go.
      await tops?.catch(() => undefined);
      throw err;
    });
    const forms = sw.bigForms
      ? (kept.forms ??
        (await timedWait('the big forms', () =>
          worldBigForms({
            params,
            global,
            graph: gw.graph,
            index: rivers.index,
            synth: rivers.synth,
          }),
        )))
      : null;
    if (forms) {
      await rivers.synth.setForms(forms);
      console.info(bigFormsLine(forms));
    }
    const mark: RiverMark | null = rivers.water && {
      print: print ?? riverFingerprint(rivers.water),
      generator: GENERATOR_VERSION,
      gridN: global.n,
      kernels: ground?.kernels ?? (await prepareExact(gpu)),
    };
    if (mark) console.info(riverLine(mark));
    timed('the water on the graph', () =>
      waterOnGraph(gw.graph, rivers.water, tectonic.maps.discharge),
    );
    return {
      riverIndex: rivers.index,
      water: rivers.version,
      places: rivers.water?.places ?? [],
      synth: rivers.synth,
      wonders,
      plan: rivers.water,
      mark,
      global,
      drawn: rivers.drawn,
      forms,
      tops: await timedWait('named peaks: what the plan did not cover', async () => tops),
    };
  };
  /**
   * Has the streams of the data tiles made by workers from now on, for the roads and the terraces
   * (`TileSynthesizer.maker`); `endStreams` ends them.
   */
  const startStreams = (params: PlanetParams, terrain: Terrain): void => {
    const count = sw.streamWorkers ?? streamWorkersFor(sw.alignWorkers ?? alignPoolSize());
    const { synth, plan, global } = terrain;
    if (count === 0 || synth.maker || !plan?.source.streams) return;
    // The plan is told before its first stream.
    plan.trimStreams();
    const { dams } = options;
    const { input, ground } = waterRequest(
      waterInputOf(global, params, { drawn: terrain.drawn, dams }),
      {},
    );
    const layout = stampLayout(params.seed, global.n, params.radius);
    synth.maker = StreamWorkers.start(
      {
        ...{ input, ground, options: {}, water: plan.finished() },
        stamps: synth.stampGates && { layout, gates: synth.stampGates },
        segments: BUILD_STREAMS,
        bytes: streamsKept / count,
      },
      count,
    );
  };
  const endStreams = ({ synth }: Terrain): void => {
    const made = synth.maker as StreamWorkers | null;
    if (made) console.info(made.line());
    made?.dispose();
    synth.maker = null;
  };
  /**
   * Every road aligned over the drawn ground of the level-6 data tiles (WP-2.112) by a worker pool,
   * or the `stored` ones; then the paths and the tracks over level-5 tiles (`PathLayer`): now, or by
   * the host once the world is open (`latePaths`), and the record is the one there is. The layer is
   * the host's either way, for the view takes the paths from it in parts. ?align=0 skips it all.
   */
  const alignNetworks = async (
    gw: GraphWorld,
    params: PlanetParams,
    terrain: Terrain,
    phase: number,
    kept: { record: Alignments; tasks: LinkTask[] } | null = null,
  ): Promise<Alignments | null> => {
    if (!sw.align) {
      phaseDone(phase, 'skipped (align=0): coarse roads, no corridors');
      return null;
    }
    const late = sw.latePaths && options.latePaths === true;
    const stored = kept?.record ?? null;
    /** Every link is stored with the world. */
    const finished = kept !== null && kept.record.count === kept.tasks.length;
    if (!finished && (!stored || !late)) step('roads');
    if (!finished) await tilesReady(terrain);
    const roadTasks = linkTasks(gw.graph, params.radius);
    // What an earlier visit laid before it ended. Not where a switch changed the ground laid on.
    const shelf =
      finished || tileTuningOff(sw.tileOff)
        ? null
        : new LinkShelf(
            store,
            linkSet({
              world: roadsKey,
              alignment: ALIGNMENT_VERSION,
              wobble: organic.wobble,
              water: terrain.water,
            }),
          );
    links = shelf;
    const found = shelf
      ? await timedWait('links of an earlier visit (cache read)', () => shelf.restore())
      : [];
    if (cancelled()) return null;
    // ?alignWorkers=n sets the pool's size, for measuring (WP-1.5); the default caps it at 8 (D-085).
    const pools: AlignmentPool[] = [];
    const poolOf = (size = sw.alignWorkers ?? undefined) => {
      const pool = new AlignmentPool(params.radius, params.seed, size);
      pool.wobble = organic.wobble;
      pools.push(pool);
      return pool;
    };
    const rivers = new TaskRiverLookup(terrain.riverIndex, params.radius);
    const clock = new LinkClock();
    const partOf = (l: { network: Network }) =>
      l.network === NETWORK.Road ? clock.roads : clock.paths;
    for (const l of found) partOf(l).kept++;
    const generate = (keys: TileKey[], streams = true) =>
      clock.ground(() => terrain.synth.generate(keys, streams));
    const synthesize = async (keys: TileKey[]) => {
      const byKey = new Map(
        // Level-5 tiles hold no streams; the tracks' level-6 tiles do without.
        (await generate(keys, false)).map((t) => [
          tileKeyString(t.key),
          { height: t.height, cover: groundCover(t.material) },
        ]),
      );
      return keys.map((k) => byKey.get(tileKeyString(k))!);
    };
    const onLink = (l: AlignedLink) => {
      partOf(l).laid++;
      shelf?.keep(l);
    };
    /** The share of the phase's bar the roads take. */
    const share = late ? 1 : 0.7;
    const roadsOf = async (): Promise<Alignments> => {
      const pool = poolOf();
      startStreams(params, terrain);
      try {
        const al = await buildAlignments({
          tasks: roadTasks,
          radius: params.radius,
          workers: pool.size,
          atOnce: terrain.synth.maker?.atOnce,
          kept: found,
          onLink,
          synthesize,
          rivers: (keys) => clock.lookup(() => rivers.of(keys)),
          plan: (task, tiles, rivers) => pool.plan(task, tiles, rivers),
          // The roads' ground: the data tiles under a road's search bands, which it routes over
          // (WP-2.112), and under the plan's points, which the profile reads (WP-2.93a).
          synthesizeGround: async (keys) => {
            terrain.plan?.trimStreams(BUILD_STREAMS, undefined, streamsKept);
            const byKey = new Map(
              (await generate(keys)).map((t) => [tileKeyString(t.key), drawnTileOf(t)]),
            );
            return keys.map((k) => byKey.get(tileKeyString(k))!);
          },
          profile: (plan, tiles) => pool.profile(plan, tiles),
          onProgress: (f, done, total) =>
            status(
              `aligning roads: ${done} of ${total}`,
              share * f,
              phase,
              `aligning ${total} roads`,
            ),
          cancelled,
        });
        al.wobble = pool.wobble;
        al.water = terrain.water;
        if (cancelled()) endStreams(terrain);
        return al;
      } catch (err) {
        endStreams(terrain);
        throw err;
      } finally {
        pool.dispose();
        // The last batch: `keep` waits for it, and a build given up on leaves it to write itself.
        void shelf?.close();
      }
    };
    const first = stored ?? (await roadsOf());
    clock.roadsDone();
    const m = matchBridges(first, { road: gw.graph.bridges });
    const work = () => ({
      planMs: [0, 1, 2].map((n) => pools.reduce((ms, p) => ms + p.planMs[n]!, 0)) as [
        number,
        number,
        number,
      ],
      groundMs: pools.reduce((ms, p) => ms + p.groundMs, 0),
      profileMs: pools.reduce((ms, p) => ms + p.profileMs, 0),
      slowestMs: Math.max(0, ...pools.map((p) => p.slowestMs)),
    });
    const most = pools[0]?.size ?? sw.alignWorkers ?? alignPoolSize();
    const layer = new PathLayer({
      // The roads, the footpaths and game trails (D-582), the tracks (D-1220): one list, one record.
      tasks: kept?.tasks ?? allTasks(gw.graph, params.radius, first),
      record: first,
      radius: params.radius,
      synthesize,
      rivers: (keys) => clock.lookup(() => rivers.of(keys)),
      pool: poolOf,
      most,
      kept: found,
      onLink: (l) => {
        onLink(l);
        if (!late && cancelled()) layer.dispose();
      },
      onRest: () => void shelf?.close(),
    });
    if (!late && !layer.isWhole)
      try {
        await layer.all((done, total) =>
          status(
            `aligning footpaths and tracks: ${done} of ${total}`,
            share + ((1 - share) * done) / total,
            phase,
            `aligning ${total} footpaths and tracks`,
          ),
        );
      } catch (err) {
        if (cancelled()) throw new AlignmentCancelled();
        throw err;
      } finally {
        layer.dispose();
      }
    aligned = finished ? [] : clock.phases(most, work()).slice(stored ? 1 : 0, late ? 1 : 2);
    const al = layer.record;
    const s = alignmentStats(al);
    const follow = layer.isWhole ? '' : `; ${layer.count - layer.done} footpaths and tracks follow`;
    console.info(
      `Alignment: ${s.links} links, ${s.km.toFixed(0)} km in ${(al.ms / 1000).toFixed(1)} s on ` +
        `${most} workers; ${m.crossings} river crossings, ${m.matched} of ${m.networkBridges} bridges matched` +
        (found.length > 0 ? `; ${found.length} links kept from an earlier visit` : '') +
        follow,
    );
    phaseDone(
      phase,
      finished || (stored && late)
        ? `stored with the world${follow}`
        : `${s.links} links, ${s.km.toFixed(0)} km on ${most} workers; ${m.crossings} bridges${follow}`,
    );
    paths = layer;
    laterLayer = (pieces, endAt) =>
      new PathLayer({
        tasks: pieces.map((p) => p.task),
        record: packAlignments([], params.radius, { ms: 0, tiles: 0 }),
        radius: params.radius,
        synthesize,
        rivers: (keys) => rivers.of(keys),
        pool: poolOf,
        most: Math.min(OLD_WAYS.workers, most),
        placed: (task) => placedPiece(pieces[task.line]!, endAt),
        round: OLD_WAYS.round,
      });
    return al;
  };
  /**
   * The terraces' flights (WP-2.64b): the terraced settlements' fields stepped along the contour,
   * planned on the level-6 data tiles round them, or `stored` beside the same roads; `?terraces=0`
   * plans none.
   */
  const terracesOf = async (
    gw: GraphWorld,
    tectonic: World,
    params: PlanetParams,
    terrain: Terrain,
    alignments: Alignments | null,
    stored?: StoredTerraces,
  ): Promise<{ flights: readonly TerraceFlight[]; store: StoredTerraces | null }> => {
    TERRACE_PLAN.enabled = sw.terraces;
    if (!TERRACE_PLAN.enabled) {
      endStreams(terrain);
      return { flights: [], store: null };
    }
    // Another tile kernel gives other ground.
    const usual = !tileTuningOff(sw.tileOff);
    const kept = alignments && usual ? flightsOf(stored, alignments.version) : null;
    if (kept) return { flights: kept, store: stored! };
    step('terraces');
    try {
      await tilesReady(terrain);
      startStreams(params, terrain);
      const plan = await planWorldTerraces({
        graph: gw.graph,
        maps: { ...tectonic.maps, resolution: tectonic.info.resolution },
        radius: params.radius,
        seed: params.seed,
        synthesize: async (keys) => {
          terrain.plan?.trimStreams(BUILD_STREAMS, undefined, streamsKept);
          const calls = new Calls(terrain.synth.maker?.atOnce);
          const parts: Promise<DrawnTile[]>[] = [];
          for (let i = 0; i < keys.length; i += TERRACE_TILES) {
            const part = keys.slice(i, i + TERRACE_TILES);
            parts.push(
              calls.run(async () => (await terrain.synth.generate(part)).map(drawnTileOf)),
            );
          }
          return (await Promise.all(parts)).flat();
        },
        rivers: terrain.riverIndex.segments,
        avoid: terraceAvoid(
          alignments ? mouthTerraform(alignments) : [],
          terrain.wonders.map((w) => ({ dir: w.dir, radius: WONDER_SITE_RADIUS[w.kind] ?? 0 })),
        ),
      });
      console.info(terraceLine(plan));
      const { flights } = plan;
      const store =
        alignments && usual
          ? { version: terracesVersion(), alignment: alignments.version, flights }
          : null;
      return { flights, store };
    } catch (err) {
      console.warn('The terraces could not be planned: the slopes stay as they are', err);
      return { flights: [], store: null };
    } finally {
      // Nothing after the roads and the terraces reads tiles by the thousand.
      endStreams(terrain);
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
    terrain: Terrain,
    alignments: Alignments | null,
    geology: GlobalWorld['geology'],
    terraces: readonly TerraceFlight[] = [],
  ): TerrainEdits => {
    // The roads' and terraces' streams go before anything keeps a list of them.
    terrain.plan?.trimStreams();
    const corridors = alignments
      ? alignmentCorridors(alignments, params.seed, !sw.carve ? null : (geology ?? null), organic)
      : [];
    // The roads' berms (WP-2.103): the spoil of their cuts cast beside them; off by default
    // for their cost (D-721), `?berms=1` draws them.
    const berms =
      alignments && sw.berms
        ? alignmentBerms(alignments, corridors, !sw.carve ? null : (geology ?? null))
        : null;
    if (berms) console.info(bermLine(berms.stats));
    lastBerms = berms?.berms ?? null;
    // The retaining walls over the mouths (WP-2.134, off by default, D-745): `?retainingWalls=1` builds them.
    RETAIN.enabled = sw.retainingWalls;
    // `?deform=stress|push|pinch|page&deformAt=lat,lon[&deformHeading=deg]` (WP-2.101b): layer 0's
    // sample records over the world's ground, for review; no world makes records of its own yet.
    const deform = sw.deform
      ? deformSample(sw.deform.kind, sw.deform.at, params.radius, sw.deform.heading)
      : {};
    const edits = terrainEditsFor({
      radius: params.radius,
      channels: terrain.riverIndex,
      corridors,
      berms: berms?.berms,
      terraces,
      mouths: alignments ? mouthTerraform(alignments) : [],
      bores: alignments ? boreHolds(tunnelRecords(alignments)) : undefined,
      interiors: alignments ? tunnelInteriors(tunnelRecords(alignments), params.radius) : undefined,
      operators: damWalls(terrain.places, params.radius),
      ...deform,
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
   * the build (D-510): the report goes to the console with `?dev` and to `onChecks`. They run
   * with `?dev` or `?checks=1` alone (D-1405): a player's frames have better things to do.
   */
  const checkWorld = async (
    params: PlanetParams,
    terrain: Terrain,
    alignments: Alignments | null,
    edits: TerrainEdits,
    seams: readonly Seam[],
    height: Float32Array,
    n: number,
  ): Promise<void> => {
    options.onChecks?.(null);
    if (!alignments || !(sw.checks ?? sw.logChecks)) return;
    step('checks');
    // An earlier visit's report is this one's: the same record and the same edits (`?checks=1` asks
    // for them again).
    const usual = usualGround(sw, options.dams?.length ?? 0);
    if (usual && sw.checks !== true) {
      const kept = await store.loadChecks(checksKey(roadsKey)).catch(() => null);
      if (cancelled()) return;
      if (kept) {
        const report = {
          title: kept.title,
          text: `${kept.text}\n  (as an earlier visit found it)`,
        };
        options.onChecks?.(report);
        if (sw.logChecks) console.info(`${report.title}\n${report.text}`);
        return;
      }
    }
    const t0 = performance.now();
    const pool = new AlignmentPool(params.radius, params.seed, 1);
    const fromWorker = pool.checks({
      alignments,
      seams: seams.length > 0 ? encodeSeams(seams) : null,
    });
    const handOff = performance.now() - t0;
    let whole = true;
    const fromHere = editsChecksBeside(
      {
        alignments,
        edits,
        channels: terrain.riverIndex.segments,
        base: globalMapSampler(height, n),
        deform: edits.deform,
        berms: lastBerms,
      },
      cancelled,
    ).catch((err: unknown): CheckRow[] => {
      whole = false;
      console.warn('The edits’ checks failed to run', err);
      return [];
    });
    const title = `World ${String(params.seed)}: checks`;
    void Promise.all([fromWorker, fromHere])
      .then(([rows, main]) => {
        // Another world has been asked for meanwhile.
        if (!main) return;
        const lines = checkLines([...rows, ...main]);
        const mainMs = handOff + main.reduce((s, r) => s + r.ms, 0);
        lines.push(
          `  (main thread ${mainMs.toFixed(0)} ms in slices, of it the hand-off to the worker ${handOff.toFixed(0)} ms; ` +
            `all done ${(performance.now() - t0).toFixed(0)} ms after the stage began)`,
        );
        const report = { title, text: lines.join('\n') };
        options.onChecks?.(report);
        if (sw.logChecks) console.info(`${title}\n${report.text}`);
        // One that fails is looked at again at every visit.
        if (usual && whole && [...rows, ...main].every((r) => r.pass))
          store
            .saveChecks({ key: checksKey(roadsKey), world: key, ...report })
            .catch((err: unknown) => console.warn('Could not cache the checks', err));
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
    terrain: Terrain,
    alignments: Alignments | null,
    params: PlanetParams,
  ): Promise<void> => {
    if (!alignments || !sw.settle || !options.settle) return;
    await options.settle({ edits, synth: terrain.synth, alignments, params });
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
    terrain: Terrain,
    edits: TerrainEdits,
    phase: number,
  ): Promise<{ seams: Seam[]; store: StoredSeams | null }> => {
    seamStats = null;
    if (!alignments) {
      phaseDone(phase, 'no roads aligned: no tunnels');
      return { seams: [], store: null };
    }
    const R = params.radius;
    const records = tunnelRecords(alignments);
    // The stored seams were traced on the default edits: other organic switches trace anew.
    const plain =
      !sw.carve ||
      RETAIN.enabled ||
      // The stored seams were traced over the terraces (WP-2.64b): without them, trace anew.
      !TERRACE_PLAN.enabled ||
      !organicUsual(organic);
    let seams: Seam[];
    let store: StoredSeams | null = null;
    if (
      !plain &&
      stored?.version === SEAM_BAKE.version &&
      stored.alignment === alignments.version
    ) {
      seams = decodeSeams(stored.buffer);
      phaseDone(phase, `${seams.length} stored with the world`);
    } else {
      step('seams');
      await tilesReady(terrain);
      const pool = new AlignmentPool(R, params.seed, sw.alignWorkers ?? undefined);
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
          cancelled,
        });
        seams = got.seams;
        seamStats = { ...got.stats, workers: pool.size };
        console.info(
          `Seams: ${got.stats.seams} of ${got.stats.portals} portals in ${(got.stats.ms / 1000).toFixed(1)} s on ` +
            `${pool.size} workers (${(got.stats.workerMs / 1000).toFixed(1)} s summed, ${got.stats.dataTiles} data tiles, ` +
            `${got.stats.missing} ground lookups outside them)`,
        );
        phaseDone(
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
    // The portals' streams go too: the view builds those round the camera.
    terrain.plan?.trimStreams(0, BUILD_STREAMS);
    return { seams, store };
  };
  const opened = (
    tectonic: World,
    global: GlobalWorld,
    graphWorld: GraphWorld,
    terrain: Terrain,
    alignments: Alignments | null,
    edits: TerrainEdits,
    seams: readonly Seam[],
    fromCache: boolean,
    /** Writes the roads' record again with all its paths; null where it is not stored. */
    complete: ((whole: Alignments) => Promise<unknown>) | null,
  ): OpenedWorld => {
    const layer = paths;
    const world: OpenedWorld = {
      key,
      params,
      tectonicN: resolution,
      globalN,
      tectonic,
      graphWorld,
      global,
      riverIndex: terrain.riverIndex,
      rivers: terrain.mark,
      water: terrain.plan,
      synth: terrain.synth,
      wonders: terrain.wonders,
      get alignments() {
        return layer?.record ?? alignments;
      },
      paths: layer,
      oldWays:
        laterLayer &&
        (async (ways, endAt) => {
          const { drainage } = global.finish;
          const land = {
            n: global.n,
            height: global.height,
            discharge: drainage.discharge,
            lakeDepth: drainage.lakeDepth,
          };
          const pieces = await oldWaysBetweenFrames(ways, land, graphWorld.graph, params.radius);
          return { paths: laterLayer!(pieces, endAt), pieces };
        }),
      edits,
      seams,
      trails: null,
      sights: null,
      shores,
      fromCache,
    };
    const usual = usualGround(sw, options.dams?.length ?? 0);
    const sightsKey = `${roadsKey}/sights-${SIGHTS_VERSION}`;
    if (usual && alignments)
      world.sights = {
        load: async () => {
          const got = await store.loadSights(sightsKey);
          return got && unpackSights(got.sights);
        },
        save: async (sights) => {
          await store.saveSights({ key: sightsKey, world: key, sights: packSights(sights) });
        },
      };
    if (sw.trails)
      world.trails = trailLayerOf(world, {
        store: usual ? store : null,
        on: roadsKey,
        laid: layer ? () => layer.partial : undefined,
      });
    if (layer && complete && !layer.isWhole) {
      const shelf = links;
      if (shelf) shelf.of = key;
      void layer.whole.then((whole) => {
        layer.store = async () => {
          layer.store = null;
          await shelf?.close();
          // Where there is no room, the links stay, and the next visit takes them up.
          await complete(whole).catch((err: unknown) =>
            console.warn('Could not cache the finished paths', err),
          );
        };
      });
    }
    return world;
  };

  const { history } = options;
  const key = worldKey(params, resolution, globalN, undefined, history?.key);
  /** Where the roads of this visit are kept: in the world's record, or beside it round the big forms. */
  const water = sw.water ? waterVersion(options.dams) : 0;
  const roadsKey = sw.bigForms ? formRoadsKey(key, water) : key;
  /** Whether the drawn ground and the plan are the ones every visit has, which the cache keeps. */
  const keepsGround = sw.water && !tileTuningOff(sw.tileOff);
  const groundId = groundKey(key, water);
  // A phone's budget (`buildWorkers`) has no room for three compilations at once, nor for a second plan.
  const inTurn = (sw.alignWorkers ?? alignPoolSize()) <= 2;
  options.onBegin?.(label, [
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
  const timedWait = async <T>(stage: string, fn: () => Promise<T>): Promise<T> => {
    const s0 = performance.now();
    try {
      return await fn();
    } finally {
      laps.push({ stage, ms: performance.now() - s0 });
    }
  };
  /**
   * Which village's trail leads to which peak (WP-2.124), once the peaks stand still. A stored world
   * gets its pairs anew too, as it gets its water (`waterOnGraph`): a visit with `?water=0`, which
   * has no drawn ground, stores each peak's nearest village.
   */
  const pairTrails = (graph: WorldGraph, terrain: Terrain, global: GlobalWorld): void => {
    timed('trails to the named peaks: the pairs', () =>
      peakTrails(graph, terrain.drawn && pairGround(terrain.drawn, global), params.radius),
    );
  };
  /** Shows the world, and what each part of the scenes took. */
  const scenesOf = (world: OpenedWorld): TimingPhase => {
    const parts = new PartLaps();
    parts.start('before the first part');
    options.show?.(world, (name) => parts.start(name));
    parts.end();
    return { phase: 'Scenes', stages: parts.stages };
  };
  /** The wait for the kernel that draws the tiles, once: what asks for tiles asks this first. */
  let tiles: Promise<void> | null = null;
  const tilesReady = (terrain: Terrain): Promise<void> =>
    (tiles ??= timedWait("waiting for the tiles' kernel", () => terrain.synth.ready()));
  /** The new ground and plan, packed for the cache in the plan's worker; null where they are not. */
  const packing = Promise.withResolvers<PackedGround | null>();
  /** Writes them once they are packed and their world is stored, beside whatever else goes on. */
  let grounded: Promise<void> | null = null;
  const keepGround = (kernels: ExactMode): void => {
    if (!keepsGround) return;
    grounded ??= packing.promise
      .then(async (packed) => {
        if (packed)
          await store.saveGround({
            key: groundId,
            world: key,
            savedAt: Date.now(),
            kernels,
            packed,
          });
      })
      .catch((err: unknown) => console.warn('Could not cache the drawn ground', err));
  };
  /** The settlements' shores: the cache's, or made while the kernel for them is there. */
  let shores: PackedShores | null = null;
  const keepsShores = keepsGround && !inTurn && !options.dams?.length;
  const makeShores = async (
    graphWorld: GraphWorld,
    tectonic: World,
    global: GlobalWorld,
    { synth, riverIndex }: Terrain,
  ): Promise<void> => {
    if (shores || !keepsShores) return;
    const height = globalMapSampler(global.height, global.n);
    const lake = globalMapSampler(global.finish.drainage.lakeDepth, global.n);
    const { graph } = graphWorld;
    try {
      shores = await shoresOf(
        settlementWorld(
          graph,
          params.radius,
          { height, water: (d) => height(d) <= 0 || lake(d) > 0.5 },
          (i) => tectonic.maps.biome[graph.settlements.cells[i]!] ?? 0,
          riverIndex.segments,
          [],
        ),
        (i, keys) => synth.freeboard(keys, synth.highWater(i)),
        cancelled,
      );
    } catch (err) {
      console.warn("The settlements' shores are read as they are planned", err);
    }
  };
  /** Writes them, once their world is stored. */
  const keepShores = async (): Promise<void> => {
    if (!shores || cancelled()) return;
    await store
      .saveShores({ key: shoresKey(key), world: key, shores })
      .catch((err: unknown) => console.warn("Could not cache the settlements' shores", err));
  };
  /** Writes a record and waits for it (`saveFirst`), timed for the report; `roads` are its own. */
  const keep = async <T>(
    record: T,
    save: (record: T, pathsFrom?: number) => Promise<unknown>,
    roads?: Alignments | null,
    onSaved?: () => void,
  ): Promise<void> => {
    step('saving');
    const s0 = performance.now();
    await links?.close();
    const from = paths?.isWhole === false ? roads?.count : undefined;
    const write = () => saveFirst({ save: () => save(record, from) }, record, undefined, onSaved);
    // Where there is no room for the world beside its links, it is worth more than they are; and
    // then more than its ground.
    let went = await write();
    if (went === 'failed' && roads && (await links?.drop())) went = await write();
    if (went === 'failed' && roads) {
      await store.dropGround(key).catch(() => undefined);
      await write();
    }
    laps.push({ stage: 'world cache write', ms: performance.now() - s0 });
  };
  const keepWorld = (record: StoredWorld): Promise<void> =>
    keep(
      record,
      (w, from) => store.save(w, from),
      record.alignments,
      () => {
        console.info(`World stored, ${megabytes(record).toFixed(0)} MB`);
        void dropOlder();
      },
    );
  /** The world asked for, by what its key is made of. */
  const asked = { params, resolution, globalResolution: globalN, history: history?.key };
  /** Deletes this world as older generators and histories made it: nothing can open those again. */
  const dropOlder = async (): Promise<void> => {
    try {
      const older = olderWorlds(await store.keys(), asked);
      for (const o of older) await store.delete(o.key);
      if (older.length > 0)
        console.info(`Deleted ${older.length} stored worlds of this seed that older versions made`);
    } catch (err) {
      console.warn('Could not delete the worlds of older versions', err);
    }
  };
  /**
   * Writes the roads of this visit with what was made beside them, where any of it is `fresh`: into
   * the world's record, or beside it. Returns what writes them again with all their paths; null where
   * there are none to complete.
   */
  const keepRoads = async (
    world: StoredWorld,
    terrain: Terrain,
    parts: Pick<StoredWorld, 'alignments' | 'seams' | 'terraces'>,
    fresh: boolean,
  ): Promise<((whole: Alignments) => Promise<unknown>) | null> => {
    const { alignments, seams, terraces } = parts;
    if (!sw.bigForms) {
      const record: StoredWorld = { ...world, alignments, seams, terraces };
      if (fresh) await keepWorld(record);
      return (whole) => store.complete({ ...record, savedAt: Date.now(), alignments: whole });
    }
    if (!alignments || !terrain.forms) return null;
    const forms = storedForms(terrain.forms);
    const record: StoredRoads = {
      ...{ key: roadsKey, world: key, savedAt: Date.now(), forms },
      ...{ alignments, seams, terraces },
    };
    if (fresh) await keep(record, (r, from) => store.saveRoads(r, from), alignments);
    return (whole) => store.saveRoads({ ...record, savedAt: Date.now(), alignments: whole });
  };
  Object.assign(gpu.tally, new GpuTally());
  const streamsKept = STREAMS_KEPT * (sw.alignWorkers ?? alignPoolSize());
  /**
   * The large kernels start to compile now, long before the ground is read: what draws the tiles for
   * every world, and the bare ground's at `bare`, which a world with a stored ground does without.
   */
  let warmed: Promise<void> = Promise.resolve();
  const warm = (bare: readonly number[], drawing = false): void => {
    const { radius, reliefScale } = params;
    const size = { n: globalN, radius, reliefScale, geologyN: resolution };
    if (sw.water)
      warmed = warmTileKernels(
        gpu,
        size,
        { bare, drawing, after: inTurn ? warmed : null },
        tileTuningOff(sw.tileOff),
      );
  };
  step('reading');
  const read0 = performance.now();
  /** What the cache has under a key; null, told to the console, where it cannot be read. */
  const read = async <T>(what: string, from: Promise<T | null>): Promise<T | null> =>
    from.catch((err: unknown) => {
      if (buildCancelled(err)) throw err;
      console.warn(`${what} unavailable`, err);
      return null;
    });
  // What draws the tiles every world needs. A phone compiles in turn, in the order of need.
  if (!inTurn) warm([], true);
  let lacking = true;
  // Opened in a worker while the world itself is read.
  const groundRead = keepsGround
    ? read('Stored ground', store.loadGround(groundId)).then(async (g) => {
        lacking = !g;
        // A new world, or one stored before its ground was.
        if (!g && !inTurn) warm([DRAWN_GROUND.level]);
        const ground = g && (await openStoredGround(g.packed, cancelled));
        return ground && { ...ground, kernels: g.kernels };
      })
    : Promise.resolve(null);
  groundRead.catch(() => undefined);
  const shoresRead = keepsShores
    ? read('Stored shores', store.loadShores(shoresKey(key))).then((s) => {
        shores = s?.shores ?? null;
        if (!shores) warm([MAX_BAKED_LEVEL]);
      })
    : Promise.resolve();
  const stored = await read('World cache', store.load(key));
  if (!stored?.map)
    warm(inTurn ? [MAX_BAKED_LEVEL, DRAWN_GROUND.level] : [MAX_BAKED_LEVEL], inTurn);
  else if (inTurn) warm(lacking ? [DRAWN_GROUND.level] : [], true);
  // Without stored shores the towns by the water read the finest as soon as the world is open.
  else if (!keepsShores) gpu.ahead([async () => (warm([MAX_BAKED_LEVEL]), warmed)]);
  laps.push({ stage: 'world cache read', ms: performance.now() - read0 });
  if (cancelled()) return null;
  if (!stored?.map)
    void store.keys().then(
      (keys) => console.info(whyGenerated(keys, asked)),
      () => undefined,
    );
  if (stored?.map) {
    const graphWorld = stored.map;
    options.onBegin?.(label, ['Stored world', 'Roads', 'Tunnel seams']);
    timed('show the coarse world', () => options.onCoarse?.(stored.tectonic));
    const restored = await timedWait('restore the global maps', () =>
      restoreGlobalWorld(gpu, stored.global, stored.tectonic.info.geology),
    );
    const ground = await timedWait('drawn ground and rivers (stored)', () => groundRead);
    if (cancelled()) return null;
    /** The roads of this visit as the cache has them: the world's own, or those round its forms. */
    const laid: StoredWorld | StoredRoads | null = sw.bigForms
      ? await read('Stored roads', store.loadRoads(roadsKey))
      : stored;
    // The big forms are placed on the finest bare ground, once.
    if (sw.bigForms && !laid && !inTurn) warm([MAX_BAKED_LEVEL]);
    const terrain = await terrainOf(
      restored,
      params,
      graphWorld,
      stored.tectonic,
      planning(0, 0),
      false,
      { ground, forms: laid && 'forms' in laid ? formsOf(laid.forms) : null },
    );
    if (!ground && terrain.mark) keepGround(terrain.mark.kernels);
    await shoresRead;
    if (!shores)
      await timedWait("the settlements' shores", async () => {
        await makeShores(graphWorld, stored.tectonic, restored, terrain);
        await keepShores();
      });
    if (inTurn) releaseExact(gpu);
    pairTrails(graphWorld.graph, terrain, restored);
    if (cancelled()) return null;
    phaseDone(0, "loaded from the browser's world cache");
    const usable =
      laid?.alignments?.version === ALIGNMENT_VERSION &&
      (laid.alignments.wobble ?? false) === organic.wobble &&
      (laid.alignments.water ?? 0) === terrain.water
        ? laid.alignments
        : undefined;
    // The roads alone (WP-2.174b), with their paths (a world of before the tracks), or every link,
    // each in its place: any other record is broken.
    const first = usable ? firstOf(graphWorld.graph, params.radius, usable) : null;
    const alignments = await alignNetworks(graphWorld, params, terrain, 1, first);
    if (cancelled()) return null;
    const terraces0 = performance.now();
    const terraces = await terracesOf(
      graphWorld,
      stored.tectonic,
      params,
      terrain,
      alignments,
      first ? laid?.terraces : undefined,
    );
    const planned = terraces.store !== null && terraces.store !== laid?.terraces;
    laps.push({
      stage: planned ? 'terraces (data tiles and plan)' : 'terraces (stored)',
      ms: performance.now() - terraces0,
    });
    if (cancelled()) return null;
    const edits = timed("edits: the stack's assembly", () =>
      editsOf(params, terrain, alignments, restored.geology, terraces.flights),
    );
    const seams0 = performance.now();
    const sealed = await seamsOf(
      first ? laid?.seams : undefined,
      alignments,
      params,
      terrain,
      edits,
      2,
    );
    // Traced seams have a phase of their own.
    if (!seamStats) laps.push({ stage: 'tunnel seams (stored)', ms: performance.now() - seams0 });
    if (cancelled()) return null;
    const settle0 = performance.now();
    await settleWorld(edits, terrain, alignments, params);
    if (sw.settle) laps.push({ stage: 'settle the banks (GPU)', ms: performance.now() - settle0 });
    if (cancelled()) return null;
    // What was made anew goes into the cache before the scenes are built (`saveFirst`).
    const fresh =
      (alignments !== null && alignments !== laid?.alignments) ||
      (sealed.store !== null && sealed.store !== laid?.seams) ||
      (terraces.store !== null && terraces.store !== laid?.terraces);
    // The stored ones stay beside the roads they were made with, whatever this visit's switches.
    const parts = {
      alignments: alignments ?? undefined,
      seams: sealed.store ?? (alignments && first ? laid?.seams : undefined),
      terraces: terraces.store ?? (alignments && first ? laid?.terraces : undefined),
    };
    const complete = await keepRoads(stored, terrain, parts, fresh);
    if (cancelled()) return null;
    await tilesReady(terrain);
    if (cancelled()) return null;
    const world = opened(
      stored.tectonic,
      restored,
      graphWorld,
      terrain,
      alignments,
      edits,
      sealed.seams,
      true,
      complete,
    );
    step('scenes');
    const scenes = scenesOf(world);
    timed(
      'checks: handed to a worker and to the frames after',
      () =>
        void checkWorld(
          params,
          terrain,
          alignments,
          edits,
          sealed.seams,
          restored.height,
          restored.n,
        ),
    );
    const wall = performance.now() - t0;
    options.onDone?.({ fromCache: true, ms: wall });
    const phases = [...aligned, ...seamPhase(), scenes];
    recordTimings(`${label}: loaded from the cache in ${(wall / 1000).toFixed(1)} s`, terrain, [
      mainThreadPhase('Loading on the main thread', laps, wall, phases),
      ...phases,
    ]);
    return world;
  }
  // 1. The coarse pass (the tectonic world and its graph) in the worker, shown at once.
  step('planet');
  // With a history, the land is shown while its peoples settle it.
  let given: WorldGiven | undefined;
  let landShown = false;
  /** The global pass, begun on the land while its history is told, where the engine has one. */
  let early: Promise<GlobalWorld> | null = null;
  let mapped: (map: GraphWorld) => void = () => {};
  let refused: (err: Error) => void = () => {};
  let left = false;
  const graphOf = new Promise<GraphWorld>((resolve, reject) => {
    mapped = resolve;
    refused = reject;
  });
  graphOf.catch(() => undefined);
  /** What the global pass has said of itself so far; told once its phase is the one shown. */
  const said = { stage: '', f: 0 };
  let planetDone = false;
  // 2. The global pass: GPU detail and erosion here, drainage and rivers in the worker.
  const globalPass = async (land: World): Promise<GlobalWorld> => {
    // The worldgen worker holds the land until its history is told: the rocks are mapped beside it.
    const told = planetDone;
    const beside = told || typeof Worker === 'undefined' ? null : new WorldgenClient();
    let waited = 0;
    try {
      const global = await buildGlobalWorld(gpu, params, land, {
        n: globalN,
        // The zones read the graph's settlements: every settled zone holds a village (D-141).
        finish: async (input) => {
          const t0 = performance.now();
          const { graph } = await graphOf;
          waited = performance.now() - t0;
          return worldgen.finish({ ...input, settlements: zoneSettlements(graph) });
        },
        rockMap: async (geology, n) => {
          if (told) return worldgen.rockMap(geology, n);
          if (!beside) return buildRockMap(new RockFunction(geology), n);
          const rock = await beside.rockMap(geology, n);
          beside.dispose();
          return rock;
        },
        onProgress: (stage, f) => {
          Object.assign(said, { stage, f });
          if (planetDone) status(stage, BEFORE_WATER * f, 1);
        },
        cancelled: () => left || cancelled(),
      });
      return {
        ...global,
        timings: global.timings.map((t) =>
          t.stage === FINISH_LAP_STAGE ? { ...t, ms: t.ms - waited } : t,
        ),
      };
    } finally {
      beside?.dispose();
    }
  };
  const settle: SettleLand | undefined =
    history &&
    (async (land) => {
      if (land.world.info.resolution === resolution && !cancelled()) {
        landShown = true;
        timed('show the land', () => options.onCoarse?.(land.world));
        // The ground is the land's alone; what its peoples do reaches the zones, which wait for it.
        early ??= globalPass(land.world);
        early.catch(() => undefined);
      }
      return (given = await timedWait('the history of the land', () => history.settle(land)));
    });
  /** Ends the global pass begun early: it waits for a graph that will not come. */
  const leaveEarly = async (): Promise<void> => {
    if (!early) return;
    left = true;
    refused(new GenerationCancelled());
    await early.then((g) => g.grid.dispose()).catch(() => undefined);
  };
  let generated: GeneratedWorld;
  try {
    generated = await worldgen.generate(
      params,
      resolution,
      (stage, f) => status(stage, f, 0),
      settle,
    );
  } catch (err) {
    await leaveEarly();
    throw err;
  }
  if (cancelled()) {
    await leaveEarly();
    return null;
  }
  const { map, ...tectonic } = generated;
  phaseDone(
    0,
    `${(tectonic.info.landFraction * 100).toFixed(0)}% land, ${tectonic.info.landmassCount} landmasses, ` +
      `${map.graph.settlements.cells.length} settlements, ${map.graph.roads.count} roads`,
  );
  if (!landShown) timed('show the coarse world', () => options.onCoarse?.(tectonic));
  step('terrain');
  planetDone = true;
  if (said.stage) status(said.stage, BEFORE_WATER * said.f, 1);
  mapped(map);
  const global = await (early ?? globalPass(tectonic));
  if (cancelled()) {
    global.grid.dispose();
    return null;
  }
  // The named relief on the final world (WP-2.87): found before the synthesizer, which
  // shapes the wonders by their feature ids; the peaks' tops then read from the tiles.
  const relief = timed('named relief on the final grid', () =>
    finalReliefOf(map.graph, global, params, given),
  );
  if (given) nameZones(global.finish.zones?.records ?? [], map.graph, given);
  const terrain = await terrainOf(
    global,
    params,
    map,
    tectonic,
    planning(1, BEFORE_WATER),
    true,
  ).catch((err: unknown) => {
    global.grid.dispose();
    throw err;
  });
  if (!cancelled()) phaseDone(1, `${global.finish.rivers.count} rivers`);
  const peaks0 = performance.now();
  await peaksOnTiles(map.graph, terrain.synth, params.radius, terrain.tops ?? undefined);
  await timedWait("the settlements' shores", () => makeShores(map, tectonic, global, terrain));
  if (inTurn) releaseExact(gpu);
  laps.push({
    stage: `named peaks on the tiles (${relief.peaks.length})`,
    ms: performance.now() - peaks0,
  });
  pairTrails(map.graph, terrain, global);
  if (cancelled()) {
    global.grid.dispose();
    return null;
  }
  const record = (): StoredWorld => ({
    key,
    version: GENERATOR_VERSION,
    savedAt: Date.now(),
    tectonic,
    map,
    global: {
      n: global.n,
      height: global.height,
      uplift: global.uplift,
      finish: global.finish,
    },
  });
  // The physical world and its graph are done, and no stage below needs the worldgen worker: its
  // heap goes, and the world so far is kept, so a page that ends among the roads aligns them on
  // the next visit instead of generating anew (a record without roads is one `load` completes).
  worldgen.rest();
  if (sw.align) {
    await keepWorld(record());
    if (terrain.mark) keepGround(terrain.mark.kernels);
    if (cancelled()) {
      global.grid.dispose();
      return null;
    }
  }
  // 3. Roads aligned on the eroded world.
  const alignments = await alignNetworks(map, params, terrain, 2);
  if (cancelled()) {
    global.grid.dispose();
    return null;
  }
  const terraces0 = performance.now();
  const terraces = await terracesOf(map, tectonic, params, terrain, alignments);
  laps.push({ stage: 'terraces (data tiles and plan)', ms: performance.now() - terraces0 });
  if (cancelled()) {
    global.grid.dispose();
    return null;
  }
  const edits = timed("edits: the stack's assembly", () =>
    editsOf(params, terrain, alignments, global.geology, terraces.flights),
  );
  // 4. The tunnel portals' seams on the final surface (WP-2.96b).
  const sealed = await seamsOf(undefined, alignments, params, terrain, edits, 3);
  if (cancelled()) {
    global.grid.dispose();
    return null;
  }
  const settle0 = performance.now();
  await settleWorld(edits, terrain, alignments, params);
  laps.push({ stage: 'settle the banks (GPU)', ms: performance.now() - settle0 });
  if (cancelled()) {
    global.grid.dispose();
    return null;
  }
  // 4. Cache it before its scenes are built, so a page that ends there loads it next time.
  const parts = {
    alignments: alignments ?? undefined,
    seams: sealed.store ?? undefined,
    terraces: terraces.store ?? undefined,
  };
  const complete = await keepRoads(record(), terrain, parts, true);
  if (terrain.mark) keepGround(terrain.mark.kernels);
  await keepShores();
  // Packed long ago where roads were laid; a page that ends in its scenes has it.
  await grounded;
  if (cancelled()) {
    global.grid.dispose();
    return null;
  }
  const world = opened(
    tectonic,
    global,
    map,
    terrain,
    alignments,
    edits,
    sealed.seams,
    false,
    complete,
  );
  step('scenes');
  const scenes = scenesOf(world);
  timed(
    'checks: handed to a worker and to the frames after',
    () =>
      void checkWorld(params, terrain, alignments, edits, sealed.seams, global.height, global.n),
  );
  const wall = performance.now() - t0;
  options.onDone?.({ fromCache: false, ms: wall });
  const phases = [
    coarsePhase(map.timings),
    globalPhase(global.timings, global.finish.timings, global.n),
    ...aligned,
    ...seamPhase(),
    scenes,
  ];
  recordTimings(`${label}: generated in ${(wall / 1000).toFixed(1)} s`, terrain, [
    ...phases,
    mainThreadPhase('Main thread between the phases', laps, wall, phases),
  ]);
  return world;
}
