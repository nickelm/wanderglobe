/**
 * Settlements in the world view from their plans.
 *
 * - **Plans** come from the settlement worker (or in process where there are no Web
 *   Workers), nearest settlement first, one in flight at a time, cached and released
 *   when far; hamlets only within HAMLET_RANGE.
 * - **Ground.** Each planned town near the camera takes one of the terrain's plan slots
 *   (`CityGround`); its chunks within FIELD_RANGE get feature fields from the worker.
 * - **Meshes** per 1 km chunk by distance: a kit within `kitRange`, boxes within
 *   `boxRange`, and beyond, up to `prismRange`, the chunk's blocks as prisms merged into
 *   one mesh per settlement. One material for all, so a chunk is one draw call.
 * - **Night.** Windows light in the wall shader; streetlights are points along the
 *   streets of near chunks, one instanced mesh per settlement, scaled by the
 *   settlement's lighting level (`setLighting`: lit, dimmed, blacked out), which a game
 *   layer sets.
 * - **Ruin**: `setRuin` changes one building's state (intact, damaged, ruined) and
 *   rebuilds only its chunk: a town a dragon burned, a keep fallen to ruin.
 * - **Walls** (WP-2.39): a walled plan's sections, towers and gatehouses are drawn with
 *   the chunk their middle lies in, at its level, and with the prisms beyond; each
 *   piece's triangle range is kept (`wallRanges`) for the ruin states phase 3 will set.
 */
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshBasicNodeMaterial,
  Vector3,
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  abs,
  attribute,
  min,
  clamp,
  Discard,
  dot,
  float,
  floor,
  fract,
  Fn,
  If,
  length,
  mix,
  modelWorldMatrix,
  normalize,
  positionWorld,
  select,
  sin,
  smoothstep,
  step,
  uniform,
  varyingProperty,
  vec3,
  vec4,
} from 'three/tsl';
import { placeCameraRelative } from '../../common/cameraRelative';
import { materialTone } from '../../common/models/materialPaint';
import { soften } from '../../common/models/softForms';
import { BuildScheduler, layerLease } from '../../common/buildScheduler';
import { sphereOutsideView } from '../../common/terrain/quadtree';
import type { CullView } from '../../common/terrain/quadtree';
import { dataTileFor, surfaceSampler } from '../../common/terrain/tileMesh';
import { directionToCubeFace } from '../../../core/coords';
import type { CubeFaceUv } from '../../../core/coords';
import { MAX_TILE_LEVEL, TILE_TEXELS, tileForDirection, tileKeyString } from '../../../core/tiles';
import { Vec3d } from '../../../core/vec3d';
import type { WorldSeed } from '../../../core/rng';
import { canopySeed } from '../../../world/canopy';
import { globalMapSampler } from '../../../world/edits/samplers';
import type { RiverSegments } from '../../../world/riverIndex';
import { SettlementFrame } from '../../../world/settlements/frame';
import {
  settlementInput,
  settlementReach,
  settlementWorld,
} from '../../../world/settlements/fromGraph';
import type { SettlementWorld } from '../../../world/settlements/fromGraph';
import { nearWater, shoreKeys, shoreWater } from '../../../world/settlements/shore';
import type { Freeboard, ShoreTile } from '../../../world/settlements/shore';
import { BUILDING_FIELDS, CHUNK, MASK_CELL, maskBuilt } from '../../../world/settlements/pack';
import type { TownPlace } from '../../../world/obstacles';
import type { PackedPlan } from '../../../world/settlements/pack';
import { Ground, STREET_HALF_WIDTH, StreetKind } from '../../../world/settlements/types';
import { believe } from '../../../world/settlements/grown/composeWhole';
import { groundContext, groundOperators } from '../../../world/settlements/grown/groundOps';
import { DRESS_KINDS, PLANT_FIELDS } from '../../../world/settlements/grown/dressing';
import type { PlantedCover } from '../../../world/placement/cover';
import { kitOf, packFiles, packFor, PACKS } from '../../../world/settlements/grown/packs';
import { regionPacks } from '../../../world/settlements/regionPacks';
import { withoutWood } from '../../../world/settlements/treeless';
import { EARTHEN_BY_DEFAULT } from '../../../world/settlements/grown/dryLands';
import type {
  GroundPatch,
  SettlementPast,
  TempleSign,
} from '../../../world/settlements/grown/types';
import { pointInPoly, segDist } from '../../../world/settlements/geom';
import type { SettlementInput, SiteAnchor } from '../../../world/settlements/types';
import { hamletStart } from '../../../world/graph/graph';
import type { WorldGraph } from '../../../world/graph/graph';
import type { FromCityWorker, ToCityWorker } from '../../../workers/cityProtocol';
import { CityCore, groundOnly } from '../../../workers/cityCore';
import { LIGHT_KINDS, lightPointMaterial, lightQuad } from '../infra/lightPoints';
import { nightFactor } from '../infra/roadShading';
import { solarHour, windowsAwake } from './nightHours';
import type { EffectsSystem } from '../effects/effectsSystem';
import type { PlanetLighting } from '../lighting/planetLighting';
import type { TerrainRenderer } from '../terrain/terrainRenderer';
import { CHUNKS_PER_PLAN, FIELD_SLOTS, PLAN_SLOTS } from './cityGround';
import { climateDust, dustAt } from './dustTone';
import type { Dust } from './dustTone';
import {
  Ruin,
  GeometryWriter,
  Lod,
  patchRange,
  srgb,
  writeBuilding,
  writeLandmark,
  writePrisms,
  writeWallGate,
  writeWallSection,
  writeWallTower,
} from './cityMesh';
import type { GroundAt } from './cityMesh';
import type { GroundHeight } from '../../common/kit/paving';
import { screenDither } from '../forest/impostorMaterial';
import { bannerOf } from './dyes';
import type { GrownLayer } from './grownLayer';
import { GROWN_RANGES } from './kitCells';
import { bounceOn, fillOn } from './kitMaterial';
import { mudOf } from './mud';
import { RoadsNear } from './roadsNear';
import { SitePatchSampler } from './sitePatch';
import { castShadows } from '../lighting/objectShadow';
import { workerFromBase } from '../../../core/assets';
import { GROUND_PROFILE } from '../../../profiles/ground';
import { dropMesh } from '../../common/dropMesh';

type V3 = Node<'vec3'>;
type V2 = Node<'vec2'>;
type F = Node<'float'>;

/** What of an earthen plan's cover is stone. */
const STONES: ReadonlySet<string> = new Set(['cover-pebbles', 'cover-boulder-small']);

/** Field chunks are built within this distance (m) of the camera. */
const FIELD_RANGE = 4500;
/** Plans are kept this far beyond the prism range (m), then released. */
const RELEASE = 6000;
/** Hamlets are planned within this distance (m) of the camera: past it they are too small to see. */
const HAMLET_RANGE = 3000;
/** The far lights' lattice (m): one possible point of light per cell. */
const SPECK_CELL = 14;

/** What the layer needs from the world. */
/** The painterly study's grass mask on a planned town's greens and parks (`grassTester`). */
export const TOWN_GREEN = 2;
/** The cells `grassTester` sorts a plan's streets, houses and blocks into (m). */
const GRASS_CELL = 8;
/** `grassTester` on a park: a green whose ground is the park's color. */
export const TOWN_PARK = 3;

export interface CityWorld {
  graph: WorldGraph;
  radius: number;
  seed: WorldSeed;
  height: Float32Array;
  lake: Float32Array;
  n: number;
  /** The drawn ground over the water round a settlement (`TileSynthesizer.freeboard`); without it the plans take the global grid's shore. */
  freeboard?: Freeboard;
  /** High water at settlement i (m over the mean sea): a grown one keeps off the ground under it. */
  highWater?: (i: number) => number;
  /** Biome of settlement i (from the coarse world's map at its cell). */
  biomeOf: (i: number) => number;
  /** Its moisture there (0..1), which says whether grassland is dry land (`dryLand`). */
  moistureOf?: (i: number) => number;
  /** The share of forest (0..1) within a day's haul of it (`forestNear`); without it, wood enough. */
  forestOf?: (i: number) => number;
  rivers: RiverSegments | null;
  /** The small streams near a place (`SettlementWorld.brooks`), where the world has them. */
  brooks?: SettlementWorld['brooks'];
  /** Light record index of settlement i in the terrain's light tables, or −1. */
  recordOf: (i: number) => number;
  /** Roads as the terrain draws them (InfraScene.roadLines). */
  roads?: { points: Float64Array; roadClass: number }[];
  /** Sites a game layer asks settlement i to realize (a works, a depot). */
  anchorsOf?: (i: number) => SiteAnchor[];
  /** What a historian knows of settlement i, for a grown one (P-065); without it, its own stub. */
  pastOf?: (i: number) => SettlementPast | undefined;
}

interface Chunk {
  ci: number;
  cj: number;
  lod: Lod;
  mesh: Mesh | null;
  center: Vec3d;
  origin: Vec3d;
  dirty: boolean;
  field: number;
  fieldRequested: boolean;
  /** Buildings and blocks whose centers lie in the chunk. */
  buildings: number[];
  blocks: number[];
  landmarks: number[];
  /** The wall's sections, towers and gates whose middles lie in the chunk (WP-2.39). */
  wallSections: number[];
  towers: number[];
  gates: number[];
}

interface PlanState {
  index: number;
  plan: PackedPlan | null;
  frame: SettlementFrame;
  chunks: Map<number, Chunk>;
  i0: number;
  j0: number;
  across: number;
  down: number;
  slot: number;
  prisms: Mesh | null;
  prismKey: string;
  lights: Mesh | null;
  lightKey: string;
  /** The effects system's keys of this plan's plumes, or null until they are placed. */
  plumeKeys: string[] | null;
  plumesDirty: boolean;
  coverage: Float32Array | null;
  ruin: Uint8Array | null;
  /** The ground a grown plan was made on, until its own ground is laid. */
  patch: GroundPatch | null;
  /** The drawn ground's reader a grown plan's paving asks, and whether it has lacked a tile. */
  paved: { at: GroundAt; missed: boolean; since: number } | null;
  /** An earthen or a wet land's plan's soil (dustTone.ts), from its climate until its ground is known. */
  dust: Dust | null;
  /** Whether it is the ground's own: false while the climate stands in for it. */
  dusted: boolean;
  lastUsed: number;
}

/**
 * A planner over the worker, or in process. After `rest` seconds without work its worker is ended,
 * since only that gives back what growing a town took; the next message starts another.
 */
