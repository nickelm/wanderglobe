/**
 * The grown settlements in the world view (P-065): draws the `GrownPlan`s handed to it, from the
 * cobbles underfoot to the far shells about 600 m off, where the city layer's boxes and prisms
 * take over.
 *
 * - **Levels.** A plan is cut into cells (kitCells.ts). Near the eye houses are the grammar's
 *   full shells, merged by 16 m cell, with doors, windows and props instanced; to some 100 m
 *   lighter ones with everything merged in, by 32 m; beyond, a house of a hundred triangles, by 256 m.
 *   Levels dissolve into each other by a screen-space dither, each pixel by its own distance, and
 *   a coarser cell gives way only where the finer ones are built.
 * - **Shadows.** The far shells cast them all, under the finer levels too: they have the eaves, the
 *   gables and the chimneys, and the shadow map's texels are coarser than what they lack.
 * - **Building** is spread over frames on the shared budget, a few parts of a house at a time. Without the kit
 *   (still loading, or failed) parts are boxes; when it arrives every cell is built again, and
 *   the boxes stay until then.
 * - **Life.** Panes light after dark by the settlement's lighting level (`setLighting`) and the
 *   hour (nightHours.ts), lanterns have a glow and light what is round them (lanternLights.ts),
 *   and the hearths nearest the eye smoke through the effects system.
 * - **Decks.** A village on piles (P-068) has its decks and boats drawn by pileWorks.ts, and its
 *   houses' far shells to the end of the settlements' range: the city layer, whose boxes reach for
 *   the ground, draws nothing of it.
 * - **Terrain.** Everything stands at the plan's own heights, so the layer hides while the
 *   terrain is drawn exaggerated, as the field boundaries do.
 *
 * Positions are taken in float64 (Rule 4): a cell's mesh moves by its origin, an instance by its
 * cell's slot in one uniform array, so nothing is rewritten as the eye moves.
 */
import {
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  Vector3,
} from 'three/webgpu';
import type { MeshBasicNodeMaterial } from 'three/webgpu';
import { uniform } from 'three/tsl';
import { Vec3d } from '../../../core/vec3d';
import { RockKind } from '../../../world/geology/rocks';
import type { SettlementFrame } from '../../../world/settlements/frame';
import { burning } from '../../../world/settlements/grown/composeWhole';
import { composeHouse, placeDetail } from '../../../world/settlements/grown/compose';
import { BUILDING_STONE } from '../../../world/settlements/grown/composeColors';
import { meshHouse, planOf } from '../../../world/settlements/grown/composeMesh';
import type { GeometryOf, HouseMesh } from '../../../world/settlements/grown/composeMesh';
import type { HouseBuild } from '../../../world/settlements/grown/composeTypes';
import type { KitManifest } from '../../../world/settlements/grown/kitManifest';
import { kitOf, packFiles, PACKS, packOf } from '../../../world/settlements/grown/packs';
import { hasRoom } from '../../../world/settlements/grown/stylePack';
import type { StylePack } from '../../../world/settlements/grown/stylePack';
import type { GrownPlan, House, HouseState } from '../../../world/settlements/grown/types';
import type { V3 } from '../../../world/settlements/grown/warp';
import { dampWeatheringOf, weatheringOf } from '../../../world/settlements/grown/weathering';
import type { Corners, Weathering } from '../../../world/settlements/grown/weathering';
import type { ClimateTexture } from '../../common/climateTexture';
import { BuildScheduler, layerLease } from '../../common/buildScheduler';
import { placeCameraRelative } from '../../common/cameraRelative';
import { dropMesh } from '../../common/dropMesh';
import { hash01, planPoint } from '../../common/kit/cellMesh';
import { loadKit } from '../../common/kit/kitFiles';
import type { Kit } from '../../common/kit/kitGlb';
import type { GroundHeight } from '../../common/kit/paving';
import { sphereOutsideView } from '../../common/terrain/quadtree';
import type { CullView } from '../../common/terrain/quadtree';
import { FIRE, LIFE, since, SMOKE_LOOK } from '../effects/chimneySmoke';
import type { Hearth } from '../effects/chimneySmoke';
import type { EffectsSystem } from '../effects/effectsSystem';
import type { FirePlace, Flame } from '../effects/hearthFire';
import { INTERIOR_BOXES } from '../infra/interiorAir';
import type { IndoorLight } from '../infra/tunnelLayer';
import { LIGHT_KINDS, lightPointMaterial, lightQuad } from '../infra/lightPoints';
import { castShadows, SHADOW_REACH } from '../lighting/objectShadow';
import type { PlanetLighting } from '../lighting/planetLighting';
import type { LandShading } from '../terrain/landShading';
import {
  CELL,
  CellJob,
  dropCell,
  GROWN_RANGES,
  Level,
  levelReach,
  LEVELS,
  makeCell,
  sortCells,
} from './kitCells';
import type {
  Cell,
  CellContent,
  CellSinks,
  CellSource,
  GrownRanges,
  HouseContext,
  HouseModeler,
  HouseShape,
} from './kitCells';
import { KitImpostors } from './kitImpostors';
import {
  ALWAYS,
  instanceMaterial,
  KIT_LOOK,
  KitSlots,
  landWeather,
  shellMaterial,
  SPIN_ROUND,
} from './kitMaterial';
import { driftsByHouse } from './drifts';
import { BANNERS, driedPack, dyedPack, flaggedPack, isFlag, stepsOn } from './dyes';
import { PLAIN_DUST } from './dustTone';
import { setEarthDetail, type SkinName } from './earthMaterial';
import type { KitMeshState, KitWeather } from './kitMaterial';
import { KitLibrary, KitPools } from './kitProps';
import { PILE_RANGES, PileWorks } from './pileWorks';
import { crownLights, FESTOON, houseLights, lampLights } from './festoon';
import { grownCrownPoints, massesOf, plantedPlan } from './planted';
import type { LeafMass } from '../../../world/placement/crowns';
import type { SettlementTrees } from '../forest/settlementTrees';
import { LANTERN_LOOK } from './lanternLights';
import type { LanternLights } from './lanternLights';
import { nightShare, solarHour, windowsAwake } from './nightHours';
import { burnsAt, OPEN_LIGHT, openFiresOf, waver } from './openFires';
import type { OpenFire } from './openFires';
import {
  flicker,
  litRoomOf,
  placeIn,
  pushShelter,
  ROOM_REACH,
  RoomLight,
  shelterFoot,
  sheltersOf,
} from './roomLight';
import type { LitRoom, Shelter } from './roomLight';

/** Composed houses kept per plan, so that a house's levels are composed once. */
const SHAPES_KEPT = 96;
/** The fire on its logs from the hearth's light (interior.ts): toward the wall, and down (m). */
const FIRE_FROM_LIGHT = { back: 0.48, down: 0.58 } as const;
/** Rooms and niches this near the eye keep the weather out (m, past the house's own size). */
const SHELTERED = 30;
/** The hearths are looked over again when the eye has moved this far (m), and that far past their reach. */
const SMOKE_STEP = 25;
/** A burnt, ruined or abandoned house has no fire in it. */
const COLD: ReadonlySet<HouseState> = new Set<HouseState>(['abandoned', 'ruined', 'burnt']);
/** The kit whose boats lie at every harbor and pile village. */
const BOATS = 'medieval-north';

/** One kit of the layer: its parts, and the composer that builds with them. */
interface KitSet {
  library: KitLibrary;
  modeler: HouseModeler;
  manifest: KitManifest | null;
  /** The files asked for by `useKit`, and how many of them are under way. */
  asked: Set<string>;
  loading: number;
  /** The files no settlement needs, and since when (ms). */
  idle: Map<string, number>;
  /** The files given back: asked for again by the next settlement that needs them. */
  gone: Set<string>;
}

/** A house of a kit that is not here: every part a box. */
const PLAIN_MODELER = grammarModeler(null);
/**
 * A kit's file is given back when no settlement has needed it for so long, which is looked at this
 * often (ms): who turns round at a border does not fetch a file twice.
 */
const KIT_KEPT = 60_000;
const KIT_CHECK = 5_000;

/**
 * Added to a cell's distance when choosing what to build next (m): the coarse levels first. The far
 * shells within their range come before all else (`queueScore`), since the city layer's boxes stand
 * until they do.
 */
