/**
 * Ground cover near a low camera: the kit of
 *  placed by `worldgen/groundCover.ts`, in a ring around the eye.
 *
 * - **Chunks.** A level-9 tile is cut into COVER_SPLIT² chunks of 32 samples
 *   (about 190 m). A chunk's cells are placed once, on the CPU, when the
 *   chunk comes within reach, and kept while it stays near.
 * - **On the drawn triangle.** Each item sits on the plane of the level-9
 *   mesh triangle under it, interpolated from the mesh's own vertex heights on
 *   its own diagonal (tileMesh.ts), so a 0.4 m tuft neither floats over a facet
 *   nor sinks into it. The item stores that point as a base and a
 *   displacement per unit of exaggeration, so the vertex shader follows the
 *   terrain's exaggeration as the mesh does. A level-9 triangle by the sea can be dry at one
 *   corner alone, so some items stand on painted water; at low tide they sink with it.
 * - **Masks.** No cover in the sea, lakes or river water (the river index's
 *   stretches), on roads, pads or in towns (the infrastructure's
 *   clearings), or under closed forest (the placement function).
 * - **Color from the ground.** Each item carries the open ground's color at its
 *   cell (the tile vertex color with the land shader's moisture tint); green
 *   parts of plants take it under the model's own light and dark shades, so a
 *   tuft matches its meadow, its desert or its tundra. The season browns them
 *   with the grass, snow hides plants and lies on rocks' tops, rain darkens all.
 * - **Drawing.** One instanced mesh per kind (at most 15 draws). When the eye
 *   has moved or turned far enough, the items within each kind's range and in
 *   front of the camera are copied into the meshes, relative to an anchor at
 *   the eye (float64 first). Items shrink into the ground over the last
 *   30% of their range. Above every kind's range, the layer draws nothing.
 */
import {
  BufferAttribute,
  FrontSide,
  StorageBufferAttribute,
  Group,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  MeshBasicNodeMaterial,
} from 'three/webgpu';
import type { ComputeNode, Node, StorageBufferNode, WebGPURenderer } from 'three/webgpu';
import {
  abs,
  attribute,
  clamp,
  cos,
  cross,
  dot,
  float,
  Fn,
  If,
  instanceIndex,
  int,
  length,
  max,
  min,
  mix,
  modelWorldMatrix,
  normalize,
  positionWorld,
  select,
  sin,
  smoothstep,
  storage,
  uniform,
  varying,
  varyingProperty,
  vec3,
  vec4,
} from 'three/tsl';
import { kernelReady } from '../../common/drawingPipelines';
import { Color, Vector3 } from 'three/webgpu';
import { placeCameraRelative } from '../../common/cameraRelative';
import { BuildScheduler, layerLease } from '../../common/buildScheduler';
import { cubeFaceUvToDirection, directionToCubeFace } from '../../../core/coords';
import { MAX_TILE_LEVEL, tileForDirection, tileKeyString, TILE_TEXELS } from '../../../core/tiles';
import type { TileKey } from '../../../core/tiles';
import { Vec3d } from '../../../core/vec3d';
import { srgbToLinear } from '../../common/palette';
import type { TileData } from '../../../world/gpu/tileSynth';
import { FLOOR_ROCKS, FLOOR_SOLIDS } from '../../../world/forestFloor';
import { COVER_KINDS, ROCK_KINDS, SOLID_KINDS } from '../../../world/groundCover';
import type { CoverKind } from '../../../world/groundCover';
import { buildModel } from '../../common/models/builder';
import type { BuiltModel } from '../../common/models/builder';
import { soften } from '../../common/models/softForms';
import { MODEL_SPECS } from '../../common/models/library';
import { habitabilityAt } from '../../common/habitabilityTexture';
import type { ClimateTexture } from '../../common/climateTexture';
import { colorFor } from '../../common/terrain/tileMesh';
import type { MeshOptions } from '../../common/terrain/tileMesh';
import { coverGround } from '../../common/terrain/placementGround';
import { COVER_SPLIT, COVER_TILE_LEVEL, coverOrigin } from '../../../world/placement/cover';
import type { CoverContext } from '../../../world/placement/cover';
import type { FallenGiants } from '../../../world/placement/giants';
import type { PlacedItems } from '../../../world/obstacles';
import { riverStretches } from '../../../world/placement/rivers';
import { treeDataTile } from '../../../world/placement/trees';
import type { Rgb } from '../../common/palette';
import { sphereOutsideView } from '../../common/terrain/quadtree';
import type { CullView } from '../../common/terrain/quadtree';
import { WARMEST_PHASE } from '../../common/seasons';
import type { InfraScene } from '../infra/infraScene';
import { partTile } from '../infra/walkTiles';
import type { WalkTiles } from '../infra/walkTiles';
import { RAMP } from '../lighting/planetLighting';
import type { PlanetLighting } from '../lighting/planetLighting';
import type { LandShading } from '../terrain/landShading';
import type { TerrainRenderer } from '../terrain/terrainRenderer';
import { canopySeed } from '../../../world/canopy';
import { airVelocity } from '../../../world/weather/wind';
import type { WeatherView } from '../../../world/weather/frame';
import { canopyLight } from '../forest/canopyPaint';
import { BARK_LOOK, leanedNormal, pixelFootprint, switched } from '../forest/forestPaint';
import { wrapWave } from '../terrain/snowDepth';
import {
  BUSH_CELL,
  BUSH_LIGHT,
  BUSH_LOOK,
  BUSH_ROUND,
  bushTone,
  COVER_LOOK,
  COVER_PLACEMENT,
  COVER_PART,
  coverPartOf,
  earthTone,
  mossOver,
  mossTone,
  mushroomTone,
  PAINT_COVER,
  ROCK_LOOK,
  rockTone,
  ROOTS,
  TUFT_SWAY,
  woodTone,
} from './coverPaint';
import { GROUND_KIT } from './coverKit';
import type { CoverKit, ItemKind, ItemPut } from './coverKit';
import { CARPET_WATER, groundFacts, groundRootNode, ROOT_INPUTS } from './groundRoots';
import type { FactsTile, RootInput } from './groundRoots';
import { castShadows } from '../lighting/objectShadow';
import type { GrownTree } from '../../common/models/treeKit';
import { treeWind } from '../forest/grownTree';
import { bentNode } from './passerBend';
import { GROWN_UNDER, grownKinds, paintSprays, Undergrowth } from './undergrowth';
import type { PlantRange, PlantStand } from './undergrowth';

export * from '../../../world/placement/cover';
export { COVER_RANGE } from './coverKit';
import { dropMesh } from '../../common/dropMesh';

type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;
type F = Node<'float'>;

/** Kinds whose green parts take the ground's albedo at their roots (WP-2.54b). */
export const ROOTED_KINDS: ReadonlySet<CoverKind> = new Set(
  COVER_KINDS.filter((k) => !ROCK_KINDS.has(k) && !SOLID_KINDS.has(k)),
);
const rootedKind = (kind: ItemKind): boolean =>
  !ROCK_KINDS.has(kind as CoverKind) &&
  !SOLID_KINDS.has(kind as CoverKind) &&
  !FLOOR_ROCKS.has(kind) &&
  !FLOOR_SOLIDS.has(kind);
/** The facts a rooted item carries per its root: color, landform, slope (four floats each). */
export const ROOT_FACTS = 12;
/** The most rooted items the ground cover draws with roots at once; beyond it an item draws its own color. */
export const ROOT_CAP = GROUND_KIT.rootCap;
/** How often the roots are evaluated again with the items unchanged (s): wetness, season. */
const ROOT_EVERY = 0.5;

/**
 * Floats per item: base (3), displacement per exaggeration (3), up (3), scale, angle, mean T,
 * half-range, color (3), the depth of the painted water it stands on (m, 0 on land), its lean along
 * its own x and z (m/m, 0 upright).
 */
export const COVER_FLOATS = 19;
/** Where an item's scale is among them, its turn and its yearly mean. */
const SCALE = 9;
const TURN = 10;
const MEAN_T = 11;

/** Tip lean (fraction of the plant's height) per m/s of wind across it, and its most. */
const LEAN_PER_SPEED = 0.05;
const MAX_LEAN = 0.85;
/** How readily a plant gives way to who passes, over how it bends in the wind (at most 1). */
const GIVE = 1.5;
/** Length (m) of the waves a wind drives across a meadow. */
const WIND_WAVE = 9;

/** What the layer needs from the air each frame. */
export interface CoverAir {
  /** The weather (null: still air). */
  view: WeatherView | null;
  gameTime: number;
  /** Real seconds since the last frame (0 while paused). */
  dt: number;
}

/** Part I's middle grassland shade (linear): green parts of the kit are drawn relative to it. */
const GRASS_REFERENCE = new Color().setHex(0x7a8c4a);

/** How far the shading normal bends toward the vertical (0: the face's own normal). */
const BEND = 0.45;

/** How far a stone under a settlement's dust takes its tone. */
const STONE_DUST = 0.85;

/** Groups of the kit that take the ground's color (the rest keep their own: flowers, rock). */
const TINTED_GROUPS = new Set(['dark', 'mid', 'light']);

/** The items of one chunk, by kind, relative to its origin. */
export interface CoverChunk {
  tile: TileKey;
  part: { i: number; j: number };
  origin: Vec3d;
  /** Mean height of its ground (m, before exaggeration), to place its bounds. */
  lift: number;
  lists: Map<ItemKind, Float32Array>;
  /**
   * Per plant item of `lists` (the kinds that are neither rock nor solid), the ground's facts at its cell for
   * its roots (WP-2.54b, `groundRoots.ts`): ROOT_FACTS floats each, the biome's color and the
   * forest's density, the landform, the slope.
   */
  roots: Map<ItemKind, Float32Array>;
  /**
   * Per cell of the chunk (row by row, `span` a side): FIELD_CELL_FIELD inside a field,
   * FIELD_CELL_VERGE on its verge near a boundary, else 0; for the ground metrics (D-135).
   */
  fields: Uint8Array;
}

/** A kit's rules, ready for a world (`CoverKit.planter`). */
export type Planter = ReturnType<CoverKit['planter']>;

/**
 * Places chunk (part.i, part.j) of level-9 tile `t`. Pure: no GPU. `seed` is
 * the world's `coverSeed`.
 */
export function placeCoverChunk(
  t: TileKey,
  part: { i: number; j: number },
  data: TileData,
  opts: MeshOptions,
  seed: number,
  ctx: CoverContext,
  plant: Planter = GROUND_KIT.planter(0, opts.radius),
): CoverChunk {
  const it = coverPlacer(t, part, data, opts, seed, ctx, plant);
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}

/**
 * `placeCoverChunk` a few rows at a time (`coverPlanter`), so a caller can spread a chunk over
 * frames: the rules' items with the ground's color and the roots' facts the shaders read.
 */