export class Planner {
  private worker: Worker | null = null;
  private core: CityCore | null = null;
  private readonly queue: ToCityWorker[] = [];
  private init: ToCityWorker | null = null;
  /** The plans the running worker has made or been given. */
  private readonly known = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  inFlight = 0;

  constructor(
    private readonly onReply: (r: FromCityWorker) => void,
    private readonly rest = Infinity,
    private readonly start: () => Worker | null = cityWorker,
  ) {
    this.wake();
  }

  /** Starts a worker, or the core in process where there is none. */
  private wake(): void {
    if (this.worker || this.core) return;
    this.worker = this.start();
    if (!this.worker) {
      this.core = new CityCore();
      return;
    }
    this.known.clear();
    this.worker.onmessage = (e: MessageEvent<FromCityWorker>) => {
      this.inFlight--;
      if (e.data.type === 'plan') this.known.add(e.data.plan.key);
      this.onReply(e.data);
      this.idle();
    };
    if (this.init) this.worker.postMessage(this.init);
  }

  /** Ends the worker once nothing has been asked of it for `rest` seconds. */
  private idle(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.rest === Infinity || this.core) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.inFlight > 0) return;
      this.worker?.terminate();
      this.worker = null;
    }, this.rest * 1000);
  }

  get async(): boolean {
    return this.core === null;
  }

  /** `plan`: the plan a field is asked of, which a worker started since does not have. */
  send(msg: ToCityWorker, plan?: PackedPlan): void {
    this.wake();
    if (msg.type === 'init') this.init = msg;
    else this.inFlight++;
    if (!this.worker) {
      this.queue.push(msg);
      return;
    }
    if (msg.type === 'field' && plan && !this.known.has(msg.key)) {
      this.known.add(msg.key);
      msg = { ...msg, plan: groundOnly(plan) };
    }
    this.worker.postMessage(msg);
    this.idle();
  }

  /** In process: handles queued messages within `budgetMs`. */
  poll(budgetMs: number): void {
    if (!this.core) return;
    const t0 = performance.now();
    while (
      this.queue.length &&
      (performance.now() - t0 < budgetMs || this.queue[0]!.type === 'init')
    ) {
      const msg = this.queue.shift()!;
      const { reply } = this.core.handle(msg);
      if (msg.type !== 'init') this.inFlight--;
      if (reply) this.onReply(reply);
    }
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.worker?.terminate();
  }
}

/** The settlement worker, or null where there are no workers. */
function cityWorker(): Worker | null {
  if (typeof Worker === 'undefined' || typeof window === 'undefined') return null;
  try {
    return (
      workerFromBase('city') ??
      new Worker(new URL('../../../workers/city.worker.ts', import.meta.url), { type: 'module' })
    );
  } catch {
    return null;
  }
}

/**
 * The sites a game layer names at each settlement as anchors for its plan: the
 * adapter between a game's places and the generator (the world's).
 */
export function anchorsFromSites(
  sites: readonly { id: number; kind: string; name: string; settlement: number }[],
): (i: number) => SiteAnchor[] {
  const kinds: Record<string, SiteAnchor['kind']> = {
    mill: 'mill',
    forge: 'forge',
    kiln: 'kiln',
    quarry: 'quarry',
    market: 'market',
    warehouse: 'warehouse',
  };
  const by = new Map<number, SiteAnchor[]>();
  for (const t of sites) {
    const kind = kinds[t.kind];
    if (!kind || t.settlement < 0) continue;
    let l = by.get(t.settlement);
    if (!l) by.set(t.settlement, (l = []));
    l.push({ id: t.id, kind, name: t.name });
  }
  return (i) => by.get(i) ?? [];
}

/** Light record index of each settlement in an InfraScene's light tables (sites are in record order). */
export function recordsOf(
  sites: readonly { key: string }[],
  hamlets?: { first: number; record: number; count: number },
): (i: number) => number {
  const map = new Map<number, number>();
  sites.forEach((s, k) => {
    if (s.key.startsWith('town-')) map.set(Number(s.key.slice(5)), k);
  });
  return (i) =>
    map.get(i) ??
    (hamlets && i >= hamlets.first && i < hamlets.first + hamlets.count
      ? hamlets.record + i - hamlets.first
      : -1);
}

/** The inputs kept (`CityLayer.inputOf`): the settlement asked for near the eye, the map's, and a few. */
const INPUTS_KEPT = 4;
/** How far past a settlement's built-up ground its terraces and banks may still move the ground (m). */
const GROUND_EDGE = 300;

/** How far a plan's built-up ground reaches from its middle (m). */
const ownReach = (p: PackedPlan): number =>
  MASK_CELL *
  Math.hypot(Math.max(-p.maskX0, p.maskX0 + p.maskNx), Math.max(-p.maskY0, p.maskY0 + p.maskNy));

/** Where a world's hamlets have their ground's records (P-065): after its lights. */
export const hamletRecords = (infra: {
  lights: Float32Array;
  hamlets: Float32Array;
  firstHamlet: number;
}): { first: number; record: number; count: number } => ({
  first: infra.firstHamlet,
  record: infra.lights.length / 8,
  count: infra.hamlets.length / 8,
});

export class CityLayer {
  readonly group = new Group();
  enabled = false;
  /** The effects system the plumes go to (set by the scene); without one, no plumes. */
  effects: EffectsSystem | null = null;
  /** Detail ranges (m from the camera to a chunk's nearest point). */
  kitRange = GROUND_PROFILE.layers.settlementDetail.bands!.kit!;
  boxRange = GROUND_PROFILE.layers.settlementDetail.bands!.boxes!;
  prismRange = GROUND_PROFILE.layers.settlementDetail.range[1];
  maxAltitude = GROUND_PROFILE.layers.settlementDetail.ceiling!;
  /**
   * Magnification of the view that picks the detail: a targeting pod at
   * 8× sets 8, so a city 30 km off draws as boxes, as it would from 4 km. Its narrow field
   * keeps the triangle count in the same range.
   */
  zoom = 1;
  /**
   * Draws the settlements that grew (P-065) as far as its range; null, or without terrain edits to
   * lay their ground, every settlement comes from the ward planner.
   */
  grown: GrownLayer | null = null;
  /** Whether `prefetch` plans anything, and how long the planner's worker idles (`MemoryBudget`). */
  citiesAhead = true;
  plannerRest = Infinity;
  private readonly patches: SitePatchSampler;
  /** Whether settlements stand in their style regions' packs (`regionPacks`). Set before the world. */
  earthen = EARTHEN_BY_DEFAULT;
  /** The world view's shared build budget (WP-2.12a); null: one of its own, `buildBudgetMs`. */
  builds: BuildScheduler | null = null;
  private readonly ownBuilds = new BuildScheduler();
  /** Milliseconds per frame spent building chunks without a shared budget, and on in-process plans. */
  buildBudgetMs = 6;
  /** Spacing (m) of streetlights. */
  lightSpacing = 40;
  readonly stats = { plans: 0, chunks: 0, triangles: 0, draws: 0, pending: 0, planMs: 0 };
  private world: CityWorld | null = null;
  private sw: SettlementWorld | null = null;
  private planner: Planner | null = null;
  private readonly plans = new Map<number, PlanState>();
  private readonly levels = new Map<number, number>();
  /** Colors of the settlements' flags where the game gave one (`setBanner`). */
  private readonly banners = new Map<number, string>();
  /** What the settlements' people hold to, where the game said so (`setFaith`). */
  private readonly faiths = new Map<number, TempleSign>();
  private readonly fieldOwners: ({ plan: number; chunk: number } | null)[] = new Array(
    FIELD_SLOTS,
  ).fill(null);
  private fieldClock: number[] = new Array(FIELD_SLOTS).fill(0);
  private readonly planSlots: (number | null)[] = new Array(PLAN_SLOTS).fill(null);
  private readonly material: MeshBasicNodeMaterial;
  private readonly lightMaterial: MeshBasicNodeMaterial;
  private readonly quad = lightQuad();
  private frame = 0;
  private nextId = 1;
  private points: Float64Array = new Float64Array(0);
  private reach: Float32Array = new Float32Array(0);
  /** Index of the first hamlet: hamlets are planned only within HAMLET_RANGE. */
  private hamlet0 = 0;
  private lastGround: unknown = null;
  /** Settlements to plan when the worker is idle (the world map's cities). */
  private prefetchQueue: number[] = [];
  private pumpSoon: ReturnType<typeof setTimeout> | null = null;
  private pumpTimer: ReturnType<typeof setInterval> | null = null;
  /** Called with each plan as it arrives (the world map draws cities from blocks). */
  onPlan: ((i: number, plan: PackedPlan) => void) | null = null;
  private readonly delivered = new Set<number>();
  /** Night light strength of streetlights. */
  readonly lightBrightness = uniform(2);
  /** Window detail fades out by this distance (m). */
  readonly windowRange = uniform(1400);

  constructor(
    private readonly terrain: TerrainRenderer,
    private readonly lighting: PlanetLighting,
  ) {
    this.patches = new SitePatchSampler(terrain);
    this.material = this.buildMaterial();
    this.lightMaterial = lightPointMaterial(
      lighting,
      terrain.exaggerationUniform,
      uniform(this.prismRange + 500),
      this.lightBrightness,
    );
  }

  setWorld(world: CityWorld | null): void {
    this.clear();
    this.prefetchQueue = [];
    this.delivered.clear();
    if (this.pumpTimer) clearInterval(this.pumpTimer);
    this.pumpTimer = null;
    this.planner?.dispose();
    this.world = world;
    this.planner = null;
    this.patches.cancel();
    this.inputs.clear();
    this.roadsNear = null;
    this.sw = null;
    if (!world) return;
    const height = globalMapSampler(world.height, world.n);
    const lake = globalMapSampler(world.lake, world.n);
    this.sw = settlementWorld(
      world.graph,
      world.radius,
      { height: (d) => height(d), water: (d) => height(d) <= 0 || lake(d) > 0.5 },
      world.biomeOf,
      world.rivers,
      world.roads,
    );
    if (world.brooks) this.sw.brooks = world.brooks;
    const s = world.graph.settlements;
    // Every settlement is planned, hamlets (last in the list) within HAMLET_RANGE (WP-2.4c).
    const planned = s.cells.length;
    this.hamlet0 = hamletStart(s);
    this.points = Float64Array.from(s.points.subarray(0, planned * 3));
    this.reach = new Float32Array(planned);
    for (let i = 0; i < planned; i++)
      this.reach[i] = Math.min(11_000, 15 * Math.sqrt(s.population[i]!)) + 2000;
    this.planner = new Planner((r) => this.onReply(r), this.plannerRest);
    this.planner.send({
      type: 'init',
      height: world.height,
      lake: world.lake,
      n: world.n,
      radius: world.radius,
      seed: world.seed,
      fieldSeed: canopySeed(world.seed),
    });
  }