const PATIENCE = {
  [Level.Far]: 0,
  [Level.Mid]: 40,
  [Level.Plants]: 50,
  [Level.Paving]: 60,
  [Level.Near]: 80,
} as const;
/** Cells are built this far before they are drawn, and kept this far after (shares of a cell). */
const AHEAD = 0.35;
const KEPT = 1.2;
/** Once a plan's houses stand, its boxes come back only for a far shell missing nearer than this share of its range. */
const HELD = 0.6;

interface PlanState {
  index: number;
  /** The pack as it was given, and the color of its banners. */
  pack: StylePack | null;
  flag: string;
  /** The plan as it is drawn (`plantedPlan`), and as it was given. */
  plan: GrownPlan;
  given: GrownPlan;
  /** The kit of its pack, and the files of it that its houses are built of (`packFiles`). */
  kit: KitSet;
  files: readonly string[];
  /** Whether boats or timber bridges of the northern kit lie at it. */
  boats: boolean;
  frame: SettlementFrame;
  source: CellSource;
  /** Everything the plan holds lies within `reach` of (cx, cy); its middle height is `z` (m). */
  cx: number;
  cy: number;
  z: number;
  reach: number;
  origin: Vec3d;
  contents: Map<Level, Map<string, CellContent>>;
  cells: Map<Level, Map<string, Cell>>;
  shapes: Map<number, HouseShape>;
  /** The rooms and niches of the houses composed so far, kept when their shapes go. */
  shelters: Map<number, readonly Shelter[]>;
  ruins: Map<number, HouseState>;
  /** What cells are built of; a cell of another number is built again. */
  revision: number;
  level: number;
  lanterns: Mesh | null;
  /** The color each lamp burns in, by its place in the plan's list; null: the pack's. */
  lights: (readonly [number, number, number] | null)[];
  covered: boolean;
  /** The houses with a room one can enter. */
  rooms: number[];
  /** The chimneys, which house each stands on, and whether its fire is out. */
  hearths: { house: number; hearth: Hearth; cold: boolean }[];
  /** The fires that burn in the open at night. */
  fires: OpenFire[];
  /** The decks of a village on piles or of a harbor and the bridges, and whether they are in reach. */
  piles: PileWorks[];
  decked: boolean;
  /** An earthen plan's dust (`setDust`). */
  dust: Vector3;
  /** Where the far level of a village on piles ends in place of the ranges'. */
  far: number | null;
  /** Its houses of a neighbor's pack, drawn with that pack's kit and materials (WP-2.211). */
  guests: PlanState | null;
}

export interface GrownStats {
  /** In the view of the last update. */
  draws: number;
  triangles: number;
  /** In the objects' shadow pass, its whole reach counted. */
  shadowDraws: number;
  shadowTriangles: number;
  /** Triangles in view by level (`Level`): the merged cells alone. */
  byLevel: number[];
  /** Draw calls in view: the merged cells by level, then the parts', the plants' and the far trees'. */
  drawsBy: number[];
  instances: number;
  cells: number;
  plans: number;
  smokes: number;
  /** Of `draws` and `triangles`, the decks and boats of villages on piles. */
  deckDraws: number;
  deckTriangles: number;
  /** Cells wanted and not built, a bake under way, or the kit still loading. */
  pending: number;
}

/** Parts meshed at a time, by level: about a millisecond's work. */
const PIECE = [10, 30, 1000] as const;

/** A build's shell some parts at a time; its faces, boxes and inside come with the first. */
function* shellPieces(
  build: HouseBuild,
  geometryOf: GeometryOf,
  level: 0 | 1 | 2,
  kit: KitManifest | null,
  weathering?: Weathering,
): Generator<HouseMesh> {
  // Every level but the last instances or merges the rigid details by itself.
  const parts = level === Level.Far ? build.parts : build.parts.filter((p) => p.cls === 'shell');
  for (let k = 0; k === 0 || k < parts.length; k += PIECE[level]) {
    const some = { ...build, parts: parts.slice(k, k + PIECE[level]) };
    yield meshHouse(k ? { ...some, faces: [], boxes: [] } : some, geometryOf, level, {
      details: level === Level.Far,
      // A house the kit holds whole stands open: from the market one looks into its room.
      interior:
        k === 0 && (level === Level.Near || (level === Level.Mid && !!build.interior?.open)),
      kit,
      ...(weathering ? { weathering } : {}),
    });
  }
}

/** The grammar as the layer's composer, by the kit's manifest (null: every part a box). */
export function grammarModeler(manifest: KitManifest | null): HouseModeler {
  return (house, { pack, stone, year, kit, ground, flag }) => {
    if (!pack?.houses[house.type]) throw new Error(`grown: the pack builds no ${house.type}`);
    const build = composeHouse(house, pack, manifest, stone);
    // The steps on its banners are of a color that shows on them.
    const canvas = stepsOn(flag);
    // The banners of a guild hall: their slot is nothing else's on such a house. The shell has its
    // colors from the build itself, so they go there and not into the shape alone.
    if (house.type === 'guildhall') build.colors = { ...build.colors, leaf: flag };
    build.parts = build.parts.map((p) =>
      isFlag(p.part) ? { ...p, tint: { ...p.tint, canvas } } : p,
    );
    const age = Math.min(1, Math.max(0, year - house.built) / 300);
    const left = house.state === 'abandoned' ? 0.6 : house.state === 'ruined' ? 0.85 : 0;
    // The ground before an earthen house's corners, where dust and splash reach up its walls.
    const corner = (x: number, z: number): number => {
      const p = planOf(house, x * house.halfLength, z * house.halfWidth);
      return (
        (ground?.(p.x, p.y) ?? (z > 0 ? (house.frontZ ?? house.lowZ) : house.lowZ)) - house.floorZ
      );
    };
    const corners = (): Corners => [corner(-1, 1), corner(1, 1), corner(-1, -1), corner(1, -1)];
    const earth = pack.massive
      ? weatheringOf(build, house, manifest, corners())
      : pack.damp
        ? dampWeatheringOf(build, house, corners())
        : undefined;
    return {
      shell: (level) => shellPieces(build, kit.geometryOf, level, manifest, earth),
      ...(earth ? { earth: { seed: earth.seed, neglect: earth.neglect } } : {}),
      details: build.parts
        .filter((p) => p.cls !== 'shell')
        .map((p) => ({ ...p, ...placeDetail(build, p) })),
      colors: build.colors,
      lit: build.lit,
      late: build.late,
      soot: house.state === 'burnt' ? 0.5 : house.state === 'scorched' ? 0.25 : 0,
      moss: Math.max(left, age * 0.3),
      room: litRoomOf(build),
      shelters: sheltersOf(build),
      base: build.raised ? null : build.base,
    };
  };
}

/** Whether the lantern at `i` of a plan's list burns at a lighting level. */
const burns = (i: number, level: number): boolean => hash01(i, 71) < level;

export class GrownLayer {
  readonly group = new Group();
  enabled = true;
  /** The effects system the hearths' smoke goes to; none without it. */
  effects: EffectsSystem | null = null;
  /** The world view's shared build budget; null: one of its own, `buildBudgetMs`. */
  builds: BuildScheduler | null = null;
  buildBudgetMs = 6;
  /** The kits by id, each shared by the plans of its packs; one is loaded when `useKit` asks. */
  private readonly kits = new Map<string, KitSet>();
  readonly stats: GrownStats = {
    draws: 0,
    triangles: 0,
    shadowDraws: 0,
    shadowTriangles: 0,
    byLevel: [0, 0, 0, 0, 0],
    drawsBy: [0, 0, 0, 0, 0, 0, 0, 0],
    instances: 0,
    cells: 0,
    plans: 0,
    smokes: 0,
    deckDraws: 0,
    deckTriangles: 0,
    pending: 0,
  };
  private ranges_: GrownRanges = { ...GROWN_RANGES };
  private readonly ownBuilds = new BuildScheduler();
  private readonly plans = new Map<number, PlanState>();
  private readonly slots = new KitSlots();
  private readonly nearBand = ALWAYS();
  private readonly wheelBand = ALWAYS();
  private readonly plantBand = ALWAYS();
  private readonly shell: MeshBasicNodeMaterial;
  private readonly paving: MeshBasicNodeMaterial;
  private readonly parts: KitPools;
  private readonly wheels: KitPools;
  private readonly plants: KitPools;
  private readonly impostors: KitImpostors | null;
  /** The materials of packs with a skin of their own, made when a plan of theirs is first drawn. */
  private readonly skins = new Map<SkinName, { shell: MeshBasicNodeMaterial; parts: KitPools }>();
  private readonly weather: KitWeather | null;
  private readonly lanternMaterial: MeshBasicNodeMaterial;
  private readonly lanternRange = uniform(900);
  /** Strength of the lanterns' glow. */
  readonly lanternBrightness = uniform(1.5);
  /** The tide as drawn, a share of half the range (−1 to 1): what lies on the water follows it. */
  tide = 0;
  /** The light the lanterns throw round them, where the scene's lighting takes it. */
  lanternLights: LanternLights | null = null;
  /** Draws the trees as the forest's grown ones, where it has them (WP-2.294); null: the older ones. */
  trees: SettlementTrees | null = null;
  private treesReady = false;
  /** Leaves given beside a plan (`setMasses`), by settlement. */
  private readonly masses = new Map<number, readonly LeafMass[]>();
  /** The light in the enterable room nearest the eye. */
  private readonly room = new RoomLight();
  /** Where the eye was when the smoking hearths were last looked over. */
  private readonly smokeEye = new Vec3d(Infinity, 0, 0);
  /** Whether a chimney's first or last smoke is still in the air. */
  private changing = false;