export function* coverPlacer(
  t: TileKey,
  part: { i: number; j: number },
  data: TileData,
  opts: MeshOptions,
  seed: number,
  ctx: CoverContext,
  plant: Planter = GROUND_KIT.planter(0, opts.radius),
): Generator<void, CoverChunk, void> {
  const R = opts.radius;
  const at = coverGround(t, data, opts);
  const origin = coverOrigin(t, part, R);
  const out = new Map<ItemKind, number[]>();
  const rootOut = new Map<ItemKind, number[]>();
  // The ground's facts at a cell, for its plants' roots (WP-2.54b), once a cell.
  const facts = {
    slope: new Float32Array(4),
    color: new Float32Array(4),
    landform: new Float32Array(4),
  };
  const grades = new Map<string, FactsTile['grade']>();
  const factsAt = (dir: Readonly<Vec3d>, h: number, hab: number) => {
    const ft = tileForDirection(dir, MAX_TILE_LEVEL);
    const key = tileKeyString(ft);
    let grade = grades.get(key);
    if (grade === undefined) grades.set(key, (grade = opts.edits?.forTile(ft) ?? null));
    groundFacts(dir, h, { t: ft, dk: data.key, data, grade }, opts, R, hab, facts, 0);
  };
  // The open ground's color in the item's cell, with the land shader's moisture tint
  // (landShading.ts); the cell's facts wait for its first rooted item.
  const own = new Vec3d();
  let rgb: Rgb = [0, 0, 0];
  let tint = [1, 1, 1];
  let factsDone = false;
  const put: ItemPut = (it, p, hp, cell) => {
    if (own.x !== cell.d.x || own.y !== cell.d.y || own.z !== cell.d.z) {
      own.copy(cell.d);
      factsDone = false;
      rgb = colorFor('biome', cell.h, cell.material, t.level, false, opts.reliefScale);
      const m = Math.min(1, Math.max(0, cell.climate[2]! * 1.6 - 0.2));
      tint = [1.12 + (0.88 - 1.12) * m, 1.06 + (0.97 - 1.06) * m, 0.9];
    }
    // A stone under a settlement's dust carries that color, negative to tell it by.
    const { tone } = it;
    let list = out.get(it.kind);
    if (!list) out.set(it.kind, (list = []));
    list.push(
      p.x * R - origin.x,
      p.y * R - origin.y,
      p.z * R - origin.z,
      p.x * hp,
      p.y * hp,
      p.z * hp,
      p.x,
      p.y,
      p.z,
      it.scale,
      it.angle,
      cell.meanT,
      cell.climate[1]!,
      ...(tone
        ? ([-tone[0], -tone[1], -tone[2]] as const)
        : ([0, 1, 2] as const).map((c) => srgbToLinear(rgb[c]) * tint[c]! * it.shade)),
      at.depth(),
      it.lean?.[0] ?? 0,
      it.lean?.[1] ?? 0,
    );
    if (!rootedKind(it.kind)) return;
    if (!factsDone) {
      factsAt(cell.d, cell.h, cell.habitability);
      factsDone = true;
    }
    let roots = rootOut.get(it.kind);
    if (!roots) rootOut.set(it.kind, (roots = []));
    for (const f of [facts.color, facts.landform, facts.slope])
      roots.push(f[0]!, f[1]!, f[2]!, f[3]!);
  };
  const banks = ctx.banks ?? CARPET_WATER.rivers;
  const placed = yield* plant(at, part, seed, { ...ctx, banks }, put);
  const lists = new Map<ItemKind, Float32Array>();
  for (const [kind, list] of out) lists.set(kind, Float32Array.from(list));
  const roots = new Map<ItemKind, Float32Array>();
  for (const [kind, list] of rootOut) roots.set(kind, Float32Array.from(list));
  return { tile: t, part, ...placed, lists, roots };
}

/** Floats per vertex of the cover's soft forms: the smooth normal, the soft color (WP-2.55b). */
const SOFT_COVER_FLOATS = 6;

/** A kit model's triangles with its occlusion baked into the color, and a tint weight per vertex. */
export function coverGeometry(model: BuiltModel, rock: boolean) {
  const n = model.triangles * 9;
  const color = new Float32Array(n);
  const tint = new Float32Array(model.triangles * 3);
  // What each vertex is for the paint (WP-2.54b, `COVER_PART`), and the bark's mean height (a
  // log's axis).
  const part = new Float32Array(model.triangles * 3);
  // The soft forms (WP-2.55b), interleaved: per vertex the smooth normal and the soft color with
  // its occlusion. Rock, wood and mushrooms take them; plants and blooms keep their faces (their
  // light comes from the ground's normal and the bushes' own round normal).
  const soft = new Float32Array(model.triangles * 3 * SOFT_COVER_FLOATS);
  let barkY = 0;
  let barkN = 0;
  for (let t = 0; t < model.triangles; t++) {
    const group = model.groupNames[model.group[t]!]!;
    const tinted = !rock && TINTED_GROUPS.has(group);
    const kind = coverPartOf(group, rock);
    const round = kind !== COVER_PART.plant && kind !== COVER_PART.bloom;
    for (let v = 0; v < 3; v++) {
      const ao = model.ao[t * 3 + v]!;
      for (let c = 0; c < 3; c++) color[t * 9 + v * 3 + c] = model.color[t * 9 + v * 3 + c]! * ao;
      const o = (t * 3 + v) * SOFT_COVER_FLOATS;
      for (let c = 0; c < 3; c++) {
        soft[o + c] = round ? model.soft[(t * 3 + v) * 4 + c]! : model.normal[t * 9 + v * 3 + c]!;
        soft[o + 3 + c] = round
          ? model.tint[t * 9 + v * 3 + c]! * model.soft[(t * 3 + v) * 4 + 3]!
          : color[t * 9 + v * 3 + c]!;
      }
      tint[t * 3 + v] = tinted ? 1 : 0;
      part[t * 3 + v] = kind;
      if (group === 'bark') {
        barkY += model.position[t * 9 + v * 3 + 1]!;
        barkN++;
      }
    }
  }
  return {
    position: model.position.slice(),
    normal: model.normal.slice(),
    color,
    soft,
    tint,
    part,
    height: Math.max(1e-3, model.bounds.max[1]),
    size: Math.hypot(...[0, 1, 2].map((c) => farther(model.bounds.min[c]!, model.bounds.max[c]!))),
    axisY: barkN > 0 ? barkY / barkN : 0,
  };
}

const farther = (a: number, b: number) => Math.max(Math.abs(a), Math.abs(b));

const NO_FLOATS = new Float32Array(0);
const NO_ITEMS: PlacedItems = { origin: new Vec3d(), lists: new Map() };

interface Chunk extends CoverChunk {
  lastUsed: number;
  /** By kind: the spheres round each `RUN` of its items (`runsOf`), where the kit asks for them. */
  runs: Map<ItemKind, Float32Array> | null;
}

/** Items to a sphere: a chunk's are placed row by row, so a run lies along part of a row or two. */
export const RUN = 48;
/** A run's sphere: the middle of its bases (3) and of their rises (3), and how far they lie off these. */
const RUN_FLOATS = 8;

/**
 * The spheres round each `RUN` items of a list, for filling a layer of thousands of small things a
 * chunk (WP-2.231a) without a look at each: an item's place is its base and `ex` times its rise, so
 * it lies within r + ex · s of the middle's.
 */
export function runsOf(data: Float32Array): Float32Array {
  const items = data.length / COVER_FLOATS;
  const n = Math.ceil(items / RUN);
  const out = new Float32Array(n * RUN_FLOATS);
  for (let k = 0; k < n; k++) {
    const [a, b] = [k * RUN, Math.min(items, (k + 1) * RUN)];
    const w = k * RUN_FLOATS;
    for (let i = a; i < b; i++)
      for (let c = 0; c < 6; c++) out[w + c]! += data[i * COVER_FLOATS + c]! / (b - a);
    let r = 0;
    let s = 0;
    for (let i = a; i < b; i++) {
      const o = i * COVER_FLOATS;
      const off = (c: number) => data[o + c]! - out[w + c]!;
      r = Math.max(r, Math.hypot(off(0), off(1), off(2)));
      s = Math.max(s, Math.hypot(off(3), off(4), off(5)));
    }
    out[w + 6] = r;
    out[w + 7] = s;
  }
  return out;
}

/** The layer re-fills its meshes after the eye moves this far (m) or turns this far (cosine). */
const REFILL_STEP = 6;
const REFILL_TURN = Math.cos(0.2);
/** How far past the view's corner items are drawn (rad): what a turn uncovers while a fill runs. */
const VIEW_MARGIN = 0.22;
/**
 * A fill's share of one frame (ms). The open land's cover takes 2 ms and more in all and up to ten
 * times that while its code is still being compiled, so it is spread over frames: it goes into a
 * second set of arrays, and what is drawn changes in one frame when it is done (WP-2.231a).
 */
export const FILL_STEP_MS = 2;
/** Items looked at between two looks at the clock. */
const FILL_CHECK = 128;

/**
 * An item larger than this (m) is kept while any of it can be in view, wherever its foot is, and by
 * the eye's step to the next fill: a fallen giant is 30 m long.
 */
const LARGE = 2;

/**
 * Whether a sphere of `reach` m at (x, y, z) from the eye lies outside the cone round `f` whose
 * half-angle has this cosine and sine.
 */
export function outsideCone(
  x: number,
  y: number,
  z: number,
  f: { readonly x: number; readonly y: number; readonly z: number },
  cos: number,
  sin: number,
  reach: number,
): boolean {
  const d2 = x * x + y * y + z * z;
  if (d2 <= reach * reach) return false;
  const along = x * f.x + y * f.y + z * f.z;
  const aside = Math.sqrt(Math.max(0, d2 - along * along));
  // The nearest point of the cone is on its side, or, for what is behind it, its tip.
  if (along * cos + aside * sin <= 0) return true;
  return aside * cos - along * sin > reach;
}

/** One model's items as a fill leaves them, until they are drawn. */
interface Filled {
  model: string;
  kind: ItemKind;
  array: Float32Array;
  count: number;
  range: number;
  rootBase: number;
}

export class GroundCoverLayer {
  readonly group = new Group();
  /** Ground cover on. */
  enabled = true;
  /** Scales every kind's range (quality tiers; 1 = laptop). */
  rangeScale = 1;
  /** Kinds that keep their places and are not drawn (`hide`). */
  private hidden: ReadonlySet<string> = new Set();
  /** Where the kinds with a simpler form change to the first (m), the next moving with it; null: their own. */
  simpleFrom: number | null = null;
  /** The world view's shared build budget (WP-2.12a); null: one of its own, `buildBudgetMs`. */
  builds: BuildScheduler | null = null;
  private readonly ownBuilds = new BuildScheduler();
  /** Milliseconds per frame spent placing chunks without a shared budget. */
  buildBudgetMs = 3;
  readonly stats = {
    chunks: 0,
    instances: 0,
    triangles: 0,
    pending: 0,
    draws: 0,
    roots: 0,
    /** What the last fill of the meshes took (ms). */
    fillMs: 0,
  };