  get hasWorld(): boolean {
    return this.world !== null;
  }

  /**
   * Plans settlements `indices` in the background, when no settlement near the camera
   * waits for one (world map draws cities from their blocks).
   */
  prefetch(indices: number[]): void {
    if (!this.citiesAhead) return;
    this.prefetchQueue.push(
      ...indices.filter((i) => i < this.reach.length && !this.delivered.has(i)),
    );
    if (this.planner?.async && !this.pumpTimer)
      this.pumpTimer = setInterval(() => this.pump(), 400);
  }

  /** Sends the next prefetch when the planner is idle. */
  pump(): void {
    if (!this.planner || !this.sw || this.planner.inFlight > 0) return;
    // Behind a walk the map's cities wait for the ground round the walker.
    if (this.resting) return;
    while (this.prefetchQueue.length) {
      const i = this.prefetchQueue.shift()!;
      if (this.plans.has(i) || this.delivered.has(i)) continue;
      const input = this.inputOf(i);
      // One that grows waits for its ground, while the settlements near the eye do not.
      if (this.grows(input) && this.wanting) {
        this.prefetchQueue.push(i);
        return;
      }
      if (!this.request(i, input, 12, 1)) {
        this.prefetchQueue.unshift(i);
        this.terrain.serveRequests();
        // Reading the ground goes on in small steps.
        if (!this.pumpSoon)
          this.pumpSoon = setTimeout(() => {
            this.pumpSoon = null;
            this.pump();
          }, 50);
      }
      return;
    }
  }

  /**
   * What settlement `i` is planned from: asked every frame while its ground is read, and tens of
   * milliseconds to make, so the last few are kept.
   */
  private inputOf(i: number): SettlementInput {
    let input = this.inputs.get(i);
    if (!input) {
      if (this.inputs.size >= INPUTS_KEPT) this.inputs.delete(this.inputs.keys().next().value!);
      this.inputs.set(i, (input = this.makeInput(i)));
    }
    return input;
  }
  private readonly inputs = new Map<number, SettlementInput>();
  private roadsNear: RoadsNear | null = null;

  /** The world's facts with the roads alone that can come to settlement `i`. */
  private factsFor(i: number): SettlementWorld {
    const sw = this.sw!;
    this.roadsNear ??= new RoadsNear(sw.roads);
    const p = sw.graph.settlements.points;
    const at = new Vec3d(p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!);
    return { ...sw, roads: this.roadsNear.within(at, settlementReach(sw, i) / sw.radius) };
  }

  private makeInput(i: number): SettlementInput {
    const input = settlementInput(this.factsFor(i), i, this.world!.anchorsOf?.(i) ?? []);
    if (!this.earthen) return input;
    const { graph, biomeOf, moistureOf, forestOf } = this.world!;
    const moisture = (k: number): number => moistureOf?.(k) ?? 1;
    Object.assign(input, regionPacks(graph, biomeOf, moisture).of(i));
    if (forestOf) Object.assign(input, withoutWood(input, forestOf(i), biomeOf(i), moisture(i)));
    return input;
  }

  /** Whether a settlement is grown (P-065) or laid out in wards. */
  private grows(input: Pick<SettlementInput, 'style' | 'piles' | 'pack'>): boolean {
    return this.grown !== null && this.terrain.edits !== null && packFor(input) !== null;
  }

  /**
   * Sends a settlement to the planner. One that grows needs the drawn ground under it first: false
   * while `budgetMs` a call has not read it all.
   */
  private request(i: number, input: SettlementInput, budgetMs: number, priority: number): boolean {
    let patch: GroundPatch | null;
    if (this.grows(input)) {
      const pack = packFor(input)!;
      // A kit is loaded with the first settlement that needs it.
      const guests = input.guests && PACKS[input.guests.pack];
      for (const p of guests ? [pack, guests] : [pack])
        if (p.kit) void this.grown!.useKit(p.kit, kitOf(p), packFiles(p));
      patch = this.patches.sample(input, budgetMs, priority, this.world!.highWater?.(i));
      if (!patch) return false;
    } else {
      this.requestWards(i, input);
      return true;
    }
    const { ground: _g, ...rest } = input;
    const p = this.emptyState(i, input.center);
    p.patch = patch;
    this.plans.set(i, p);
    const past = this.world!.pastOf?.(i);
    this.planner!.send({
      type: 'plan',
      id: this.nextId++,
      input: rest,
      shore: null,
      patch,
      ...(past ? { past } : {}),
    });
    return true;
  }

  /** Has settlement `i` laid out in wards, with the shore that is drawn there first. */
  private requestWards(i: number, dry: SettlementInput): void {
    const { world } = this;
    const planner = this.planner!;
    const sw = this.sw!;
    this.plans.set(i, this.emptyState(i, dry.center));
    const send = (shore: ShoreTile[] | null): void => {
      const input = shore
        ? settlementInput(this.factsFor(i), i, dry.anchors, shoreWater(shore))
        : dry;
      const { ground: _g, ...rest } = input;
      planner.send({ type: 'plan', id: this.nextId++, input: rest, shore });
    };
    const { freeboard } = world!;
    if (!freeboard || !nearWater(sw, i)) {
      send(null);
      return;
    }
    planner.inFlight++;
    freeboard(i, shoreKeys(sw, i))
      .catch((err: unknown) => {
        console.warn(`No drawn shore at settlement ${i}: its plan reads the global grid`, err);
        return null;
      })
      .then((shore) => {
        planner.inFlight--;
        if (this.planner === planner) send(shore);
      })
      .catch((err: unknown) => console.error(`Settlement ${i} could not be planned`, err));
  }

  /** How near (m) the camera must come for settlement i to be planned. */
  private planRange(i: number): number {
    return i >= this.hamlet0
      ? HAMLET_RANGE * this.zoom
      : this.prismRange * this.zoom + this.reach[i]!;
  }

  private emptyState(i: number, center: [number, number, number]): PlanState {
    return {
      index: i,
      plan: null,
      frame: new SettlementFrame(center, this.world!.radius),
      chunks: new Map(),
      i0: 0,
      j0: 0,
      across: 1,
      down: 1,
      slot: -1,
      prisms: null,
      prismKey: '',
      lights: null,
      lightKey: '',
      plumeKeys: null,
      plumesDirty: false,
      coverage: null,
      ruin: null,
      patch: null,
      paved: null,
      dust: null,
      dusted: false,
      lastUsed: this.frame,
    };
  }

  /** Lighting level of settlement `i`: 1 lit, 0.4 dimmed, 0 blacked out (for a game layer). */
  setLighting(i: number, level: number): void {
    this.levels.set(i, Math.max(0, Math.min(1, level)));
    this.grown?.setLighting(i, level);
    const p = this.plans.get(i);
    if (p) {
      p.lightKey = '';
      for (const c of p.chunks.values()) if (c.mesh) c.mesh.userData.level = this.levels.get(i);
    }
  }

  /**
   * The color of settlement `i`'s flags and banners (sRGB, `BANNERS` or another), for a game whose
   * realms have theirs; null for what its people fly (`bannerOf`). Best given before the eye comes
   * near: a settlement in view is built again.
   */
  setBanner(i: number, color: string | null): void {
    if ((this.banners.get(i) ?? null) === color) return;
    if (color === null) this.banners.delete(i);
    else this.banners.set(i, color);
    const plan = this.plans.get(i)?.plan;
    if (plan) this.grown?.setBanner(i, color ?? bannerOf(plan.grown?.grown.people));
  }

  /**
   * What the people of settlement `i` hold to and how they stand to it (P-077), for the middle of
   * their temple; null where nobody has said, and a hearth burns there. Best given before the eye
   * comes near: a settlement in view is built again. A body meets what stands there (`obstacles`).
   */
  setFaith(i: number, sign: TempleSign | null): void {
    const old = this.faiths.get(i);
    if (old?.aspect === sign?.aspect && old?.stance === sign?.stance) return;
    if (sign) this.faiths.set(i, { ...sign });
    else this.faiths.delete(i);
    const p = this.plans.get(i);
    if (!p?.plan?.grown || !believe(p.plan.grown, sign)) return;
    // Another object: who keeps what a body meets of it looks again.
    p.plan = { ...p.plan };
    this.grown?.redraw(i);
  }

  /** Ruin state of building `b` of settlement `i` (Ruin.Intact, Damaged, Ruined). */
  setRuin(i: number, b: number, state: number): boolean {
    const p = this.plans.get(i);
    if (!p?.plan) return false;
    p.ruin ??= new Uint8Array(p.plan.buildings.length / BUILDING_FIELDS);
    if (b < 0 || b >= p.ruin.length) return false;
    p.ruin[b] = state;
    if (p.plan.grown)
      this.grown?.setRuin(
        i,
        b,
        state === Ruin.Ruined ? 'ruined' : state === Ruin.Damaged ? 'scorched' : null,
      );
    const o = b * BUILDING_FIELDS;
    const key = this.chunkKey(
      p,
      Math.floor(p.plan.buildings[o]! / CHUNK),
      Math.floor(p.plan.buildings[o + 1]! / CHUNK),
    );
    const c = p.chunks.get(key);
    if (c && !this.patchRuin(p, c, b, state)) c.dirty = true;
    p.plumesDirty = true;
    return true;
  }

  /** Rewrites one building of a built chunk in place; false to rebuild the chunk. */
  private patchRuin(p: PlanState, c: Chunk, b: number, state: number): boolean {
    const mesh = c.mesh;
    const range = (mesh?.userData.ranges as Map<number, [number, number]> | undefined)?.get(b);
    if (!mesh || !range) return false;
    const w = this.writer(p, c);
    if (!writeBuilding(w, p.plan!, b, mesh.userData.lod as Lod, this.groundAt(p), state))
      return false;
    const geo = mesh.geometry;
    const attr = (name: string) => geo.getAttribute(name) as BufferAttribute;
    const target = {
      position: attr('position').array as Float32Array,
      normal: attr('normal').array as Float32Array,
      color: attr('color').array as Float32Array,
      ground: attr('cityGround').array as Float32Array,
      wall: attr('cityWall').array as Float32Array,
      paint: attr('cityPaint').array as Float32Array,
      soft: attr('citySoft').array as Float32Array,
      triangles: 0,
    };
    if (!patchRange(target, range[0], range[1], w.finish())) return false;
    for (const [name, k] of [
      ['position', 3],
      ['normal', 3],
      ['color', 3],
      ['cityGround', 1],
      ['cityWall', 4],
      ['cityPaint', 3],
      ['citySoft', 4],
    ] as const) {
      const a = attr(name);
      a.addUpdateRange(range[0] * 3 * k, range[1] * 3 * k);
      a.needsUpdate = true;
    }
    return true;
  }