  /**
   * @param weather Where the snow, rain and season come from (the terrain's own rules); null for
   * tools without a world: no snow, and no impostors.
   * @param exaggeration The terrain's vertical exaggeration; the layer hides unless it is 1.
   */
  constructor(
    private readonly lighting: PlanetLighting,
    weather: { land: LandShading; climate: ClimateTexture } | null = null,
    private readonly exaggeration: { readonly value: number } | null = null,
    /** The earthen surfaces' texture size (`MemoryBudget.earthTexels`). */
    private readonly earthTexels = 512,
  ) {
    const w = weather ? landWeather(weather.land, weather.climate) : null;
    this.weather = w;
    this.shell = shellMaterial(lighting, w, false, this.room);
    this.paving = shellMaterial(lighting, w, true);
    const built = instanceMaterial(lighting, w, this.slots, 'built', this.room);
    this.parts = new KitPools(built, this.nearBand);
    this.wheels = new KitPools(built, this.wheelBand);
    this.plants = new KitPools(
      instanceMaterial(lighting, w, this.slots, 'tree'),
      this.plantBand,
      (mesh) => castShadows(mesh, 'trees'),
    );
    this.impostors = weather
      ? new KitImpostors(lighting, weather.climate, weather.land, this.ranges_)
      : null;
    this.lanternMaterial = lightPointMaterial(
      lighting,
      uniform(1),
      this.lanternRange,
      this.lanternBrightness,
    );
    this.group.add(this.parts.group, this.wheels.group, this.plants.group);
    if (this.impostors) this.group.add(this.impostors.group);
    this.setRanges({});
  }

  /** The distances of the levels (m); `far` is where the city layer's boxes begin. */
  get ranges(): Readonly<GrownRanges> {
    return this.ranges_;
  }

  setRanges(some: Partial<GrownRanges>): void {
    Object.assign(this.ranges_, some);
    const r = this.ranges_;
    this.nearBand.set(-2, -1, r.near - r.nearFade, r.near);
    this.wheelBand.set(-2, -1, r.mid - r.midFade, r.mid);
    // Without impostors the trees' meshes end at their range.
    this.plantBand.set(-2, -1, r.plants - r.plantFade / 2, r.plants + r.plantFade / 2);
    this.impostors?.setRanges(r);
  }

  /** Reads a kit; the headless tools, which cannot fetch a file, put their own here. */
  readKit: (id: string) => Promise<Kit | null> = loadKit;

  /** The kit named `id` ('' that of a pack without one), as boxes until it is given one. */
  private kitSet(id: string): KitSet {
    let k = this.kits.get(id);
    if (!k) {
      k = {
        library: new KitLibrary(id),
        modeler: PLAIN_MODELER,
        manifest: null,
        asked: new Set(),
        loading: 0,
        idle: new Map(),
        gone: new Set(),
      };
      this.kits.set(id, k);
    }
    return k;
  }

  /** The ids of the kits that are loaded. */
  get loadedKits(): string[] {
    return [...this.kits].filter(([, k]) => k.library.loaded).map(([id]) => id);
  }

  /**
   * Loads files of a kit in the background (`packFiles`; without a list, its first), each once;
   * boxes stand in until all that a settlement needs are there, and if one fails. The settlements
   * that need none of them are not touched.
   */
  async useKit(
    id: string,
    manifest: KitManifest | null,
    files: readonly string[] = [id],
  ): Promise<void> {
    const k = this.kitSet(id);
    this.useManifest(k, manifest);
    const wanted = files.filter((f) => !k.asked.has(f) && !k.library.holds([f]));
    for (const f of wanted) {
      k.asked.add(f);
      k.gone.delete(f);
      k.idle.delete(f);
    }
    k.loading += wanted.length;
    await Promise.all(
      wanted.map(async (f) => {
        try {
          const parts = await this.readKit(f);
          if (parts) this.setFile(k, f, parts);
          // Without a people's own parts its houses still have those that all share.
          else if (f !== id) this.setFile(k, f, new Map());
        } finally {
          k.loading--;
        }
      }),
    );
  }

  private useManifest(k: KitSet, manifest: KitManifest | null): void {
    if (!manifest || k.manifest === manifest) return;
    k.manifest = manifest;
    k.modeler = grammarModeler(manifest);
  }

  /** One file's parts have come: the settlements that now have all of theirs are built of them. */
  private setFile(k: KitSet, file: string, parts: Kit): void {
    k.library.setFile(file, parts);
    for (const s of this.states()) if (s.kit === k && s.files.includes(file)) this.rebuild(s);
    this.impostors?.refresh();
  }

  private rebuild(s: PlanState): void {
    s.shapes.clear();
    s.revision++;
  }

  /** When the files that no settlement needs were last looked over (ms). */
  private looked = 0;

  /**
   * Gives back the files that no settlement has needed for a minute: their parts, and what the GPU
   * holds of them.
   */
  dropIdleKits(now = performance.now()): void {
    if (now - this.looked < KIT_CHECK) return;
    this.looked = now;
    const needed = new Map<KitSet, Set<string>>([...this.kits.values()].map((k) => [k, new Set()]));
    for (const s of this.states()) for (const f of s.files) needed.get(s.kit)!.add(f);
    for (const s of this.plans.values()) if (s.boats) needed.get(this.kitSet(BOATS))!.add(BOATS);
    for (const [k, files] of needed)
      for (const f of k.asked) {
        if (files.has(f) || !k.library.holds([f])) k.idle.delete(f);
        else if (!k.idle.has(f)) k.idle.set(f, now);
        else if (now - k.idle.get(f)! >= KIT_KEPT) this.dropFile(k, f);
      }
  }

  private dropFile(k: KitSet, file: string): void {
    k.asked.delete(file);
    k.idle.delete(file);
    k.gone.add(file);
    const ending = k.library.dropFile(file);
    if (!ending) return;
    for (const pools of [this.parts, this.wheels, ...[...this.skins.values()].map((s) => s.parts)])
      pools.drop(ending);
  }

  /**
   * Gives the packs of kit `id` their parts and manifest (null: boxes) and builds their
   * settlements anew, a cell at a time.
   */
  setKit(kit: Kit | null, manifest: KitManifest | null, id = manifest?.kit ?? ''): void {
    const k = this.kitSet(id);
    k.manifest = manifest;
    k.modeler = grammarModeler(manifest);
    k.library.setKit(kit);
    for (const s of this.states()) if (s.kit === k) this.rebuild(s);
    this.impostors?.refresh();
  }