  private readonly chunks = new Map<string, Chunk>();
  /** Chunks being placed, a few rows per frame. */
  private readonly building = new Map<string, Generator<void, CoverChunk, void>>();
  /** By model: a kind's own, and its simpler one from afar. */
  private readonly meshes = new Map<string, Mesh>();
  private readonly geometries = new Map<string, ReturnType<typeof coverGeometry>>();
  /** What is drawn: each kind's items between two distances (m) under a model. */
  private drawn: readonly PlantRange[];
  /** The saplings, bushes and ferns as grown plants (`grow`, WP-2.159); null with the kit's own models. */
  undergrowth: Undergrowth | null = null;
  private readonly plantWind = treeWind();
  /** The kit's rules for the world on screen. */
  private plant: Planter | null = null;
  private readonly material: MeshBasicNodeMaterial;
  /**
   * The roots (WP-2.54b): the rooted items drawn, their inputs as the grass carpet's roots take
   * them (`ROOT_INPUTS`), and the ground's albedo and normal the pass writes for each.
   */
  private readonly roots: ReturnType<GroundCoverLayer['makeRoots']>;
  private readonly makeRoots = (cap: number) => ({
    inputs: Object.fromEntries(
      ROOT_INPUTS.map((k) => [k, new StorageBufferAttribute(new Float32Array(cap * 4), 4)]),
    ) as Record<RootInput, StorageBufferAttribute>,
    albedo: new StorageBufferAttribute(new Float32Array(cap * 4), 4),
    normal: new StorageBufferAttribute(new Float32Array(cap * 4), 4),
    count: uniform(0, 'uint'),
    /** The anchor relative to the eye (m). */
    offset: uniform(new Vector3()),
    radius: uniform(1e6),
    /** Rooted items filled since the pass last ran, and seconds until it runs again. */
    stale: false,
    every: 0,
  });
  /** Whether the roots' pass has run: before it, nothing knows where it stands. */
  private rooted = false;
  private rootPass: ComputeNode | null = null;
  /** The water rules' version the cover was placed under (D-357). */
  private waterVersion = CARPET_WATER.version;
  private placedVersion = COVER_PLACEMENT.version;
  private frame = 0;
  private lastWorld: unknown = null;
  private seed = 0;
  private dirty = true;
  private readonly anchor = new Vec3d();
  /** The air over the ring (relative to the anchor), as uniforms. */
  private readonly air = {
    time: uniform(0),
    at: uniform(new Vector3()),
    dEast: uniform(new Vector3()),
    dNorth: uniform(new Vector3()),
    east: uniform(new Vector3(1, 0, 0)),
    north: uniform(new Vector3(0, 0, 1)),
    // The tufts' sway (WP-2.79, TUFT_SWAY): the gusts' and the stir's phases, advanced here;
    // the wind's direction across the ground for the whole ring, and the anchor's place along
    // it from the sway's world point, modulo the swell.
    wave: uniform(0),
    swell: uniform(0),
    stir: uniform(0),
    dir: uniform(new Vector3(1, 0, 0)),
    along: uniform(0),
  };
  /** The sway's world point and its smoothed direction (WP-2.79). */
  private readonly swayOrigin = { at: null as Vec3d | null, dir: new Vec3d() };
  private readonly wscratch = [new Vec3d(), new Vec3d(), new Vec3d(), new Vec3d(), new Vec3d()];
  private readonly center = new Vec3d();
  private filledAt: Vec3d | null = null;
  /** The fill under way, and the arrays it may write: those last drawn, by model and by input. */
  private filling: Generator<void, void> | null = null;
  private readonly spare = new Map<string, Float32Array>();
  private readonly spareRoots = new Map<RootInput, Float32Array>();
  private fillUntil = Infinity;
  /** What a fill may take of a frame (ms). */
  fillBudgetMs = FILL_STEP_MS;
  private readonly filledForward = new Vec3d();
  private clearings: CoverContext['clear'];
  private clearNear: CoverContext['clearNear'];
  /** The fallen giants the trees give way for (`CoverContext.giants`); the forest layer's. */
  giants: (() => FallenGiants | null) | null = null;
  /** Whether a direction lies on a planned settlement's built ground (`CityLayer.builtAt`). */
  cityBuilt: ((d: Readonly<Vec3d>) => boolean | null) | null = null;
  /** What the settlements' own plans put on their ground (the city layer's `planted`). */
  planted: CoverContext['planted'];
  private habitability: ((d: Readonly<Vec3d>) => number) | undefined;

  constructor(
    private readonly terrain: TerrainRenderer,
    private readonly lighting: PlanetLighting,
    private readonly climate: ClimateTexture,
    private readonly land: LandShading,
    private readonly kit: CoverKit = GROUND_KIT,
  ) {
    this.roots = this.makeRoots(kit.rootCap);
    this.drawn = kit.kinds.flatMap((kind) => {
      const far = kit.far[kind];
      if (!far) return [{ kind, model: kind, from: 0, to: Infinity }];
      return [
        { kind, model: kind, from: 0, to: far.from },
        { kind, model: far.model, from: far.from, to: Infinity },
      ];
    });
    for (const { kind, model } of this.drawn)
      this.geometries.set(
        model,
        coverGeometry(buildModel(MODEL_SPECS[model]!), kit.rocks.has(kind)),
      );
    this.material = this.buildMaterial(lighting);
  }

  /**
   * Draws the saplings, bushes and ferns of a tree kit in place of the kit's own (WP-2.159, WP-2.160a). To call before a
   * world is shown: until they are read and painted nothing stands in their places; without a kit
   * they stay as they were. What is placed, and where, does not change.
   */
  grow(kit: Promise<ReadonlyMap<string, GrownTree> | null>, renderer: WebGPURenderer): void {
    if (this.asked) return;
    this.asked = true;
    const own = this.drawn;
    const kinds = grownKinds(this.kit.kinds);
    this.redraw(own.filter((d) => !kinds.has(d.kind)));
    Promise.all([kit, paintSprays(kinds)])
      .then(([plants]) => {
        if (!plants) return this.redraw(own);
        const grown = new Undergrowth(plants, {
          lighting: this.lighting,
          climate: this.climate,
          land: this.land,
          exaggeration: this.terrain.exaggerationUniform as unknown as F,
          wind: this.plantWind,
          multisampled: renderer.samples > 1,
          stand: this.plantStand(),
          kinds,
        });
        this.undergrowth = grown;
        this.redraw([...own.filter((d) => !grown.kinds.has(d.kind)), ...grown.drawn]);
      })
      .catch((e: unknown) => {
        this.redraw(own);
        console.warn('The grown undergrowth could not be made; the floor keeps its own.', e);
      });
  }
  private asked = false;

  /** Changes what is drawn: the meshes that are not drawn any more go, and the rest is filled anew. */
  private redraw(drawn: readonly PlantRange[]): void {
    this.drawn = drawn;
    for (const [model, mesh] of this.meshes) {
      if (drawn.some((d) => d.model === model)) continue;
      dropMesh(mesh);
      this.meshes.delete(model);
      this.spare.delete(model);
    }
    this.filling = null;
    this.dirty = true;
  }

  /** A thing's foot in the mesh's frame: at low tide the painted sea sinks to its bed, and it does. */
  private footNode(base: V3, disp: V3, up: V3, depth: F): V3 {
    const mean = base.add(disp.mul(this.terrain.exaggerationUniform));
    const shown = dot(disp, up) as F;
    return mean.sub(
      up.mul(
        max(
          this.terrain.water.low.sink(
            shown,
            shown.sub(depth) as F,
            length(modelWorldMatrix.mul(vec4(mean, 1)).xyz) as F,
          ),
          0,
        ),
      ),
    ) as V3;
  }

  /** An item as `grownTreeMaterial` stands it, shrunk over the last of its range as the others are. */
  private plantStand(): PlantStand {
    const disp = attribute('iDisp', 'vec3') as V3;
    const up = normalize(attribute('iUp', 'vec3')) as V3;
    const params = attribute('iParams', 'vec4');
    const ground = this.footNode(
      attribute('iBase', 'vec3') as V3,
      disp,
      up,
      attribute('iLying', 'vec3').x as F,
    );
    const range = uniform(200).onObjectUpdate(
      ({ object }) => ((object as Mesh | null)?.userData.range as number | undefined) ?? 200,
    );
    const k = clamp(
      range.sub(length(modelWorldMatrix.mul(vec4(ground, 1)).xyz)).div(max(range.mul(0.3), 1)),
      0,
      1,
    );
    return {
      ground,
      up,
      raw: dot(disp, up) as F,
      size: params.x.mul(k.mul(k).mul(k.mul(-2).add(3))) as F,
      full: params.x as F,
      turn: params.y as F,
    };
  }