  /**
   * Whether unit direction `d` lies on a planned town's built ground: true
   * on its blocks and streets, false on its natural ground (woods, parks, fields), null
   * where no plan covers it.
   */
  builtAt(d: Readonly<Vec3d>): boolean | null {
    for (const p of this.plans.values()) {
      const plan = p.plan;
      if (!plan) continue;
      const f = p.frame;
      if (d.x * f.cx + d.y * f.cy + d.z * f.cz < 0.9999) continue;
      const [x, y] = f.toPlane(d.x, d.y, d.z);
      const i = Math.floor(x / MASK_CELL);
      const j = Math.floor(y / MASK_CELL);
      if (
        i < plan.maskX0 ||
        j < plan.maskY0 ||
        i >= plan.maskX0 + plan.maskNx ||
        j >= plan.maskY0 + plan.maskNy
      )
        continue;
      return maskBuilt(plan, x, y);
    }
    return null;
  }

  /**
   * The painterly study's grass mask (WP-2.49): for directions within `reach` m of `center`,
   * how much grass a planned town lets grow there, 0..1: none on its streets, buildings and
   * standing landmarks, a little in courtyards and yards, all of it on gardens and its natural
   * ground, and TOWN_GREEN on greens and crofts, TOWN_PARK on parks (grass there whatever the cell's forest
   * or fields). Null where no plan reaches.
   */
  grassTester(center: Readonly<Vec3d>, reach: number): ((d: Readonly<Vec3d>) => number) | null {
    const tests: ((d: Readonly<Vec3d>) => number)[] = [];
    for (const p of this.plans.values()) {
      const plan = p.plan;
      if (!plan) continue;
      const f = p.frame;
      const [cx, cy] = f.toPlane(center.x, center.y, center.z);
      const [x0, y0, x1, y1] = plan.bounds;
      if (cx < x0 - reach || cx > x1 + reach || cy < y0 - reach || cy > y1 + reach) continue;
      const near = (x: number, y: number, r: number) =>
        Math.abs(x - cx) < reach + r && Math.abs(y - cy) < reach + r;
      const b = plan.buildings;
      const houses: number[] = [];
      for (let i = 0; i < b.length; i += BUILDING_FIELDS)
        if (near(b[i]!, b[i + 1]!, b[i + 3]! + b[i + 4]!)) houses.push(i);
      const streets: [number, number, number, number, number][] = [];
      const { streetPoints: sp, streetOffsets: so, streetKinds: sk } = plan;
      for (let s = 0; s < sk.length; s++) {
        const half = plan.grown?.grown.streets[s]?.halfWidth ?? STREET_HALF_WIDTH[sk[s]!] ?? 3;
        // Blades lean, and the carpet's nodes stand about a meter apart.
        const margin = plan.grown ? 1.5 : 0.6;
        for (let k = so[s]!; k + 3 < so[s + 1]!; k += 2) {
          const [ax, ay, bx, by] = [sp[k]!, sp[k + 1]!, sp[k + 2]!, sp[k + 3]!];
          if (near((ax + bx) / 2, (ay + by) / 2, Math.hypot(bx - ax, by - ay) / 2 + half))
            streets.push([ax, ay, bx, by, half + margin]);
        }
      }
      // Feet keep the way to each door short.
      for (const q of plan.grown?.grown.trodden ?? [])
        for (let k = 0; k + 3 < q.length; k += 2) {
          const [ax, ay, bx, by] = [q[k]!, q[k + 1]!, q[k + 2]!, q[k + 3]!];
          if (near((ax + bx) / 2, (ay + by) / 2, Math.hypot(bx - ax, by - ay) / 2 + 1))
            streets.push([ax, ay, bx, by, 0.9]);
        }
      // A block with its ground and its bounds (west, south, east, north), found once.
      const blocks: [Float32Array, number, number, number, number, number][] = [];
      const { blockPoints: bp, blockOffsets: bo, blockInfo: bi } = plan;
      for (let k = 0; k + 1 < bo.length; k++) {
        const pts = bp.subarray(bo[k]!, bo[k + 1]!);
        let inBox = false;
        for (let q = 0; q < pts.length && !inBox; q += 2) inBox = near(pts[q]!, pts[q + 1]!, 60);
        if (!inBox) continue;
        let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
        for (let q = 0; q < pts.length; q += 2) {
          w = Math.min(w, pts[q]!);
          e = Math.max(e, pts[q]!);
          s = Math.min(s, pts[q + 1]!);
          n = Math.max(n, pts[q + 1]!);
        }
        blocks.push([pts, bi[k * 4 + 1]!, w, s, e, n]);
      }
      for (const [ax, ay, bx, by, r] of plan.grown?.grown.floors ?? [])
        if (near((ax + bx) / 2, (ay + by) / 2, Math.hypot(bx - ax, by - ay) / 2 + r))
          streets.push([ax, ay, bx, by, r + 0.5]);
      // Nothing grows up through a harbor's planks.
      for (const w of plan.grown?.grown.harbor?.decks ?? []) {
        const [u, v] = [w.halfLength * Math.cos(w.angle), w.halfLength * Math.sin(w.angle)];
        if (near(w.x, w.y, w.halfLength + w.halfWidth))
          streets.push([w.x - u, w.y - v, w.x + u, w.y + v, w.halfWidth + 1]);
      }
      const marks = plan.landmarks.filter((l) => l.building < 0 && near(l.x, l.y, l.size));
      // Feet keep an earthen settlement bare; between its yards the open ground's own grass grows.
      const dressing = plan.grown?.grown.dressing;
      const earthen = !!dressing;
      // What reaches a cell of GRASS_CELL m, found when a point first asks for it: a town's middle
      // has hundreds of pieces within reach, and the grass asks for some 15,000 points.
      const half = GRASS_CELL * Math.SQRT1_2;
      const cells = new Map<number, ReturnType<typeof piecesAt>>();
      const piecesAt = (x: number, y: number) => ({
        streets: streets.filter(
          ([ax, ay, bx, by, w]) => segDist(x, y, ax, ay, bx, by).d < w + half,
        ),
        houses: houses.filter(
          (i) => Math.hypot(x - b[i]!, y - b[i + 1]!) < b[i + 3]! + b[i + 4]! + 1.2 + half,
        ),
        marks: marks.filter((l) => Math.hypot(x - l.x, y - l.y) < l.size + 0.8 + half),
        blocks: blocks.filter(
          ([, , w, s, e, n]) => x > w - half && x < e + half && y > s - half && y < n + half,
        ),
      });
      tests.push((d) => {
        const [x, y] = f.toPlane(d.x, d.y, d.z);
        const [i0, j0] = [Math.floor(x / GRASS_CELL), Math.floor(y / GRASS_CELL)];
        const key = i0 * 65536 + j0;
        let cell = cells.get(key);
        if (!cell)
          cells.set(key, (cell = piecesAt((i0 + 0.5) * GRASS_CELL, (j0 + 0.5) * GRASS_CELL)));
        const { streets, houses, marks, blocks } = cell;
        for (const [ax, ay, bx, by, half] of streets)
          if (segDist(x, y, ax, ay, bx, by).d < half) return 0;
        for (const i of houses) {
          const c = Math.cos(b[i + 2]!);
          const sn = Math.sin(b[i + 2]!);
          const dx = x - b[i]!;
          const dy = y - b[i + 1]!;
          if (
            Math.abs(dx * c + dy * sn) < b[i + 3]! + 0.8 &&
            Math.abs(-dx * sn + dy * c) < b[i + 4]! + 0.8
          )
            return 0;
        }
        for (const l of marks) if (Math.hypot(x - l.x, y - l.y) < l.size + 0.8) return 0;
        for (const [pts, ground] of blocks)
          if (pointInPoly(x, y, pts) && earthen) {
            // A wet land's grows wherever nobody walks, the climate's own.
            if (dressing.damp)
              return ground === Ground.Croft || ground === Ground.Green
                ? 1
                : ground === Ground.Square
                  ? 0.03
                  : 0.5;
            return ground === Ground.Croft ? 0.3 : 0;
          } else if (pointInPoly(x, y, pts))
            return ground === Ground.Green || ground === Ground.Croft
              ? TOWN_GREEN
              : ground === Ground.Park
                ? TOWN_PARK
                : ground === Ground.Garden || ground === Ground.Cemetery
                  ? 1
                  : 0.15;
        return 1;
      });
    }
    if (tests.length === 0) return null;
    return (d) => {
      let w = TOWN_PARK;
      for (const t of tests) w = Math.min(w, t(d));
      return w >= TOWN_GREEN || w < 1 ? w : 1;
    };
  }

  /**
   * The tufts, bushes and stones of the earthen plans within `reach` m of `center`
   * (`Dressing.plants`), for the ground cover to draw.
   */
  planted(center: Readonly<Vec3d>, reach: number): PlantedCover[] {
    const out: PlantedCover[] = [];
    const at: [number, number, number] = [0, 0, 0];
    for (const p of this.plans.values()) {
      const plants = p.plan?.grown?.grown.dressing?.plants;
      if (!plants) continue;
      const [cx, cy] = p.frame.toPlane(center.x, center.y, center.z);
      for (let o = 0; o < plants.length; o += PLANT_FIELDS) {
        const [kind, x, y, angle, scale] = plants.subarray(o, o + PLANT_FIELDS);
        if (Math.abs(x! - cx) > reach || Math.abs(y! - cy) > reach) continue;
        p.frame.toSphere(x!, y!, at);
        const item = {
          kind: DRESS_KINDS[kind!]!,
          d: new Vec3d(...at),
          angle: angle!,
          scale: scale!,
        };
        out.push(p.dust && STONES.has(item.kind) ? { ...item, tone: p.dust.seen } : item);
      }
    }
    return out;
  }