  /**
   * Draws a plan from now on. `groundAt` gives the finished ground's height at a plan's (x, y);
   * where it is null, the plan's own design heights stand in.
   */
  setPlan(
    index: number,
    frame: SettlementFrame,
    given: GrownPlan,
    groundAt: GroundHeight = () => null,
    pack: StylePack | null = PACKS[given.grown.pack] ?? null,
    /** The color of its flags (sRGB). */
    flag: string = BANNERS.red,
  ): void {
    this.removePlan(index);
    const plan = this.plant(index, frame, given, pack);
    const g = plan.grown;
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    let z = 0;
    const decks = g.piles ?? g.harbor ?? null;
    const { bridges = [] } = g;
    const earthen = bridges.filter((b) => b.style === 'earth');
    const timber = bridges.filter((b) => b.style !== 'earth');
    const dust = new Vector3(...PLAIN_DUST);
    const seen = (x: number, y: number) => {
      box[0] = Math.min(box[0]!, x);
      box[1] = Math.min(box[1]!, y);
      box[2] = Math.max(box[2]!, x);
      box[3] = Math.max(box[3]!, y);
    };
    for (const h of g.houses) {
      seen(h.x, h.y);
      z += h.floorZ / g.houses.length;
    }
    for (const p of g.props) seen(p.x, p.y);
    for (const d of decks?.decks ?? []) seen(d.x, d.y);
    for (const s of plan.streets)
      for (let i = 0; i < s.points.length; i += 2) seen(s.points[i]!, s.points[i + 1]!);
    if (!Number.isFinite(box[0]!)) box.fill(0);
    const cx = (box[0]! + box[2]!) / 2;
    const cy = (box[1]! + box[3]!) / 2;
    const reach = Math.sqrt((box[2]! - cx) ** 2 + (box[3]! - cy) ** 2) + 30;
    const [ox, oy, oz] = planPoint(frame, cx, cy, z);
    const kit = this.kitSet(pack?.kit ?? '');
    const dyed = driedPack(plan, flaggedPack(dyedPack(plan, pack), flag));
    const context: HouseContext = {
      pack: dyed,
      stone: g.past.stone,
      year: g.past.presentYear,
      kit: kit.library,
      ground: groundAt,
      flag,
    };
    const origin = new Vec3d(ox, oy, oz);
    const boats = this.kitSet(BOATS).library;
    const state: PlanState = {
      index,
      plan,
      given,
      pack,
      flag,
      kit,
      files: pack ? packFiles(pack) : [],
      boats: !!decks?.boats.length || timber.length > 0,
      frame,
      cx,
      cy,
      z,
      reach,
      origin,
      contents: new Map(),
      cells: new Map(LEVELS.map((l) => [l, new Map()])),
      shapes: new Map(),
      shelters: new Map(),
      ruins: new Map(),
      revision: 0,
      level: 1,
      lanterns: null,
      lights: lampLights(pack, plan.grown.props, plan.grown.lanterns),
      covered: false,
      rooms: g.houses.flatMap((h, k) => (!h.pack && hasRoom(pack?.houses[h.type]) ? [k] : [])),
      hearths: hearthsOf(index, plan, frame),
      fires: openFiresOf(pack ? kitOf(pack) : null, plan.grown.props, frame),
      piles: [
        ...(decks || timber.length > 0
          ? [new PileWorks(decks, frame, origin, this.shell, this.group, boats, timber)]
          : []),
        ...(earthen.length > 0
          ? [
              new PileWorks(
                null,
                frame,
                origin,
                this.skin('earth').shell,
                this.group,
                boats,
                earthen,
                dust,
              ),
            ]
          : []),
      ],
      decked: false,
      dust,
      // Boxes would close the air under houses on posts: their shells stay, as on a deck.
      far: g.piles || pack?.houses.cottage?.raised ? PILE_RANGES.far : null,
      guests: null,
      source: {
        plan,
        pack: dyed,
        stone: BUILDING_STONE[g.past.stone] ?? BUILDING_STONE[RockKind.None]!,
        frame,
        ground: groundAt,
        kit: kit.library,
        ranges: this.ranges_,
        shape: (house) => this.shapeOf(state, house, context),
        ...(g.dressing && pack?.massive ? { drifts: driftsByHouse(g.dressing.drifts) } : {}),
      },
    };
    state.guests = this.guestsOf(state, context);
    this.plans.set(index, state);
    // Its chimneys smoke at once, also where the eye stands still.
    this.smokeEye.x = Infinity;
    // The northern kit brings its own boats; another's harbor sends for them.
    if (decks?.boats.length && pack?.kit && pack.kit !== BOATS)
      void this.useKit(BOATS, kitOf(PACKS[BOATS]!));
    // What was given back while its settlements were far is sent for again.
    for (const s of state.guests ? [state, state.guests] : [state]) {
      const again = s.files.filter((f) => s.kit.gone.has(f));
      if (again.length > 0) void this.useKit(s.kit.library.id, s.kit.manifest, again);
    }
    this.impostors?.setPlan(index, { plan, frame, origin: state.origin, reach, kit: kit.library });
  }

  /** The part of a plan whose houses are a neighboring region's, with a kit of its own. */
  private guestsOf(s: PlanState, own: HouseContext): PlanState | null {
    const first = s.plan.grown.houses.find((h) => h.pack);
    if (!first) return null;
    const pack = driedPack(
      s.plan,
      flaggedPack(dyedPack(s.plan, packOf(own.pack, first)), own.flag),
    );
    const kit = this.kitSet(pack?.kit ?? '');
    const context: HouseContext = { ...own, pack, kit: kit.library };
    const { drifts: owns, ...source } = s.source;
    // The dust against an earthen house in a village of timber is drawn with the house.
    const { dressing } = s.plan.grown;
    const drifts =
      pack?.massive && !owns && dressing ? { drifts: driftsByHouse(dressing.drifts) } : {};
    const state: PlanState = {
      ...s,
      kit,
      files: pack ? packFiles(pack) : [],
      boats: false,
      contents: new Map(),
      cells: new Map(LEVELS.map((l) => [l, new Map()])),
      shapes: new Map(),
      shelters: new Map(),
      rooms: [],
      // Smoke, decks and lanterns are the whole plan's.
      hearths: [],
      fires: [],
      piles: [],
      source: {
        ...source,
        ...drifts,
        pack,
        kit: kit.library,
        guests: true,
        shape: (house) => this.shapeOf(state, house, context),
      },
    };
    return state;
  }

  /** The plans' states, each with its guests' after it. */
  private *states(): Generator<PlanState> {
    for (const s of this.plans.values()) {
      yield s;
      if (s.guests) yield s.guests;
    }
  }

  /** Hands a plan's trees and masses of leaves to the forest's; what is left of it is drawn here. */
  private plant(
    index: number,
    frame: SettlementFrame,
    given: GrownPlan,
    pack: StylePack | null,
  ): GrownPlan {
    const { trees } = this;
    if (!trees) return given;
    const { plan, trees: grown } = plantedPlan(given, pack, (part) => trees.draws(part));
    trees.setPlan(index, frame, grown, [...massesOf(given, pack), ...(this.masses.get(index) ?? [])]);
    return plan;
  }

  /** Leaves that a settlement has beside its plan's, in the plan's frame, from now on. */
  setMasses(index: number, masses: readonly LeafMass[]): void {
    this.masses.set(index, masses);
    const s = this.plans.get(index);
    if (s) this.plant(index, s.frame, s.given, s.pack);
  }

  /**
   * The forest's grown trees are there, or gone: every plan gives or takes its trees. What is built
   * stays until it is built again.
   */
  private replant(): void {
    for (const s of this.plans.values()) {
      const plan = this.plant(s.index, s.frame, s.given, s.pack);
      if (plan === s.plan) continue;
      this.dropLanterns(s);
      s.lights = lampLights(s.pack, plan.grown.props, plan.grown.lanterns);
      for (const t of s.guests ? [s, s.guests] : [s]) {
        t.plan = t.source.plan = plan;
        for (const [level, was] of t.contents) {
          const contents = sortCells(plan, level, !!t.source.guests);
          t.contents.set(level, contents);
          for (const key of was.keys()) {
            const c = t.cells.get(level)!.get(key);
            const content = contents.get(key);
            if (!c || !content) continue;
            c.content = content;
            c.job = null;
            if (level !== Level.Far && level !== Level.Paving) stale(c);
          }
        }
      }
      const { index, frame, origin, reach, kit } = s;
      this.impostors?.setPlan(index, { plan, frame, origin, reach, kit: kit.library });
    }
  }

  removePlan(index: number): void {
    const s = this.plans.get(index);
    if (!s) return;
    this.trees?.removePlan(index);
    this.release(s);
    if (s.guests) this.release(s.guests);
    for (const w of s.piles) w.dispose();
    this.impostors?.remove(index);
    this.plans.delete(index);
    this.smokeEye.x = Infinity;
  }

