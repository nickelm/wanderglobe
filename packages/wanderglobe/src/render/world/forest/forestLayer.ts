/**
 * Instanced trees near the camera: the tree kit (decision
 * 147) standing on and in front of the canopy shell.
 *
 * - **Placement** per quarter of a level-9 tile, deterministic: the rules are headless, in
 *   `src/world/placement/trees.ts` (WP-2.119), which the obstacle records read too.
 * - **Ranges.** Crowns inside a stand show within `nearRange`, where the shell
 *   is their understory; whole trees (edges, fringe, open land) within
 *   `edgeRange`. Trees shrink away over the last 30% of their range, into the
 *   rising shell.
 * - **Instance data:** ground point (relative to the tile's origin), up vector,
 *   raw ground height, scale, rotation and shade. The vertex shader applies the
 *   terrain's height exaggeration to the ground point only; trees keep their
 *   real size.
 * - **Shading** as the terrain's: planet lighting, aerial perspective per
 *   vertex, the builder's baked occlusion, broadleaf crowns browning in autumn
 *   and bare in winter, snow on upward-facing crowns.
 * - Meshes are camera-relative: a tile's meshes sit at origin − eye.
 */
import {
  BufferAttribute,
  DoubleSide,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshBasicNodeMaterial,
} from 'three/webgpu';
import type { Node, WebGPURenderer } from 'three/webgpu';
import {
  abs,
  attribute,
  clamp,
  cos,
  cross,
  Discard,
  dot,
  float,
  Fn,
  fract,
  If,
  length,
  max,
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
import { BuildScheduler, layerLease } from '../../common/buildScheduler';
import { sphereOutsideView } from '../../common/terrain/quadtree';
import type { CullView } from '../../common/terrain/quadtree';
import { instanceExtent, instanceSphere } from '../instanceBounds';
import type { InstanceExtent } from '../instanceBounds';
import { cubeFaceUvToDirection, directionToCubeFace } from '../../../core/coords';
import type { InfraScene } from '../infra/infraScene';
import { partTile } from '../infra/walkTiles';
import type { WalkTiles } from '../infra/walkTiles';
import { habitabilityAt } from '../../common/habitabilityTexture';
import type { WorldSeed } from '../../../core/rng';
import { tileForDirection, tileKeyString, TILE_TEXELS } from '../../../core/tiles';
import type { TileKey } from '../../../core/tiles';
import { Vec3d } from '../../../core/vec3d';
import type { TileData } from '../../../world/gpu/tileSynth';
import type { ClimateTexture } from '../../common/climateTexture';
import { buildModel } from '../../common/models/builder';
import type { BuiltModel } from '../../common/models/builder';
import { MODEL_SPECS } from '../../common/models/library';
import { placementGround } from '../../common/terrain/placementGround';
import type { PlanetLighting } from '../lighting/planetLighting';
import type { LandShading } from '../terrain/landShading';
import type { TerrainRenderer } from '../terrain/terrainRenderer';
import {
  CREST_PLACE,
  CROWN_SPACING,
  GPU_FLOATS,
  INSTANCE_FLOATS,
  OPEN_SPACING,
  plantTrees,
  TREE_KINDS,
  TREE_SPLIT,
  TREE_TILE_LEVEL,
  treeDataTile,
  treePlanter,
} from '../../../world/placement/trees';
import type {
  TreeContext,
  TreeInstances,
  TreeKind,
  TreePart,
  TreeVariant,
} from '../../../world/placement/trees';
import { canopySeed } from '../../../world/canopy';
import { FallenGiants } from '../../../world/placement/giants';
import { riverStretches } from '../../../world/placement/rivers';
import { grownShapes, treeFoot, treeShaper } from '../../../world/placement/treeShapes';
import type { GrownTree } from '../../common/models/treeKit';
import type { PlacedTrees } from '../../../world/obstacles';
import { WARMEST_PHASE } from '../../common/seasons';
import { foliage, LEAFLESS_JITTER, LEAFLESS_T } from './foliage';
import { canopyLight } from './canopyPaint';
import {
  BARK,
  BARK_LOOK,
  barkTone,
  FOREST_PAINT,
  LEAF_FOOTPRINT_MAX,
  leafTone,
  leanedNormal,
  pixelFootprint,
  switched,
} from './forestPaint';
import { GROWN_IMPOSTORS, GROWN_KINDS, GrownForest } from './grownForest';
import type { CloseTrees } from './grownForest';
import { paintLeaves } from './grownTree';
import { buildImpostorAtlas } from './impostors';
import type { ImpostorAtlas } from './impostors';
import { forestTierShare, ImpostorStyle, impostorMaterial, screenDither } from './impostorMaterial';
import type { ImpostorLayer } from './impostorMaterial';
import { ImpostorPages } from './impostorPages';
import type { ImpostorRows, ImpostorSlot } from './impostorPages';
import { LUMA } from '../atmosphere/model';
import { PAINT_COVER, SHRUB_CELL } from '../ground/coverPaint';
import type { MeshOptions } from '../../common/terrain/tileMesh';
import { CROWN_RECEIVE, castShadows } from '../lighting/objectShadow';
import { GROUND_PROFILE } from '../../../profiles/ground';

export * from '../../../world/placement/rivers';
export * from '../../../world/placement/trees';

type F = Node<'float'>;
type V3 = Node<'vec3'>;

/** Kinds whose crowns turn in the fall and drop their leaves in winter, with their bare models. */
const DECIDUOUS = new Set<TreeKind>(['tree-oak', 'tree-broadleaf', 'tree-birch', 'tree-poplar']);
const BARE: Partial<Record<TreeKind, string>> = {
  'tree-oak': 'tree-bare',
  'tree-broadleaf': 'tree-bare',
  'tree-birch': 'tree-birch-bare',
  'tree-poplar': 'tree-bare',
};
/** Fall hue by kind (0 yellow, 0.5 orange, 1 red): base and spread across trees. */
const FALL_HUE: Partial<Record<TreeKind, [number, number]>> = {
  'tree-birch': [0.05, 0.1],
  'tree-poplar': [0.08, 0.15],
  'tree-oak': [0.7, 0.6],
  'tree-broadleaf': [0.5, 1],
};
/** The bark's kind per tree kind (WP-2.54a); the rest furrowed. Leafless models keep their kind's. */
const BARK_OF: Partial<Record<TreeKind, number>> = {
  'tree-fir': BARK.plated,
  'tree-pine': BARK.plated,
  'tree-birch': BARK.birch,
};
/** Groups that make up a trunk, dropped from crown-only trees. */
const TRUNK_GROUPS = new Set(['trunk', 'wood']);

/** Places the trees of part `part` of level-9 tile `t` on the drawn ground. Pure: no GPU. */
export function placeTrees(
  t: TileKey,
  data: TileData,
  opts: MeshOptions,
  seed: WorldSeed,
  ctx: TreeContext,
  part?: TreePart,
): TreeInstances {
  return plantTrees(placementGround(t, data, opts), seed, ctx, part, opts);
}

/** `placeTrees` a lattice row at a time (`treePlanter`), to spread a part over frames. */
export function* treePlacer(
  t: TileKey,
  data: TileData,
  opts: MeshOptions,
  seed: WorldSeed,
  ctx: TreeContext,
  part?: TreePart,
): Generator<void, TreeInstances, void> {
  return yield* treePlanter(placementGround(t, data, opts), seed, ctx, part, opts);
}

/** Half a part's diagonal and more (m): how far a part's trees stand from its center. */
const TREE_PART_REACH = 600;

/** A part the layer wants placed: its level-9 tile and which part of it. */
export interface WantedPart {
  tile: TileKey;
  part: TreePart;
}

/**
 * The parts wanted round `eye` (planet-centered, m) on a planet of `radius` m, by key: those a
 * sample direction of a disk round the eye falls in. Whole parts within `fullRange` and a tile,
 * crest-only parts (their key ends in `c`) beyond them to `crestRange` and a tile (D-279).
 *
 * Of the outer ring's parts whose whole part stands (`standing`, by the whole part's key), the
 * `most` nearest are wanted whole: the whole range passes back over them as the eye wanders, and
 * a whole part's compaction draws only its crests out there. Whole parts hold all their trees'
 * instances, so the farther ones are wanted crest-only, which the layer cuts from them in place.
 */
export function wantedTreeParts(
  eye: Readonly<Vec3d>,
  radius: number,
  fullRange: number,
  crestRange: number,
  standing: (key: string) => boolean = () => false,
  most: number = TREE_KEEP.whole,
): Map<string, WantedPart> {
  const tileSize = ((Math.PI / 2) * radius) / (1 << TREE_TILE_LEVEL);
  const fullReach = fullRange + tileSize;
  const reach = crestRange + tileSize;
  const radial = eye.clone().normalize();
  const east = new Vec3d(0, 1, 0).cross(radial);
  if (east.length() < 1e-6) east.set(1, 0, 0);
  east.normalize();
  const north = radial.clone().cross(east);
  const wanted = new Map<string, WantedPart>();
  /** The outer ring's parts whose whole part stands, by their nearest direction (m, squared). */
  const ring = new Map<string, number>();
  const step = tileSize / TREE_SPLIT / 2;
  const n = Math.ceil(reach / step);
  const d = new Vec3d();
  const size = 1 << TREE_TILE_LEVEL;
  for (let j = -n; j <= n; j++) {
    for (let i = -n; i <= n; i++) {
      const r2 = (i * i + j * j) * step * step;
      if (r2 > reach * reach) continue;
      d.copy(radial)
        .addScaled(east, (i * step) / radius)
        .addScaled(north, (j * step) / radius)
        .normalize();
      const k = tileForDirection(d, TREE_TILE_LEVEL);
      // Which part of the tile the direction falls in.
      const uv = directionToCubeFace(d);
      const part: TreePart = {
        i: Math.min(TREE_SPLIT - 1, Math.floor((uv.u * size - k.x) * TREE_SPLIT)),
        j: Math.min(TREE_SPLIT - 1, Math.floor((uv.v * size - k.y) * TREE_SPLIT)),
      };
      const key = `${tileKeyString(k)}/${part.i}${part.j}`;
      if (r2 <= fullReach * fullReach) wanted.set(key, { tile: k, part });
      else if (wanted.has(key)) continue;
      else {
        wanted.set(`${key}c`, { tile: k, part: { ...part, crestOnly: true } });
        const near = ring.get(key);
        if (near === undefined ? standing(key) : r2 < near) ring.set(key, r2);
      }
    }
  }
  // A part wanted whole is not wanted crest-only too.
  for (const [s, w] of [...wanted])
    if (w.part.crestOnly && wanted.has(s.slice(0, -1))) wanted.delete(s);
  // The nearest whole parts that stand in the outer ring stay whole.
  const held = [...ring]
    .filter(([key]) => !wanted.has(key))
    .sort((a, b) => a[1] - b[1])
    .slice(0, most);
  for (const [key] of held) {
    const { tile, part } = wanted.get(`${key}c`)!;
    wanted.delete(`${key}c`);
    wanted.set(key, { tile, part: { i: part.i, j: part.j } });
  }
  return wanted;
}

/**
 * A whole part's trees cut down to what stands on crests: the trees CREST_PLACE and more over
 * their surroundings, in their order, as its crest-only twin places them, at a pass over the
 * part in place of a placement. Hedge, riverside and landmark trees and beach palms on such
 * crests stay too: a crest-only placement leaves them out and the lists do not tell them apart,
 * and the whole part drew them out there already.
 */
export function crestTrees(whole: TreeInstances): TreeInstances {
  const lists = new Map<string, Float32Array>();
  const shapes = whole.shapes && new Map<string, Uint8Array>();
  for (const [key, data] of whole.lists) {
    const own = whole.shapes?.get(key);
    const proud: number[] = [];
    for (let i = 0, n = data.length / INSTANCE_FLOATS; i < n; i++)
      if (data[i * INSTANCE_FLOATS + 12]! >= CREST_PLACE) proud.push(i);
    if (proud.length === 0) continue;
    const to = new Float32Array(proud.length * INSTANCE_FLOATS);
    for (const [k, i] of proud.entries())
      to.set(data.subarray(i * INSTANCE_FLOATS, (i + 1) * INSTANCE_FLOATS), k * INSTANCE_FLOATS);
    lists.set(key, to);
    if (own)
      shapes!.set(
        key,
        Uint8Array.from(proud, (i) => own[i]!),
      );
  }
  return {
    tile: whole.tile,
    part: { i: whole.part.i, j: whole.part.j, crestOnly: true },
    origin: whole.origin,
    lists,
    ...(shapes && { shapes }),
  };
}

/**
 * The wanted parts are worked out anew once the eye has moved this far (m) from where they were:
 * the set reaches a tile (1.5 km) beyond what is drawn, so a part is wanted 40 m later at most.
 */
export const WANTED_STEP = 40;

/** The wanted parts, kept between frames, and what they were worked out from. */
export interface WantedSet {
  parts: Map<string, WantedPart>;
  eye: Vec3d;
  radius: number;
  fullRange: number;
  crestRange: number;
}

/** Whether a kept set still serves: the planet and the ranges the same, the eye within WANTED_STEP. */
export function wantedServes(
  set: Readonly<WantedSet>,
  eye: Readonly<Vec3d>,
  radius: number,
  fullRange: number,
  crestRange: number,
): boolean {
  return (
    set.radius === radius &&
    set.fullRange === fullRange &&
    set.crestRange === crestRange &&
    set.eye.distanceTo(eye) <= WANTED_STEP
  );
}

/**
 * How long a part is kept once it is not wanted as it stands. Placing it again costs tens of
 * milliseconds, and the set's rim and the whole range pass over the same parts as the eye
 * wanders.
 *
 * A part out of the wanted set goes only once all of these hold:
 *
 * - `frames` and `seconds` have passed since it was last wanted. Both: counted in frames alone,
 *   a fast page let go six times sooner than a slow one; in seconds alone, a stalled page or a
 *   slow headless frame would let go of what one frame did not want.
 * - its center lies more than `margin` level-9 tiles beyond the set's rim, or its twin (whole
 *   for crest-only, or the reverse) is wanted in its place.
 *
 * Parts hold their instances, so of those past the `frames` at most `most` are kept. Within the
 * frames none goes, as none did when frames alone counted: a jump there and back finds its parts.
 *
 * A whole part that passes out of the whole range stays whole while it is among the `whole`
 * nearest such (`wantedTreeParts`); the farther are cut down to their crests (`crestTrees`). So
 * the set holds at most that many more whole parts than a new layer's, and on a straight walk
 * the last of them is cut before the rim.
 */
export const TREE_KEEP = { frames: 120, seconds: 20, margin: 1, most: 96, whole: 32 } as const;

/**
 * Whether a part out of the wanted set goes (TREE_KEEP): `frames` and `seconds` since it was last
 * wanted, its center `beyond` m past the set's rim (Infinity with its twin wanted), of which
 * `margin` m are allowed.
 */
export function treePartGoes(
  frames: number,
  seconds: number,
  beyond: number,
  margin: number,
): boolean {
  return frames > TREE_KEEP.frames && seconds > TREE_KEEP.seconds && beyond > margin;
}

/**
 * Of the parts kept out of the wanted set past TREE_KEEP's frames, those to let go so that `most`
 * are left: the longest unwanted first (`usedAt`, when last wanted), of those the farthest beyond
 * the rim.
 */
export function overKept<T extends { usedAt: number; beyond: number }>(
  kept: T[],
  most: number = TREE_KEEP.most,
): T[] {
  if (kept.length <= most) return [];
  return kept
    .sort((a, b) => a.usedAt - b.usedAt || b.beyond - a.beyond)
    .slice(0, kept.length - most);
}

/** A model's crown fill (`crown.fill` in its spec, D-255): 0 where it names none. */
function fillOf(id: string): number {
  return MODEL_SPECS[id]?.crown?.fill ?? 0;
}

/** A kit model's geometry for a variant: crowns drop the trunk's triangles. */
export function treeGeometry(
  model: BuiltModel,
  variant: TreeVariant,
  crownFill = 0,
): {
  position: Float32Array;
  normal: Float32Array;
  color: Float32Array;
  crownLuma: number;
  crownFill: number;
} {
  const keep: number[] = [];
  for (let t = 0; t < model.triangles; t++) {
    const group = model.groupNames[model.group[t]!]!;
    if (variant === 'crown' && TRUNK_GROUPS.has(group)) continue;
    keep.push(t);
  }
  const n = keep.length * 9;
  const position = new Float32Array(n);
  const normal = new Float32Array(n);
  const color = new Float32Array(n);
  let lumaSum = 0;
  let lumaCount = 0;
  keep.forEach((t, k) => {
    position.set(model.position.subarray(t * 9, t * 9 + 9), k * 9);
    normal.set(model.normal.subarray(t * 9, t * 9 + 9), k * 9);
    for (let v = 0; v < 3; v++) {
      const ao = model.ao[t * 3 + v]!;
      for (let c = 0; c < 3; c++) color[k * 9 + v * 3 + c] = model.color[t * 9 + v * 3 + c]! * ao;
      const o = k * 9 + v * 3;
      // Leaves: greener than red, as the shader's crown test.
      if (color[o + 1]! > color[o]!) {
        lumaSum += LUMA[0] * color[o]! + LUMA[1] * color[o + 1]! + LUMA[2] * color[o + 2]!;
        lumaCount++;
      }
    }
  });
  return { position, normal, color, crownLuma: lumaCount ? lumaSum / lumaCount : 1, crownFill };
}

/** One instance list of a part and the meshes its trees are compacted into. */
interface TreeList {
  /** `kind/variant`. */
  key: string;
  kind: TreeKind;
  data: Float32Array;
  /** Which of its kind's shapes each tree has, where the kind has grown trees. */
  own?: Uint8Array;
  /**
   * [near, far, leafless]; any may be absent (no geometry, or an evergreen kind). Built when
   * the part first comes within the mesh band (WP-2.50), dropped when it leaves it far behind.
   */
  meshes: (Mesh | null)[] | null;
}

const NO_TREES: PlacedTrees = { origin: new Vec3d(), lists: [] };

interface TreeTile {
  /** Its instances as the obstacle records read them, made when first asked for. */
  placed?: PlacedTrees;
  /** The mesh trees' meshes (when built). */
  meshes: Mesh[];
  lists: TreeList[];
  /** Its grown trees near enough for a mesh (WP-2.248c). */
  close: CloseTrees[];
  /** The part's impostors: its run of the shared pages (`impostorPages.ts`), while it draws any. */
  slot: ImpostorSlot | null;
  /** All its trees. */
  total: number;
  origin: Vec3d;
  /** The frame it was last wanted in, and when that was (`performance.now`, ms). */
  lastUsed: number;
  usedAt: number;
  /** Where its trees stand, for the frustum test. */
  extent: InstanceExtent;
  /** The eye (m) at the last compaction, or null. */
  compactedAt: Vec3d | null;
  /** In view and in range this frame. */
  seen: boolean;
  /** Wanted and in range this frame, in view or not: its impostors draw. */
  shown: boolean;
  /** Its nearest tree's distance this frame (m), bounds included. */
  nearest: number;
  /** A crest-only part (the outer ring). */
  crestOnly: boolean;
}

/**
 * A part's trees are re-sorted into its meshes after the camera moves this far (m), or a tenth
 * of the part's distance, whichever is more.
 */
export const COMPACT_STEP = 25;

/**
 * Far crowns' light (D-255): from `from` to `to` meters the crowns' normals lean toward the
 * tree's up by `share`, so the forest's edge 0.6 to 1.2 km out is lit as the canopy shell
 * beside it is, from above, rather than showing its dark side against the sun.
 */
export const FAR_LIGHT = { from: 250, to: 1200, share: 0.8 } as const;

export { CROWN_WRAP } from './canopyPaint';
import { dropMesh } from '../../common/dropMesh';

/** Height of the tallest tree plus a crown's spread (m): the bounding sphere's margin. */
const TREE_MARGIN = 50;

/** The atlas's species: the kit's kinds, then the leafless models. */
export const IMPOSTOR_IDS: string[] = [...TREE_KINDS, ...new Set(Object.values(BARE))];

/** How long woods in view wait for their impostors before they stand without (ms). */
const BAKE_PATIENCE_MS = 30_000;

export class ForestLayer {
  readonly group = new Group();
  /** Trees on (world view's forests). */
  enabled = true;
  /** The tiers' distances (FOREST_TIERS; WP-2.50, D-277) and the impostors' switch. */
  readonly tiers = new ImpostorStyle();
  /** A fixed share of hedged field boundaries in place of the climate's, or null. */
  hedgeShareOverride: number | null = null;
  /** Beyond this distance trees take their far model (m). */
  readonly lodDistance = uniform(350);

  /** Above this height over the ground, no trees are built or drawn (m). */
  maxAltitude = GROUND_PROFILE.layers.trees.ceiling!;
  /** The world view's shared build budget (WP-2.12a); null: budgets of its own, below. */
  builds: BuildScheduler | null = null;
  private readonly ownBuilds = new BuildScheduler();
  private readonly ownSorts = new BuildScheduler();
  /** Milliseconds per frame spent placing trees, and sorting placed trees into meshes, without a shared budget. */
  buildBudgetMs = 4;
  compactBudgetMs = 2;
  /**
   * Built tiles, drawn trees (mesh and impostor), wanted tiles still waiting to be built, the
   * mesh trees' triangles, the impostors drawn, and the radius (m) within which every wanted
   * part is built (the shell keeps out of it, D-277).
   */
  readonly stats = {
    tiles: 0,
    instances: 0,
    pending: 0,
    triangles: 0,
    impostors: 0,
    ready: 0,
    bakeMs: 0,
  };

  /** The placement lattices (m): the app's forest control tunes them (WP-2.107, D-558). */
  private crownSpacing = CROWN_SPACING;
  private openSpacing = OPEN_SPACING;
  private readonly tiles = new Map<string, TreeTile>();
  /**
   * The wanted parts, kept between frames (`wantedServes`); null to work them out anew, as
   * whenever a whole part is placed, let go or marked old: which stand decides what is wanted.
   */
  private wanted: WantedSet | null = null;
  /** The whole parts' range and the crests' (m) of the last set worked out. */
  private ranges: readonly [number, number] = [NaN, NaN];
  /** Parts being placed, a few rows per frame. */
  private readonly building = new Map<string, Generator<void, TreeInstances, void>>();
  private readonly material: MeshBasicNodeMaterial;
  private impostorMaterial: MeshBasicNodeMaterial;
  private atlas: ImpostorAtlas;
  /** The atlas's layer by species id. */
  private layerIds: readonly string[] = IMPOSTOR_IDS;
  /** The grown trees (`grow`): null while they are off, or not there yet. */
  grown: GrownForest | null = null;
  /** The grown trees are on their way: no tree is placed before they are there, or given up. */
  private growing = false;
  /** When the woods stand without waiting any longer for the impostors (`performance.now`, ms). */
  private patience = Infinity;
  /** Whether the grown trees were asked for: the wood's giants then lie among the trees. */
  private asked = false;
  private fallen: { world: object; giants: FallenGiants } | null = null;
  private readonly quad: { position: BufferAttribute; index: BufferAttribute };
  /** The parts' impostors, in a few draws (WP-2.310). */
  readonly pages: ImpostorPages;
  /** A part's impostors as a compaction counts them, before they go to its slot. */
  private rows: ImpostorRows & { size: number } = {
    size: 0,
    iBase: new Float32Array(0),
    iUp: new Float32Array(0),
    iParams: new Float32Array(0),
    iImpostor: new Float32Array(0),
  };
  private readonly geometries = new Map<string, ReturnType<typeof treeGeometry>>();
  private frame = 0;
  private readonly scratch = new Vec3d();
  private readonly center = new Vec3d();
  private lastWorld: unknown = null;
  private clearings: ((d: Readonly<Vec3d>, extra?: number) => boolean) | undefined;
  private habitability: ((d: Readonly<Vec3d>) => number) | undefined;
  /** The season the parts were last compacted for: phase (years) and temperature offset. */
  private compactedSeason = [NaN, NaN];

  constructor(
    private readonly terrain: TerrainRenderer,
    private readonly lighting: PlanetLighting,
    private readonly climate: ClimateTexture,
    private readonly land: LandShading,
  ) {
    for (const id of new Set(Object.values(BARE)))
      this.geometries.set(id, treeGeometry(buildModel(MODEL_SPECS[id]!), 'whole', fillOf(id)));
    for (const kind of TREE_KINDS) {
      const model = buildModel(MODEL_SPECS[kind]!);
      // The far model where the kit has one (`<kind>-lod`), else the same.
      const farId = MODEL_SPECS[`${kind}-lod`] ? `${kind}-lod` : kind;
      const far = farId === kind ? model : buildModel(MODEL_SPECS[farId]!);
      for (const variant of ['whole', 'crown'] as const) {
        this.geometries.set(`${kind}/${variant}/0`, treeGeometry(model, variant, fillOf(kind)));
        this.geometries.set(`${kind}/${variant}/1`, treeGeometry(far, variant, fillOf(farId)));
      }
    }
    this.material = this.buildMaterial(lighting, climate, land);
    // The impostors' atlas: every kind's near model whole, and the leafless models (D-278).
    const sources = IMPOSTOR_IDS.map((id) =>
      this.geometries.get(TREE_KINDS.includes(id as TreeKind) ? `${id}/whole/0` : id)!,
    );
    this.atlas = buildImpostorAtlas(sources);
    this.stats.bakeMs = this.atlas.bakeMs;
    this.impostorLayers = IMPOSTOR_IDS.map((id, i) => {
      const kind = id as TreeKind;
      const fall = FALL_HUE[kind] ?? [0.5, 1];
      return {
        center: this.atlas.bounds[i]!.center,
        radius: this.atlas.bounds[i]!.radius,
        deciduous: DECIDUOUS.has(kind) ? 1 : 0,
        fallBase: fall[0],
        fallSpread: fall[1],
        crownLuma: sources[i]!.crownLuma,
        crownFill: sources[i]!.crownFill,
      };
    });
    this.impostorMaterial = impostorMaterial({
      style: this.tiers,
      atlas: this.atlas,
      layers: this.impostorLayers,
      lighting,
      climate,
      land,
      exaggeration: this.terrain.exaggerationUniform as unknown as F,
    });
    this.quad = {
      position: new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3),
      index: new BufferAttribute(new Uint16Array([0, 1, 2, 0, 2, 3]), 1),
    };
    this.pages = new ImpostorPages(this.group, this.quad, this.impostorMaterial);
  }

  private readonly impostorLayers: ImpostorLayer[];

  /**
   * Draws the grown trees of a kit (WP-2.248c, `grownForest.ts`) where the placement has a tree of a
   * kind it holds, and gives every tree a shape (`treeShapes.ts`). To call before a world is shown: no
   * tree is placed until the kit is read, its leaves are painted and its impostors baked (`step`).
   * With no kit the trees stay the older ones.
   */
  grow(kit: Promise<ReadonlyMap<string, GrownTree> | null>, renderer: WebGPURenderer): void {
    if (this.growing || this.grown) return;
    this.growing = true;
    this.asked = true;
    this.onGrow?.(kit, renderer);
    this.clear();
    Promise.all([kit, paintLeaves()])
      .then(([trees]) => {
        if (trees) this.sprout(trees, renderer);
        else this.growing = false;
      })
      .catch((e: unknown) => {
        this.growing = false;
        console.warn('The grown trees could not be made; the forest keeps its own.', e);
      });
  }

  /** Told of the kit as it is asked for: the forest's floor draws its saplings and bushes (WP-2.159). */
  onGrow: ((...of: Parameters<ForestLayer['grow']>) => void) | null = null;

  /**
   * The fallen giants of the world shown, for which its trees give way and which the forest's floor
   * lays (WP-2.248c); null without the grown trees.
   */
  get giants(): FallenGiants | null {
    const world = this.terrain.currentWorld;
    const radius = this.terrain.meshOptions()?.radius;
    if (!this.asked || !world || !radius) return null;
    if (this.fallen?.world !== world)
      this.fallen = { world, giants: new FallenGiants(world.seed, radius) };
    return this.fallen.giants;
  }

  private sprout(trees: ReadonlyMap<string, GrownTree>, renderer: WebGPURenderer): void {
    const shapes = grownShapes(trees.values());
    const ids = IMPOSTOR_IDS.filter(
      (id) => !(shapes[id as TreeKind] && GROWN_KINDS[id as TreeKind]),
    );
    const grown = new GrownForest(
      trees,
      {
        renderer,
        lighting: this.lighting,
        climate: this.climate,
        land: this.land,
        exaggeration: this.terrain.exaggerationUniform as unknown as F,
        tiers: this.tiers,
        fall: (kind) => FALL_HUE[kind] ?? [0.5, 1],
      },
      this.atlas,
      ids.map((id) => {
        const layer = IMPOSTOR_IDS.indexOf(id);
        return { layer, of: this.impostorLayers[layer]! };
      }),
    );
    this.layerIds = ids;
    this.impostorMaterial.dispose();
    this.atlas.color.dispose();
    this.atlas.normal.dispose();
    this.atlas = grown.atlas;
    this.impostorMaterial = impostorMaterial({
      style: this.tiers,
      atlas: grown.atlas,
      layers: grown.layers,
      lighting: this.lighting,
      climate: this.climate,
      land: this.land,
      exaggeration: this.terrain.exaggerationUniform as unknown as F,
      grown: GROWN_IMPOSTORS,
    });
    this.pages.setMaterial(this.impostorMaterial);
    this.grown = grown;
    this.group.add(grown.group);
  }

  /**
   * Bakes the grown trees' impostors, a tree a call, while any is left; false until all are there (true
   * at once with the grown trees off). Once a frame, before `update`.
   */
  step(): boolean {
    const baker = this.grown?.baker;
    if (!baker) return !this.growing;
    // Without its kernels the baker has said so, and the woods go without their impostors.
    const done = baker.step() || baker.failed;
    if (this.growing && (done || performance.now() > this.patience)) {
      if (!done) console.warn(`The woods stand with ${baker.left} trees' impostors still to bake.`);
      this.growing = false;
    }
    return done;
  }

  /** Near trees within this distance (m); the mesh band's edge (D-277). */
  get meshRange(): { value: number } {
    return this.tiers.meshRange;
  }

  /** Impostors within this distance (m). */
  get impostorRange(): { value: number } {
    return this.tiers.range;
  }

  private buildMaterial(
    lighting: PlanetLighting,
    climate: ClimateTexture,
    land: LandShading,
  ): MeshBasicNodeMaterial {
    const m = new MeshBasicNodeMaterial({ side: DoubleSide });
    m.name = 'trees';
    const base = attribute('iBase', 'vec3');
    const up = normalize(attribute('iUp', 'vec3'));
    const params = attribute('iParams', 'vec4'); // raw height, scale, angle, shade
    const ex = this.terrain.exaggerationUniform;
    const perMesh = (key: string, fallback: number) =>
      uniform(fallback).onObjectUpdate(
        ({ object }) =>
          ((object as Mesh | undefined)?.userData[key] as number | undefined) ?? fallback,
      );
    const deciduous = perMesh('deciduous', 0);
    const fallBase = perMesh('fallBase', 0.5);
    const fallSpread = perMesh('fallSpread', 1);
    // The mean luminance of the model's crown, so a vertex's own value carries into the fall.
    const crownLuma = perMesh('crownLuma', 1);
    // The least share of sunlight on the crown's side turned from the sun (the spec's `crown.fill`).
    const crownFill = perMesh('crownFill', 0);
    // The bark's kind (WP-2.54a, `BARK`): furrowed, plated or birch.
    const barkKind = perMesh('bark', BARK.furrowed);
    // The shrubs' and hedges' leaf clusters at their own scale (WP-2.54b, D-353): the point and
    // the footprint scaled, while the cover's bushes are painted.
    const leafScale = perMesh('leafScale', 1);
    const leafK = switched(PAINT_COVER.bushes, leafScale as unknown as F, float(1) as F);

    // Tree frame: up, and two tangents rotated by the instance angle.
    const t0 = normalize(cross(up, vec3(0.0001, 1, 0.0002)));
    const t1 = cross(up, t0);
    const ca = cos(params.z);
    const sa = sin(params.z);
    const ax = t0.mul(ca).add(t1.mul(sa));
    const az = t1.mul(ca).sub(t0.mul(sa));
    const local = attribute('position', 'vec3');
    const ground = base.add(up.mul(max(params.x, 0).mul(ex)));

    const apInscatter = varyingProperty('vec3', 'vTreeInscatter');
    const apTransmittance = varyingProperty('vec3', 'vTreeTransmittance');
    // The impostor's share of the tree (WP-2.50): its pixels give way to the impostor's.
    const share = varyingProperty('float', 'vTreeShare');
    // The point in the tree's own frame (m from its foot): bark and leaves stay put on the tree.
    const treePoint = varyingProperty('vec3', 'vTreePoint');
    // The tree's vertex: `full` also hands the fragment its share, its point and its air; the
    // objects' shadow pass (WP-2.78) takes the position alone, with the same tiers.
    const place = (full: boolean) =>
      Fn(() => {
        const groundRel = modelWorldMatrix.mul(vec4(ground, 1)).xyz;
        const dist = groundRel.length();
        const k = forestTierShare(this.tiers, dist);
        // Past the band, collapsed; with the impostors off, the trees end at the band's edge.
        const gone = select(
          this.tiers.enabled.greaterThan(0.5),
          k.greaterThanEqual(1),
          dist.greaterThan(this.tiers.meshRange),
        );
        const s = select(gone, float(0), params.y);
        if (full) {
          share.assign(k);
          treePoint.assign(local.mul(params.y));
        }
        const p = ground.add(ax.mul(local.x).add(up.mul(local.y)).add(az.mul(local.z)).mul(s));
        if (full) {
          const ap = lighting.atmosphere.aerialPerspective(
            modelWorldMatrix.mul(vec4(p, 1)).xyz as V3,
            3,
            true,
          );
          apInscatter.assign(ap.inscatter);
          apTransmittance.assign(ap.transmittance);
        }
        return p;
      })();
    m.positionNode = place(true);
    m.castShadowPositionNode = place(false);

    const n0 = attribute('normal', 'vec3');
    const normal = normalize(ax.mul(n0.x).add(up.mul(n0.y)).add(az.mul(n0.z))) as V3;
    // A negative shade marks an evergreen tree of a deciduous kind (tropical forest).
    const color = attribute('color', 'vec3').mul(abs(params.w));
    const turns = deciduous.mul(step(0, params.w));
    m.colorNode = Fn(() => {
      // The tier's dither (WP-2.50): the impostor draws where this tree does not.
      If(screenDither(0).lessThan(share), () => {
        Discard();
      });
      // Seasons: deciduous crowns turn yellow, orange or red by kind and
      // tree, then brown; leafless trees are drawn with their bare models. Snow settles on crowns.
      const crown = clamp(color.y.sub(color.x).mul(20), 0, 1).toVar();
      // The paint (WP-2.54a, forestPaint.ts): bark on the trunk and limbs, leaf clusters on the
      // crown, each faded to the mean by the pixel's footprint; 1 (exactly) with both off.
      const footprint = pixelFootprint(length(positionWorld) as F).toVar();
      const paintMul = vec3(1).toVar();
      const lean = vec3(0).toVar();
      const leafS = float(0.5).toVar();
      If(
        FOREST_PAINT.leaves
          .greaterThan(0.5)
          .and(crown.greaterThan(0.01))
          .and(footprint.mul(leafK).lessThan(LEAF_FOOTPRINT_MAX)),
        () => {
          const leaf = leafTone(
            treePoint.mul(leafK) as V3,
            footprint.mul(leafK) as F,
            params.z as F,
          );
          paintMul.assign(vec3(mix(float(1), leaf.tone, crown)));
          lean.assign(leaf.lean.mul(crown));
          leafS.assign(leaf.s);
        },
      );
      If(
        FOREST_PAINT.bark
          .greaterThan(0.5)
          .and(crown.lessThan(0.99))
          .and(footprint.lessThan(BARK_LOOK.patchFade[1])),
        () => {
          const bark = barkTone(
            treePoint as V3,
            barkKind as unknown as F,
            footprint as F,
            params.z as F,
          );
          paintMul.assign(paintMul.mul(mix(bark, vec3(1), crown)));
        },
      );
      const toned = color.mul(paintMul);
      const sample = climate.sample(up as V3);
      const t = land.surfaceTemperature(sample, params.x, up as V3);
      const hue = fallBase.add(fract(params.z.mul(7.31)).sub(0.5).mul(fallSpread));
      // The vertex's value against the crown's mean (and the tree's shade): the painterly
      // crown's dark core and light rim (WP-2.46) in the fall's colors too.
      const value = clamp(dot(toned, vec3(...LUMA)).div(max(crownLuma, 1e-4)), 0.35, 1.8);
      let albedo: V3 = mix(
        toned,
        foliage(toned as V3, t, hue as F, value as F),
        crown.mul(turns),
      ) as V3;
      // Snow where the ground has it (cold and wet enough, decided as on the ground), on
      // upward-facing crowns.
      const snow = land
        // Each tree decides at its own place in the snow line's speckled band.
        .snowCover(
          // The snow line's noise as on the ground (WP-2.80); the crown has no slope of its own.
          t.add(land.snowLineShift({ up: up as V3 })),
          float(0),
          sample.z,
          fract(params.z.mul(5.71)).sub(0.5).mul(0.35),
        )
        .mul(crown)
        // The sloped faces of a fir's tiers hold snow too, so a snowy conifer reads white.
        .mul(smoothstep(0.05, 0.4, dot(normal, up)));
      albedo = land.wet(albedo);
      albedo = mix(albedo, land.snowColor, snow.mul(0.95)) as V3;
      // Far crowns are lit more from the sky's side, as the canopy shell is (D-233, WP-2.46):
      // a forest edge seen against the sun from afar keeps the shell's green, not a black row.
      const far = smoothstep(FAR_LIGHT.from, FAR_LIGHT.to, length(positionWorld))
        .mul(FAR_LIGHT.share)
        .mul(crown);
      // Each leaf cluster a small dome (WP-2.54a): its normal leans out from the cluster's center.
      const clustered = switched(
        FOREST_PAINT.leaves,
        leanedNormal(normal, lean as V3, ax as V3, up as V3, az as V3),
        normal,
      );
      const lightNormal = normalize(mix(clustered, up, far)) as V3;
      // The forest's light (WP-2.50, canopyPaint.ts), shared with the impostors and the shell:
      // sunlight wrapped round the crown as round a soft mass (D-255), the crown's fill on its
      // side turned from the sun, and a warm rim and light through the leaves under a low sun.
      // A crown takes only part of the map's shadow (CROWN_RECEIVE): the tiers' shadows on
      // each other read as noise at full strength, the trunks and the ground take it whole.
      const at = lighting.at(positionWorld as V3, lightNormal, mix(float(1), CROWN_RECEIVE, crown));
      const lit = canopyLight(
        lighting,
        albedo,
        lightNormal,
        positionWorld as V3,
        at,
        normalize(positionWorld.negate()) as V3,
        crownFill as unknown as F,
        // Thinner leaves at a cluster's border (the shell's clumps likewise).
        switched(FOREST_PAINT.leaves, leafS as F, float(0.5) as F),
        crown as F,
      );
      return lighting.applyAerial(lit as V3, apInscatter as V3, apTransmittance as V3);
    })();
    return m;
  }

  /** Planned towns' built masks: true built, false natural, null unplanned. */
  cityBuilt: ((d: Readonly<Vec3d>) => boolean | null) | null = null;

  /** Sets where trees must not stand, and rebuilds the trees. */
  setClearings(clear: ((d: Readonly<Vec3d>) => boolean) | undefined): void {
    this.clearings = clear;
    this.clear();
  }

  /**
   * The infrastructure trees follow: its clearings and the habitability
   * that places farmland and its hedgerows. Rebuilds the trees.
   */
  setInfrastructure(scene: InfraScene | null): void {
    // A planned town clears trees where it builds, and its roads; its woods and parks keep
    // theirs. Unplanned towns clear their cores as before. A path thins the trees in its
    // band (WP-2.6): the ones its hash picks go, the rest stand in the cover over the line.
    this.clearings = scene
      ? (d, extra = 0) => {
          const built = this.cityBuilt?.(d) ?? null;
          if (built !== null) return built || scene.isClear(d, true, extra);
          return scene.isClear(d, false, extra) || scene.thinnedTree(d);
        }
      : undefined;
    this.habitability = scene
      ? (d) => habitabilityAt(scene.habitability, scene.habitabilityResolution, d)
      : undefined;
    this.clear();
  }

  /**
   * Builds and places the tree tiles around `eye`. With `view`, tiles whose
   * bounding sphere lies outside its frustum are not drawn.
   * Call once per frame after the terrain.
   */
  update(eye: Readonly<Vec3d>, heightAboveGround: number, view?: CullView): void {
    this.frame++;
    const world = this.terrain.currentWorld;
    const opts = this.terrain.meshOptions();
    if (world !== this.lastWorld) {
      this.clear();
      this.lastWorld = world;
    }
    const show =
      this.enabled &&
      world !== null &&
      opts !== null &&
      opts.mode === 'biome' &&
      heightAboveGround < this.maxAltitude;
    this.group.visible = show;
    if (!show || this.growing) {
      // Trees on their way: whatever waits for the woods waits for them.
      if (show) {
        if (this.grown)
          this.patience = Math.min(this.patience, performance.now() + BAKE_PATIENCE_MS);
        this.stats.ready = 0;
        this.stats.pending = 1;
      }
      // The shell everywhere: no trees stand in for it.
      this.terrain.canopy.treeReach.value = 0;
      this.terrain.canopy.nearRadius.value = 0;
      return;
    }

    // The parts wanted round the eye (`wantedTreeParts`): whole within the impostors' range,
    // crest-only beyond it to the crests' (D-279).
    const R = opts.radius;
    const impostors = this.tiers.enabled.value > 0.5;
    const fullRange = impostors ? this.tiers.range.value : this.tiers.meshRange.value;
    const crestRange = impostors ? Math.max(this.tiers.crestRange.value, fullRange) : fullRange;
    const tileSize = ((Math.PI / 2) * R) / (1 << TREE_TILE_LEVEL);
    const reach = crestRange + tileSize;
    const radial = this.scratch.copy(eye).normalize();
    // Kept between frames: the set costs some nine hundred directions and their keys, and 40 m
    // change little of it. Anything else it is worked out from sets `wanted` to null.
    if (!this.wanted || !wantedServes(this.wanted, eye, R, fullRange, crestRange)) {
      // After a range changed, the set is as a layer new at that range has it, no whole part
      // kept beyond the whole range: a smaller range gives back what the larger one held.
      const ranged = fullRange !== this.ranges[0] || crestRange !== this.ranges[1];
      this.ranges = [fullRange, crestRange];
      this.wanted = {
        parts: wantedTreeParts(
          eye,
          R,
          fullRange,
          crestRange,
          ranged ? undefined : (s) => this.tiles.has(s) && !this.old.has(s),
        ),
        eye: eye.clone(),
        radius: R,
        fullRange,
        crestRange,
      };
    }
    const wanted = this.wanted.parts;

    // Build missing tiles (nearest first) within the frame's build budget, a few rows an item.
    const lease = layerLease(this.builds, this.ownBuilds, this.buildBudgetMs, 'trees');
    const span = TILE_TEXELS / TREE_SPLIT;
    const center = ({ tile: k, part }: { tile: TileKey; part: TreePart }) => {
      const sz = TILE_TEXELS * (1 << k.level);
      return cubeFaceUvToDirection(
        k.face,
        (k.x * TILE_TEXELS + (part.i + 0.5) * span) / sz,
        (k.y * TILE_TEXELS + (part.j + 0.5) * span) / sz,
      ).distanceTo(radial);
    };
    const missing = [...wanted.entries()]
      .filter(([s]) => !this.tiles.has(s) || this.old.has(s))
      // Whole parts first, then the crests', each nearest first.
      .sort(
        (a, b) =>
          Number(a[1].part.crestOnly ?? false) - Number(b[1].part.crestOnly ?? false) ||
          center(a[1]) - center(b[1]),
      );
    let pending = 0;
    // The trees stand ready within the nearest whole part still missing.
    let ready = fullRange;
    // And some stand, if only as they were, within this.
    let standing = fullRange;
    const ctx: TreeContext = {
      climate: (dir, out) => this.climate.sampleAt(dir, out),
      clear: this.clearings,
      habitability: this.habitability,
      hedgeShare: this.hedgeShareOverride ?? undefined,
      rivers: world.rivers ? (k) => riverStretches(world.rivers!, k, R) : undefined,
      shape: this.grown ? treeShaper(this.grown.shapes, canopySeed(world.seed)) : undefined,
      foot: this.grown ? treeFoot(this.grown.shapes) : undefined,
      giants: this.giants ?? undefined,
    };
    for (const [s, { tile: k, part }] of missing) {
      // A crest-only part whose whole part stands is cut from it: no second placement.
      const from = part.crestOnly ? s.slice(0, -1) : '';
      const whole = this.old.has(from) ? undefined : this.tiles.get(from);
      if (whole) {
        this.building.delete(s);
        const was = this.tiles.get(s);
        if (was) this.dispose(was);
        this.tiles.set(s, this.cut(whole, k, part));
        this.old.delete(s);
        this.letGo(from, whole);
        continue;
      }
      const data = this.terrain.dataTile(treeDataTile(k));
      // Low priority: after the terrain's own tiles (whose priorities are pixels of error).
      if (!data) this.terrain.requestDataTile(treeDataTile(k), 1);
      let done = false;
      while (data && lease.next()) {
        let it = this.building.get(s);
        if (!it)
          this.building.set(
            s,
            (it = treePlacer(
              k,
              data,
              { ...opts, crownSpacing: this.crownSpacing, openSpacing: this.openSpacing },
              world.seed,
              ctx,
              part,
            )),
          );
        const r = it.next();
        if (r.done) {
          this.building.delete(s);
          const was = this.tiles.get(s);
          if (was) this.dispose(was);
          this.tiles.set(s, this.build(r.value));
          this.old.delete(s);
          if (!part.crestOnly) this.wanted = null;
          done = true;
          break;
        }
      }
      if (!done) {
        pending++;
        if (!part.crestOnly) {
          const off = Math.max(0, center({ tile: k, part }) * R - TREE_PART_REACH);
          ready = Math.min(ready, off);
          if (!this.tiles.has(s)) standing = Math.min(standing, off);
        }
      }
    }
    lease.close();
    // Parts no longer wanted stop placing.
    for (const s of this.building.keys()) if (!wanted.has(s)) this.building.delete(s);
    this.stats.pending = pending;
    this.stats.ready = ready;
    // The shell keeps out of the trees' reach (D-277); the old understory is gone.
    this.terrain.canopy.treeReach.value = impostors ? Math.max(standing, 1) : 0;
    this.terrain.canopy.nearRadius.value = this.tiers.meshRange.value;

    // Place, and let go of tiles out of the wanted set in their time (TREE_KEEP). A part in view
    // is compacted again once the camera has moved COMPACT_STEP m (a tenth of its distance for
    // far parts): its meshes then hold only the trees in range, each in its near or far mesh or
    // its impostors by its own distance. The nearest stale parts go first, within the frame's
    // build budget.
    const ex = this.terrain.exaggerationUniform.value;
    const shownReach = crestRange;
    const meshReach = this.tiers.meshRange.value + this.tiers.meshFade.value;
    const stale: { tile: TreeTile; nearest: number }[] = [];
    // A day of season, or a temperature change, re-sorts every part (leafless trees).
    const phase = this.land.seasonPhase.value;
    const tempOffset = this.land.temperatureOffset.value;
    if (
      !(Math.abs(phase - this.compactedSeason[0]!) < 1 / 365) ||
      tempOffset !== this.compactedSeason[1]
    ) {
      this.compactedSeason = [phase, tempOffset];
      for (const tile of this.tiles.values()) tile.compactedAt = null;
      this.grown?.changed();
    }
    const now = performance.now();
    const keep = TREE_KEEP.margin * tileSize;
    const kept: { s: string; tile: TreeTile; usedAt: number; beyond: number }[] = [];
    for (const [s, tile] of this.tiles) {
      tile.seen = false;
      tile.shown = false;
      let used = wanted.has(s);
      let beyond = Infinity;
      if (!used) {
        const twin = tile.crestOnly ? s.slice(0, -1) : `${s}c`;
        // Its twin is wanted in its place. A whole part marked old draws on until its
        // crest-only twin is placed, as an old part does until its new one is.
        if (wanted.has(twin)) used = !tile.crestOnly && this.old.has(s) && !this.tiles.has(twin);
        else beyond = this.center.copy(tile.origin).normalize().distanceTo(radial) * R - reach;
      }
      if (used) {
        tile.lastUsed = this.frame;
        tile.usedAt = now;
        const radius = instanceSphere(tile.origin, tile.extent, ex, TREE_MARGIN, this.center);
        const inView = !view || !sphereOutsideView(this.center, radius, view);
        const nearest = this.center.distanceTo(eye) - radius;
        tile.nearest = nearest;
        tile.shown = nearest < shownReach;
        tile.seen = inView && tile.shown;
        const moved = Math.max(COMPACT_STEP, nearest * 0.1);
        if (tile.seen && (!tile.compactedAt || tile.compactedAt.distanceTo(eye) > moved))
          stale.push({ tile, nearest });
        // Mesh trees far behind: their buffers go.
        if (nearest > meshReach + 600) this.dropMeshes(tile);
      } else {
        const frames = this.frame - tile.lastUsed;
        if (treePartGoes(frames, (now - tile.usedAt) / 1000, beyond, keep)) this.letGo(s, tile);
        // Counted against the most kept only past the frames: none goes sooner than it did.
        else if (frames > TREE_KEEP.frames) kept.push({ s, tile, usedAt: tile.usedAt, beyond });
      }
    }
    for (const { s, tile } of overKept(kept)) this.letGo(s, tile);
    stale.sort((a, b) => a.nearest - b.nearest);
    const sorts = layerLease(this.builds, this.ownSorts, this.compactBudgetMs, 'tree sorting');
    for (const { tile } of stale) {
      if (!sorts.next()) break;
      this.compact(tile, eye, ex, tile.nearest < meshReach + COMPACT_STEP);
    }
    sorts.close();
    const { tiers } = this;
    let instances = 0;
    let triangles = 0;
    let impostorCount = 0;
    for (const tile of this.tiles.values()) {
      for (const m of tile.meshes) {
        const g = m.geometry as InstancedBufferGeometry;
        m.visible = tile.seen && g.instanceCount > 0;
        if (!m.visible) continue;
        instances += g.instanceCount;
        triangles += g.instanceCount * (m.userData.triangles as number);
        placeCameraRelative(m, tile.origin, eye);
      }
      // Its impostors draw from the shared pages while it is wanted and in range, behind the eye
      // too; the counts are of the parts in view, as they were.
      if (!tile.slot) continue;
      this.pages.hide(tile.slot, !tile.shown);
      if (tile.seen) {
        instances += tile.slot.count;
        impostorCount += tile.slot.count;
      }
    }
    this.pages.place(eye);
    if (this.grown) {
      const { grown } = this;
      if (grown.stale(eye, view)) {
        const close: CloseTrees[] = [];
        for (const tile of this.tiles.values()) close.push(...tile.close);
        const range = tiers.meshRange.value + (impostors ? tiers.meshFade.value / 2 : 0);
        grown.gather(close, eye, ex, range, view);
      }
      grown.place(eye);
      instances += grown.stats.trees;
      triangles += grown.stats.triangles;
    }
    this.stats.tiles = this.tiles.size;
    this.stats.instances = instances;
    this.stats.triangles = triangles;
    this.stats.impostors = impostorCount;
  }

  /**
   * Sorts a part's trees within range into its near, far and leafless meshes and its impostors,
   * by distance from `eye`: mesh trees within the mesh band (when `near`), impostors from the
   * band's start to the impostors' range, crests to theirs (WP-2.50).
   */
  private compact(tile: TreeTile, eye: Readonly<Vec3d>, ex: number, near: boolean): void {
    tile.compactedAt = (tile.compactedAt ?? new Vec3d()).copy(eye);
    // The eye relative to the part's origin, in float64.
    const ex0 = eye.x - tile.origin.x;
    const ey0 = eye.y - tile.origin.y;
    const ez0 = eye.z - tile.origin.z;
    const lodAt2 = this.lodDistance.value ** 2;
    const seasonal = Math.cos((this.land.seasonPhase.value - WARMEST_PHASE) * 2 * Math.PI);
    const offset = this.land.temperatureOffset.value;
    const tiers = this.tiers;
    const impostorsOn = tiers.enabled.value > 0.5 && tile.total > 0;
    // Trees a step beyond a range stay, so the shaders' fades never run out of them before
    // the next compaction.
    const margin = Math.max(COMPACT_STEP, tile.nearest * 0.1) + 5;
    const meshOut = (tiers.meshRange.value + tiers.meshFade.value / 2 + margin) ** 2;
    const impIn = Math.max(0, tiers.meshRange.value - tiers.meshFade.value / 2 - margin) ** 2;
    const impOut = (tiers.range.value + margin) ** 2;
    const crestOut = (tiers.crestRange.value + margin) ** 2;
    const crestMin = tiers.crestRise.value * 0.5;
    let imp = 0;
    // Counted into rows of the layer's own, then written to the part's slot of the pages.
    if (this.rows.size < tile.total) {
      const size = Math.ceil(tile.total * 1.25);
      this.rows = {
        size,
        iBase: new Float32Array(size * 3),
        iUp: new Float32Array(size * 3),
        iParams: new Float32Array(size * 4),
        iImpostor: new Float32Array(size * 2),
      };
    }
    const { iBase, iUp, iParams, iImpostor: iImp } = this.rows;
    tile.close.length = 0;
    const { grown } = this;
    grown?.changed();
    for (const list of tile.lists) {
      const own = list.own;
      const d = list.data;
      if (near && !list.meshes && !own) list.meshes = this.listMeshes(tile, list);
      const n = d.length / INSTANCE_FLOATS;
      const counts = [0, 0, 0];
      const meshes = near ? list.meshes : null;
      const nearMesh = meshes?.[0] ?? null;
      const far = meshes?.[1] ?? nearMesh;
      const bare = meshes?.[2] ?? null;
      const targets = [nearMesh, far, bare];
      const bareLayer = this.layerIds.indexOf(BARE[list.kind] ?? '');
      const kindLayer = this.layerIds.indexOf(list.kind);
      const which = near && own ? new Int32Array(n) : null;
      let close = 0;
      for (let i = 0; i < n; i++) {
        const o = i * INSTANCE_FLOATS;
        const h = Math.max(d[o + 6]!, 0) * ex;
        const dx = d[o]! + d[o + 3]! * h - ex0;
        const dy = d[o + 1]! + d[o + 4]! * h - ey0;
        const dz = d[o + 2]! + d[o + 5]! * h - ez0;
        const dist2 = dx * dx + dy * dy + dz * dz;
        const leafless = (own !== null || bareLayer >= 0) && leaflessAt(d, o, seasonal, offset);
        if (which && (dist2 < meshOut || !impostorsOn)) which[close++] = i;
        if (meshes && (dist2 < meshOut || !impostorsOn)) {
          let slot: number = dist2 < lodAt2 || !meshes[1] ? 0 : 1;
          if (bare && leafless) slot = 2;
          const mesh = targets[slot];
          if (mesh) {
            const g = mesh.geometry as InstancedBufferGeometry;
            const k = counts[slot === 1 && far === nearMesh ? 0 : slot]!++;
            (g.getAttribute('iBase').array as Float32Array).set(d.subarray(o, o + 3), k * 3);
            (g.getAttribute('iUp').array as Float32Array).set(d.subarray(o + 3, o + 6), k * 3);
            (g.getAttribute('iParams').array as Float32Array).set(
              d.subarray(o + 6, o + GPU_FLOATS),
              k * 4,
            );
          }
        }
        if (
          impostorsOn &&
          dist2 >= impIn &&
          (dist2 < impOut || (dist2 < crestOut && d[o + 12]! >= crestMin))
        ) {
          iBase.set(d.subarray(o, o + 3), imp * 3);
          iUp.set(d.subarray(o + 3, o + 6), imp * 3);
          iParams.set(d.subarray(o + 6, o + GPU_FLOATS), imp * 4);
          iImp[imp * 2] = leafless ? bareLayer : kindLayer;
          if (own) {
            const as = grown!.impostorOf(list.kind, own[i]!, d[o + 7]!, leafless);
            iImp[imp * 2] = as.layer;
            iParams[imp * 4 + 1] = as.scale;
          }
          iImp[imp * 2 + 1] = d[o + 12]!;
          imp++;
        }
      }
      if (which && close > 0)
        tile.close.push({
          data: d,
          origin: tile.origin,
          kind: list.kind,
          own: own!,
          which,
          count: close,
        });
      if (meshes)
        for (const [j, mesh] of [nearMesh, far, bare].entries()) {
          if (!mesh || (j === 1 && mesh === nearMesh)) continue;
          setCount(mesh.geometry as InstancedBufferGeometry, counts[j]!, [
            ['iBase', 3],
            ['iUp', 3],
            ['iParams', 4],
          ]);
        }
      else if (list.meshes)
        for (const mesh of list.meshes)
          if (mesh) (mesh.geometry as InstancedBufferGeometry).instanceCount = 0;
    }
    tile.slot = this.pages.write(tile.slot, tile.origin, this.rows, imp);
    if (tile.slot) this.pages.hide(tile.slot, !tile.shown);
  }

  /**
   * Calls `fn` for each placed tree whose foot lies within `reach` m of `point` (planet-centered,
   * m): an id (its part and index), its `kind/variant` and its foot (planet-centered, m). For the
   * benchmark's passing rate (P-022, WP-2.29); it reads the placed parts and changes nothing.
   */
  forEachTreeNear(
    point: Readonly<Vec3d>,
    reach: number,
    fn: (id: string, key: string, foot: Readonly<Vec3d>) => void,
  ): void {
    const ex = this.terrain.exaggerationUniform.value;
    const foot = new Vec3d();
    const at = point.clone().normalize();
    for (const [tileKey, tile] of this.tiles) {
      if (tile.crestOnly) continue;
      // Parts out of reach along the ground: their centers more than half a diagonal away.
      const r = tile.origin.length();
      if (Math.acos(Math.min(1, tile.origin.dot(at) / r)) * r > reach + TREE_PART_REACH) continue;
      for (const list of tile.lists) {
        const d = list.data;
        for (let i = 0, n = d.length / INSTANCE_FLOATS; i < n; i++) {
          const o = i * INSTANCE_FLOATS;
          const h = Math.max(d[o + 6]!, 0) * ex;
          foot.set(
            tile.origin.x + d[o]! + d[o + 3]! * h,
            tile.origin.y + d[o + 1]! + d[o + 4]! * h,
            tile.origin.z + d[o + 2]! + d[o + 5]! * h,
          );
          if (foot.distanceTo(point) <= reach) fn(`${tileKey}:${list.key}:${i}`, list.key, foot);
        }
      }
    }
  }

  /**
   * The trees placed whole for part (i, j) of a level-9 tile, for the obstacle records
   * (WP-2.119): null while they are not or are placed anew (the records keep theirs until then),
   * none with the layer off.
   */
  placed(tile: TileKey, i: number, j: number): PlacedTrees | null {
    if (!this.enabled) return NO_TREES;
    const key = `${tileKeyString(tile)}/${i}${j}`;
    const t = this.tiles.get(key);
    if (!t || this.old.has(key)) return null;
    return (t.placed ??= {
      origin: t.origin,
      lists: t.lists.map((l) => [l.key, l.data] as const),
      ...(this.grown && {
        grown: this.grown.shapes,
        shapes: new Map(t.lists.flatMap((l) => (l.own ? [[l.key, l.own] as const] : []))),
      }),
    });
  }

  /** A list's mesh trees: near, far and leafless meshes, each holding at most all its trees. */
  private listMeshes(tile: TreeTile, list: TreeList): (Mesh | null)[] {
    const count = list.data.length / INSTANCE_FLOATS;
    const out: (Mesh | null)[] = [];
    const bareId = BARE[list.kind];
    for (const lod of [0, 1, 2]) {
      // A grown tree is drawn by the grown forest while it has its leaves.
      if (list.own && lod < 2) {
        out.push(null);
        continue;
      }
      // Every tree draws whole near the eye (WP-2.50): no understory hides the trunks.
      const geo = this.geometries.get(lod === 2 ? (bareId ?? '') : `${list.kind}/whole/${lod}`);
      if (!geo || geo.position.length === 0) {
        out.push(null);
        continue;
      }
      const g = new InstancedBufferGeometry();
      g.setAttribute('position', new BufferAttribute(geo.position, 3));
      g.setAttribute('normal', new BufferAttribute(geo.normal, 3));
      g.setAttribute('color', new BufferAttribute(geo.color, 3));
      g.setAttribute('iBase', new InstancedBufferAttribute(new Float32Array(count * 3), 3));
      g.setAttribute('iUp', new InstancedBufferAttribute(new Float32Array(count * 3), 3));
      g.setAttribute('iParams', new InstancedBufferAttribute(new Float32Array(count * 4), 4));
      g.instanceCount = 0;
      const mesh = new Mesh(g, this.material);
      mesh.userData.lod = lod;
      mesh.userData.deciduous = DECIDUOUS.has(list.kind) && lod < 2 ? 1 : 0;
      const fall = FALL_HUE[list.kind] ?? [0.5, 1];
      mesh.userData.fallBase = fall[0];
      mesh.userData.fallSpread = fall[1];
      mesh.userData.triangles = geo.position.length / 9;
      mesh.userData.crownLuma = geo.crownLuma;
      mesh.userData.crownFill = geo.crownFill;
      mesh.userData.bark = BARK_OF[list.kind] ?? BARK.furrowed;
      mesh.userData.leafScale = list.kind === 'tree-shrub' ? 2 / SHRUB_CELL : 1;
      mesh.frustumCulled = false;
      mesh.visible = false;
      castShadows(mesh, 'trees');
      this.group.add(mesh);
      tile.meshes.push(mesh);
      out.push(mesh);
    }
    return out;
  }

  /**
   * A mesh of each sort the layer draws, of one tree at nothing's size, for whoever has their
   * pipelines made ahead (`WorldScene.drawAhead`); its own to drop.
   */
  sample(): Mesh[] {
    // The grown trees bring other materials: none is made twice.
    if (this.growing && !this.grown) return [];
    const id = [...this.geometries.keys()].find((k) => k.endsWith('/whole/0'));
    if (!id) return [];
    const tile = this.build({
      lists: new Map([[id.slice(0, -2), new Float32Array(INSTANCE_FLOATS)]]),
      origin: new Vec3d(),
      part: {},
    } as Partial<TreeInstances> as TreeInstances);
    const list = tile.lists[0]!;
    list.meshes = this.listMeshes(tile, list);
    for (const m of tile.meshes) m.removeFromParent();
    return [...tile.meshes, this.pages.sample(), ...(this.grown?.sample() ?? [])];
  }

  /** Drops a part's mesh trees (far behind the mesh band); its impostors stay. */
  private dropMeshes(tile: TreeTile): void {
    let any = false;
    for (const list of tile.lists) {
      if (!list.meshes) continue;
      for (const m of list.meshes) {
        if (!m) continue;
        dropMesh(m);
        any = true;
      }
      list.meshes = null;
    }
    if (any) tile.meshes = [];
  }

  private build(inst: TreeInstances): TreeTile {
    const lists: TreeList[] = [];
    let total = 0;
    for (const [key, data] of inst.lists) {
      const count = data.length / INSTANCE_FLOATS;
      if (count === 0) continue;
      const [kind] = key.split('/') as [TreeKind, TreeVariant];
      const own = this.grown?.has(kind) ? inst.shapes?.get(key) : undefined;
      lists.push({ key, kind, data, own, meshes: null });
      total += count;
    }
    return {
      meshes: [],
      lists,
      close: [],
      slot: null,
      total,
      origin: inst.origin,
      lastUsed: this.frame,
      usedAt: performance.now(),
      extent: instanceExtent([...inst.lists.values()], INSTANCE_FLOATS),
      compactedAt: null,
      seen: false,
      shown: false,
      nearest: Infinity,
      crestOnly: inst.part.crestOnly === true,
    };
  }

  /** A whole part cut down to its crests, as crest-only part `part` of `tile` (`crestTrees`). */
  private cut(whole: TreeTile, tile: TileKey, part: TreePart): TreeTile {
    return this.build(
      crestTrees({
        tile,
        part,
        origin: whole.origin,
        lists: new Map(whole.lists.map((l) => [l.key, l.data])),
        shapes: new Map(whole.lists.flatMap((l) => (l.own ? [[l.key, l.own] as const] : []))),
      }),
    );
  }

  /**
   * Sets the placement lattices (m). A change drops the placed trees, which replant
   * deterministically from their seeded streams as the tiles rebuild (WP-2.107, D-558).
   */
  setSpacing(crownSpacing: number, openSpacing: number): void {
    if (crownSpacing === this.crownSpacing && openSpacing === this.openSpacing) return;
    this.crownSpacing = crownSpacing;
    this.openSpacing = openSpacing;
    this.clear();
  }

  /**
   * The parts placed before what stands on them changed: drawn as they are until their new ones are
   * in, nearest first. Dropped at once, they left a gap, and the canopy shell in it.
   */
  private readonly old = new Set<string>();

  /** Places the trees of the tiles a walk added to the world reaches anew. */
  dropNear(walks: WalkTiles): void {
    this.drop((key) => walks.touchesKey(key, TREE_SPLIT));
  }

  /** Places the parts whose tiles `touched` names anew (a settlement's plan, its ground). */
  dropWhere(touched: (part: TileKey) => boolean): void {
    this.drop((key) => touched(partTile(key, TREE_SPLIT)));
  }

  private drop(touched: (key: string) => boolean): void {
    for (const key of this.building.keys()) if (touched(key)) this.building.delete(key);
    for (const key of this.tiles.keys()) if (touched(key)) this.old.add(key);
    this.wanted = null;
  }

  /** Lets go of a placed part that is no longer kept. */
  private letGo(key: string, tile: TreeTile): void {
    this.dispose(tile);
    this.tiles.delete(key);
    this.old.delete(key);
    if (!tile.crestOnly) this.wanted = null;
  }

  /** Drops all trees (world change). */
  clear(): void {
    this.building.clear();
    for (const tile of this.tiles.values()) this.dispose(tile);
    this.tiles.clear();
    this.old.clear();
    this.wanted = null;
  }

  dispose(): void;
  dispose(tile: TreeTile): void;
  dispose(tile?: TreeTile): void {
    if (!tile) {
      this.clear();
      this.pages.clear();
      this.material.dispose();
      this.impostorMaterial.dispose();
      this.atlas.color.dispose();
      this.atlas.normal.dispose();
      this.grown?.dispose();
      return;
    }
    for (const m of tile.meshes) dropMesh(m);
    if (tile.slot) this.pages.release(tile.slot);
    tile.slot = null;
  }
}

/**
 * Leafless in winter: each tree below its own threshold, the surface temperature the shaders
 * compute, takes its bare model. `seasonal` is the season's swing (1 the warmest), `offset` the
 * scene's temperature offset (°C).
 */
function leaflessAt(d: Float32Array, o: number, seasonal: number, offset: number): boolean {
  if (!(d[o + 9]! > 0)) return false;
  const hemisphere = Math.max(-1, Math.min(1, d[o + 4]! * 20));
  const t = d[o + 10]! + d[o + 11]! * seasonal * hemisphere + offset;
  const jitter = ((d[o + 8]! * 3.17) % 1) - 0.5;
  return t < LEAFLESS_T + 2 * LEAFLESS_JITTER * jitter;
}

/** Sets an instanced geometry's count and the ranges of its instance attributes to upload. */
function setCount(
  g: InstancedBufferGeometry,
  count: number,
  attributes: readonly (readonly [string, number])[],
): void {
  g.instanceCount = count;
  for (const [name, size] of attributes) {
    const a = g.getAttribute(name) as InstancedBufferAttribute;
    a.clearUpdateRanges();
    if (count > 0) {
      a.addUpdateRange(0, count * size);
      a.needsUpdate = true;
    }
  }
}