  /** Finds the dust of an earthen plan's ground, once its tile is in, and gives it to what wears it. */
  private findDust(p: PlanState): void {
    if (p.dusted || !p.plan?.grown?.grown.dressing) return;
    const [x0, y0, x1, y1] = p.plan.bounds;
    const reach = Math.min(160, 0.35 * Math.min(x1 - x0, y1 - y0));
    const center = new Vec3d(...p.plan.center);
    const damp = !!p.plan.grown.grown.dressing.damp;
    const found = dustAt(this.terrain, center, reach, damp);
    // Until the ground's own tile is in, the climate's: a town does not arrive on green grass.
    if (!found && p.dust) return;
    p.dust = found ?? climateDust(this.terrain, center, damp);
    p.dusted = found !== null;
    this.grown?.setDust(p.index, p.dust.seen);
    if (p.slot >= 0) this.terrain.cityGround?.setDust(p.slot, p.dust.ground, p.dust.green);
    this.onDust?.(center, ownReach(p.plan));
  }

  /**
   * Called when the dust is found of the plan round `center`, whose own things stand within `reach`
   * m (the scene plants its stones anew, in that tone).
   */
  onDust: ((center: Vec3d, reach: number) => void) | null = null;

  /**
   * Called when a plan arrives near the camera: the scene places anew what grows within `reach` m
   * of its middle, and where the ground's operators from `since` on reach.
   */
  onNearPlan: ((center: Vec3d, reach: number, since: number) => void) | null = null;

  /**
   * Whether every settlement whose ground may come within `reach` m of `d` has its plan: until then
   * the ground there can still change.
   */
  plannedNear(d: Readonly<Vec3d>, reach: number): boolean {
    if (!this.enabled || !this.world || !this.planner) return true;
    const R = this.world.radius;
    const p = this.points;
    for (let i = 0; i < this.reach.length; i++) {
      if (this.plans.get(i)?.plan) continue;
      const dot = d.x * p[i * 3]! + d.y * p[i * 3 + 1]! + d.z * p[i * 3 + 2]!;
      const off = Math.acos(Math.min(1, dot)) * R;
      if (off < Math.min(this.planRange(i), reach + this.reach[i]! - 2000 + GROUND_EDGE))
        return false;
    }
    return true;
  }

  /** The packed plan of settlement i, if built (colliders, places, landmarks). */
  plan(i: number): PackedPlan | null {
    return this.plans.get(i)?.plan ?? null;
  }

  /**
   * The settlements within `reach` m of `d`, for the obstacle records (WP-2.119): each near the
   * camera with its plan, null while the planner is at it.
   */
  townsNear(d: Readonly<Vec3d>, reach: number): TownPlace[] {
    const out: TownPlace[] = [];
    if (!this.enabled || !this.world) return out;
    const R = this.world.radius;
    for (const p of this.plans.values()) {
      const { cx, cy, cz } = p.frame;
      // The plan's own bounds, or the most its people take up before it is laid out.
      const own = p.plan ? ownReach(p.plan) : this.reach[p.index]! - 2000;
      const center = new Vec3d(cx, cy, cz);
      if (center.distanceTo(d) * R > reach + own) continue;
      out.push({ center, reach: own, plan: p.plan });
    }
    return out;
  }

  private chunkKey(p: PlanState, ci: number, cj: number): number {
    return (cj - p.j0) * p.across + (ci - p.i0);
  }

  private onReply(r: FromCityWorker): void {
    if (r.type === 'error') return;
    for (const p of this.plans.values()) {
      if (r.type === 'plan' && !p.plan && p.frame && `s${p.index}` === r.plan.key) {
        this.stats.planMs = r.ms;
        this.attachPlan(p, r.plan);
        return;
      }
      if (r.type === 'field' && p.plan?.key === r.key) {
        const c = p.chunks.get(this.chunkKey(p, r.ci, r.cj));
        if (!c) return;
        const ground = this.terrain.cityGround;
        if (!ground || p.slot < 0) return;
        const slot = this.freeFieldSlot();
        ground.writeField(slot, r.data);
        this.fieldOwners[slot] = { plan: p.index, chunk: this.chunkKey(p, r.ci, r.cj) };
        this.fieldClock[slot] = this.frame;
        c.field = slot;
        ground.setChunk(p.slot, this.chunkKey(p, r.ci, r.cj), slot);
        return;
      }
    }
  }

  private freeFieldSlot(): number {
    let best = 0;
    for (let s = 0; s < FIELD_SLOTS; s++) {
      if (!this.fieldOwners[s]) return s;
      if (this.fieldClock[s]! < this.fieldClock[best]!) best = s;
    }
    const owner = this.fieldOwners[best]!;
    const p = this.plans.get(owner.plan);
    const c = p?.chunks.get(owner.chunk);
    if (p && c) {
      c.field = -1;
      c.fieldRequested = false;
      if (p.slot >= 0) this.terrain.cityGround?.setChunk(p.slot, owner.chunk, -1);
    }
    this.fieldOwners[best] = null;
    return best;
  }

  /** Ruin by site id, kept until the site's plan arrives. */
  private readonly siteRuin = new Map<number, number>();

  /**
   * Ruin (0..1) of the site a game layer passed as an anchor: that share of the site's
   * buildings is damaged, about half of it ruined, chosen by a fixed hash so more
   * ruin only ever adds to what is broken.
   */
  setSiteRuin(id: number, ruin: number): void {
    this.siteRuin.set(id, ruin);
    for (const p of this.plans.values()) if (p.plan) this.applySiteRuin(p);
  }

  private applySiteRuin(p: PlanState): void {
    for (const t of p.plan!.places) {
      if (t.anchor === undefined || !this.siteRuin.has(t.anchor)) continue;
      const share = this.siteRuin.get(t.anchor)!;
      for (const b of t.buildings ?? []) {
        const h = (((b + 1) * 2654435761) >>> 0) / 4294967296;
        const state = h < share * 0.5 ? Ruin.Ruined : h < share ? Ruin.Damaged : Ruin.Intact;
        if ((p.ruin?.[b] ?? 0) !== state) this.setRuin(p.index, b, state);
      }
    }
  }

  private attachPlan(p: PlanState, plan: PackedPlan): void {
    p.plan = plan;
    const since = this.terrain.edits?.stack.operatorCount ?? 0;
    this.layGround(p, plan);
    if (
      this.lastEye &&
      this.lastEye
        .clone()
        .normalize()
        .dot(new Vec3d(...plan.center)) > Math.cos(15_000 / this.world!.radius)
    )
      this.onNearPlan?.(new Vec3d(...plan.center), ownReach(plan) + GROUND_EDGE, since);
    if (!this.delivered.has(p.index)) {
      this.delivered.add(p.index);
      this.onPlan?.(p.index, plan);
    }
    const [x0, y0, x1, y1] = plan.bounds;
    p.i0 = Math.floor(x0 / CHUNK);
    p.j0 = Math.floor(y0 / CHUNK);
    p.across = Math.floor(x1 / CHUNK) - p.i0 + 1;
    p.down = Math.floor(y1 / CHUNK) - p.j0 + 1;
    const R = this.world!.radius;
    const chunkOf = (x: number, y: number) => {
      const ci = Math.floor(x / CHUNK);
      const cj = Math.floor(y / CHUNK);
      const key = this.chunkKey(p, ci, cj);
      let c = p.chunks.get(key);
      if (!c) {
        const d = p.frame.toSphere((ci + 0.5) * CHUNK, (cj + 0.5) * CHUNK);
        const center = new Vec3d(d[0] * R, d[1] * R, d[2] * R);
        c = {
          ci,
          cj,
          lod: Lod.None,
          mesh: null,
          center,
          origin: center.clone(),
          dirty: false,
          field: -1,
          fieldRequested: false,
          buildings: [],
          blocks: [],
          landmarks: [],
          wallSections: [],
          towers: [],
          gates: [],
        };
        p.chunks.set(key, c);
      }
      return c;
    };
    const b = plan.buildings;
    const nb = b.length / BUILDING_FIELDS;
    for (let i = 0; i < nb; i++)
      chunkOf(b[i * BUILDING_FIELDS]!, b[i * BUILDING_FIELDS + 1]!).buildings.push(i);
    const { blockPoints: bp, blockOffsets: bo } = plan;
    const nblocks = bo.length - 1;
    const coverage = new Float32Array(nblocks);
    for (let i = 0; i < nb; i++) {
      const blk = b[i * BUILDING_FIELDS + 12]!;
      if (blk >= 0 && blk < nblocks)
        coverage[blk]! += 4 * b[i * BUILDING_FIELDS + 3]! * b[i * BUILDING_FIELDS + 4]!;
    }
    for (let k = 0; k < nblocks; k++) {
      let cx = 0;
      let cy = 0;
      const n = (bo[k + 1]! - bo[k]!) / 2;
      for (let i = bo[k]!; i < bo[k + 1]!; i += 2) {
        cx += bp[i]!;
        cy += bp[i + 1]!;
      }
      chunkOf(cx / n, cy / n).blocks.push(k);
      coverage[k] = coverage[k]! / Math.max(1, plan.blockInfo[k * 4 + 3]!);
    }
    p.coverage = coverage;
    plan.landmarks.forEach((l, i) => chunkOf(l.x, l.y).landmarks.push(i));
    // The wall (WP-2.39): each section by its middle vertex, towers and gates where they stand.
    if (plan.wall) {
      plan.wall.sections.forEach((sc, i) => {
        const k = Math.floor(sc.points.length / 4) * 2;
        const [x, y] =
          sc.points.length === 4
            ? [(sc.points[0]! + sc.points[2]!) / 2, (sc.points[1]! + sc.points[3]!) / 2]
            : [sc.points[k]!, sc.points[k + 1]!];
        chunkOf(x, y).wallSections.push(i);
      });
      plan.wall.towers.forEach((t, i) => chunkOf(t.x, t.y).towers.push(i));
      plan.wall.gates.forEach((g, i) => chunkOf(g.x, g.y).gates.push(i));
    }
    if (this.siteRuin.size) this.applySiteRuin(p);
  }