  clear(): void {
    for (const i of [...this.plans.keys()]) this.removePlan(i);
    this.masses.clear();
  }

  /** Lit from 0 (blacked out) to 1: the share of its panes and lanterns that light after dark. */
  setLighting(index: number, level: number): void {
    const s = this.plans.get(index);
    if (!s || s.level === level) return;
    s.level = Math.min(1, Math.max(0, level));
    if (s.guests) s.guests.level = s.level;
    for (const { cells: levels } of s.guests ? [s, s.guests] : [s])
      for (const cells of levels.values())
        for (const c of cells.values()) if (c.mesh) c.mesh.userData.kit.level = s.level;
    this.dropLanterns(s);
  }

  /**
   * The color of a settlement's banners from now on (sRGB): the plan is drawn again with it.
   */
  setBanner(index: number, flag: string): void {
    const s = this.plans.get(index);
    if (!s || s.flag === flag) return;
    this.redraw(index, flag);
  }

  /** Draws a plan again after a change in its record, its light and its ruins as they were. */
  redraw(index: number, flag = this.plans.get(index)?.flag): void {
    const s = this.plans.get(index);
    if (!s) return;
    const { level, ruins, dust } = s;
    this.setPlan(index, s.frame, s.given, s.source.ground, s.pack, flag);
    this.setLighting(index, level);
    for (const [building, state] of ruins) this.setRuin(index, building, state);
    this.setDust(index, [dust.x, dust.y, dust.z]);
  }

  /** Shows a building in another state than its record's (null: its own again). */
  setRuin(index: number, building: number, state: HouseState | null): void {
    const s = this.plans.get(index);
    const house = s?.plan.grown.houses[building];
    if (!s || !house || (s.ruins.get(building) ?? null) === state) return;
    if (state) s.ruins.set(building, state);
    else s.ruins.delete(building);
    // The guests' state shares the ruins.
    const drawn = house.pack && s.guests ? s.guests : s;
    drawn.shapes.delete(building);
    this.kindle(s, building, COLD.has(state ?? house.state));
    for (const level of [Level.Near, Level.Mid, Level.Far]) {
      const size = CELL[level];
      const c = drawn.cells
        .get(level)!
        .get(`${Math.floor(house.x / size)}:${Math.floor(house.y / size)}`);
      if (c) stale(c);
    }
  }

  /** The dust of an earthen settlement's ground, linear (dustTone.ts). */
  setDust(index: number, dust: readonly [number, number, number]): void {
    // The guests' state shares it.
    this.plans.get(index)?.dust.set(...dust);
  }

  /** The finished ground has changed under a plan: its paving and its drifts are laid again. */
  groundChanged(index: number): void {
    const s = this.plans.get(index);
    if (!s) return;
    for (const { source, cells } of s.guests ? [s, s.guests] : [s]) {
      const levels = source.drifts ? [Level.Paving, Level.Near, Level.Mid] : [Level.Paving];
      for (const level of levels) for (const c of cells.get(level)!.values()) stale(c);
    }
  }

  /**
   * Whether the layer draws all of a plan that lies within `ranges.far`, so that the city layer
   * may leave its boxes out there.
   */
  covers(index: number): boolean {
    const s = this.plans.get(index);
    return this.group.visible && !!s?.covered && (s.guests?.covered ?? true);
  }

  private shapeOf(s: PlanState, index: number, context: HouseContext): HouseShape {
    let shape = s.shapes.get(index);
    if (shape) return shape;
    const record = s.plan.grown.houses[index]!;
    const state = s.ruins.get(index);
    const modeler = s.kit.library.holds(s.files) ? s.kit.modeler : PLAIN_MODELER;
    shape = modeler(state ? { ...record, state } : record, context);
    if (s.shapes.size >= SHAPES_KEPT) s.shapes.delete(s.shapes.keys().next().value!);
    s.shapes.set(index, shape);
    if (shape.shelters?.length) s.shelters.set(index, shape.shelters);
    else s.shelters.delete(index);
    return shape;
  }

  private sinks(s: PlanState): CellSinks {
    const { paving, plants, wheels } = this;
    const { pack } = s.source;
    const name: SkinName | null = pack?.massive ? 'earth' : pack?.damp ? 'damp' : null;
    if (!name) return { shell: this.shell, paving, parts: this.parts, wheels, plants };
    return { ...this.skin(name), paving, plants, wheels };
  }

  /** The materials of a skin, made on the first call. */
  private skin(name: SkinName): { shell: MeshBasicNodeMaterial; parts: KitPools } {
    let skin = this.skins.get(name);
    if (!skin) {
      const { lighting, weather, room } = this;
      setEarthDetail(this.earthTexels);
      const parts = instanceMaterial(lighting, weather, this.slots, 'built', room, name);
      skin = {
        shell: shellMaterial(lighting, weather, false, room, name),
        parts: new KitPools(parts, this.nearBand),
      };
      this.skins.set(name, skin);
      this.group.add(skin.parts.group);
    }
    return skin;
  }

  private dropLanterns(s: PlanState): void {
    if (s.lanterns) dropMesh(s.lanterns);
    s.lanterns = null;
  }

  private dropCells(s: PlanState, level: Level, keep: (key: string) => boolean): void {
    const cells = s.cells.get(level)!;
    for (const [key, c] of cells) {
      if (keep(key)) continue;
      dropCell(c, this.sinks(s));
      this.slots.give(c.slot);
      cells.delete(key);
    }
  }

  private release(s: PlanState): void {
    for (const level of LEVELS) this.dropCells(s, level, () => false);
    this.dropLanterns(s);
    s.shapes.clear();
    s.contents.clear();
    s.covered = false;
  }

  /**
   * Chooses, builds and places what this frame draws. `heightAboveGround` (m) skips the work from
   * high above; `view` is for the statistics (three culls what it draws).
   */
  update(eye: Readonly<Vec3d>, heightAboveGround: number, view: CullView | null = null): void {
    const { stats } = this;
    this.dropIdleKits();
    const flat = this.exaggeration === null || this.exaggeration.value === 1;
    this.group.visible = this.enabled && flat;
    Object.assign(stats, NOTHING);
    stats.byLevel.fill(0);
    stats.drawsBy.fill(0);
    stats.plans = this.plans.size;
    this.trees?.update(eye, this.group.visible && (this.group.parent?.visible ?? true));
    if (this.trees && this.trees.ready !== this.treesReady) {
      this.treesReady = this.trees.ready;
      this.replant();
    }
    if (!this.group.visible) {
      this.updateSmoke(null);
      this.effects?.openFires.setFlames([]);
      this.lanternLights?.begin();
      this.lanternLights?.finish(0);
      return;
    }
    const queue: { s: PlanState; cell: Cell; score: number }[] = [];
    for (const s of this.states()) this.choose(s, eye, heightAboveGround, queue);
    this.build(queue);
    this.slots.clock.value = (this.effects?.time ?? 0) % SPIN_ROUND;
    this.raise();
    this.impostors?.update(eye);
    for (const s of this.states()) this.place(s, eye);
    this.lightRoom(eye);
    this.lightLanterns(eye);
    this.updateSmoke(eye);
    this.measure(eye, view);
    const loading = [...this.kits.values()].reduce((n, k) => n + k.loading, 0);
    stats.pending += queue.length + (this.impostors?.pending ?? 0) + loading;
  }