  private buildMaterial(lighting: PlanetLighting): MeshBasicNodeMaterial {
    const m = new MeshBasicNodeMaterial({ side: FrontSide });
    m.name = this.kit.lease === 'cover' ? 'ground cover' : `ground cover (${this.kit.lease})`;
    const land = this.land;
    const base = attribute('iBase', 'vec3');
    const disp = attribute('iDisp', 'vec3');
    const up = normalize(attribute('iUp', 'vec3'));
    const params = attribute('iParams', 'vec4'); // scale, angle, mean T, half-range
    const carried = attribute('iColor', 'vec3');
    const ground = abs(carried);
    const dusted = carried.x.lessThan(0);
    const lying = attribute('iLying', 'vec3'); // the water's depth, the lean along x and z
    const depth = lying.x;
    const perMesh = (key: string, fallback: number) =>
      uniform(fallback).onObjectUpdate(
        ({ object }) =>
          ((object as Mesh | undefined)?.userData[key] as number | undefined) ?? fallback,
      );
    const range = perMesh('range', 200);
    const plant = perMesh('plant', 1);
    const stiffness = perMesh('stiffness', 0);
    const height = perMesh('height', 0.5);
    // The paint's kinds (WP-2.54b): grass-like plants lit like the ground, bushes as clumps
    // (their center and radii in the model's frame), logs along x (`log` 1) at `axisY`, and the
    // first slot of the kind's roots in the roots' buffers (−1 none).
    const upright = perMesh('upright', 0);
    const bushy = perMesh('bush', 0);
    const bushCenter = perMesh('bushCenterY', 0.3);
    const log = perMesh('log', 0);
    const axisY = perMesh('axisY', 0);
    const rootBase = perMesh('rootBase', -1);
    // The forest floor's (WP-2.231a): how far moss covers rock and wood, and a bush's size.
    const mossy = perMesh('mossy', 0);
    const mossTop = perMesh('mossTop', 0);
    const bushScale = perMesh('bushScale', BUSH_LOOK.scale);
    const air = this.air;

    // The surface temperature today (as the trees' compaction and landShading.ts).
    const hemisphere = clamp(up.y.mul(20), -1, 1);
    const seasonal = cos(land.seasonPhase.sub(WARMEST_PHASE).mul(2 * Math.PI)).mul(hemisphere);
    const temperature = params.z.add(params.w.mul(seasonal)).add(land.temperatureOffset);
    // Plants and stones alike sink under lying snow (the ground's cold threshold, decision
    // 125): boulders on a snowfield looked out of place.
    // The snow line's noise as on the ground (WP-2.80, D-370); the item has no slope here.
    // In a Fn of its own: the noise's lattice hash assigns, and outside a Fn TSL drops the
    // assignments (an unmixed hash; WP-2.80 follow-up).
    const snowT = Fn(() => temperature.add(land.snowLineShift({ up: up as V3 })))();
    const buried = smoothstep(-1, -4, snowT);

    const t0 = normalize(cross(up, vec3(0.0001, 1, 0.0002)));
    const t1 = cross(up, t0);
    const ca = cos(params.y);
    const sa = sin(params.y);
    // A rotation (x × y = z, as the model frame), not a reflection: front faces stay front.
    const ax = t0.mul(ca).add(t1.mul(sa));
    const az = t0.mul(sa).sub(t1.mul(ca));
    // What lies on a slope leans with it: the frame its model stands in, `ax`, `up` and `az`
    // themselves where it stands upright.
    const mx = normalize(ax.add(up.mul(lying.y)));
    const mz0 = az.add(up.mul(lying.z));
    const mz = normalize(mz0.sub(mx.mul(dot(mz0, mx))));
    const my = cross(mz, mx);
    const local = attribute('position', 'vec3');
    // At low tide the painted sea sinks to its bed (`LowSea`), and what stands on it with it. At
    // high tide the sea closes over it.
    const foot = this.footNode(base as V3, disp as V3, up as V3, depth as F);
    const bend = varyingProperty('float', 'vCoverBend');
    const apInscatter = varyingProperty('vec3', 'vCoverInscatter');
    const apTransmittance = varyingProperty('vec3', 'vCoverTransmittance');
    // The paint's inputs (WP-2.54b): the point in the item's own frame (m), how far up the
    // model, the climate's moisture, and the ground's albedo and normal at the root.
    const objectPoint = varyingProperty('vec3', 'vCoverObject');
    const upK = varyingProperty('float', 'vCoverUp');
    const wetV = varyingProperty('float', 'vCoverWet');
    const rootAlbedoV = varyingProperty('vec4', 'vCoverRootAlbedo');
    const rootNormalV = varyingProperty('vec3', 'vCoverRootNormal');
    const rootsIn = {
      albedo: storage(this.roots.albedo, 'vec4', this.kit.rootCap).toReadOnly(),
      normal: storage(this.roots.normal, 'vec4', this.kit.rootCap).toReadOnly(),
    };
    // A bush half as large again (WP-2.79, D-366): its placed scale times BUSH_LOOK.scale.
    const size = params.x.mul(
      select(bushy.greaterThan(0.5).and(COVER_LOOK.bushes.greaterThan(0.5)), bushScale, 1),
    );
    m.positionNode = Fn(() => {
      const rel = modelWorldMatrix.mul(vec4(foot, 1)).xyz;
      const dist = rel.length();
      // Shrink into the ground over the last 30% of the range.
      const k = clamp(range.sub(dist).div(max(range.mul(0.3), 1)), 0, 1);
      const s = size.mul(k.mul(k).mul(k.mul(-2).add(3))).mul(float(1).sub(buried));
      // Wind: the weather's air at the ground, a linear field over the
      // ring, across the ground.
      const wind = air.at
        .add(air.dEast.mul(dot(foot, air.east)))
        .add(air.dNorth.mul(dot(foot, air.north)));
      const breeze = wind.sub(up.mul(dot(wind, up)));
      const breezeSpeed = length(breeze);
      // Gusts roll over a meadow as waves along the wind. Before WP-2.79 their phase was the
      // clock times a speed that changes with the gusts and from plant to plant, so the longer
      // the session the faster and more erratic the sway; `COVER_LOOK.sway` 0 keeps it.
      const waves0 = sin(
        dot(foot, breeze.div(max(breezeSpeed, 1e-3)))
          .div(WIND_WAVE)
          .mul(2 * Math.PI)
          .sub(air.time.mul(breezeSpeed.mul(0.25).add(1.2))),
      )
        .mul(0.25)
        .add(0.75);
      // WP-2.79 (D-367): one direction for the ring, measured from a world point, the phases
      // advanced on the CPU; a wave and a swell three times its length.
      const x = dot(foot, air.dir).add(air.along);
      const W = TUFT_SWAY;
      const waves1 = sin(x.mul((2 * Math.PI) / W.wave).sub(air.wave))
        .mul(W.swing)
        .add(sin(x.mul((2 * Math.PI) / (3 * W.wave)).sub(air.swell)).mul(W.swellSwing))
        .add(W.mean);
      const calm = COVER_LOOK.sway.greaterThan(0.5);
      const waves = select(calm, waves1, waves0);
      const flow = breeze.mul(waves);
      const speed = length(flow);
      const along = flow.div(max(speed, 1e-3));
      const lean = select(
        calm,
        min(speed.mul(W.leanPerSpeed), W.maxLean),
        min(speed.mul(LEAN_PER_SPEED), MAX_LEAN),
      ).mul(stiffness);
      // Each plant flutters at its own phase.
      const flutter0 = sin(air.time.mul(speed.mul(0.3).add(5)).add(params.y.mul(7))).mul(
        min(speed, 15).mul(0.012).add(0.03),
      );
      const flutter1 = sin(air.stir.add(params.y.mul(7))).mul(
        min(speed, 15).mul(W.stir[1]).add(W.stir[0]),
      );
      const flutter = select(calm, flutter1, flutter0).mul(stiffness);
      bend.assign(lean);
      // Bent from the root: the tip moves most, and drops as it leans.
      const tall = height.mul(s);
      const kk = clamp(local.y.div(max(height, 1e-3)), 0, 1);
      const w = kk.mul(kk);
      const sway = along
        .mul(lean.add(flutter).mul(tall).mul(w))
        .sub(up.mul(lean.mul(lean).mul(0.5).mul(tall).mul(w)));
      const p = foot
        .add(mx.mul(local.x).add(my.mul(local.y)).add(mz.mul(local.z)).mul(s))
        .add(sway)
        .toVar();
      // Plants give way to who passes (WP-2.228b).
      If(stiffness.greaterThan(0), () => {
        p.addAssign(
          bentNode(modelWorldMatrix.mul(vec4(p, 1)).xyz as V3, {
            foot: rel as V3,
            up: up as V3,
            height: tall as F,
            flex: min(stiffness.mul(GIVE), 1) as F,
          }),
        );
      });
      const ap = lighting.atmosphere.aerialPerspective(
        modelWorldMatrix.mul(vec4(p, 1)).xyz as V3,
        3,
      );
      apInscatter.assign(ap.inscatter);
      apTransmittance.assign(ap.transmittance);
      // The paint's inputs: the item's own frame at its full size, so its grain does not move
      // as it shrinks away.
      objectPoint.assign(local.mul(size));
      upK.assign(kk);
      wetV.assign(this.climate.sample(up as V3).z);
      // The ground at the root, from the roots' pass (none for a kind without roots).
      const has = rootBase.greaterThanEqual(0);
      const slot = int(max(rootBase, 0)).add(int(instanceIndex)).toVar();
      const inside = has.and(slot.lessThan(int(this.kit.rootCap)));
      const at = select(inside, slot, int(0)) as unknown as Node<'int'>;
      const A = rootsIn.albedo.element(at) as unknown as Node<'vec4'>;
      const N = rootsIn.normal.element(at) as unknown as Node<'vec4'>;
      rootAlbedoV.assign(vec4(A.xyz, A.w.mul(float(inside))));
      rootNormalV.assign(select(inside, N.xyz, up));
      return p;
    })();

    // The soft forms (WP-2.55b): rock, wood and mushrooms shade round, in their soft colors.
    // Picked in the vertex stage, so each costs one varying as before: the cover's shader is at
    // the 16 inter-stage variables WebGPU allows.
    const n0 = varying(
      soften(attribute('normal', 'vec3') as V3, attribute('softNormal', 'vec3') as V3),
    ) as unknown as V3;
    const normal = normalize(mx.mul(n0.x).add(my.mul(n0.y)).add(mz.mul(n0.z))) as V3;
    const model = varying(
      soften(attribute('color', 'vec3') as V3, attribute('softColor', 'vec3') as V3),
    ) as unknown as V3;
    // One varying for both, the inter-stage variables being all taken: every corner of a triangle
    // has the same.
    const what = varying(
      (attribute('part', 'float') as F).add((attribute('tint', 'float') as F).mul(16)),
    ) as unknown as F;
    const tint = select(what.greaterThan(15.5), float(1), float(0)) as F;
    const part = what.sub(tint.mul(16)) as F;
    // Green parts take the ground's brightness and half its hue, under the model's own
    // shading: a tuft matches its meadow and pales on dry ground, but stays a plant on gray
    // alpine or desert ground instead of turning that gray.
    const reference = vec3(GRASS_REFERENCE.r, GRASS_REFERENCE.g, GRASS_REFERENCE.b);
    const luma = (c: V3) => dot(c, vec3(0.2126, 0.7152, 0.0722));
    const full = ground.div(reference);
    const brightness = luma(ground as V3).div(luma(reference as V3));
    const ratio = clamp(mix(vec3(brightness), full, 0.5), 0.5, 1.8);
    // Stones of an earthen settlement (WP-2.210) are of its earth, a little grayer and as light or
    // dark as the kit's: `STONE_DUST` of the way.
    const stony = mix(ground, vec3(luma(ground as V3)), 0.25).mul(
      clamp(luma(model).mul(2.2).add(0.42), 0.5, 1.05),
    );
    // Under a forest they keep more of their own green: the litter's brown is not their meadow.
    const kept = mix(model, model.mul(ratio), tint.mul(mossy.mul(-0.55).add(1))).mul(
      mix(float(1), vec3(0.8, 0.84, 0.66), tint.mul(mossy)),
    ) as V3;
    const own = select(dusted, mix(kept, stony, STONE_DUST), kept) as V3;
    m.colorNode = Fn(() => {
      // The materials' textures (WP-2.54b, coverPaint.ts): rock, wood and mushrooms, in the
      // item's own frame, faded to the mean by the pixel's footprint.
      const footprint = pixelFootprint(length(positionWorld) as F).toVar();
      const p = objectPoint as V3;
      const tone = vec3(1).toVar();
      const overColor = vec3(0).toVar();
      const overShare = float(0).toVar();
      const isRock = part.greaterThan(0.5).and(part.lessThan(1.5));
      If(
        PAINT_COVER.rocks
          .greaterThan(0.5)
          .and(isRock)
          .and(footprint.lessThan(ROCK_LOOK.mottleFade[1])),
        () => {
          const r = rockTone(
            p,
            n0 as V3,
            footprint as F,
            wetV as F,
            temperature as F,
            dot(normal, up) as F,
            soften(float(1) as F, float(0) as F),
            mossy as F,
          );
          tone.assign(r.tone);
          overColor.assign(r.over);
          overShare.assign(r.share);
        },
      );
      const isWood = part.greaterThan(1.5).and(part.lessThan(3.5));
      If(
        PAINT_COVER.wood
          .greaterThan(0.5)
          .and(isWood)
          .and(footprint.lessThan(BARK_LOOK.patchFade[1])),
        () => {
          // A log's axis along x at `axisY`: the bark's frame takes y along the trunk.
          const q = mix(p, vec3(p.y.sub(axisY), p.x, p.z), log) as V3;
          tone.assign(woodTone(q, float(part.greaterThan(2.5)) as F, footprint as F));
          If(mossy.greaterThan(0), () => {
            const grown = mossOver(
              p,
              n0 as V3,
              footprint as F,
              wetV as F,
              temperature as F,
              dot(normal, up) as F,
              mossTop as F,
            );
            overColor.assign(grown.color);
            overShare.assign(grown.share.mul(mossy));
          });
        },
      );
      // A cushion of moss (WP-2.231a).
      If(part.greaterThan(6.5).and(part.lessThan(7.5)), () => {
        tone.assign(vec3(0));
        overColor.assign(mossTone(p, n0 as V3, footprint as F));
        overShare.assign(1);
      });
      // The earth of a root plate, a little moss along its upper rim.
      const isEarth = part.greaterThan(7.5);
      If(PAINT_COVER.wood.greaterThan(0.5).and(isEarth), () => {
        tone.assign(earthTone(p, footprint as F));
        const grown = mossOver(
          p,
          n0 as V3,
          footprint as F,
          wetV as F,
          temperature as F,
          dot(normal, up) as F,
          mossTop as F,
        );
        overColor.assign(grown.color);
        overShare.assign(grown.share.mul(mossy));
      });
      const isMushroom = part.greaterThan(3.5).and(part.lessThan(5.5));
      If(PAINT_COVER.wood.greaterThan(0.5).and(isMushroom), () => {
        tone.assign(mushroomTone(p, float(part.lessThan(4.5)) as F, footprint as F));
      });
      const textured = mix(own.mul(tone), overColor, overShare) as V3;
      let albedo = switched(max(PAINT_COVER.rocks, PAINT_COVER.wood) as F, textured, own) as V3;
      // Grass laid flat by a rotor shows its paler side.
      albedo = albedo.mul(smoothstep(0.35, 0.8, bend).mul(tint).mul(0.35).add(1)) as V3;
      // The season browns them as it browns the grass around them (landShading.ts): by how
      // green the ground is, so a tuft never turns where its meadow does not.
      const green = clamp(ground.y.sub(max(ground.x, ground.z)).mul(12), 0, 1);
      // Under the trees a fern turns less, and moss not at all (WP-2.231a).
      const turns = mix(float(0.8), float(0.55), mossy).mul(
        select(part.greaterThan(6.5).and(part.lessThan(7.5)), 0, 1),
      );
      const autumn = smoothstep(12, 4, temperature).mul(green).mul(turns).mul(tint);
      albedo = mix(albedo, land.autumnColor, autumn) as V3;
      albedo = land.wet(albedo);
      // Snow on rocks' upward faces where it lies.
      const snow = smoothstep(-1, -4, snowT)
        .mul(float(1).sub(plant))
        .mul(smoothstep(0.3, 0.7, dot(normal, up)));
      albedo = mix(albedo, land.snowColor, snow) as V3;
      // The roots (WP-2.54b): the green parts take the ground's albedo at the root, a little
      // darker, and turn to their own color toward the tip (a bush only at its foot).
      const reach = mix(float(ROOTS.reach), float(ROOTS.bushReach), bushy);
      const climb = clamp(upK.div(reach), 0, 1);
      const rootShare = float(1)
        .sub(smoothstep(0, 1, climb))
        .mul(tint)
        .mul(rootAlbedoV.w);
      const rooted = mix(
        albedo,
        rootAlbedoV.xyz.mul(mix(float(ROOTS.shade), float(1), climb)),
        rootShare,
      ) as V3;
      albedo = switched(PAINT_COVER.roots, rooted, albedo);
      // Light the ground throws back onto faces that lean away from the sky: without it the
      // shaded sides of rocks and blades went black (Part I: shadows deep, never black).
      const groundLight = lighting.shadeDiffuse(
        ground as unknown as V3,
        up as V3,
        positionWorld as V3,
      );
      // Faces are lit through a normal bent halfway to the vertical: each face keeps its own
      // shade, but sides turned from the sun read as shaded rock or grass, not as holes.
      const bent = normalize(normal.add(up.mul(BEND))) as V3;
      // Grass-like plants (WP-2.54b) lit through the ground's normal under the ground's ramp,
      // as the ground they grow from.
      const upOn = PAINT_COVER.up.mul(upright).mul(select(tint.greaterThan(0.5), 1, 0.6));
      const groundNormal = normalize(rootNormalV) as V3;
      const litNormal = switched(
        PAINT_COVER.up,
        normalize(mix(bent, groundNormal, upOn.mul(this.kit.upright))) as V3,
        bent,
      );
      const bounceNormal = switched(PAINT_COVER.up, mix(normal, litNormal, upright) as V3, normal);
      const bounce = albedo.mul(groundLight).mul(float(1).sub(dot(bounceNormal, up)).mul(0.5));
      // The painted ramp (WP-2.51): plants take the bushes' wide one, rocks the boulders'.
      const byKind = (k: 'wrap' | 'soft' | 'shadow') =>
        mix(float(RAMP.boulder[k]), float(RAMP.bush[k]), plant) as Node<'float'>;
      const byUp = (k: 'wrap' | 'soft' | 'shadow') =>
        switched(
          PAINT_COVER.up,
          mix(byKind(k), float(RAMP.ground[k]), upOn.mul(this.kit.upright)) as F,
          byKind(k),
        );
      const ramp = { wrap: byUp('wrap'), soft: byUp('soft'), shadow: byUp('shadow') };
      const lit = lighting
        .shadeDiffuse(
          albedo,
          litNormal,
          positionWorld as V3,
          lighting.at(positionWorld as V3, litNormal, undefined, undefined, plant),
          ramp,
        )
        .add(bounce)
        .toVar();
      // Wood (WP-2.54b, D-355) under the forest's trunk row and its trunk fill, as the near
      // trees' trunks: the kit's dark bark browns otherwise went black on a side from the sun.
      If(PAINT_COVER.wood.greaterThan(0.5).and(isWood.or(isEarth)), () => {
        const at = lighting.at(positionWorld as V3, bent);
        lit.assign(
          canopyLight(
            lighting,
            albedo,
            bent,
            positionWorld as V3,
            at,
            normalize(positionWorld.negate()) as V3,
            0,
            0,
            0,
          ).add(bounce),
        );
      });
      // Bushes (WP-2.54b) as soft clumps: a normal round the bush's center, leaf clusters at
      // its scale, the forest's crown row and its rim against a low sun.
      If(PAINT_COVER.bushes.greaterThan(0.5).and(bushy.greaterThan(0.5)), () => {
        const leaf = bushTone(p, footprint as F, BUSH_CELL);
        const round = objectPoint.sub(vec3(0, bushCenter.mul(size), 0));
        const sphere = normalize(mx.mul(round.x).add(my.mul(round.y)).add(mz.mul(round.z)));
        const soft = normalize(mix(normal, sphere, BUSH_ROUND)) as V3;
        const clumped = leanedNormal(
          soft,
          leaf.lean.mul(BUSH_LIGHT.lean) as V3,
          ax as V3,
          up as V3,
          az as V3,
        );
        // A bush keeps more of its kit's green than a tuft does (`own` takes half the ground's
        // hue), at the ground's brightness, so it reads as a shrub and not a mound of hay.
        // WP-2.79 (D-366): more of the kit's green, less lift and a shade toward the forest
        // crowns' value (`COVER_LOOK.bushes` 0 the look before).
        const kitGreen = model.mul(clamp(brightness, 0.5, 1.8));
        const darker = COVER_LOOK.bushes.greaterThan(0.5);
        const green = select(darker, float(BUSH_LOOK.green), float(BUSH_LIGHT.green));
        const lift = select(darker, float(BUSH_LOOK.lift), float(BUSH_LIGHT.lift));
        const shade = select(darker, vec3(...BUSH_LOOK.shade), vec3(1, 1, 1));
        const base = mix(albedo, mix(albedo, kitGreen, green), tint) as V3;
        const leafy = base
          .mul(mix(float(1), mix(float(1), leaf.tone, BUSH_LIGHT.contrast).mul(lift), tint))
          .mul(mix(vec3(1, 1, 1), shade, tint)) as V3;
        // Its shadow is looked up past the plant, toward the sun: the trees shade it, and it does
        // not shade itself. Its leaves are thinner than the map's texels and sway, so each went
        // in and out of its own shadow from frame to frame.
        const past = positionWorld.add(lighting.sunDirection.mul(bushCenter.mul(size).mul(4)));
        const at = lighting.at(past as V3, clumped, undefined, undefined, plant);
        lit.assign(
          canopyLight(
            lighting,
            leafy,
            clumped,
            positionWorld as V3,
            at,
            normalize(positionWorld.negate()) as V3,
            BUSH_LIGHT.fill,
            leaf.s,
            1,
          ).add(leafy.mul(groundLight).mul(float(1).sub(dot(clumped, up)).mul(0.5))),
        );
      });
      return lighting.applyAerial(lit as V3, apInscatter as V3, apTransmittance as V3);
    })();
    return m;
  }