  /**
   * Lays a grown settlement's ground (its terraces, streets and pads join the terrain's edits, once)
   * and hands it to the layer that draws it near. One planned for the map alone keeps its ground
   * for when the eye comes near.
   */
  private layGround(p: PlanState, plan: PackedPlan): void {
    const { grown } = this;
    const { edits } = this.terrain;
    if (!plan.grown || !grown || !edits || !this.world) return;
    const R = this.world.radius;
    const eye = this.lastEye?.clone().normalize();
    const away = eye ? Math.acos(Math.min(1, eye.dot(new Vec3d(...plan.center)))) * R : Infinity;
    if (away > this.planRange(p.index) + RELEASE) return;
    if (!edits.hasSettlement(plan.key)) {
      const [x0, y0, x1, y1] = plan.bounds;
      const reach = Math.hypot(Math.max(-x0, x1), Math.max(-y0, y1)) + 40;
      const ops = groundOperators(plan.grown, p.frame, {
        ref: p.index,
        radius: R,
        context: groundContext(edits, p.frame, reach),
        patch: p.patch,
      });
      this.terrain.refreshGround(edits.adoptSettlement(plan.key, ops) ?? []);
    }
    p.patch = null;
    const paved = { at: this.groundAt(p), missed: false, since: this.frame };
    p.paved = paved;
    const flag = this.banners.get(p.index) ?? bannerOf(plan.grown.grown.people);
    const ground: GroundHeight = (x, y) => {
      const h = paved.at(x, y);
      if (h === null) paved.missed = true;
      return h;
    };
    believe(plan.grown, this.faiths.get(p.index) ?? null);
    grown.setPlan(p.index, p.frame, plan.grown, ground, undefined, flag);
    grown.setLighting(p.index, this.levels.get(p.index) ?? 1);
    if (p.dust) grown.setDust(p.index, p.dust.seen);
  }

  /** Paving laid where a tile's data was missing is laid again, once it may have come. */
  private repave(p: PlanState): void {
    if (!p.paved?.missed || this.frame - p.paved.since < 60) return;
    p.paved.at = this.groundAt(p);
    p.paved.missed = false;
    p.paved.since = this.frame;
    this.grown?.groundChanged(p.index);
  }

  /** Settlements near the eye wait for the ground they grow on. */
  private wanting = false;
  /** Whether the map's cities wait (`prefetch`): the scene says so while its ground is not all there. */
  resting = false;
  /** The time a frame may read a settlement's ground (ms). */
  patchBudgetMs = 3;

  /** Builds and places the settlements around `eye`. */
  private lastEye: Vec3d | null = null;
  /** The share of the windows still lit at the eye's hour (nightHours.ts). */
  private awake = 1;

  update(eye: Readonly<Vec3d>, heightAboveGround: number, view?: CullView): void {
    this.frame++;
    this.lastEye = new Vec3d(eye.x, eye.y, eye.z);
    this.awake = windowsAwake(solarHour(eye, this.lighting.sunDirection.value));
    const world = this.world;
    const opts = this.terrain.meshOptions();
    const ground = this.terrain.cityGround;
    if (ground !== this.lastGround) {
      // A new terrain world: its buffers start empty.
      this.lastGround = ground;
      this.planSlots.fill(null);
      this.fieldOwners.fill(null);
      for (const p of this.plans.values()) {
        p.slot = -1;
        for (const c of p.chunks.values()) {
          c.field = -1;
          c.fieldRequested = false;
        }
      }
    }
    const show =
      this.enabled &&
      world !== null &&
      opts !== null &&
      opts.mode === 'biome' &&
      heightAboveGround < this.maxAltitude;
    this.group.visible = show;
    this.planner?.poll(this.buildBudgetMs);
    if (!show || !this.sw) {
      this.wanting = false;
      this.pump();
      return;
    }
    const R = world.radius;
    const nadir = eye.clone().normalize();
    // Settlements in reach, nearest first.
    const near: { i: number; d: number }[] = [];
    const pts = this.points;
    for (let i = 0; i < this.reach.length; i++) {
      const dot = nadir.x * pts[i * 3]! + nadir.y * pts[i * 3 + 1]! + nadir.z * pts[i * 3 + 2]!;
      const d = Math.acos(Math.min(1, dot)) * R;
      if (d < this.planRange(i)) near.push({ i, d });
    }
    near.sort((a, b) => a.d - b.d);
    this.wanting = false;
    for (const { i } of near) {
      let p = this.plans.get(i);
      if (!p) {
        if (!this.planner || this.planner.inFlight > 0) continue;
        // One settlement's ground is read at a time, the nearest first.
        if (this.wanting) continue;
        const input = this.inputOf(i);
        if (!this.request(i, input, this.planner.async ? this.patchBudgetMs : 200, 1e5)) {
          this.wanting = true;
          continue;
        }
        p = this.plans.get(i)!;
      }
      p.lastUsed = this.frame;
    }
    // Release far plans.
    for (const [i, p] of this.plans) {
      const pt = new Vec3d(pts[i * 3]!, pts[i * 3 + 1]!, pts[i * 3 + 2]!);
      const d = Math.acos(Math.min(1, pt.dot(nadir))) * R;
      if (d > this.planRange(i) + RELEASE && p.plan) this.releasePlan(p);
    }
    // Ground slots for the nearest planned settlements.
    const planned = near.filter((x) => this.plans.get(x.i)?.plan).slice(0, PLAN_SLOTS);
    for (const { i } of planned) this.findDust(this.plans.get(i)!);
    const want = new Set(planned.map((x) => x.i));
    for (let s = 0; s < PLAN_SLOTS; s++) {
      const owner = this.planSlots[s];
      if (owner !== null && owner !== undefined && !want.has(owner)) {
        const p = this.plans.get(owner);
        if (p) this.dropSlot(p);
      }
    }
    if (ground) {
      for (const { i } of planned) {
        const p = this.plans.get(i)!;
        if (p.slot >= 0 || p.across * p.down > CHUNKS_PER_PLAN) continue;
        const free = this.planSlots.indexOf(null);
        if (free < 0) break;
        p.slot = free;
        this.planSlots[free] = i;
        // A village on piles builds nothing on the ground: at its shore the natural ground shows.
        const built = p.plan!.grown?.grown.piles ? { ...p.plan!, maskNx: 0, maskNy: 0 } : p.plan!;
        ground.setPlan(free, p.i0, p.j0, p.across, built);
        if (p.dust) ground.setDust(free, p.dust.ground, p.dust.green);
        ground.setRecord(world.recordOf(i), free);
      }
    }
    // Chunks: detail by distance, fields near the camera, meshes within the frame's build budget.
    const lease = layerLease(this.builds, this.ownBuilds, this.buildBudgetMs, 'settlements');
    let pending = 0;
    let triangles = 0;
    let draws = 0;
    let chunks = 0;
    for (const { i } of near) {
      const p = this.plans.get(i);
      if (!p?.plan) {
        pending++;
        continue;
      }
      // A village on piles stands in the water at every distance: the grown layer draws it all.
      if (p.plan.grown?.grown.piles) continue;
      const prismChunks: Chunk[] = [];
      const lit: Chunk[] = [];
      this.repave(p);
      // Where the grown layer stands, the boxes begin at its range's end.
      const from = p.plan.grown && this.grown?.covers(i) ? this.grown.ranges.far : 0;
      for (const [key, c] of p.chunks) {
        // A zoomed sensor (a targeting pod) sees detail as if `zoom` times nearer.
        const d = (eye.distanceTo(c.center) - CHUNK * 0.7) / this.zoom;
        const lod: Lod =
          d < this.kitRange && !p.plan.grown
            ? Lod.Kit
            : d < this.boxRange
              ? Lod.Box
              : d < this.prismRange
                ? Lod.Prism
                : Lod.None;
        if (
          ground &&
          p.slot >= 0 &&
          d < FIELD_RANGE &&
          c.field < 0 &&
          !c.fieldRequested &&
          this.planner
        ) {
          c.fieldRequested = true;
          this.planner.send(
            { type: 'field', id: this.nextId++, key: p.plan.key, ci: c.ci, cj: c.cj },
            p.plan,
          );
        }
        if (c.field >= 0) this.fieldClock[c.field] = this.frame;
        if (lod === Lod.Prism) prismChunks.push(c);
        // Near by, a grown settlement has its own lanterns.
        if ((lod === Lod.Box || lod === Lod.Kit) && !p.plan.grown) lit.push(c);
        if (lod !== c.lod || c.dirty) {
          if (lod === Lod.Box || lod === Lod.Kit) {
            if (!lease.next()) {
              pending++;
            } else {
              const mesh = this.buildChunk(p, c, lod);
              if (mesh) {
                this.dropMesh(c.mesh);
                c.mesh = mesh;
                c.lod = lod;
                c.dirty = false;
              } else pending++;
            }
          } else {
            this.dropMesh(c.mesh);
            c.mesh = null;
            c.lod = lod;
            c.dirty = false;
          }
        }
        void key;
        if (c.mesh) {
          // The cull sphere at the chunk's ground, not the sea: on high ground a sphere at
          // sea level left the frustum while the buildings were still in view.
          const ud = c.mesh.userData;
          ud.from = from;
          const ex = this.terrain.exaggerationUniform.value;
          const lift = (((ud.groundLo as number) + (ud.groundHi as number)) / 2) * ex;
          const cull = c.center
            .clone()
            .normalize()
            .scale(c.center.length() + lift);
          const radius =
            760 +
            (((ud.groundHi as number) - (ud.groundLo as number)) / 2) * ex +
            (ud.top as number);
          const seen = !view || !sphereOutsideView(cull, radius, view);
          placeCameraRelative(c.mesh, c.origin, eye);
          // Chunks with nothing to draw stay hidden (no empty draws).
          c.mesh.visible = seen && (c.mesh.userData.triangles as number) > 0;
          if (c.mesh.visible) {
            draws++;
            chunks++;
            triangles += c.mesh.userData.triangles as number;
          }
        }
      }
      // Prisms of the far chunks, merged per settlement.
      const pk = prismChunks
        .map((c) => this.chunkKey(p, c.ci, c.cj))
        .sort((a, b) => a - b)
        .join(',');
      if (pk !== p.prismKey && lease.next()) {
        const mesh = pk ? this.buildPrisms(p, prismChunks) : null;
        if (mesh || !pk) {
          this.dropMesh(p.prisms);
          p.prisms = mesh;
          p.prismKey = pk;
        }
      }
      if (p.prisms) {
        p.prisms.userData.from = from;
        placeCameraRelative(p.prisms, p.prisms.userData.origin as Vec3d, eye);
        p.prisms.visible = (p.prisms.userData.triangles as number) > 0;
        draws++;
        triangles += p.prisms.userData.triangles as number;
      }
      // Streetlights of the near chunks.
      // Near chunks light every street, far ones their arterials and majors.
      const keysOf = (l: Chunk[]) =>
        l
          .map((c) => this.chunkKey(p, c.ci, c.cj))
          .sort((a, b) => a - b)
          .join(',');
      const lk = `${keysOf(lit)}|${keysOf(prismChunks)}`;
      if (lk !== p.lightKey && (lk === '|' || lease.next())) {
        this.dropMesh(p.lights);
        p.lights = lk !== '|' ? this.buildLights(p, lit, prismChunks) : null;
        p.lightKey = lk;
      }
      if (p.lights) {
        placeCameraRelative(p.lights, p.lights.userData.origin as Vec3d, eye);
        p.lights.visible = true;
        draws++;
      }
      // Smoke and steam over stacks and cooling towers (burning landmarks),
      // as the effects system's emitters.
      if (this.effects && (!p.plumeKeys || p.plumesDirty) && lease.next()) {
        const keys = this.placePlumes(p, this.effects);
        if (keys !== undefined) {
          for (const k of p.plumeKeys ?? []) if (!keys.includes(k)) this.effects.remove(k);
          p.plumeKeys = keys;
          p.plumesDirty = false;
        }
      }
    }
    lease.close();
    this.stats.plans = [...this.plans.values()].filter((p) => p.plan).length;
    this.stats.chunks = chunks;
    this.stats.triangles = triangles;
    this.stats.draws = draws;
    this.stats.pending = pending + (this.planner?.inFlight ?? 0) + (this.grown?.stats.pending ?? 0);
  }