  /** The cells of a plan within reach: kept, made, dropped, and those to build queued. */
  private choose(
    s: PlanState,
    eye: Readonly<Vec3d>,
    above: number,
    queue: { s: PlanState; cell: Cell; score: number }[],
  ): void {
    const r = this.ranges_;
    const far = s.far ?? r.far;
    const most = Math.max(far, r.plants + r.plantFade);
    if (s.piles.length > 0) {
      // A harbor's decks are drawn on where the city layer's boxes have taken the houses over.
      const decked = Math.max(above, eye.distanceTo(s.origin) - s.reach) < PILE_RANGES.far;
      if (!decked && s.decked) for (const w of s.piles) w.dispose();
      s.decked = decked;
    }
    if (above > most + 200 || eye.distanceTo(s.origin) > s.reach + most + CELL[Level.Far]) {
      if (s.contents.size) this.release(s);
      return;
    }
    const [ex, ey] = s.frame.toPlane(eye.x, eye.y, eye.z);
    const ez = eye.length() - s.frame.radius;
    // The far shells alone decide: they stand in for every finer level until it is built, and a
    // walker always has some fine cell under way (WP-2.225).
    const needed = far * (s.covered ? HELD : 1);
    s.covered = true;
    for (const level of LEVELS) {
      let contents = s.contents.get(level);
      if (!contents)
        s.contents.set(
          level,
          (contents = sortCells(s.plan, level, !!s.source.guests, !!s.source.drifts)),
        );
      const cells = s.cells.get(level)!;
      const reach = level === Level.Far ? far : levelReach(r, level);
      const size = CELL[level];
      const wanted = new Set<string>();
      for (const [key, content] of contents) {
        const d = away(content, size, ex, ey, ez);
        let cell = cells.get(key);
        if (d > reach + size * (cell ? KEPT : AHEAD)) continue;
        wanted.add(key);
        if (!cell) {
          cell = makeCell(s.source, level, content);
          if (level === Level.Near || level === Level.Plants) cell.slot = this.slots.take();
          cells.set(key, cell);
        }
        if (cell.version !== s.revision) {
          if (cell.job && cell.job.version !== s.revision) cell.job = null;
          queue.push({ s, cell, score: queueScore(level, d, far) });
        }
        if (!cell.built && level === Level.Far && d < needed) s.covered = false;
      }
      if (wanted.size !== cells.size) this.dropCells(s, level, (key) => wanted.has(key));
    }
    if (s.piles.some((w) => !w.stands)) s.covered = false;
    if (!s.source.guests && !s.lanterns && s.plan.grown.lanterns.length + s.fires.length > 0)
      s.lanterns = this.makeLanterns(s);
    this.setBands(s, ex, ey, ez);
  }

  /** The distances over which each cell fades: a coarse one stays until its finer ones stand. */
  private setBands(s: PlanState, ex: number, ey: number, ez: number): void {
    const r = this.ranges_;
    for (const c of s.cells.get(Level.Near)!.values())
      c.band.set(-2, -1, r.near - r.nearFade, r.near);
    for (const c of s.cells.get(Level.Paving)!.values())
      c.band.set(-2, -1, r.paving * 0.8, r.paving);
    const ready = (c: Cell, finer: Level, reach: number): boolean => {
      const k = CELL[c.level] / CELL[finer];
      const contents = s.contents.get(finer)!;
      const cells = s.cells.get(finer)!;
      for (let i = c.content.i * k; i < (c.content.i + 1) * k; i++)
        for (let j = c.content.j * k; j < (c.content.j + 1) * k; j++) {
          const key = `${i}:${j}`;
          const content = contents.get(key);
          if (!content || away(content, CELL[finer], ex, ey, ez) > reach) continue;
          if (!cells.get(key)?.built) return false;
        }
      return true;
    };
    for (const c of s.cells.get(Level.Mid)!.values()) {
      const at = ready(c, Level.Near, r.near) ? r.near : -1;
      c.band.set(at < 0 ? -2 : at - r.nearFade, at, r.mid - r.midFade, r.mid);
    }
    for (const c of s.cells.get(Level.Far)!.values()) {
      const at = ready(c, Level.Mid, r.mid) ? r.mid : -1;
      const far = s.far ?? r.far;
      c.band.set(at < 0 ? -2 : at - r.midFade, at, far - r.farFade, far);
    }
  }

  /** Builds what fits the frame's budget, nearest first, a house or a batch of props an item. */
  private build(queue: { s: PlanState; cell: Cell; score: number }[]): void {
    queue.sort((a, b) => a.score - b.score);
    const lease = layerLease(this.builds, this.ownBuilds, this.buildBudgetMs, 'grown');
    let k = 0;
    while (k < queue.length) {
      if (!lease.next()) break;
      const { s, cell } = queue[k]!;
      cell.job ??= new CellJob(s.source, cell, s.revision);
      if (cell.job.step()) continue;
      const job = cell.job;
      cell.job = null;
      // A middle cell wants a place among the instances' only where a wheel turns in it.
      if (job.instances.size > 0 && cell.slot < 0) cell.slot = this.slots.take();
      job.finish(this.sinks(s), cell.slot, s.level);
      if (cell.mesh) {
        if (cell.level === Level.Far) castShadows(cell.mesh, 'buildings');
        this.group.add(cell.mesh);
      }
      k++;
    }
    queue.splice(0, k);
    if (k === queue.length || queue.length === 0) {
      // Trees far off come last: their views are baked in what is left.
      while (this.impostors && lease.next()) if (!this.impostors.step()) break;
    }
    lease.close();
  }

  /** Builds the decks of villages on piles, a few timbers at a time. */
  private raise(): void {
    const decked = [...this.plans.values()].filter((s) => s.decked);
    const works = decked.flatMap((s) => s.piles.filter((w) => !w.built));
    if (works.length === 0) return;
    const lease = layerLease(this.builds, this.ownBuilds, this.buildBudgetMs, 'grown');
    for (const w of works) while (!w.built && lease.next()) w.step();
    lease.close();
    this.stats.pending += works.filter((w) => !w.built).length;
  }

  private place(s: PlanState, eye: Readonly<Vec3d>): void {
    const at = new Vec3d();
    const level = this.windowLevel(s);
    for (const cells of s.cells.values())
      for (const c of cells.values()) {
        at.set(c.origin[0], c.origin[1], c.origin[2]);
        if (c.mesh) {
          placeCameraRelative(c.mesh, at, eye);
          const kit = c.mesh.userData.kit as KitMeshState;
          kit.level = level;
          kit.dust = s.dust;
        }
        if (c.slot >= 0) this.slots.dust[c.slot]!.set(s.dust.x, s.dust.y, s.dust.z, 0);
        if (c.slot >= 0)
          this.slots.values[c.slot]!.set(
            at.x - eye.x,
            at.y - eye.y,
            at.z - eye.z,
            c.built ? level : -1,
          );
      }
    if (s.lanterns) placeCameraRelative(s.lanterns, s.origin, eye);
    if (s.decked)
      for (const w of s.piles)
        w.place(eye, Math.max(0, eye.distanceTo(s.origin) - s.reach), this.tide);
  }

  /** The lighting level of a settlement's windows at its own hour; lanterns burn at any over 0. */
  private windowLevel(s: PlanState): number {
    return s.level * windowsAwake(solarHour(s.origin, this.lighting.sunDirection.value));
  }

  /** Hands the burning lanterns and open fires near the eye to the scene's lighting, and the fires'
   * flames to the effects. */
  private lightLanterns(eye: Readonly<Vec3d>): void {
    const sun = this.lighting.sunDirection.value;
    const night = nightShare(eye, sun);
    const lights = this.lanternLights;
    lights?.begin();
    const flames: Flame[] = [];
    for (const s of this.plans.values()) {
      if (!s.contents.size) continue;
      for (const f of s.fires) {
        const { size, strength, end } = f.great ? OPEN_LIGHT.great : OPEN_LIGHT.basket;
        // A town that is blacked out has none.
        const burning = s.level > 0 ? night * burnsAt(f.great, solarHour(f.at, sun)) : 0;
        flames.push({ at: f.at, along: f.along, out: f.out, size, burning });
        if (!(burning > 0)) continue;
        const now = burning * waver(this.effects?.time ?? 0, f.seed);
        // From the middle of its flames.
        const up = (0.9 * size) / f.at.length();
        const at = [f.at.x, f.at.y, f.at.z].map((v) => v * (1 + up)) as V3;
        lights?.add(at[0] - eye.x, at[1] - eye.y, at[2] - eye.z, OPEN_LIGHT.color, {
          end,
          strength: (strength * now) / night,
        });
      }
    }
    this.effects?.openFires.setFlames(flames);
    if (!lights) return;
    if (night > 0)
      for (const s of this.plans.values()) {
        if (!s.contents.size) continue;
        const [ex, ey] = s.frame.toPlane(eye.x, eye.y, eye.z);
        const plain = s.pack?.lamp ?? LANTERN_LOOK.color;
        const all = s.plan.grown.lanterns;
        for (let i = 0; i + 2 < all.length; i += 3) {
          const [x, y] = [all[i]!, all[i + 1]!];
          if (Math.abs(x - ex) > LANTERN_LOOK.reach || Math.abs(y - ey) > LANTERN_LOOK.reach)
            continue;
          if (!burns(i, s.level)) continue;
          const p = planPoint(s.frame, x, y, all[i + 2]!);
          lights.add(p[0] - eye.x, p[1] - eye.y, p[2] - eye.z, s.lights[i / 3] ?? plain);
        }
      }
    lights.finish(night, eye);
  }