  /** The infrastructure the cover keeps off (towns, pads, roads) and the fields. */
  setInfrastructure(scene: InfraScene | null): void {
    this.clearings = scene
      ? (d, extra = 0, cover) => scene.isClear(d, false, extra, cover)
      : undefined;
    this.clearNear = scene
      ? (c, reach) => {
          const infra = scene.clearTester(c, reach);
          // On a settlement's lanes and yards nothing grows but what its plan plants there.
          return (d, extra, cover) => infra(d, extra, cover) || (this.cityBuilt?.(d) ?? false);
        }
      : undefined;
    this.habitability = scene
      ? (d) => habitabilityAt(scene.habitability, scene.habitabilityResolution, d)
      : undefined;
    this.clear();
  }

  /**
   * The roots' pass (WP-2.54b): per rooted item drawn, the ground's albedo and normal as the
   * terrain's fragment there shades it (`groundRoots.ts`, as the grass carpet's roots).
   */
  private rootKernel(lighting: PlanetLighting): ComputeNode {
    const r = this.roots;
    const inputs = Object.fromEntries(
      ROOT_INPUTS.map((k) => [
        k,
        storage(
          r.inputs[k],
          'vec4',
          this.kit.rootCap,
        ).toReadOnly() as unknown as StorageBufferNode<'vec4'>,
      ]),
    ) as Record<RootInput, StorageBufferNode<'vec4'>>;
    const outAlbedo = storage(r.albedo, 'vec4', this.kit.rootCap);
    const outNormal = storage(r.normal, 'vec4', this.kit.rootCap);
    return Fn(() => {
      const k = instanceIndex;
      If(k.lessThan(r.count), () => {
        const g = groundRootNode(
          this.terrain,
          lighting,
          (name) => inputs[name].element(k) as unknown as V4,
          r.offset as unknown as V3,
          r.radius as unknown as F,
        );
        outAlbedo.element(k).assign(vec4(g.albedo, 1));
        outNormal.element(k).assign(vec4(g.normal, 0));
      });
    })()
      .compute(this.kit.rootCap, [64])
      .setName('coverRoots');
  }