  private dropSlot(p: PlanState): void {
    if (p.slot < 0) return;
    const ground = this.terrain.cityGround;
    ground?.setRecord(this.world!.recordOf(p.index), -1);
    this.planSlots[p.slot] = null;
    for (let s = 0; s < FIELD_SLOTS; s++) {
      if (this.fieldOwners[s]?.plan === p.index) this.fieldOwners[s] = null;
    }
    for (const c of p.chunks.values()) {
      c.field = -1;
      c.fieldRequested = false;
    }
    p.slot = -1;
  }

  private releasePlan(p: PlanState): void {
    this.dropSlot(p);
    for (const c of p.chunks.values()) this.dropMesh(c.mesh);
    this.dropMesh(p.prisms);
    this.dropMesh(p.lights);
    for (const k of p.plumeKeys ?? []) this.effects?.remove(k);
    this.grown?.removePlan(p.index);
    this.plans.delete(p.index);
  }

  private dropMesh(m: Mesh | null): void {
    if (m) dropMesh(m);
  }

  /** The drawn ground (m) at local (x, y) of a plan, or null until its tile data is in. */
  private groundAt(p: PlanState): GroundAt {
    const opts = this.terrain.meshOptions()!;
    const samplers = new Map<
      string,
      ((sx: number, sy: number, d: Readonly<Vec3d>) => number) | null
    >();
    const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
    const d = new Vec3d();
    const tmp: [number, number, number] = [0, 0, 0];
    return (x, y) => {
      p.frame.toSphere(x, y, tmp);
      d.set(tmp[0], tmp[1], tmp[2]);
      const t = tileForDirection(d, MAX_TILE_LEVEL);
      const key = tileKeyString(t);
      let s = samplers.get(key);
      if (s === undefined) {
        const data = this.terrain.dataTile(dataTileFor(t));
        if (!data) {
          this.terrain.requestDataTile(dataTileFor(t), 1);
          s = null;
        } else s = surfaceSampler(t, t.level, data, opts);
        samplers.set(key, s);
      }
      if (!s) return null;
      directionToCubeFace(d, uv);
      const size = TILE_TEXELS * (1 << t.level);
      return Math.max(0, s(uv.u * size - t.x * TILE_TEXELS, uv.v * size - t.y * TILE_TEXELS, d));
    };
  }

  private writer(p: PlanState, c: { origin: Vec3d }): GeometryWriter {
    const w = new GeometryWriter(p.frame, [c.origin.x, c.origin.y, c.origin.z]);
    const plan = p.plan?.grown;
    w.plain = !!plan;
    const mud = plan && mudOf(plan, PACKS[plan.grown.pack]);
    if (mud) w.earth = srgb(parseInt(mud.slice(1), 16));
    w.filled = !!mud || (!!plan && !!PACKS[plan.grown.pack]?.damp);
    return w;
  }

  private buildChunk(p: PlanState, c: Chunk, lod: Lod): Mesh | null {
    const plan = p.plan!;
    const ground = this.groundAt(p);
    const w = this.writer(p, c);
    // Each building's triangle range, so a ruin state patches it in place.
    const ranges = new Map<number, [number, number]>();
    for (const b of c.buildings) {
      const start = w.triangles;
      if (!writeBuilding(w, plan, b, lod, ground, p.ruin?.[b] ?? Ruin.Intact)) return null;
      ranges.set(b, [start, w.triangles - start]);
    }
    for (const l of c.landmarks) if (!writeLandmark(w, plan, l, lod, ground)) return null;
    // The wall's pieces, each with its triangle range, for a ruin state to come (phase 3).
    const wallRanges: [number, number][] = [];
    if (!this.writeWall(w, plan, [c], lod, ground, wallRanges)) return null;
    const mesh = this.toMesh(w, c.origin, p);
    mesh.userData.ranges = ranges;
    mesh.userData.wallRanges = wallRanges;
    mesh.userData.lod = lod;
    return mesh;
  }

  private buildPrisms(p: PlanState, chunks: Chunk[]): Mesh | null {
    const origin = chunks[0]!.origin;
    const ground = this.groundAt(p);
    const w = this.writer(p, { origin });
    const blocks = chunks.flatMap((c) => c.blocks);
    if (!writePrisms(w, p.plan!, blocks, p.coverage!, ground)) return null;
    // Towers and stacks stay in view from afar, and the wall with its towers and gates.
    for (const c of chunks)
      for (const l of c.landmarks) writeLandmark(w, p.plan!, l, Lod.Prism, ground);
    if (!this.writeWall(w, p.plan!, chunks, Lod.Prism, ground)) return null;
    const mesh = this.toMesh(w, origin, p);
    mesh.userData.origin = origin;
    return mesh;
  }

  /**
   * The wall's sections, towers and gates of `chunks` at `lod` (WP-2.39); with `ranges`,
   * each piece's triangle range in order (sections, towers, gates). False while the
   * ground under a piece is not loaded.
   */
  private writeWall(
    w: GeometryWriter,
    plan: PackedPlan,
    chunks: Chunk[],
    lod: Lod,
    ground: GroundAt,
    ranges?: [number, number][],
  ): boolean {
    const wall = plan.wall;
    if (!wall) return true;
    const piece = (write: () => boolean) => {
      const start = w.triangles;
      if (!write()) return false;
      ranges?.push([start, w.triangles - start]);
      return true;
    };
    for (const c of chunks) {
      for (const i of c.wallSections)
        if (!piece(() => writeWallSection(w, wall, i, lod, ground))) return false;
      for (const i of c.towers)
        if (!piece(() => writeWallTower(w, wall, i, lod, ground))) return false;
      for (const i of c.gates)
        if (!piece(() => writeWallGate(w, wall, i, lod, ground))) return false;
    }
    return true;
  }