  /** Lights the nearest room a body can enter, its house once near enough to show its inside. */
  private lightRoom(eye: Readonly<Vec3d>): void {
    let best = Infinity;
    let at: { s: PlanState; index: number } | null = null;
    for (const s of this.states()) {
      if (!s.contents.size) continue;
      const [ex, ey] = s.frame.toPlane(eye.x, eye.y, eye.z);
      const ez = eye.length() - s.frame.radius;
      for (const index of s.rooms) {
        const h = s.plan.grown.houses[index]!;
        const d = Math.hypot(h.x - ex, h.y - ey, h.floorZ - ez);
        // A temple stands open, and its room is drawn as far as the middle level goes.
        if (d < best && d < (h.type === 'temple' ? this.ranges_.mid : ROOM_REACH)) {
          best = d;
          at = { s, index };
        }
      }
    }
    const room = at?.s.source.shape(at.index).room ?? null;
    const house = at ? at.s.plan.grown.houses[at.index]! : null;
    const burning = flicker(this.effects?.time ?? 0);
    const night = nightShare(eye, this.lighting.sunDirection.value);
    this.room.set(room, house, at?.s.frame ?? null, eye, burning, night);
    const fire = room && house && at ? fireOf(room, house, at.s.frame, eye) : null;
    this.effects?.hearth.set(fire, burning);
  }

  /** Whether the eye is in a room. */
  get indoors(): boolean {
    return this.group.visible && this.room.eyeIn.value > 0;
  }

  /** The room's light at a figure in it, where no tunnel lights it (`TunnelLayer.lightFigure`). */
  lightFigure(light: IndoorLight, eye: Readonly<Vec3d>): void {
    if (this.group.visible) this.room.lightFigure(light, eye);
  }

  /**
   * Appends to `out`, which holds `from` boxes, those of the rooms and niches near the eye, for
   * `InteriorAir`: no rain, snow or fog in them. Returns how many it holds then.
   */
  shelters(eye: Readonly<Vec3d>, out: number[], from: number): number {
    if (!this.group.visible) return from;
    const near: { d: number; push: (at: number) => void }[] = [];
    for (const s of this.states()) {
      if (!s.contents.size) continue;
      const [ex, ey] = s.frame.toPlane(eye.x, eye.y, eye.z);
      if (Math.max(Math.abs(ex - s.cx), Math.abs(ey - s.cy)) > s.reach + SHELTERED) continue;
      for (const [index, shelters] of s.shelters) {
        const h = s.plan.grown.houses[index]!;
        const d = Math.hypot(h.x - ex, h.y - ey);
        if (d > SHELTERED + h.halfLength + h.halfWidth) continue;
        const place = placeIn(h, s.frame, eye);
        for (const q of shelters) {
          const [x, y, z] = shelterFoot(q);
          const away = Math.hypot(...place(x, (y + q.max[1]) / 2, z));
          near.push({ d: away, push: (at) => pushShelter(q, place, out, at) });
        }
      }
    }
    near.sort((a, b) => a.d - b.d);
    const n = Math.min(near.length, INTERIOR_BOXES - from);
    for (let k = 0; k < n; k++) near[k]!.push(from + k);
    return from + n;
  }

  /** The glow of a plan's lit lanterns, one draw; which are lit follows its lighting level. */
  private makeLanterns(s: PlanState): Mesh | null {
    const all = s.plan.grown.lanterns;
    const { size } = LIGHT_KINDS.lamp!;
    const color = s.pack?.lamp ?? KIT_LOOK.glow;
    const base: number[] = [];
    const up: number[] = [];
    const offset: number[] = [];
    const tint: number[] = [];
    for (let i = 0; i + 2 < all.length; i += 3) {
      if (!burns(i, s.level)) continue;
      const [x, y, z] = [all[i]!, all[i + 1]!, all[i + 2]!];
      const p = planPoint(s.frame, x, y, 0);
      base.push(p[0] - s.origin.x, p[1] - s.origin.y, p[2] - s.origin.z);
      up.push(...(s.frame.toSphere(x, y) as V3));
      offset.push(0, 0, 0, z);
      tint.push(...(s.lights[i / 3] ?? color), size);
    }
    // So do its open fires, which their flames stand before near by.
    if (s.level > 0)
      for (const f of s.fires) {
        const p = planPoint(s.frame, f.x, f.y, 0);
        base.push(p[0] - s.origin.x, p[1] - s.origin.y, p[2] - s.origin.z);
        up.push(...(s.frame.toSphere(f.x, f.y) as V3));
        offset.push(0, 0, 0, f.z + (f.great ? 0.8 : 0.3));
        const { glow } = OPEN_LIGHT;
        tint.push(...glow.color, f.great ? glow.great : glow.basket);
      }
    // The small lights in the crowns glow in the same draw.
    if (s.level > 0)
      for (const l of [
        ...crownLights(s.pack, s.given.grown.props, (p) =>
          this.trees?.draws(p.part) ? grownCrownPoints(p) : null,
        ),
        ...houseLights(s.pack, s.plan.grown.houses),
      ]) {
        const p = planPoint(s.frame, l.x, l.y, 0);
        base.push(p[0] - s.origin.x, p[1] - s.origin.y, p[2] - s.origin.z);
        up.push(...(s.frame.toSphere(l.x, l.y) as V3));
        offset.push(0, 0, 0, l.z);
        tint.push(...(l.color.map((v) => v * FESTOON.strength) as V3), FESTOON.size);
      }
    const n = base.length / 3;
    const g = new InstancedBufferGeometry();
    const quad = lightQuad();
    g.setAttribute('position', quad.getAttribute('position'));
    g.setIndex(quad.getIndex());
    for (const [name, list, width] of [
      ['lBase', base, 3],
      ['lUp', up, 3],
      ['lOffset', offset, 4],
      ['lColor', tint, 4],
    ] as const)
      g.setAttribute(name, new InstancedBufferAttribute(Float32Array.from(list), width));
    g.instanceCount = n;
    const mesh = new Mesh(g, this.lanternMaterial);
    mesh.name = 'grown:lanterns';
    mesh.frustumCulled = false;
    mesh.visible = n > 0;
    mesh.renderOrder = 5;
    this.group.add(mesh);
    return mesh;
  }

  /** Puts a house's fires out, or lights them again; their smoke dies down or builds up. */
  private kindle(s: PlanState, house: number, cold: boolean): void {
    const now = this.effects?.chimneys.time ?? 0;
    for (const chimney of s.hearths) {
      if (chimney.house !== house || chimney.cold === cold) continue;
      chimney.cold = cold;
      const { hearth } = chimney;
      delete hearth.from;
      delete hearth.until;
      if (cold) hearth.until = now;
      else hearth.from = now;
    }
    this.smokeEye.x = Infinity;
  }

  /**
   * Every hearth in reach smokes; they are looked over again as the eye moves, and while one was
   * just lit or put out. Null stops them all.
   */
  private updateSmoke(eye: Readonly<Vec3d> | null): void {
    const smoke = this.effects?.chimneys;
    if (!smoke) return;
    if (!eye) {
      if (smoke.stats.hearths > 0) smoke.set([], smokeless);
      this.smokeEye.set(Infinity, 0, 0);
      return;
    }
    if (this.changing || !(eye.distanceTo(this.smokeEye) < SMOKE_STEP)) {
      this.smokeEye.copy(eye);
      this.changing = false;
      const reach = SMOKE_LOOK.reach + SMOKE_STEP;
      const near: Hearth[] = [];
      for (const s of this.states()) {
        if (eye.distanceTo(s.origin) > s.reach + reach) continue;
        for (const { hearth, cold } of s.hearths) {
          // Once it is over the times go: the smoke's clock comes round.
          const at = hearth.until ?? hearth.from;
          if (at !== undefined) {
            const ago = since(smoke.time, at);
            if (ago >= 0 && ago < LIFE + Math.max(FIRE.dead, FIRE.lit)) this.changing = true;
            else {
              delete hearth.until;
              delete hearth.from;
            }
          }
          if (cold && hearth.until === undefined) continue;
          if (hearth.pos.distanceTo(eye) < reach) near.push(hearth);
        }
      }
      smoke.set(near, eye);
    }
    this.stats.smokes = smoke.stats.hearths;
  }