  /** Builds and draws the cover around `eye`. Call once per frame after the terrain. */
  update(
    eye: Readonly<Vec3d>,
    heightAboveGround: number,
    view?: CullView,
    airNow?: CoverAir,
    renderer?: { compute(node: ComputeNode): unknown },
  ): void {
    this.frame++;
    const world = this.terrain.currentWorld;
    const opts = this.terrain.meshOptions();
    // More bushes and the understory switched (WP-2.54b): placed again.
    if (
      this.placedVersion !== COVER_PLACEMENT.version ||
      this.waterVersion !== CARPET_WATER.version
    ) {
      this.placedVersion = COVER_PLACEMENT.version;
      this.waterVersion = CARPET_WATER.version;
      this.clear();
    }
    if (world !== this.lastWorld) {
      this.clear();
      this.lastWorld = world;
      this.seed = world ? this.kit.seed(world.seed) : 0;
      this.plant = null;
    }
    const ranges = this.drawn.map((k) => (this.kit.range[k.kind] ?? 0) * this.rangeScale);
    const reachAll = Math.max(...ranges.filter((r) => r > heightAboveGround), 0);
    const show =
      this.enabled && world !== null && opts !== null && opts.mode === 'biome' && reachAll > 0;
    this.group.visible = show;
    if (!show) {
      // A fill cut short starts anew where the eye is then.
      if (this.filling) this.dirty = true;
      this.filling = null;
      return;
    }

    // Chunks within reach of the eye's ground point.
    const R = opts.radius;
    const chunkM = ((Math.PI / 2) * R) / (1 << COVER_TILE_LEVEL) / COVER_SPLIT;
    const reach = Math.sqrt(Math.max(0, reachAll ** 2 - heightAboveGround ** 2)) + chunkM;
    const radial = eye.clone().normalize();
    const east = new Vec3d(0, 1, 0).cross(radial);
    if (east.length() < 1e-6) east.set(1, 0, 0);
    east.normalize();
    const north = radial.clone().cross(east);
    const wanted = new Map<string, { tile: TileKey; part: { i: number; j: number } }>();
    const sstep = chunkM / 2;
    const n = Math.ceil(reach / sstep);
    const d = new Vec3d();
    const size = 1 << COVER_TILE_LEVEL;
    for (let j = -n; j <= n; j++) {
      for (let i = -n; i <= n; i++) {
        if ((i * i + j * j) * sstep * sstep > reach * reach) continue;
        d.copy(radial)
          .addScaled(east, (i * sstep) / R)
          .addScaled(north, (j * sstep) / R)
          .normalize();
        const k = tileForDirection(d, COVER_TILE_LEVEL);
        const uv = directionToCubeFace(d);
        const part = {
          i: Math.min(COVER_SPLIT - 1, Math.floor((uv.u * size - k.x) * COVER_SPLIT)),
          j: Math.min(COVER_SPLIT - 1, Math.floor((uv.v * size - k.y) * COVER_SPLIT)),
        };
        wanted.set(`${tileKeyString(k)}/${part.i}/${part.j}`, { tile: k, part });
      }
    }

    // Place missing chunks, nearest first, within the budget.
    const centerOf = (k: TileKey, part: { i: number; j: number }) =>
      cubeFaceUvToDirection(
        k.face,
        (k.x + (part.i + 0.5) / COVER_SPLIT) / size,
        (k.y + (part.j + 0.5) / COVER_SPLIT) / size,
      );
    const missing = [...wanted.entries()]
      .filter(([s]) => !this.chunks.has(s) || this.stale.has(s))
      .map(([s, w]) => ({ s, ...w, dist: centerOf(w.tile, w.part).distanceTo(radial) }))
      .sort((a, b) => a.dist - b.dist);
    const ctx: CoverContext = {
      climate: (dir, out) => this.climate.sampleAt(dir, out),
      clear: this.clearings,
      clearNear: this.clearNear,
      habitability: this.habitability,
      rivers: world.rivers ? (k) => riverStretches(world.rivers!, k, R) : undefined,
      fieldSeed: canopySeed(world.seed),
      understory: COVER_PLACEMENT.more,
      planted: this.planted,
      giants: this.giants?.() ?? undefined,
    };
    const plant = (this.plant ??= this.kit.planter(world.seed, R));
    const lease = layerLease(this.builds, this.ownBuilds, this.buildBudgetMs, this.kit.lease);
    let pending = 0;
    let built = 0;
    for (const w of missing) {
      const data = this.terrain.dataTile(treeDataTile(w.tile));
      if (!data) this.terrain.requestDataTile(treeDataTile(w.tile), 1);
      let done = false;
      while (data && lease.next()) {
        let it = this.building.get(w.s);
        if (!it)
          this.building.set(
            w.s,
            (it = coverPlacer(w.tile, w.part, data, opts, this.seed, ctx, plant)),
          );
        const r = it.next();
        if (r.done) {
          this.building.delete(w.s);
          const runs = this.kit.runs
            ? new Map([...r.value.lists].map(([k, l]) => [k, runsOf(l)] as const))
            : null;
          this.chunks.set(w.s, { ...r.value, lastUsed: this.frame, runs });
          this.stale.delete(w.s);
          built++;
          done = true;
          break;
        }
      }
      if (!done) pending++;
    }
    lease.close();
    if (built > 0) this.dirty = true;
    // Chunks no longer wanted stop placing.
    for (const s of this.building.keys()) if (!wanted.has(s)) this.building.delete(s);
    this.stats.pending = pending;
    for (const [s, c] of this.chunks) {
      if (wanted.has(s)) c.lastUsed = this.frame;
      else if (this.frame - c.lastUsed > 120) {
        this.chunks.delete(s);
        this.stale.delete(s);
      }
    }

    // Re-fill the meshes when the eye has moved or turned far enough, or chunks arrived.
    const forward = view ? new Vec3d(view.forward.x, view.forward.y, view.forward.z) : null;
    const moved = !this.filledAt || this.filledAt.distanceTo(eye) > REFILL_STEP;
    const turned = forward !== null && forward.dot(this.filledForward) < REFILL_TURN;
    if (!this.filling && (this.dirty || moved || turned))
      this.filling = this.fill(
        eye.clone(),
        ranges,
        view && {
          ...view,
          eye: view.eye.clone(),
          forward: view.forward.clone(),
          up: view.up.clone(),
        },
        forward,
      );
    this.advanceFill();
    if (this.filling) this.stats.pending++;
    this.updateAir(eye, heightAboveGround, R, airNow);
    // The roots' pass: after a fill, and now and then for the wetness and the season.
    const r = this.roots;
    r.every -= airNow?.dt ?? 0;
    const offset = this.anchor.clone().sub(eye);
    r.offset.value.set(offset.x, offset.y, offset.z);
    r.radius.value = R;
    if (renderer && PAINT_COVER.roots.value > 0.5 && (r.stale || r.every <= 0)) {
      this.rootPass ??= this.rootKernel(this.lighting);
      if (kernelReady(renderer, this.rootPass)) {
        r.stale = false;
        r.every = ROOT_EVERY;
        if (r.count.value > 0) void renderer.compute(this.rootPass);
        this.rooted = true;
      } else if (!this.rooted) this.group.visible = false;
    }
    let draws = 0;
    for (const mesh of this.meshes.values()) {
      if (!mesh.visible) continue;
      draws++;
      placeCameraRelative(mesh, this.anchor, eye);
    }
    this.stats.chunks = this.chunks.size;
    this.stats.draws = draws;
  }

  /**
   * The air's uniforms for this frame: the weather's wind and gusts at the ground
   * under the eye and 50 m east, west, north and south of it (a linear field over the
   * ring), relative to the anchor.
   */
  private updateAir(eye: Readonly<Vec3d>, aboveGround: number, R: number, a?: CoverAir): void {
    const u = this.air;
    u.time.value += a?.dt ?? 0;
    const up = this.wscratch[0]!.copy(eye).normalize();
    const east = this.wscratch[1]!.set(0, 1, 0).cross(up);
    if (east.length() < 1e-6) east.set(1, 0, 0);
    east.normalize();
    const north = this.wscratch[2]!.copy(up).cross(east);
    u.east.value.set(east.x, east.y, east.z);
    u.north.value.set(north.x, north.y, north.z);
    const groundR = eye.length() - Math.max(0, aboveGround);
    const at = (de: number, dn: number, out: Vec3d) => {
      const p = this.wscratch[3]!.copy(up)
        .addScaled(east, de / R)
        .addScaled(north, dn / R)
        .normalize()
        .scale(groundR);
      return airVelocity(a?.view ?? null, p, R, a?.gameTime ?? 0, 0.5, out);
    };
    const w0 = at(0, 0, this.wscratch[4]!);
    u.at.value.set(w0.x, w0.y, w0.z);
    this.plantWind.velocity.value.set(w0.x, w0.y, w0.z);
    this.plantWind.time.value += a?.dt ?? 0;
    this.advanceSway(w0, up, a?.dt ?? 0);
    const STEP = 50;
    const e1 = at(STEP, 0, new Vec3d());
    const e0 = at(-STEP, 0, new Vec3d());
    const n1 = at(0, STEP, new Vec3d());
    const n0 = at(0, -STEP, new Vec3d());
    u.dEast.value.set(
      (e1.x - e0.x) / (2 * STEP),
      (e1.y - e0.y) / (2 * STEP),
      (e1.z - e0.z) / (2 * STEP),
    );
    u.dNorth.value.set(
      (n1.x - n0.x) / (2 * STEP),
      (n1.y - n0.y) / (2 * STEP),
      (n1.z - n0.z) / (2 * STEP),
    );
    // The field is linear about the eye's ground point; the shader measures from the anchor.
    const ox = this.anchor.x - eye.x;
    const oy = this.anchor.y - eye.y;
    const oz = this.anchor.z - eye.z;
    const de = ox * east.x + oy * east.y + oz * east.z;
    const dn = ox * north.x + oy * north.y + oz * north.z;
    u.at.value.addScaledVector(u.dEast.value, de).addScaledVector(u.dNorth.value, dn);
  }