  private toMesh(w: GeometryWriter, origin: Vec3d, p: PlanState): Mesh {
    const g = w.finish();
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(g.position, 3));
    geo.setAttribute('normal', new BufferAttribute(g.normal, 3));
    geo.setAttribute('color', new BufferAttribute(g.color, 3));
    geo.setAttribute('cityGround', new BufferAttribute(g.ground, 1));
    geo.setAttribute('cityWall', new BufferAttribute(g.wall, 4));
    geo.setAttribute('cityPaint', new BufferAttribute(g.paint, 3));
    geo.setAttribute('citySoft', new BufferAttribute(g.soft, 4));
    const mesh = new Mesh(geo, this.material);
    mesh.frustumCulled = false;
    mesh.visible = false;
    // A grown settlement's own shells cast near the eye, where the boxes are not drawn.
    if (!p.plan?.grown) castShadows(mesh, 'buildings');
    const up = origin.clone().normalize();
    mesh.userData.up = new Vector3(up.x, up.y, up.z);
    mesh.userData.filled = w.filled ? 1 : 0;
    mesh.userData.triangles = g.triangles;
    // The ground's range under it and the tallest rise, for the cull sphere.
    let lo = Infinity;
    let hi = -Infinity;
    for (const h of g.ground) {
      if (h < lo) lo = h;
      if (h > hi) hi = h;
    }
    let top = 0;
    const up3 = [up.x, up.y, up.z];
    for (let i = 0; i < g.position.length; i += 3) {
      const r =
        g.position[i]! * up3[0]! + g.position[i + 1]! * up3[1]! + g.position[i + 2]! * up3[2]!;
      if (r > top) top = r;
    }
    mesh.userData.groundLo = Number.isFinite(lo) ? lo : 0;
    mesh.userData.groundHi = Number.isFinite(hi) ? hi : 0;
    mesh.userData.top = top + 20;
    mesh.userData.level = this.levels.get(p.index) ?? 1;
    this.group.add(mesh);
    return mesh;
  }

  private buildLights(p: PlanState, chunks: Chunk[], far: Chunk[] = []): Mesh | null {
    const plan = p.plan!;
    const level = this.levels.get(p.index) ?? 1;
    if (level <= 0) return null;
    const origin = (chunks[0] ?? far[0])!.origin;
    const keys = new Set(chunks.map((c) => this.chunkKey(p, c.ci, c.cj)));
    const farKeys = new Set(far.map((c) => this.chunkKey(p, c.ci, c.cj)));
    const ground = this.groundAt(p);
    const { streetPoints: sp, streetOffsets: so, streetKinds: sk } = plan;
    const kind = LIGHT_KINDS.window!;
    const color = [1, 0.72, 0.38].map((v) => v * level * (level < 1 ? 0.6 : 1));
    const R = this.world!.radius;
    const base: number[] = [];
    const up: number[] = [];
    const offset: number[] = [];
    const col: number[] = [];
    const tmp: [number, number, number] = [0, 0, 0];
    for (let s = 0; s < sk.length; s++) {
      if (sk[s]! > StreetKind.Minor) continue;
      const major = sk[s]! <= StreetKind.Major;
      let carry = 0;
      for (let i = so[s]!; i + 3 < so[s + 1]!; i += 2) {
        const ax = sp[i]!;
        const ay = sp[i + 1]!;
        const L = Math.hypot(sp[i + 2]! - ax, sp[i + 3]! - ay);
        for (let t = carry; t < L; t += this.lightSpacing) {
          const x = ax + ((sp[i + 2]! - ax) * t) / L;
          const y = ay + ((sp[i + 3]! - ay) * t) / L;
          const key = this.chunkKey(p, Math.floor(x / CHUNK), Math.floor(y / CHUNK));
          // Far chunks: arterials and majors, every other lamp.
          if (
            !keys.has(key) &&
            !(major && farKeys.has(key) && Math.round(t / this.lightSpacing) % 2 === 0)
          )
            continue;
          const h = ground(x, y);
          if (h === null) continue;
          p.frame.toSphere(x, y, tmp);
          base.push(tmp[0] * R - origin.x, tmp[1] * R - origin.y, tmp[2] * R - origin.z);
          up.push(tmp[0], tmp[1], tmp[2]);
          offset.push(tmp[0] * 7, tmp[1] * 7, tmp[2] * 7, h);
          col.push(color[0]!, color[1]!, color[2]!, kind.size * 1.3);
        }
        carry = (carry - L) % this.lightSpacing;
        if (carry < 0) carry += this.lightSpacing;
      }
    }
    const n = base.length / 3;
    if (n === 0) return null;
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', this.quad.getAttribute('position'));
    g.setIndex(this.quad.getIndex());
    g.setAttribute('lBase', new InstancedBufferAttribute(Float32Array.from(base), 3));
    g.setAttribute('lUp', new InstancedBufferAttribute(Float32Array.from(up), 3));
    g.setAttribute('lOffset', new InstancedBufferAttribute(Float32Array.from(offset), 4));
    g.setAttribute('lColor', new InstancedBufferAttribute(Float32Array.from(col), 4));
    g.instanceCount = n;
    const mesh = new Mesh(g, this.lightMaterial);
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    mesh.userData.origin = origin;
    this.group.add(mesh);
    return mesh;
  }

  /**
   * Plumes (Phase 7): an emitter of the effects
   * system per source at its top: smoke from kilns, a burning column from damaged
   * landmarks and places. Returns the emitters' keys, or
   * undefined while the ground is missing.
   */
  private placePlumes(p: PlanState, effects: EffectsSystem): string[] | undefined {
    const plan = p.plan!;
    const sources: { x: number; y: number; top: number; kind: number }[] = [];
    for (const li of plan.plumes) {
      const l = plan.landmarks[li]!;
      sources.push({ x: l.x, y: l.y, top: l.height, kind: 0 });
    }
    // Fires: damaged or ruined landmark buildings and places smoke.
    if (p.ruin) {
      plan.landmarks.forEach((l) => {
        if (l.building >= 0 && p.ruin![l.building])
          sources.push({ x: l.x, y: l.y, top: 6, kind: 2 });
      });
      for (const t of plan.places) {
        let hit = false;
        const b = plan.buildings;
        for (let i = 0; i < p.ruin.length && !hit; i++) {
          if (!p.ruin[i]) continue;
          if (Math.hypot(b[i * BUILDING_FIELDS]! - t.x, b[i * BUILDING_FIELDS + 1]! - t.y) < 60)
            hit = true;
        }
        if (hit) sources.push({ x: t.x, y: t.y, top: 8, kind: 2 });
      }
    }
    const ground = this.groundAt(p);
    const R = this.world!.radius;
    const ex = this.terrain.exaggerationUniform.value;
    const tmp: [number, number, number] = [0, 0, 0];
    const placed: { key: string; at: Vec3d; kind: number }[] = [];
    for (const [i, s] of sources.entries()) {
      const h = ground(s.x, s.y);
      if (h === null) return undefined;
      p.frame.toSphere(s.x, s.y, tmp);
      const r = R + (h + s.top) * ex;
      placed.push({
        key: `city:${p.index}:${i}`,
        at: new Vec3d(tmp[0] * r, tmp[1] * r, tmp[2] * r),
        kind: s.kind,
      });
    }
    for (const q of placed) {
      const floor = q.at.length() - (q.kind === 2 ? 0 : 1);
      if (q.kind === 2) {
        effects.fixed(q.key, 'burning-building', { pos: q.at, floor, scale: 0.7, strength: 0.7 });
      } else effects.fixed(q.key, q.kind === 1 ? 'cooling-tower' : 'chimney', { pos: q.at, floor });
    }
    return placed.map((q) => q.key);
  }

  /**
   * One material for all city meshes: the ground height exaggerated as the terrain is,
   * flat facets lit like the buildings, window bands from world position within
   * `windowRange`, and lit windows at night by the settlement's lighting level.
   */
  private buildMaterial(): MeshBasicNodeMaterial {
    const L = this.lighting;
    const m = new MeshBasicNodeMaterial({ side: DoubleSide });
    m.name = 'city';
    const ex = this.terrain.exaggerationUniform;
    const upU = uniform(new Vector3(0, 1, 0)).onObjectUpdate(
      ({ object }) => (object?.userData.up as Vector3 | undefined) ?? new Vector3(0, 1, 0),
    );
    const level = uniform(1).onObjectUpdate(
      ({ object }) => ((object?.userData.level as number | undefined) ?? 1) * this.awake,
    );
    const from = uniform(0).onObjectUpdate(
      ({ object }) => (object?.userData.from as number | undefined) ?? 0,
    );
    const filled = uniform(0).onObjectUpdate(
      ({ object }) => (object?.userData.filled as number | undefined) ?? 0,
    );
    const apIn = varyingProperty('vec3', 'vCityInscatter');
    const apTr = varyingProperty('vec3', 'vCityTransmittance');
    const groundH = attribute('cityGround', 'float');
    m.positionNode = Fn(() => {
      const p = attribute('position', 'vec3').add(upU.mul(groundH.mul(ex)));
      const ap = L.atmosphere.aerialPerspective(
        modelWorldMatrix.mul(vec4(p, 1)).xyz as V3,
        6,
        true,
      );
      apIn.assign(ap.inscatter);
      apTr.assign(ap.transmittance);
      return p;
    })();
    // The soft forms (WP-2.55b): the kit's smooth normals and every face's gradient.
    const soft = attribute('citySoft', 'vec4');
    const normal = normalize(soften(attribute('normal', 'vec3') as V3, soft.xyz as V3)) as V3;
    const wall = attribute('cityWall', 'vec4');
    m.colorNode = Fn(() => {
      const albedo = attribute('color', 'vec3')
        .mul(soften(float(1) as F, soft.w as F))
        .toVar();
      const dist = length(positionWorld);
      // The pixels the grown layer's far shells let go (kitMaterial.ts's `applyBand`).
      If(from.greaterThan(0), () => {
        const enter = smoothstep(from.sub(GROWN_RANGES.farFade), from, dist);
        If(screenDither(0).greaterThanEqual(enter), () => {
          Discard();
        });
      });
      // Window bands: 3 m floors, 3.2 m bays; panes in the middle of each.
      const u = wall.x;
      const v = wall.y;
      const pane = step(0.32, fract(v.div(3)))
        .mul(step(fract(v.div(3)), 0.74))
        .mul(step(0.28, fract(u.div(3.2))))
        .mul(step(fract(u.div(3.2)), 0.72))
        .mul(step(0.8, v))
        .mul(wall.z);
      const near = float(1).sub(smoothstep(this.windowRange.mul(0.7), this.windowRange, dist));
      // The painted kit's material (WP-2.55a): plaster, stone, timber, thatch or tile on the
      // face, faded to the part's own color by the mipmaps with distance.
      const paint = attribute('cityPaint', 'vec3');
      albedo.assign(albedo.mul(materialTone(paint.z as F, paint.xy as V2)));
      const glass = vec3(0.09, 0.1, 0.12);
      albedo.assign(mix(albedo, glass, pane.mul(near).mul(0.7)));
      const relative = positionWorld as unknown as V3;
      const at = L.at(relative, normal);
      const shaded = L.shadeDiffuse(albedo as unknown as V3, normal, relative, at).toVar();
      // Pale mud and thatch in the shade take the light of the ground before them, as near by
      // (`lightBuilt`): without it a town's far half stood black behind its near one.
      If(filled.greaterThan(0), () => {
        const mud = albedo as unknown as V3;
        const facing = normal.dot(at.up) as F;
        shaded.addAssign(fillOn(L, mud, facing, normal, at));
        shaded.addAssign(bounceOn(L, mud, facing, at.up, relative, at));
      });
      // Lit windows at night: about a third of panes, by floor, bay and building.
      const cell = floor(v.div(3))
        .mul(57.3)
        .add(floor(u.div(3.2)).mul(13.7))
        .add(wall.w.mul(311.1));
      const lit = step(fract(sin(cell).mul(43758.5453)), level.mul(0.35));
      const night = nightFactor(upU as unknown as V3, L.sunDirection);
      // Far away a window is a sub-pixel speck: its mean glow instead.
      const glowNear = pane.mul(lit);
      // Beyond the windows' range, lights are points on a 14 m lattice of planet positions:
      // about one cell in ten by the lighting level holds a small bright spot, and where the
      // spots shrink below a pixel or two, their mean takes over. A uniform mean glow over
      // walls and the far prisms' roofs read as lit ground, not as lights.
      const planet = L.planetPosition(positionWorld as unknown as V3);
      const q = planet.div(SPECK_CELL);
      const h = fract(sin(dot(floor(q), vec3(127.1, 311.7, 74.7))).mul(43758.5453));
      const spot = smoothstep(0.22, 0.12, length(fract(q).sub(0.5)));
      const speck = step(h, level.mul(0.1)).mul(spot).mul(2.2);
      const speckMean = level.mul(0.1).mul(0.05).mul(2.2);
      const resolved = float(1).sub(smoothstep(5000, 10_000, dist));
      const far = mix(speckMean, speck, resolved);
      const glowFar = min(wall.z, 1).mul(far).mul(step(0.8, v));
      const glow = mix(glowFar, glowNear, near).mul(night);
      // Far block prisms' roofs carry their windows' light as the same points, so a city
      // glows from afar without hiding under dark roofs.
      const roofGlow = step(1.5, wall.z).mul(far).mul(night);
      const emissive = vec3(1, 0.72, 0.4).mul(
        glow.mul(select(abs(normal.dot(upU)).lessThan(0.5), 0.9, 0)).add(roofGlow),
      );
      return L.applyAerial(shaded.add(emissive) as V3, apIn as V3, apTr as V3);
    })();
    void clamp;
    return m;
  }

  clear(): void {
    for (const p of [...this.plans.values()]) this.releasePlan(p);
    this.plans.clear();
    this.planSlots.fill(null);
    this.fieldOwners.fill(null);
  }

  dispose(): void {
    if (this.pumpTimer) clearInterval(this.pumpTimer);
    if (this.pumpSoon) clearTimeout(this.pumpSoon);
    this.clear();
    this.planner?.dispose();
    this.material.dispose();
    this.lightMaterial.dispose();
  }
}