  /** What the last update draws: in view, and in the shadow pass within its reach. */
  private measure(eye: Readonly<Vec3d>, view: CullView | null): void {
    const { stats } = this;
    const center = new Vec3d();
    const r = this.ranges_;
    for (const s of this.states()) {
      for (const cells of s.cells.values())
        for (const c of cells.values()) {
          stats.cells++;
          const sphere = c.mesh?.geometry.boundingSphere;
          if (!c.mesh || !sphere) continue;
          center.set(
            c.origin[0] + sphere.center.x,
            c.origin[1] + sphere.center.y,
            c.origin[2] + sphere.center.z,
          );
          const d = center.distanceTo(eye) - sphere.radius;
          const triangles = c.mesh.geometry.index!.count / 3;
          // A cell wholly past its band, or before it, is not drawn at all; but a far shell near the
          // eye casts the shadows of every level, so it stays, its own pixels all let go.
          const casts = c.mesh.castShadow && d < SHADOW_REACH * 1.4;
          c.mesh.visible = d < c.band.w && (casts || d + 2 * sphere.radius > c.band.x);
          if (c.mesh.visible && !(view && sphereOutsideView(center, sphere.radius, view))) {
            stats.draws++;
            stats.triangles += triangles;
            stats.byLevel[c.level]! += triangles;
            stats.drawsBy[c.level]!++;
          }
          if (casts) {
            stats.shadowDraws++;
            stats.shadowTriangles += triangles;
          }
        }
      for (const w of s.decked ? s.piles : []) {
        const n = w.count(eye, view);
        stats.deckDraws += n.draws;
        stats.deckTriangles += n.triangles;
        stats.draws += n.draws;
        stats.triangles += n.triangles;
        if (n.shadow > 0) stats.shadowDraws++;
        stats.shadowTriangles += n.shadow;
      }
      if (s.lanterns?.visible && eye.distanceTo(s.origin) < s.reach + r.far) stats.draws++;
    }
    for (const [pools, casts, at] of [
      [this.parts, false, 5],
      [this.wheels, false, 5],
      ...[...this.skins.values()].map((k) => [k.parts, false, 5] as const),
      [this.plants, true, 6],
    ] as const) {
      const n = pools.count();
      stats.drawsBy[at]! += n.draws;
      stats.draws += n.draws;
      stats.triangles += n.triangles;
      stats.instances += n.instances;
      if (casts) {
        stats.shadowDraws += n.draws;
        stats.shadowTriangles += n.triangles;
      }
    }
    const far = this.impostors?.count();
    if (far) {
      stats.draws += far.draws;
      stats.drawsBy[7] = far.draws;
      stats.triangles += far.triangles;
    }
    // The near ones are the forest's draws.
    const planted = this.trees?.stats;
    if (!planted) return;
    stats.draws += planted.draws;
    stats.triangles += planted.triangles;
    stats.shadowDraws += planted.shadowDraws;
    stats.shadowTriangles += planted.shadowTriangles;
  }

  dispose(): void {
    this.clear();
    this.updateSmoke(null);
    this.parts.clear();
    this.wheels.clear();
    this.plants.clear();
    this.impostors?.dispose();
    this.trees?.dispose();
    this.shell.dispose();
    for (const k of this.skins.values()) {
      k.parts.clear();
      k.shell.dispose();
    }
    this.paving.dispose();
    this.lanternMaterial.dispose();
  }
}

const NOTHING = {
  draws: 0,
  triangles: 0,
  shadowDraws: 0,
  shadowTriangles: 0,
  instances: 0,
  cells: 0,
  smokes: 0,
  deckDraws: 0,
  deckTriangles: 0,
  pending: 0,
};

const smokeless = new Vec3d();

/**
 * Where the fire of a room's hearth burns: on the logs, behind and under the light it throws, or
 * where the room says that its long hearth lies.
 */
function fireOf(
  room: LitRoom,
  house: House,
  frame: SettlementFrame,
  eye: Readonly<Vec3d>,
): FirePlace | null {
  if (room.fire) {
    const { at: spot, along: dir, count, apart } = room.fire;
    const place = placeIn(house, frame, eye);
    const o = place(...spot);
    const unit = (p: V3) => new Vector3(p[0] - o[0], p[1] - o[1], p[2] - o[2]).normalize();
    const [x, y, z] = spot;
    return {
      at: new Vec3d(o[0] + eye.x, o[1] + eye.y, o[2] + eye.z),
      // `along` × `out` points up here too.
      along: unit(place(x + dir[0], y, z + dir[2])),
      out: unit(place(x + dir[2], y, z - dir[0])),
      count,
      apart,
    };
  }
  const light = room.lights.find((l) => l.kind === 'hearth');
  const box = room.rooms[0];
  if (!light || !box) return null;
  const place = placeIn(house, frame, eye);
  const [x, y, z] = light.at;
  // The hearth stands at one end of the room.
  const out = x > (box.min[0] + box.max[0]) / 2 ? -1 : 1;
  const [bx, by, bz] = [x - out * FIRE_FROM_LIGHT.back, y - FIRE_FROM_LIGHT.down, z];
  const at = place(bx, by, bz);
  const unit = (p: V3) => new Vector3(p[0] - at[0], p[1] - at[1], p[2] - at[2]).normalize();
  return {
    at: new Vec3d(at[0] + eye.x, at[1] + eye.y, at[2] + eye.z),
    // `along` × `out` points up at either end.
    along: unit(place(bx, by, bz + out)),
    out: unit(place(bx + out, by, bz)),
  };
}

/** A plan's smoking chimneys, each with the house it stands on: the one whose walls it lies within. */
function hearthsOf(index: number, plan: GrownPlan, frame: SettlementFrame): PlanState['hearths'] {
  const { hearths, houses } = plan.grown;
  const out: PlanState['hearths'] = [];
  for (let i = 0; i + 2 < hearths.length; i += 3) {
    const [x, y] = [hearths[i]!, hearths[i + 1]!];
    let house = -1;
    let least = Infinity;
    for (const [k, h] of houses.entries()) {
      const [dx, dy] = [x - h.x, y - h.y];
      if (Math.abs(dx) > 40 || Math.abs(dy) > 40) continue;
      const [c, s] = [Math.cos(h.angle), Math.sin(h.angle)];
      const past = Math.max(
        Math.abs(c * dx + s * dy) - h.halfLength,
        Math.abs(c * dy - s * dx) - h.halfWidth,
      );
      if (past < least) [least, house] = [past, k];
    }
    const [px, py, pz] = planPoint(frame, x, y, hearths[i + 2]!);
    // No smoke rises from a temple where no fire burns.
    if (houses[house]?.type === 'temple' && !burning(houses[house].sign)) continue;
    // A great fire's smoke is no house's.
    if (least > 4) house = -1;
    // A smith's fire never rests, and shows from down the street.
    const forge = houses[house]?.type === 'smithy' ? 1 : 0;
    const seed = hash01(index, i, 29) + forge;
    const scale = (forge ? 0.95 : 0.7) + 0.5 * hash01(index, i, 31);
    out.push({ house, cold: false, hearth: { pos: new Vec3d(px, py, pz), seed, scale } });
  }
  return out;
}

/** Has a cell built again; what it draws stays until then. */
function stale(c: Cell): void {
  c.version = -1;
  c.job = null;
}

/** What is built first: a plan's far shells within `far` m, then the rest by distance and level. */
export function queueScore(level: Level, d: number, far: number): number {
  return level === Level.Far && d < far ? d - far : d + PATIENCE[level];
}

/** Distance (m) from the eye, in a plan's frame, to the nearest a cell's content may come. */
function away(c: CellContent, size: number, ex: number, ey: number, ez: number): number {
  const spill = 9;
  const dx = Math.max(0, Math.abs(ex - (c.i + 0.5) * size) - size / 2 - spill);
  const dy = Math.max(0, Math.abs(ey - (c.j + 0.5) * size) - size / 2 - spill);
  const dz = Math.max(0, Math.abs(ez - c.z) - 14);
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}