  /**
   * The tufts' sway (WP-2.79, D-367): the gusts' and the stir's phases advanced by `dt` at the
   * wind's speed across the ground at the eye (`wind`), so a change of wind changes their speed
   * and never jumps them; the wind's direction there smoothed over TUFT_SWAY.turn seconds; the
   * anchor's place along it from a world point near the eye (reset 1 km away), so the waves stay
   * put in the world as the ring is filled again round a new anchor.
   */
  private advanceSway(wind: Readonly<Vec3d>, up: Readonly<Vec3d>, dt: number): void {
    const u = this.air;
    const W = TUFT_SWAY;
    const across = new Vec3d().copy(wind).addScaled(up, -wind.dot(up));
    const speed = across.length();
    const o = this.swayOrigin;
    // The direction, smoothed and kept across the ground; still air keeps the last one.
    if (o.dir.length() < 0.5) o.dir.copy(speed > 1e-3 ? across : this.wscratch[1]!);
    if (speed > 1e-3) {
      const k = dt > 0 ? 1 - Math.exp(-dt / W.turn) : 0;
      o.dir.scale(1 - k).addScaled(across, k / speed);
    }
    o.dir.addScaled(up, -o.dir.dot(up));
    if (o.dir.length() < 1e-6) o.dir.copy(this.wscratch[1]!);
    o.dir.normalize();
    u.dir.value.set(o.dir.x, o.dir.y, o.dir.z);
    const c = W.waveSpeed[0] * speed + W.waveSpeed[1];
    const turn = 2 * Math.PI;
    u.wave.value = (u.wave.value + (dt * turn * c) / W.wave) % turn;
    u.swell.value = (u.swell.value + (dt * turn * 0.7 * c) / (3 * W.wave)) % turn;
    u.stir.value = (u.stir.value + dt * W.stirRate) % turn;
    // The world point: kept while the anchor is within 1 km of it (the direction's turn with
    // the eye's up then moves the waves by under a meter).
    if (!o.at || o.at.distanceTo(this.anchor) > 1000) o.at = this.anchor.clone();
    const swell = 3 * W.wave;
    const along = this.anchor.clone().sub(o.at).dot(o.dir);
    u.along.value = ((along % swell) + swell) % swell;
  }

  /**
   * Copies the items within range and in view into the spare arrays, relative to an anchor at the
   * eye, a share of a frame at a time (`FILL_STEP_MS`), then draws them in place of the last ones.
   */
  private *fill(
    eye: Readonly<Vec3d>,
    ranges: number[],
    view?: CullView,
    forward?: Vec3d | null,
  ): Generator<void, void> {
    this.dirty = false;
    this.filledAt = (this.filledAt ?? new Vec3d()).copy(eye);
    if (forward) this.filledForward.copy(forward);
    const ex = this.terrain.exaggerationUniform.value;
    // The view cone, widened by a margin, for items more than a few meters away.
    const halfDiag = view
      ? Math.atan(Math.tan(view.fovY / 2) * Math.hypot(1, view.aspect)) + VIEW_MARGIN
      : Math.PI;
    const coneCos = Math.cos(Math.min(Math.PI, halfDiag));
    const coneSin = Math.sin(Math.min(Math.PI, halfDiag));
    // The rooted items' slots in the roots' buffers (WP-2.54b), kind after kind.
    const roots = this.roots;
    const rooting = PAINT_COVER.roots.value > 0.5;
    let slots = 0;
    let looked = 0;
    const done: Filled[] = [];
    const rootArray = (k: RootInput): Float32Array => {
      let to = this.spareRoots.get(k);
      if (!to) this.spareRoots.set(k, (to = new Float32Array(this.kit.rootCap * 4)));
      return to;
    };
    const rp = rootArray('pos');
    const ru = rootArray('up');
    const rc = rootArray('color');
    const rl = rootArray('landform');
    const rs = rootArray('slope');
    const rw = rootArray('wrapped');
    // `simpleFrom` is where the first simpler form begins; what comes after moves with it.
    const sooner = (this.simpleFrom ?? GROWN_UNDER.from) / GROWN_UNDER.from;
    const simple = (d: number) => (d < Infinity ? d * sooner : d);
    for (const [ki, what] of this.drawn.entries()) {
      const { kind, model, takes } = what;
      const plant = this.undergrowth?.form(model);
      const from = simple(what.from);
      const range = Math.min(simple(what.to), ranges[ki]! + REFILL_STEP);
      const r2 = range * range;
      const near2 = from * from;
      const { size } = plant ?? this.geometries.get(model)!;
      const lists: { chunk: Chunk; data: Float32Array; roots?: Float32Array; of: number[] }[] = [];
      let capacity = 0;
      for (const c of this.chunks.values()) {
        const data = c.lists.get(kind);
        if (!data || this.hidden.has(kind)) continue;
        // Chunks wholly out of range or out of view are skipped: a sphere round the chunk's
        // ground, wide enough for its relief.
        const center = this.center.copy(c.origin).scale(1 + (c.lift * ex) / c.origin.length());
        const chunkRadius = 160 + 60 * ex;
        if (center.distanceTo(eye) - chunkRadius > range) continue;
        if (view && sphereOutsideView(center, chunkRadius, view)) continue;
        // The stretches of its list to look at, from and to: all of it, or the runs in reach.
        const of: number[] = [];
        const items = data.length / COVER_FLOATS;
        const runs = c.runs?.get(kind);
        if (!runs) of.push(0, items);
        else
          for (let k = 0; k * RUN < items; k++) {
            if (++looked % FILL_CHECK === 0 && this.overFill()) yield;
            const w = k * RUN_FLOATS;
            const x = c.origin.x - eye.x + runs[w]! + runs[w + 3]! * ex;
            const y = c.origin.y - eye.y + runs[w + 1]! + runs[w + 4]! * ex;
            const z = c.origin.z - eye.z + runs[w + 2]! + runs[w + 5]! * ex;
            const r = runs[w + 6]! + runs[w + 7]! * ex + 0.01;
            const dist = Math.sqrt(x * x + y * y + z * z);
            if (dist - r > range || dist + r < from) continue;
            const last = Math.min(items, (k + 1) * RUN);
            if (of.at(-1) === k * RUN) of[of.length - 1] = last;
            else of.push(k * RUN, last);
          }
        if (of.length === 0) continue;
        lists.push({ chunk: c, data, roots: c.roots.get(kind), of });
        for (let k = 0; k < of.length; k += 2) capacity += of[k + 1]! - of[k]!;
      }
      if (capacity === 0) {
        done.push({ model, kind, array: NO_FLOATS, count: 0, range: 0, rootBase: -1 });
        continue;
      }
      const a = this.spareFor(model, capacity);
      let count = 0;
      // This kind's roots from `slots` on, one for each item drawn while there is room. All of a
      // kind or none, by the items near and unseen too, turned its color over between two fills.
      const rooted = rooting && !plant && rootedKind(kind) && slots < this.kit.rootCap;
      for (const { chunk, data, roots: facts, of } of lists) {
        const ox = chunk.origin.x - eye.x;
        const oy = chunk.origin.y - eye.y;
        const oz = chunk.origin.z - eye.z;
        for (let part = 0, i = of[0]!; ; i++) {
          if (++looked % FILL_CHECK === 0 && this.overFill()) yield;
          if (i === of[part + 1]) {
            part += 2;
            if (part >= of.length) break;
            i = of[part]!;
          }
          const o = i * COVER_FLOATS;
          const px = ox + data[o]! + data[o + 3]! * ex;
          const py = oy + data[o + 1]! + data[o + 4]! * ex;
          const pz = oz + data[o + 2]! + data[o + 5]! * ex;
          const dist2 = px * px + py * py + pz * pz;
          if (dist2 > r2 || dist2 < near2) continue;
          if (takes && !takes(data[o + TURN]!, data[o + MEAN_T]!)) continue;
          if (forward && dist2 > 100) {
            const wide = size * data[o + SCALE]!;
            const reach = wide > LARGE ? wide + REFILL_STEP : 0;
            if (outsideCone(px, py, pz, forward, coneCos, coneSin, reach)) continue;
          }
          // The same layout, the base relative to the anchor (the eye) instead of the chunk.
          const w = count * COVER_FLOATS;
          // Float by float: a view per item makes garbage by the thousand a fill.
          for (let c = 3; c < COVER_FLOATS; c++) a[w + c] = data[o + c]!;
          a[w] = ox + data[o]!;
          a[w + 1] = oy + data[o + 1]!;
          a[w + 2] = oz + data[o + 2]!;
          if (rooted && facts && slots + count < this.kit.rootCap) {
            // The root's inputs: its place relative to the anchor and raw height, its up, the
            // cell's facts, its place modulo the paint's wave.
            const k = (slots + count) * 4;
            const ux = data[o + 6]!;
            const uy = data[o + 7]!;
            const uz = data[o + 8]!;
            rp[k] = px;
            rp[k + 1] = py;
            rp[k + 2] = pz;
            // The raw height (m), by a plain root: `hypot` is several times slower.
            rp[k + 3] = Math.sqrt(data[o + 3]! ** 2 + data[o + 4]! ** 2 + data[o + 5]! ** 2);
            ru[k] = ux;
            ru[k + 1] = uy;
            ru[k + 2] = uz;
            ru[k + 3] = 1;
            const f = i * ROOT_FACTS;
            for (let c = 0; c < 4; c++) {
              rc[k + c] = facts[f + c]!;
              rl[k + c] = facts[f + 4 + c]!;
              rs[k + c] = facts[f + 8 + c]!;
            }
            rw[k] = wrapWave(eye.x + px);
            rw[k + 1] = wrapWave(eye.y + py);
            rw[k + 2] = wrapWave(eye.z + pz);
            rw[k + 3] = 0;
          }
          count++;
        }
      }
      done.push({
        model,
        kind,
        array: a,
        count,
        range: ranges[ki]!,
        rootBase: rooted ? slots : -1,
      });
      if (rooted) slots = Math.min(this.kit.rootCap, slots + count);
    }
    if (this.overFill()) yield;
    // All of it is there: from this frame on it is drawn round its own anchor.
    this.anchor.copy(eye);
    let instances = 0;
    let triangles = 0;
    for (const f of done) {
      const mesh = this.meshFor(f.model, f.array, f.kind);
      if (!mesh) continue;
      const buffer = mesh.userData.buffer as InstancedInterleavedBuffer;
      if (buffer.array !== f.array) {
        this.spare.set(f.model, buffer.array as Float32Array);
        buffer.array = f.array;
      } else this.spare.delete(f.model);
      (mesh.geometry as InstancedBufferGeometry).instanceCount = f.count;
      buffer.clearUpdateRanges();
      if (f.count > 0) {
        buffer.addUpdateRange(0, f.count * COVER_FLOATS);
        buffer.needsUpdate = true;
      }
      mesh.userData.rootBase = f.rootBase;
      mesh.userData.range = f.range;
      mesh.visible = f.count > 0;
      instances += f.count;
      triangles += f.count * (mesh.userData.triangles as number);
    }
    this.stats.instances = instances;
    this.stats.triangles = triangles;
    this.stats.roots = slots;
    roots.count.value = slots;
    if (slots > 0) {
      for (const name of ROOT_INPUTS) {
        const attr = roots.inputs[name];
        const filled = this.spareRoots.get(name)!;
        this.spareRoots.set(name, attr.array as Float32Array);
        attr.array = filled;
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, slots * 4);
        attr.needsUpdate = true;
      }
      roots.stale = true;
    }
  }

  /** Runs the fill under way for its share of this frame. */
  private advanceFill(): void {
    this.stats.fillMs = 0;
    if (!this.filling) return;
    const t0 = performance.now();
    this.fillUntil = t0 + this.fillBudgetMs;
    if (this.filling.next().done) this.filling = null;
    this.stats.fillMs = performance.now() - t0;
  }

  private overFill(): boolean {
    return performance.now() > this.fillUntil;
  }

  /** An array for `capacity` items of a model that is not being drawn, as long as the drawn one. */
  private spareFor(model: string, capacity: number): Float32Array {
    const drawn = (this.meshes.get(model)?.userData.capacity as number | undefined) ?? 0;
    const cap = drawn >= capacity ? drawn : Math.max(256, 2 ** Math.ceil(Math.log2(capacity)));
    let a = this.spare.get(model);
    if (a?.length !== cap * COVER_FLOATS)
      this.spare.set(model, (a = new Float32Array(cap * COVER_FLOATS)));
    return a!;
  }

  /**
   * Calls `fn` for each placed item whose base lies within `reach` m of `point` (planet-centered,
   * m): an id (its chunk, kind and index), its kind, its base (planet-centered, m) and its height
   * (m, the kind's height times its scale). For the benchmark's passing rate (P-022, WP-2.29);
   * it reads the placed chunks and changes nothing.
   */
  forEachItemNear(
    point: Readonly<Vec3d>,
    reach: number,
    fn: (id: string, kind: ItemKind, base: Readonly<Vec3d>, height: number) => void,
  ): void {
    const ex = this.terrain.exaggerationUniform.value;
    const base = new Vec3d();
    const at = point.clone().normalize();
    for (const [key, c] of this.chunks) {
      // Chunks out of reach along the ground: their centers more than a chunk's radius away.
      const r = c.origin.length();
      if (Math.acos(Math.min(1, c.origin.dot(at) / r)) * r > reach + 160) continue;
      for (const [kind, data] of c.lists) {
        for (let i = 0, n = data.length / COVER_FLOATS; i < n; i++) {
          const o = i * COVER_FLOATS;
          base.set(
            c.origin.x + data[o]! + data[o + 3]! * ex,
            c.origin.y + data[o + 1]! + data[o + 4]! * ex,
            c.origin.z + data[o + 2]! + data[o + 5]! * ex,
          );
          if (base.distanceTo(point) <= reach)
            fn(`${key}:${kind}:${i}`, kind, base, (this.kit.height[kind] ?? 0) * data[o + 9]!);
        }
      }
    }
  }

  /**
   * The items placed for chunk (i, j) of a level-9 tile, for the obstacle records (WP-2.119): null
   * while they are not or are placed anew (the records keep theirs until then), none with the layer
   * off.
   */
  placed(tile: TileKey, i: number, j: number): PlacedItems | null {
    if (!this.enabled) return NO_ITEMS;
    const key = `${tileKeyString(tile)}/${i}/${j}`;
    return this.stale.has(key) ? null : (this.chunks.get(key) ?? null);
  }

  /**
   * The field cell under unit direction `d` as placement sampled it: FIELD_CELL_FIELD inside
   * a field, FIELD_CELL_VERGE on a field's verge, 0 elsewhere; null where no chunk is placed.
   * The ground metrics exempt fields by it (D-135).
   */
  fieldAt(d: Readonly<Vec3d>): number | null {
    const k = tileForDirection(d, COVER_TILE_LEVEL);
    const uv = directionToCubeFace(d);
    const n = TILE_TEXELS * (1 << COVER_TILE_LEVEL);
    const span = TILE_TEXELS / COVER_SPLIT;
    const inTile = (x: number) => Math.min(TILE_TEXELS - 1e-6, Math.max(0, x));
    const sx = inTile(uv.u * n - k.x * TILE_TEXELS);
    const sy = inTile(uv.v * n - k.y * TILE_TEXELS);
    const i = Math.floor(sx / span);
    const j = Math.floor(sy / span);
    const c = this.chunks.get(`${tileKeyString(k)}/${i}/${j}`);
    if (!c) return null;
    return c.fields[(Math.floor(sy) - j * span) * span + (Math.floor(sx) - i * span)] ?? 0;
  }

  /** Has the roots' pass and a mesh ready ahead of the first cover, as `ForestLayer.sample`. */
  sample(renderer: { compute(node: ComputeNode): unknown }): Mesh[] {
    kernelReady(renderer, (this.rootPass ??= this.rootKernel(this.lighting)));
    const idle = this.drawn.find((k) => !this.meshes.has(k.model));
    if (!idle) return [];
    // And one of each grown plant's material, near and far alike.
    const grown = this.undergrowth?.drawn.filter((k) => k.from === 0) ?? [];
    return [idle, ...grown].flatMap(({ model, kind }) => {
      if (this.meshes.has(model)) return [];
      const mesh = this.meshFor(model, new Float32Array(256 * COVER_FLOATS), kind)!;
      this.meshes.delete(model);
      mesh.removeFromParent();
      return [mesh];
    });
  }

  /** A model's mesh for an array of items of `kind`, as long as the array (null for an empty one). */
  private meshFor(model: string, items: Float32Array, kind: ItemKind): Mesh | null {
    let mesh = this.meshes.get(model) ?? null;
    if (items.length === 0) {
      if (mesh) mesh.visible = false;
      return null;
    }
    const cap = items.length / COVER_FLOATS;
    if (mesh && (mesh.userData.capacity as number) === cap) return mesh;
    // Another length takes a new geometry (attributes cannot be resized in place).
    const plant = this.undergrowth?.form(model);
    const g = new InstancedBufferGeometry();
    if (plant) {
      g.setIndex(plant.index);
      g.setAttribute('position', plant.position);
    } else this.cornersOf(model, g);
    // One interleaved buffer for the items (WebGPU allows only eight vertex buffers).
    const buffer = new InstancedInterleavedBuffer(items, COVER_FLOATS);
    g.setAttribute('iBase', new InterleavedBufferAttribute(buffer, 3, 0));
    g.setAttribute('iDisp', new InterleavedBufferAttribute(buffer, 3, 3));
    g.setAttribute('iUp', new InterleavedBufferAttribute(buffer, 3, 6));
    g.setAttribute('iParams', new InterleavedBufferAttribute(buffer, 4, 9));
    g.setAttribute('iColor', new InterleavedBufferAttribute(buffer, 3, 13));
    g.setAttribute('iLying', new InterleavedBufferAttribute(buffer, 3, 16));
    g.instanceCount = 0;
    if (mesh) {
      mesh.geometry.dispose();
      mesh.geometry = g;
    } else if (plant) {
      mesh = new Mesh(g, this.undergrowth!.material(model));
      mesh.frustumCulled = false;
      mesh.userData.form = plant;
      mesh.userData.triangles = plant.triangles;
      if (plant.shadow) castShadows(mesh, 'cover');
      this.group.add(mesh);
      this.meshes.set(model, mesh);
    } else {
      const geo = this.geometries.get(model)!;
      mesh = new Mesh(g, this.material);
      mesh.frustumCulled = false;
      const { kit } = this;
      mesh.userData.plant = kit.rocks.has(kind) || kit.solids.has(kind) ? 0 : 1;
      mesh.userData.bush = kit.bushes.has(kind) ? 1 : 0;
      mesh.userData.upright = mesh.userData.plant === 1 && mesh.userData.bush === 0 ? 1 : 0;
      mesh.userData.bushScale = kit.bushScale;
      mesh.userData.mossy = kit.moss;
      mesh.userData.mossTop = kit.mossTop?.has(kind) ? 1 : 0;
      // A bush's center: a third of its height up (its lumps are domes on the ground).
      mesh.userData.bushCenterY = geo.height * 0.3;
      // Stones, logs, stumps and bushes cast the objects' shadow (WP-2.78); blades do not.
      if (mesh.userData.plant === 0 || mesh.userData.bush === 1) castShadows(mesh, 'cover');
      mesh.userData.log = kit.logs.has(kind) ? 1 : 0;
      mesh.userData.axisY = geo.axisY;
      mesh.userData.stiffness = kit.stiffness[kind] ?? 0;
      mesh.userData.height = geo.height;
      mesh.userData.triangles = geo.position.length / 9;
      this.group.add(mesh);
      this.meshes.set(model, mesh);
    }
    mesh.userData.capacity = cap;
    mesh.userData.buffer = buffer;
    return mesh;
  }

  /** A kit model's corners as vertex buffers; a grown plant's are read from its species' buffer. */
  private cornersOf(model: string, g: InstancedBufferGeometry): void {
    const geo = this.geometries.get(model)!;
    g.setAttribute('position', new BufferAttribute(geo.position, 3));
    g.setAttribute('normal', new BufferAttribute(geo.normal, 3));
    g.setAttribute('color', new BufferAttribute(geo.color, 3));
    // The soft forms (WP-2.55b) in one buffer (WebGPU allows eight vertex buffers).
    const soft = new InterleavedBuffer(geo.soft, SOFT_COVER_FLOATS);
    g.setAttribute('softNormal', new InterleavedBufferAttribute(soft, 3, 0));
    g.setAttribute('softColor', new InterleavedBufferAttribute(soft, 3, 3));
    g.setAttribute('tint', new BufferAttribute(geo.tint, 1));
    g.setAttribute('part', new BufferAttribute(geo.part, 1));
  }

  /** Leaves kinds undrawn whose place something else has taken; what is placed stays. */
  hide(kinds: readonly ItemKind[]): void {
    this.hidden = new Set(kinds);
    this.dirty = true;
  }

  /** Drops every chunk (world or infrastructure change). */
  clear(): void {
    this.chunks.clear();
    this.stale.clear();
    this.building.clear();
    this.filling = null;
    this.dirty = true;
    for (const m of this.meshes.values()) m.visible = false;
  }

  /**
   * The chunks placed before what stands on them changed: drawn as they are until their new ones are
   * in, nearest first. Dropped at once, they left bare ground for as long as the placing took.
   */
  private readonly stale = new Set<string>();

  /** Places the chunks of the tiles a walk added to the world reaches anew. */
  dropNear(walks: WalkTiles): void {
    this.drop((key) => walks.touchesKey(key, COVER_SPLIT, this.kit.reach));
  }

  /** Places the chunks whose tiles `touched` names anew (a settlement's plan, its ground or dust). */
  dropWhere(touched: (part: TileKey) => boolean): void {
    this.drop((key) => touched(partTile(key, COVER_SPLIT)));
  }

  private drop(touched: (key: string) => boolean): void {
    for (const key of this.building.keys()) if (touched(key)) this.building.delete(key);
    for (const key of this.chunks.keys()) if (touched(key)) this.stale.add(key);
  }

  /**
   * Lets go of every chunk and of the kinds' meshes and their instance buffers (WP-2.138, a
   * layer switched off); the meshes are made again as chunks need them.
   */
  release(): void {
    this.clear();
    for (const m of this.meshes.values()) dropMesh(m);
    this.meshes.clear();
  }

  dispose(): void {
    for (const m of this.meshes.values()) dropMesh(m);
    this.meshes.clear();
    this.chunks.clear();
    this.material.dispose();
    this.undergrowth?.dispose();
  }
}
