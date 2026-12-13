/**
 * Instanced trees near the camera: the tree kit (decision
 * 147) standing on and in front of the canopy shell.
 *
 * - **Placement** per quarter of a level-9 tile (about 770 m), within `edgeRange` of the
 *   camera and below `maxAltitude`, deterministic from
 *   `rng(seed, "trees").fork(tileKey)`:
 *   - closed forest (density over the canopy threshold) on a jittered lattice
 *     of `CROWN_SPACING` m, so the crowns close. Each tree takes its stand
 *     (worldgen/canopy.ts): conifer stands grow fir and pine, broadleaf stands
 *     broadleaf, oak and birch; its top stands at the canopy height H there,
 *     the height the shell and the world use. Trees whose neighborhood is
 *     all closed forest draw only their crowns;
 *   - open land and the forest's fringe on a sparser lattice: shrubs, birch,
 *     broadleaf, oak or acacia by climate, more of them toward the forest edge.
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
import type { Node } from 'three/webgpu';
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
import {
  cubeFaceUvToDirection,
  directionToCubeFace,
  projectToCubeFace,
} from '../../../core/coords';
import { Biome } from '../../../world/biomes';
import { NO_SURFACE, RIVER_SEGMENT_FIELDS } from '../../../world/riverIndex';
import { naturalBank, waterDistance } from '../../common/water/naturalBanks';
import type { RiverIndex } from '../../../world/riverIndex';
import { FARMABLE_BIOMES } from '../../common/palette';
import type { InfraScene, RoadStretch } from '../infra/infraScene';
import { habitabilityAt } from '../../common/habitabilityTexture';
import { rng } from '../../../core/rng';
import type { WorldSeed } from '../../../core/rng';
import {
  MAX_TILE_LEVEL,
  tileForDirection,
  tileKey,
  tileKeyString,
  TILE_BORDER,
  TILE_STRIDE,
  TILE_TEXELS,
} from '../../../core/tiles';
import type { TileKey } from '../../../core/tiles';
import { Vec3d } from '../../../core/vec3d';
import {
  CANOPY_THRESHOLD,
  canopySeed,
  cellHash,
  edgeDraw,
  fieldAt,
  hashBits,
  hedgeShare,
  regionalTerm,
  coniferShare,
  EDGE_TREES,
  edgeRise,
  pineShare,
  canopyLumpAt,
  forestCover,
  standTop,
  treeStandAt,
  tropicalShare,
} from '../../../world/canopy';
import { earthElevation, LAPSE_RATE } from '../../../world/climate';
import { TREELINE_WARMEST_MONTH } from '../../../world/forest';
import { MAX_BAKED_LEVEL, NO_LAKE } from '../../../world/gpu/tileSynth';
import type { TileData } from '../../../world/gpu/tileSynth';
import type { ClimateTexture } from '../../common/climateTexture';
import { buildModel } from '../../common/models/builder';
import type { BuiltModel } from '../../common/models/builder';
import { MODEL_SPECS } from '../../common/models/library';
import type { PlanetLighting } from '../lighting/planetLighting';
import type { LandShading } from '../terrain/landShading';
import type { TerrainRenderer } from '../terrain/terrainRenderer';
import {
  forestDensityAt,
  lakeSampler,
  mapSample,
  surfaceSampler,
} from '../../common/terrain/tileMesh';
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
import { buildImpostorAtlas } from './impostors';
import type { ImpostorAtlas } from './impostors';
import { forestTierShare, ImpostorStyle, impostorMaterial, screenDither } from './impostorMaterial';
import { LUMA } from '../atmosphere/model';
import { PAINT_COVER, SHRUB_CELL } from '../ground/coverPaint';
import type { MeshOptions } from '../../common/terrain/tileMesh';
import { CROWN_RECEIVE, castShadows } from '../lighting/objectShadow';

type F = Node<'float'>;
type V3 = Node<'vec3'>;

/** Level of the tiles trees are placed per (about 1.5 km on the planet)... */
export const TREE_TILE_LEVEL = 9;
/** ...in TREE_SPLIT² parts each (about 770 m), so a part places within a frame's budget. */
export const TREE_SPLIT = 2;
/**
 * Crown lattice in closed forest (m): crowns are about 8–11 m wide, so they still close,
 * and with the placement's jitter bounded to the middle half of a global cell, adjacent
 * trunks never stand closer than half the lattice — lanes a walker can follow once the
 * trees block (WP-2.107, D-556). The cube face's warp compresses or stretches the realized
 * spacing by up to a factor of 1.4 either way. It is the default of the placement's
 * `crownSpacing` option, which the app's forest control tunes live (D-558).
 */
export const CROWN_SPACING = 11;
/** Lattice of open-land and fringe trees (m), global like the crown lattice; the default
 * of the placement's `openSpacing` option (D-558). */
export const OPEN_SPACING = 18;
/**
 * The clearance (m, nominal) an open-land tree keeps from any place the crown lattice may
 * put one (WP-2.107, D-556): the two lattices are independent, so without it a fringe or
 * glade tree could stand in the "hole" between crown sites, about a fifth of the crown
 * spacing from a trunk — a squeeze in every forest edge. Gated to near-forest ground, so
 * open country keeps its trees.
 */
export const CROWN_CLEARANCE = 3;
/**
 * Groves in the open (D-298): value noise of `cell` m, mapped from `from` to `to` to 0..1 (between
 * groves, in one); the open lattice keeps `within` times its trees in a grove and `between`
 * times between, and each tree in a grove gathers up to `members` more of its kind, `near` m off.
 */
export const GROVE = {
  cell: 90,
  from: 0.05,
  to: 0.4,
  within: 2,
  between: 0.25,
  members: 4,
  near: [4, 9] as const,
} as const;
const SEED_GROVE = 0x3a91c7;
/**
 * Trees shorten toward the treeline (WP-2.60, D-302, P-038: the forest thins and its trees
 * shorten over the last hundred or two meters): full size where the site's warmest month
 * reaches TREE_SIZE_WARM (°C), TREE_SIZE_AT_LINE of it at the line's 10 °C
 * (`TREELINE_WARMEST_MONTH`), between by a smooth step.
 */
const TREE_SIZE_WARM = 16;
const TREE_SIZE_AT_LINE = 0.55;
export const treelineSize = (warmest: number): number =>
  TREE_SIZE_AT_LINE +
  (1 - TREE_SIZE_AT_LINE) * smooth(TREELINE_WARMEST_MONTH, TREE_SIZE_WARM, warmest);
/** Half the distance (m) over which the placement takes the ground's slope for the cover. */
const SLOPE_STEP = 24;
/** Hedgerows: lattice (m), half-width of the band along a field boundary (m), share of trees. */
export const HEDGE_SPACING = 3.5;
export const HEDGE_HALF_WIDTH = 1.6;
export const HEDGE_TREES = 0.1;
/**
 * Tree rows along roads: spacing (m), the share of road length with rows by class, and the
 * runs (m) the choice is made over, so an avenue starts and stops along a road rather than
 * lining all of it (Niklas, 2026-11-30).
 */
export const ROW_SPACING = 11;
export const ROW_SHARE = [0.2, 0.3];
export const ROW_RUN = 500;
/**
 * Woods along rivers: spacing along the bank (m), the rows out from the
 * bank and their chance of a tree, and how far beyond the water the first row stands (m).
 */
export const GALLERY_SPACING = 7;
export const GALLERY_ROWS = [0.85, 0.6, 0.35, 0.15];
export const GALLERY_ROW_WIDTH = 7;
export const GALLERY_BANK = 3;
/** Trees keep this far from the drawn water's edge (m). */
export const TREE_WATER_MARGIN = 1.5;
/** Landmark trees: the chance of one in each part of open land (about 770 m). */
export const LANDMARK_SHARE = 0.3;
const SEED_GALLERY = 0x2f7d61;
/** Biomes above the tree line or without trees: no woods along rivers, no landmarks. */
const TREELESS = new Set<number>([
  Biome.IceSheet,
  Biome.Tundra,
  Biome.Alpine,
  Biome.ColdDesert,
  Biome.RockyDesert,
  Biome.RedRockDesert,
  Biome.FogDesert,
]);
const SEED_LANDMARK = 0x59c3a8;
export const SEED_ROW = 0x4ac215;
/** Level whose surface the trees stand on: the finest mesh's (WP-2.14c). */
const GROUND_LEVEL = MAX_TILE_LEVEL;
/** How far around a tree its neighborhood must be closed forest for a crown-only tree (m). */
const INTERIOR_REACH = 11;

/** The kit's types, each with a whole and, where it has a trunk, a crown-only variant. */
export const TREE_KINDS = [
  'tree-fir',
  'tree-pine',
  'tree-oak',
  'tree-broadleaf',
  'tree-birch',
  'tree-poplar',
  'tree-acacia',
  'tree-shrub',
  'tree-dead',
] as const;
export type TreeKind = (typeof TREE_KINDS)[number];
export type TreeVariant = 'whole' | 'crown';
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

/**
 * Floats per placed tree: base xyz, up xyz, raw height, scale, angle, shade
 * (the GPU_FLOATS uploaded per instance), then the annual mean temperature at
 * the tree (°C) and the seasonal half-range (K), for the leafless swap, and its crest height
 * (m: its ground over the mean of its surroundings `CREST_REACH` m out; WP-2.50, D-279).
 */
export const INSTANCE_FLOATS = 13;
export const GPU_FLOATS = 10;
/** How far out the ground round a tree is sampled for its crest height (m). */
export const CREST_REACH = 300;
/** A crest-only part (the outer ring, WP-2.50) keeps trees of at least this crest height (m). */
export const CREST_PLACE = 6;

/** Half a part's diagonal and more (m): how far a part's trees stand from its center. */
const TREE_PART_REACH = 600;

/**
 * A part of a tile: column `i`, row `j` of TREE_SPLIT². `crestOnly` places only the trees of
 * the closed forest and the open land whose crest height reaches CREST_PLACE (the outer ring of
 * the impostor tier, D-279): the same trees, with the same draws, as the whole part's.
 */
export interface TreePart {
  i: number;
  j: number;
  crestOnly?: boolean;
}

/** Instances of one tile part, by `kind/variant`. */
export interface TreeInstances {
  tile: TileKey;
  part: TreePart;
  origin: Vec3d;
  lists: Map<string, Float32Array>;
}

/** What placement needs beyond the tile's data. */
export interface TreeContext {
  /** Climate at a direction: (sea-level °C, half-range K, moisture, valley floor m). */
  climate: (d: Readonly<Vec3d>, out: Float32Array) => Float32Array;
  /** Directions where no tree may stand (towns, pads, roads), widened by `extra` m. */
  clear?: (d: Readonly<Vec3d>, extra?: number) => boolean;
  /** The world graph's habitability 0..1 at a direction: hedges grow on farmland. */
  habitability?: (d: Readonly<Vec3d>) => number;
  /** Road stretches through a level-9 tile (by key string): rows of trees. */
  roads?: (tile: string) => readonly RoadStretch[];
  /** A fixed share of hedged field boundaries in place of the climate's (previews, the GUI). */
  hedgeShare?: number;
  /** River stretches near a level-9 tile: woods along their banks. */
  rivers?: (tile: TileKey) => readonly RiverStretch[];
}

/** A stretch of river for the woods along it. */
export interface RiverStretch {
  /** Unit directions of its ends. */
  a: Vec3d;
  b: Vec3d;
  /** Width of the water (m), the mean of its ends'. */
  width: number;
  /** The segment's index, for its draws. */
  id: number;
  /** The widths (m) and the water surfaces (m; above `NO_SURFACE / 2` none) at its ends. */
  widthA?: number;
  widthB?: number;
  surfaceA?: number;
  surfaceB?: number;
}

/** Bilinear forest density (0..1) at fractional sample coordinates of a data tile. */
function forestAt(data: TileData, fx: number, fy: number): number {
  return forestDensityAt(data, fx, fy);
}

/** Bilinear raw height (m) at fractional sample coordinates of a data tile. */
function bakeHeightAt(data: TileData, fx: number, fy: number): number {
  const lo = -TILE_BORDER;
  const hi = TILE_TEXELS + TILE_BORDER;
  const x = Math.min(hi, Math.max(lo, fx));
  const y = Math.min(hi, Math.max(lo, fy));
  const x0 = Math.min(hi - 1, Math.floor(x));
  const y0 = Math.min(hi - 1, Math.floor(y));
  const tx = x - x0;
  const ty = y - y0;
  const h = data.height;
  const i = (y0 + TILE_BORDER) * TILE_STRIDE + x0 + TILE_BORDER;
  return (
    (h[i]! * (1 - tx) + h[i + 1]! * tx) * (1 - ty) +
    (h[i + TILE_STRIDE]! * (1 - tx) + h[i + TILE_STRIDE + 1]! * tx) * ty
  );
}

/** The level-6 data tile that holds `t`'s samples. */
export function treeDataTile(t: TileKey): TileKey {
  const s = t.level - MAX_BAKED_LEVEL;
  return tileKey(t.face, MAX_BAKED_LEVEL, t.x >> s, t.y >> s);
}

/** Height of each kit model (m), for scaling a tree's top to the canopy height. */
const MODEL_HEIGHT = new Map<TreeKind, number>();
function modelHeight(kind: TreeKind): number {
  let h = MODEL_HEIGHT.get(kind);
  if (h === undefined) {
    h = buildModel(MODEL_SPECS[kind]!, { noAo: true }).bounds.max[1];
    MODEL_HEIGHT.set(kind, h);
  }
  return h;
}

/** Places the trees of part `part` of level-9 tile `t`, deterministically. Pure: no GPU. */
export function placeTrees(
  t: TileKey,
  data: TileData,
  opts: MeshOptions,
  seed: WorldSeed,
  ctx: TreeContext,
  part: TreePart = { i: 0, j: 0 },
): TreeInstances {
  const it = treePlacer(t, data, opts, seed, ctx, part);
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}

/**
 * `placeTrees` a lattice row at a time: yields after each row, so a caller can
 * spread a part's placement over frames (a dense part takes tens of
 * milliseconds); returns the instances.
 */
export function* treePlacer(
  t: TileKey,
  data: TileData,
  opts: MeshOptions,
  seed: WorldSeed,
  ctx: TreeContext,
  part: TreePart = { i: 0, j: 0 },
): Generator<void, TreeInstances, void> {
  const R = opts.radius;
  const size = TILE_TEXELS * (1 << t.level);
  const sampleM = ((Math.PI / 2) * R) / size;
  // The placement lattices: the options override, the constants default (WP-2.107, D-558).
  const crownSpacing = opts.crownSpacing ?? CROWN_SPACING;
  const openSpacing = opts.openSpacing ?? OPEN_SPACING;
  const ground = surfaceSampler(t, GROUND_LEVEL, data, opts);
  const lake = lakeSampler(t, data);
  const cSeed = canopySeed(seed);
  const r = rng(seed, 'trees').fork(`${tileKeyString(t)}/${part.i}${part.j}`);
  // The part's sample range [x0, x0 + span) × [y0, y0 + span).
  const span = TILE_TEXELS / TREE_SPLIT;
  const x0 = part.i * span;
  const y0 = part.j * span;
  const origin = cubeFaceUvToDirection(
    t.face,
    (t.x * TILE_TEXELS + x0 + span / 2) / size,
    (t.y * TILE_TEXELS + y0 + span / 2) / size,
  ).scale(R);
  const out = new Map<string, number[]>();
  const d = new Vec3d();
  const climate = new Float32Array(4);
  const reach = INTERIOR_REACH / sampleM;
  const density = (sx: number, sy: number) => {
    const [fx, fy] = mapSample(t, data.key, sx, sy);
    return forestAt(data, fx, fy);
  };
  /** The bake's raw height, bilinear, at sample (sx, sy). */
  const heightAt = (sx: number, sy: number) => {
    const [fx, fy] = mapSample(t, data.key, sx, sy);
    return bakeHeightAt(data, fx, fy);
  };
  const crestStep = CREST_REACH / sampleM;
  const RING = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [
    Math.cos((k * Math.PI) / 4) * crestStep,
    Math.sin((k * Math.PI) / 4) * crestStep,
  ]);
  /** Crest height at sample (sx, sy): its ground over the mean of a ring CREST_REACH m out. */
  const crestAt = (sx: number, sy: number) => {
    let sum = 0;
    for (const [dx, dy] of RING) sum += heightAt(sx + dx!, sy + dy!);
    return heightAt(sx, sy) - sum / 8;
  };
  const crestOnly = part.crestOnly === true;
  let crest = 0;
  // The crown lattice's step (m to samples) and the part's face-wide sample phase: the
  // lattice's cells are global, each part placing those whose indices round into its span.
  const step = crownSpacing / sampleM;
  const phaseU = t.x * TILE_TEXELS + x0;
  const phaseV = t.y * TILE_TEXELS + y0;

  /** The biome at the data sample nearest (sx, sy). */
  const biomeAt = (sx: number, sy: number): number => {
    const [fx, fy] = mapSample(t, data.key, sx, sy);
    const x = Math.min(TILE_TEXELS + TILE_BORDER, Math.max(-TILE_BORDER, Math.round(fx)));
    const y = Math.min(TILE_TEXELS + TILE_BORDER, Math.max(-TILE_BORDER, Math.round(fy)));
    return data.material[(y + TILE_BORDER) * TILE_STRIDE + x + TILE_BORDER]! & 0xff;
  };
  const scratch = new Vec3d();
  /** The direction of sample (sx, sy), in a scratch vector. */
  const scratchDir = (sx: number, sy: number): Vec3d =>
    cubeFaceUvToDirection(
      t.face,
      (t.x * TILE_TEXELS + sx) / size,
      (t.y * TILE_TEXELS + sy) / size,
      scratch,
    );

  const coverDir = new Vec3d();
  /**
   * The forest's cover at sample (sx, sy) (D-296, D-297): the map's density through the
   * clearings and the steep ground, the slope from the bake's heights SLOPE_STEP m either side.
   */
  const coverAt = (sx: number, sy: number): number => {
    const f = density(sx, sy);
    if (f <= 0) return 0;
    const k = SLOPE_STEP / sampleM;
    const gx = (heightAt(sx + k, sy) - heightAt(sx - k, sy)) / (2 * SLOPE_STEP);
    const gy = (heightAt(sx, sy + k) - heightAt(sx, sy - k)) / (2 * SLOPE_STEP);
    cubeFaceUvToDirection(
      t.face,
      (t.x * TILE_TEXELS + sx) / size,
      (t.y * TILE_TEXELS + sy) / size,
      coverDir,
    );
    return forestCover(
      coverDir.x * R,
      coverDir.y * R,
      coverDir.z * R,
      f,
      Math.hypot(gx, gy),
      cSeed,
    );
  };
  /** Groves in the open (D-298): 0 between them, 1 inside, at sea-level point `p`. */
  const groveAt = (sx: number, sy: number): number => {
    const q = scratchDir(sx, sy);
    const n = canopyLumpAt(q.x * R, q.y * R, q.z * R, GROVE.cell, cSeed ^ SEED_GROVE);
    return smooth(GROVE.from, GROVE.to, n);
  };
  /**
   * How far (m, nominal) a site stands from the nearest place the crown lattice may put a
   * tree: the lattice's cells are global (phaseU, phaseV), each tree within the middle half
   * of its cell, so the nearest possible position is the nearest cell's jittered region.
   * The realized distance follows the face's warp.
   */
  const crownGap = (sx: number, sy: number): number => {
    const gapOf = (f: number): number => {
      const k = Math.round(f);
      const d = Math.abs(f - k);
      return d <= 0.25 ? 0.25 - d : 0;
    };
    return (
      Math.hypot(gapOf((t.x * TILE_TEXELS + sx) / step), gapOf((t.y * TILE_TEXELS + sy) / step)) *
      sampleM
    );
  };

  // River stretches near the tile: woods along them (below), and every tree keeps out of
  // the water the shader draws, natural banks included.
  const stretches = ctx.rivers?.(t) ?? [];
  /** Ground direction and raw height at sample (sx, sy), or null in water, a lake or a clearing. */
  const site = (sx: number, sy: number): number | null => {
    cubeFaceUvToDirection(
      t.face,
      (t.x * TILE_TEXELS + sx) / size,
      (t.y * TILE_TEXELS + sy) / size,
      d,
    );
    const h = ground(sx, sy, d);
    const level = lake(sx, sy);
    if (h <= 0 || (level > NO_LAKE / 2 && level > h)) return null;
    if (ctx.clear?.(d)) return null;
    if (stretches.length > 0 && waterDistance(stretches, d, h, R) < TREE_WATER_MARGIN) return null;
    return h;
  };
  let meanT = 0;
  let warmestT = 0;
  /** Climate at the current site: sets the annual mean `meanT` and the warmest month
   * `warmestT` (°C) there. */
  const climateHere = (h: number) => {
    ctx.climate(d, climate);
    meanT = climate[0]! - earthElevation(h, climate[3]!, opts.reliefScale) * LAPSE_RATE;
    warmestT = meanT + climate[1]!;
  };
  const push = (
    kind: TreeKind,
    variant: TreeVariant,
    h: number,
    scale: number,
    angle: number,
    shade: number,
  ) => {
    const key = `${kind}/${variant}`;
    let list = out.get(key);
    if (!list) out.set(key, (list = []));
    list.push(
      d.x * R - origin.x,
      d.y * R - origin.y,
      d.z * R - origin.z,
      d.x,
      d.y,
      d.z,
      h,
      scale,
      angle,
      shade,
      meanT,
      climate[1]!,
      crest,
    );
  };
  /**
   * A tree of a stand: a conifer by its draw `kindPick` against the stand's share of conifers
   * (D-295), its species by `pick` and the temperature.
   */
  const standTree = (
    stand: { coniferFrac: number },
    tropical: number,
    pick: number,
    kindPick: number,
  ): TreeKind =>
    kindPick < stand.coniferFrac
      ? pick < pineShare(meanT)
        ? 'tree-pine'
        : 'tree-fir'
      : pick < 0.45 || tropical > 0.5
        ? 'tree-broadleaf'
        : pick < 0.8
          ? 'tree-oak'
          : 'tree-birch';

  // Closed forest: a crown lattice, each tree at its stand's canopy top. The lattice is
  // global — each part places the cells whose indices round into its span, face-wide — so
  // one lattice runs over the whole planet and the seams between parts and tiles are
  // invisible to it (WP-2.107, D-556).
  const baseU = Math.round(phaseU / step);
  const baseV = Math.round(phaseV / step);
  // The face's edge clamps the lattice exactly: the last cell placed is the last whose
  // jitter region (the middle half of the cell) lies wholly inside the face, so no tree
  // extrapolates onto the neighbor face, where that face's lattice places its own.
  const faceLast = Math.floor(size / step - 0.75);
  const cells = Math.min(Math.round((phaseU + span) / step), faceLast + 1) - baseU;
  const cellsV = Math.min(Math.round((phaseV + span) / step), faceLast + 1) - baseV;
  for (let b = 0; b < cellsV; b++) {
    for (let a = 0; a < cells; a++) {
      // Draw every value for every candidate, so results never depend on rejections.
      const jx = r.nextFloat();
      const jy = r.nextFloat();
      const pick = r.nextFloat();
      const size01 = r.nextFloat();
      const angle = r.range(0, 2 * Math.PI);
      const tone = r.range(0.9, 1.1);
      const standPick = r.nextFloat();
      const kindPick = r.nextFloat();
      // The jitter keeps to the middle half of the cell, so adjacent trunks never stand
      // closer than half the lattice, across parts and tiles alike: lanes between the
      // trunks for the walker once the trees block (P-041, WP-2.107, D-556).
      const sx = (baseU + a + 0.25 + 0.5 * jx) * step - t.x * TILE_TEXELS;
      const sy = (baseV + b + 0.25 + 0.5 * jy) * step - t.y * TILE_TEXELS;
      const f = coverAt(sx, sy);
      if (f < CANOPY_THRESHOLD) continue;
      crest = crestAt(sx, sy);
      if (crestOnly && crest < CREST_PLACE) continue;
      const h = site(sx, sy);
      if (h === null) continue;
      climateHere(h);
      const tropical = tropicalShare(meanT);
      // Near a border, the tree may belong to the stand across it (D-294).
      const stand = treeStandAt(
        d.x * R,
        d.y * R,
        d.z * R,
        coniferShare(meanT),
        tropical,
        cSeed,
        standPick,
      );
      // Trees at the edge stand lower, growing to the stand's height inside; toward the
      // treeline they shorten (WP-2.60, D-302).
      const top =
        standTop(stand, d.x * R, d.y * R, d.z * R, cSeed) *
        (EDGE_TREES + (1 - EDGE_TREES) * edgeRise(f)) *
        (0.85 + 0.25 * size01) *
        treelineSize(warmestT);
      const kind = standTree(stand, tropical, pick, kindPick);
      // Inside a stand, crowns only; at its edge, along a road lane or by a town, whole
      // trees: their trunks show where the shell slopes down.
      const interior =
        density(sx + reach, sy) >= CANOPY_THRESHOLD &&
        density(sx - reach, sy) >= CANOPY_THRESHOLD &&
        density(sx, sy + reach) >= CANOPY_THRESHOLD &&
        density(sx, sy - reach) >= CANOPY_THRESHOLD &&
        !ctx.clear?.(d, INTERIOR_REACH);
      push(
        kind,
        interior ? 'crown' : 'whole',
        h,
        top / modelHeight(kind),
        angle,
        // Tropical trees keep their leaves: a negative shade marks them evergreen.
        stand.shade * tone * (tropical > 0.5 ? -1 : 1),
      );
    }
    yield;
  }

  // Open land and the fringe: trees and shrubs, more toward the forest, gathered in groves in
  // the open (D-298). The lattice is global, as the crown lattice is (WP-2.107, D-556).
  const openStep = openSpacing / sampleM;
  const openBaseU = Math.round(phaseU / openStep);
  const openBaseV = Math.round(phaseV / openStep);
  // The same exact clamp at the face's edge, for this lattice's wider jitter (the middle
  // 80% of the cell).
  const openFaceLast = Math.floor(size / openStep - 0.9);
  const openCells = Math.min(Math.round((phaseU + span) / openStep), openFaceLast + 1) - openBaseU;
  const openCellsV = Math.min(Math.round((phaseV + span) / openStep), openFaceLast + 1) - openBaseV;
  const groveSeed = (cSeed ^ SEED_GROVE) >>> 0;
  for (let b = 0; b < openCellsV; b++) {
    for (let a = 0; a < openCells; a++) {
      const jx = r.nextFloat();
      const jy = r.nextFloat();
      const keep = r.nextFloat();
      const pick = r.nextFloat();
      const scale = r.range(0.8, 1.25);
      const angle = r.range(0, 2 * Math.PI);
      const tone = r.range(0.88, 1.12);
      const standPick = r.nextFloat();
      const kindPick = r.nextFloat();
      // Jitter over the middle 80% of the cell, so adjacent open-land trees keep at least a
      // fifth of the lattice apart, across parts and tiles alike: none touch, on the fringe
      // least of all (WP-2.107, D-556).
      const sx = (openBaseU + a + 0.1 + 0.8 * jx) * openStep - t.x * TILE_TEXELS;
      const sy = (openBaseV + b + 0.1 + 0.8 * jy) * openStep - t.y * TILE_TEXELS;
      const f = coverAt(sx, sy);
      if (f >= CANOPY_THRESHOLD || f < 0.03) continue;
      // The fringe (within 0.15 of the threshold) is half full; open land by its density,
      // many trees in the groves and few between them.
      const fringe = smooth(CANOPY_THRESHOLD - 0.15, CANOPY_THRESHOLD, f);
      const grove = groveAt(sx, sy);
      const open = Math.min(
        0.95,
        0.35 * f * (GROVE.between + (GROVE.within - GROVE.between) * grove),
      );
      if (keep >= 0.5 * fringe + open * (1 - fringe)) continue;
      // Near the forest (the site's own cover past a quarter below the threshold), the tree
      // keeps its clearance from the crown lattice, so the fringe's lanes run to the
      // forest's edge and a glade's rim has no squeeze between its trees and the forest's
      // (WP-2.107, D-556).
      if (f > CANOPY_THRESHOLD - 0.25 && crownGap(sx, sy) < CROWN_CLEARANCE) continue;
      crest = crestAt(sx, sy);
      if (crestOnly && crest < CREST_PLACE) continue;
      const h = site(sx, sy);
      if (h === null) continue;
      climateHere(h);
      const moisture = climate[2]!;
      const conifers = coniferShare(meanT);
      // Toward the treeline the open land's trees shorten too (WP-2.60, D-302).
      const size = scale * treelineSize(warmestT);
      if (fringe > 0.25 && pick >= 0.3) {
        // The fringe takes after the forest beside it: the stand's kinds, lower.
        const tropical = tropicalShare(meanT);
        const stand = treeStandAt(d.x * R, d.y * R, d.z * R, conifers, tropical, cSeed, standPick);
        const kind = standTree(stand, tropical, (pick - 0.3) / 0.7, kindPick);
        const top =
          stand.height *
          EDGE_TREES *
          (0.75 + (0.35 * (scale - 0.8)) / 0.45) *
          treelineSize(warmestT);
        const evergreen = tropical > 0.5 ? -1 : 1;
        push(kind, 'whole', h, top / modelHeight(kind), angle, stand.shade * tone * evergreen);
        continue;
      }
      let kind: TreeKind;
      const biome = biomeAt(sx, sy);
      if (pick < 0.4) kind = 'tree-shrub';
      // Acacias in savanna only, not before other forest.
      else if (biome === Biome.Savanna)
        kind = pick < 0.95 || f > 0.15 ? 'tree-acacia' : 'tree-dead';
      else if (meanT > 18 && moisture < 0.3) kind = 'tree-shrub';
      // The cold is all conifer: firs and shrubs, no birch.
      else if (conifers > 0.9) kind = 'tree-fir';
      else if (conifers > 0.5) kind = pick < 0.75 ? 'tree-fir' : 'tree-birch';
      else kind = pick < 0.6 ? 'tree-birch' : pick < 0.85 ? 'tree-broadleaf' : 'tree-oak';
      const evergreen = tropicalShare(meanT) > 0.5 ? -1 : 1;
      push(kind, 'whole', h, size, angle, tone * evergreen);
      // A tree in a grove gathers a few more of its kind round it, a few meters off, drawn
      // from a hash of its lattice cell so a crest-only part places the same ones (D-298).
      const gx = (t.x * TREE_SPLIT + part.i) * 64 + a;
      const gy = (t.y * TREE_SPLIT + part.j) * 64 + b;
      const head = cellHash(gx, gy, t.face, groveSeed);
      const members = Math.round(grove * GROVE.members * hashBits(head, 0));
      for (let m = 1; m <= members; m++) {
        const hm = cellHash(gx, gy, t.face + 8 * m, groveSeed);
        const turn = 2 * Math.PI * hashBits(hm, 0);
        const dist = (GROVE.near[0] + (GROVE.near[1] - GROVE.near[0]) * hashBits(hm, 10)) / sampleM;
        const mx = sx + Math.cos(turn) * dist;
        const my = sy + Math.sin(turn) * dist;
        if (mx < x0 || my < y0 || mx >= x0 + span || my >= y0 + span) continue;
        // A member keeps the crown lattice's clearance too, on the host's near-forest gate.
        if (f > CANOPY_THRESHOLD - 0.25 && crownGap(mx, my) < CROWN_CLEARANCE) continue;
        const mh = site(mx, my);
        if (mh === null) continue;
        push(
          kind,
          'whole',
          mh,
          size * (0.7 + 0.45 * hashBits(hm, 20)),
          2 * Math.PI * hashBits(hm, 5),
          tone * (0.94 + 0.12 * hashBits(hm, 15)) * evergreen,
        );
      }
    }
    yield;
  }

  // Hedgerows: along the boundaries of the fields the terrain paints, on a
  // jittered lattice, in the share of boundaries the climate and the region hedge. Parts
  // without settled, farmable land or without hedges skip the lattice.
  const hedgeIndex = (sx: number, sy: number): number => {
    cubeFaceUvToDirection(
      t.face,
      (t.x * TILE_TEXELS + sx) / size,
      (t.y * TILE_TEXELS + sy) / size,
      d,
    );
    if ((ctx.habitability?.(d) ?? 0) < 0.3) return 0;
    if (ctx.hedgeShare !== undefined) return ctx.hedgeShare;
    ctx.climate(d, climate);
    return hedgeShare(
      climate[1]!,
      climate[2]!,
      climate[0]! -
        earthElevation(Math.max(0, climate[3]!), climate[3]!, opts.reliefScale) * LAPSE_RATE,
      0.05,
      regionalTerm(d.x * R, d.y * R, d.z * R, cSeed),
    );
  };
  // A crest-only part ends here: hedges, rows, woods along rivers and landmarks stand low.
  if (crestOnly) {
    const lists = new Map<string, Float32Array>();
    for (const [k, v] of out) lists.set(k, Float32Array.from(v));
    return { tile: t, part, origin, lists };
  }
  const probes = [0.15, 0.5, 0.85].flatMap((u) =>
    [0.15, 0.5, 0.85].map((v) => hedgeIndex(x0 + u * span, y0 + v * span)),
  );
  if (ctx.habitability && Math.max(...probes) > 0) {
    const hedgeStep = HEDGE_SPACING / sampleM;
    const hedgeCells = Math.ceil(span / hedgeStep);
    for (let b = 0; b < hedgeCells; b++) {
      for (let a = 0; a < hedgeCells; a++) {
        const jx = r.nextFloat();
        const jy = r.nextFloat();
        const pick = r.nextFloat();
        const size01 = r.nextFloat();
        const angle = r.range(0, 2 * Math.PI);
        const tone = r.range(0.88, 1.12);
        const sx = x0 + (a + jx) * hedgeStep;
        const sy = y0 + (b + jy) * hedgeStep;
        if (sx >= x0 + span || sy >= y0 + span) continue;
        cubeFaceUvToDirection(
          t.face,
          (t.x * TILE_TEXELS + sx) / size,
          (t.y * TILE_TEXELS + sy) / size,
          d,
        );
        const field = fieldAt(d.x * R, d.y * R, d.z * R, cSeed);
        if (field.edge > HEDGE_HALF_WIDTH) continue;
        if (density(sx, sy) >= CANOPY_THRESHOLD - 0.1) continue;
        if (!FARMABLE_BIOMES.has(biomeAt(sx, sy))) continue;
        const hab = ctx.habitability(d);
        if (hab < 0.35) continue;
        crest = crestAt(sx, sy);
        const h = site(sx, sy);
        if (h === null) continue;
        climateHere(h);
        // Farmland is flat lowland: about 7° and 1.5 km at most.
        const step1 = 1;
        const hx = ground(sx + step1, sy, scratchDir(sx + step1, sy));
        const hy = ground(sx, sy + step1, scratchDir(sx, sy + step1));
        cubeFaceUvToDirection(
          t.face,
          (t.x * TILE_TEXELS + sx) / size,
          (t.y * TILE_TEXELS + sy) / size,
          d,
        );
        const slope = Math.hypot(hx - h, hy - h) / (step1 * sampleM);
        if (slope > 0.12) continue;
        if (earthElevation(h, climate[3]!, opts.reliefScale) > 1500) continue;
        const share =
          ctx.hedgeShare ??
          hedgeShare(
            climate[1]!,
            climate[2]!,
            meanT,
            slope,
            regionalTerm(d.x * R, d.y * R, d.z * R, cSeed),
          );
        if (edgeDraw(field.cell, field.cell2, cSeed) >= share) continue;
        const tropical = tropicalShare(meanT);
        const evergreen = tropical > 0.5 ? -1 : 1;
        if (pick < HEDGE_TREES) {
          // A tree standing out of the hedge: oak, broadleaf, birch; firs in the cold.
          const conifers = coniferShare(meanT);
          const k = pick / HEDGE_TREES;
          const kind: TreeKind =
            conifers > 0.9
              ? 'tree-fir'
              : k < 0.5
                ? 'tree-oak'
                : k < 0.8
                  ? 'tree-broadleaf'
                  : 'tree-birch';
          push(kind, 'whole', h, 0.6 + 0.4 * size01, angle, tone * evergreen);
        } else {
          push('tree-shrub', 'whole', h, 1.2 + 0.5 * size01, angle, tone * evergreen);
        }
      }
      yield;
    }
  }

  // Rows of trees along roads: a share of each road's runs, on one side or both, just
  // outside the road's clearing, poplars in temperate land, birches in the cold.
  for (const st of ctx.roads?.(tileKeyString(t)) ?? []) {
    const roadHash = cellHash(st.road, Math.floor(st.along / ROW_RUN), 0, cSeed ^ SEED_ROW);
    if (hashBits(roadHash, 0) >= ROW_SHARE[st.roadClass]!) continue;
    const length = st.a.distanceTo(st.b) * R;
    const sides = hashBits(roadHash, 10) < 0.5 ? [1, -1] : [hashBits(roadHash, 10) < 0.75 ? 1 : -1];
    const first = Math.ceil(st.along / ROW_SPACING);
    const last = Math.floor((st.along + length) / ROW_SPACING);
    const ab = st.b.clone().sub(st.a);
    for (let k = first; k <= last; k++) {
      const u = (k * ROW_SPACING - st.along) / Math.max(length, 1e-6);
      const on = st.a
        .clone()
        .scale(1 - u)
        .addScaled(st.b, u)
        .normalize();
      const across = on.clone().cross(ab).normalize();
      for (const side of sides) {
        const draw = cellHash(st.road, k, side, cSeed ^ SEED_ROW);
        const p = on
          .clone()
          .addScaled(across, (side * (st.clearing + 2.5)) / R)
          .normalize();
        const uv = projectToCubeFace(p, t.face);
        const sx = uv.u * size - t.x * TILE_TEXELS;
        const sy = uv.v * size - t.y * TILE_TEXELS;
        if (!(sx >= x0 && sx < x0 + span && sy >= y0 && sy < y0 + span)) continue;
        if (density(sx, sy) >= CANOPY_THRESHOLD - 0.1) continue;
        // A few gaps: field gates and lanes.
        if (hashBits(draw, 0) < 0.08) continue;
        crest = crestAt(sx, sy);
        const h = site(sx, sy);
        if (h === null) continue;
        climateHere(h);
        // No rows in arid land; dry farmland keeps its lines of poplars.
        if (climate[2]! < 0.12) continue;
        const tropical = tropicalShare(meanT);
        const kind: TreeKind =
          tropical > 0.5 || meanT > 18
            ? 'tree-broadleaf'
            : coniferShare(meanT) > 0.6
              ? 'tree-birch'
              : hashBits(roadHash, 20) < 0.65
                ? 'tree-poplar'
                : 'tree-broadleaf';
        const scale = 0.9 + 0.25 * hashBits(draw, 10);
        push(
          kind,
          'whole',
          h,
          scale,
          hashBits(draw, 20) * 2 * Math.PI,
          (0.9 + 0.2 * hashBits(draw, 5)) * (tropical > 0.5 ? -1 : 1),
        );
      }
    }
    yield;
  }

  // Woods along rivers and streams: rows of trees out from each bank, the
  // nearest row nearly full, the outer ones thinning; in open land below the tree line
  // only (forest is already there). Willow-like broadleaf, poplar and birch in temperate
  // land, firs with a few birches in the cold, broadleaf (evergreen) in the tropics and in
  // hot, dry land, where the gallery may be the only trees.
  for (const st of stretches) {
    const length = st.a.distanceTo(st.b) * R;
    if (length < 1) continue;
    const ab = st.b.clone().sub(st.a);
    const across = st.a.clone().cross(ab).normalize();
    const steps = Math.floor(length / GALLERY_SPACING);
    for (let k = 0; k <= steps; k++) {
      for (const side of [1, -1]) {
        for (let row = 0; row < GALLERY_ROWS.length; row++) {
          const draw = cellHash(st.id, k, side * 8 + row, cSeed ^ SEED_GALLERY);
          if (hashBits(draw, 0) >= GALLERY_ROWS[row]!) continue;
          const u = (k + hashBits(draw, 10) * 0.8) / Math.max(steps + 1, 1);
          const on = st.a
            .clone()
            .scale(1 - u)
            .addScaled(st.b, u)
            .normalize();
          // Rows out from the drawn bank, which the shader moves and swells:
          // the bank noise at the centerline point, at its ground height.
          const ouv = projectToCubeFace(on, t.face);
          const h0 = ground(ouv.u * size - t.x * TILE_TEXELS, ouv.v * size - t.y * TILE_TEXELS, on);
          const rr = R + Math.max(h0, 0);
          const bank = naturalBank(on.x * rr, on.y * rr, on.z * rr, st.width / 2);
          const out =
            (st.width / 2) * bank.swell +
            Math.max(bank.rough, 0) +
            GALLERY_BANK +
            (row + hashBits(draw, 20) * 0.7) * GALLERY_ROW_WIDTH;
          const p = on.addScaled(across, (side * out + bank.offset) / R).normalize();
          const uv = projectToCubeFace(p, t.face);
          const sx = uv.u * size - t.x * TILE_TEXELS;
          const sy = uv.v * size - t.y * TILE_TEXELS;
          if (!(sx >= x0 && sx < x0 + span && sy >= y0 && sy < y0 + span)) continue;
          if (density(sx, sy) >= CANOPY_THRESHOLD - 0.1) continue;
          if (TREELESS.has(biomeAt(sx, sy))) continue;
          crest = crestAt(sx, sy);
          const h = site(sx, sy);
          if (h === null) continue;
          climateHere(h);
          if (climate[2]! < 0.05) continue;
          const tropical = tropicalShare(meanT);
          const conifers = coniferShare(meanT);
          const pick = hashBits(draw, 5);
          // The cold is all conifer, as in open land.
          const kind: TreeKind =
            tropical > 0.5 || meanT > 18
              ? 'tree-broadleaf'
              : conifers > 0.9
                ? 'tree-fir'
                : conifers > 0.5
                  ? pick < 0.75
                    ? 'tree-fir'
                    : 'tree-birch'
                  : pick < 0.45
                    ? 'tree-broadleaf'
                    : pick < 0.75
                      ? 'tree-poplar'
                      : 'tree-birch';
          const scale = 0.75 + 0.4 * hashBits(cellHash(draw, 1, 0, 0), 0);
          const tone =
            (0.88 + 0.24 * hashBits(cellHash(draw, 2, 0, 0), 0)) * (tropical > 0.5 ? -1 : 1);
          push(kind, 'whole', h, scale, hashBits(cellHash(draw, 3, 0, 0), 0) * 2 * Math.PI, tone);
        }
      }
    }
    yield;
  }

  // A landmark: in some parts of open land one large lone tree, the same
  // every time, that a traveller can steer by. The part is a level-10 cell.
  {
    const lh = cellHash(
      t.face,
      t.x * TREE_SPLIT + part.i,
      t.y * TREE_SPLIT + part.j,
      cSeed ^ SEED_LANDMARK,
    );
    if (hashBits(lh, 0) < LANDMARK_SHARE) {
      const sx = x0 + (0.15 + 0.7 * hashBits(lh, 10)) * span;
      const sy = y0 + (0.15 + 0.7 * hashBits(lh, 20)) * span;
      crest = crestAt(sx, sy);
      let h = density(sx, sy) < 0.2 && !TREELESS.has(biomeAt(sx, sy)) ? site(sx, sy) : null;
      // Well clear of the drawn water (site() leaves `d` at the sample's direction).
      if (h !== null && stretches.length > 0 && waterDistance(stretches, d, h, R) < 15) h = null;
      if (h !== null) {
        climateHere(h);
        const biome = biomeAt(sx, sy);
        const tropical = tropicalShare(meanT);
        const big = 1.55 + 0.4 * hashBits(lh, 5);
        const angle = hashBits(lh, 15) * 2 * Math.PI;
        const evergreen = tropical > 0.5 ? -1 : 1;
        if (biome === Biome.Savanna) push('tree-acacia', 'whole', h, big, angle, 1);
        else if (climate[2]! < 0.2) push('tree-dead', 'whole', h, big, angle, 1);
        else if (coniferShare(meanT) > 0.7) push('tree-fir', 'whole', h, big * 0.9, angle, 1);
        else if (tropical > 0.5) push('tree-broadleaf', 'whole', h, big, angle, evergreen);
        else push('tree-oak', 'whole', h, big, angle, 1);
      }
    }
  }

  const lists = new Map<string, Float32Array>();
  for (const [k, v] of out) lists.set(k, Float32Array.from(v));
  return { tile: t, part, origin, lists };
}

function smooth(e0: number, e1: number, x: number): number {
  const k = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return k * k * (3 - 2 * k);
}

/** The river segments that may reach a level-9 tile, as stretches. */
export function riverStretches(rivers: RiverIndex, k: TileKey, radius: number): RiverStretch[] {
  const seg = rivers.segments.data;
  const f = rivers.segments.fields ?? RIVER_SEGMENT_FIELDS;
  return rivers.forTile(k, 80, radius).map((s) => ({
    a: new Vec3d(seg[s * f]!, seg[s * f + 1]!, seg[s * f + 2]!),
    b: new Vec3d(seg[s * f + 3]!, seg[s * f + 4]!, seg[s * f + 5]!),
    width: (seg[s * f + 6]! + seg[s * f + 7]!) / 2,
    id: s,
    widthA: seg[s * f + 6]!,
    widthB: seg[s * f + 7]!,
    surfaceA: f > 8 ? seg[s * f + 8]! : NO_SURFACE,
    surfaceB: f > 9 ? seg[s * f + 9]! : NO_SURFACE,
  }));
}

/**
 * Distance (m) from unit direction `p` to the nearest stretch's water (negative inside it), or
 * Infinity with none; `radius` the planet's (m). With the ground's raw `height` (m), ground under
 * a river's surface within its flood band counts as in the water.
 */
export function riverGap(
  stretches: readonly RiverStretch[],
  p: Readonly<Vec3d>,
  radius: number,
  height?: number,
): number {
  let gap = Infinity;
  for (const o of stretches) {
    const abx = o.b.x - o.a.x;
    const aby = o.b.y - o.a.y;
    const abz = o.b.z - o.a.z;
    const len2 = Math.max(abx * abx + aby * aby + abz * abz, 1e-30);
    const k = Math.min(
      1,
      Math.max(0, ((p.x - o.a.x) * abx + (p.y - o.a.y) * aby + (p.z - o.a.z) * abz) / len2),
    );
    const dx = o.a.x + abx * k - p.x;
    const dy = o.a.y + aby * k - p.y;
    const dz = o.a.z + abz * k - p.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz) * radius;
    const w = o.widthA !== undefined ? o.widthA + ((o.widthB ?? o.widthA) - o.widthA) * k : o.width;
    gap = Math.min(gap, d - w / 2);
    // Ground under the river's surface near its bed is water the terrain draws too: a channel
    // wider than its width where the banks are low.
    const sa = o.surfaceA ?? NO_SURFACE;
    if (height !== undefined && sa < NO_SURFACE / 2 && d < 1.5 * w + RIVER_FLOOD) {
      const surface = sa + ((o.surfaceB ?? sa) - sa) * k;
      if (height < surface) gap = Math.min(gap, height - surface);
    }
  }
  return gap;
}

/** How far beyond a river's width (m) ground under its surface counts as its water. */
const RIVER_FLOOD = 10;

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
  /**
   * [near, far, leafless]; any may be absent (no geometry, or an evergreen kind). Built when
   * the part first comes within the mesh band (WP-2.50), dropped when it leaves it far behind.
   */
  meshes: (Mesh | null)[] | null;
}

interface TreeTile {
  /** The mesh trees' meshes (when built), then the impostors'. */
  meshes: Mesh[];
  lists: TreeList[];
  /** The part's impostors (all its trees, compacted by range). */
  impostors: Mesh | null;
  origin: Vec3d;
  lastUsed: number;
  /** Where its trees stand, for the frustum test. */
  extent: InstanceExtent;
  /** The eye (m) at the last compaction, or null. */
  compactedAt: Vec3d | null;
  /** In view and in range this frame. */
  seen: boolean;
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

/** Height of the tallest tree plus a crown's spread (m): the bounding sphere's margin. */
const TREE_MARGIN = 50;

/** The atlas's species: the kit's kinds, then the leafless models. */
const IMPOSTOR_IDS: string[] = [...TREE_KINDS, ...new Set(Object.values(BARE))];
const layerOf = (id: string) => IMPOSTOR_IDS.indexOf(id);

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
  maxAltitude = 4000;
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
  /** Parts being placed, a few rows per frame. */
  private readonly building = new Map<string, Generator<void, TreeInstances, void>>();
  private readonly material: MeshBasicNodeMaterial;
  private readonly impostorMaterial: MeshBasicNodeMaterial;
  private readonly atlas: ImpostorAtlas;
  private readonly quad: { position: BufferAttribute; index: BufferAttribute };
  private readonly geometries = new Map<string, ReturnType<typeof treeGeometry>>();
  private frame = 0;
  private readonly scratch = new Vec3d();
  private readonly center = new Vec3d();
  private lastWorld: unknown = null;
  private clearings: ((d: Readonly<Vec3d>, extra?: number) => boolean) | undefined;
  private habitability: ((d: Readonly<Vec3d>) => number) | undefined;
  private roads: ((key: string) => readonly RoadStretch[]) | undefined;
  /** The season the parts were last compacted for: phase (years) and temperature offset. */
  private compactedSeason = [NaN, NaN];

  constructor(
    private readonly terrain: TerrainRenderer,
    lighting: PlanetLighting,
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
    this.impostorMaterial = impostorMaterial({
      style: this.tiers,
      atlas: this.atlas,
      layers: IMPOSTOR_IDS.map((id, i) => {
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
      }),
      lighting,
      climate,
      land,
      exaggeration: this.terrain.exaggerationUniform as unknown as F,
    });
    this.quad = {
      position: new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3),
      index: new BufferAttribute(new Uint16Array([0, 1, 2, 0, 2, 3]), 1),
    };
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
   * The infrastructure trees follow: its clearings, the habitability
   * that places farmland and its hedgerows, and the roads that carry rows of trees.
   * Rebuilds the trees.
   */
  setInfrastructure(scene: InfraScene | null): void {
    // A planned town clears trees where it builds, and its roads; its woods and parks keep
    // theirs. Unplanned towns clear their cores as before.
    this.clearings = scene
      ? (d, extra = 0) => {
          const built = this.cityBuilt?.(d) ?? null;
          return built === null
            ? scene.isClear(d, false, extra)
            : built || scene.isClear(d, true, extra);
        }
      : undefined;
    this.habitability = scene
      ? (d) => habitabilityAt(scene.habitability, scene.habitabilityResolution, d)
      : undefined;
    this.roads = scene ? (key) => scene.roadsInTile(key) : undefined;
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
    if (!show) {
      // The shell everywhere: no trees stand in for it.
      this.terrain.canopy.treeReach.value = 0;
      this.terrain.canopy.nearRadius.value = 0;
      return;
    }

    // Parts whose center lies within reach: sample directions over a disk around the camera.
    // Whole parts within the impostors' range, crest-only parts beyond it to the crests' (D-279).
    const R = opts.radius;
    const impostors = this.tiers.enabled.value > 0.5;
    const fullRange = impostors ? this.tiers.range.value : this.tiers.meshRange.value;
    const crestRange = impostors ? Math.max(this.tiers.crestRange.value, fullRange) : fullRange;
    const tileSize = ((Math.PI / 2) * R) / (1 << TREE_TILE_LEVEL);
    const fullReach = fullRange + tileSize;
    const reach = crestRange + tileSize;
    const radial = this.scratch.copy(eye).normalize();
    const east = new Vec3d(0, 1, 0).cross(radial);
    if (east.length() < 1e-6) east.set(1, 0, 0);
    east.normalize();
    const north = radial.clone().cross(east);
    const wanted = new Map<string, { tile: TileKey; part: TreePart }>();
    const step = tileSize / TREE_SPLIT / 2;
    const n = Math.ceil(reach / step);
    const d = new Vec3d();
    const size = 1 << TREE_TILE_LEVEL;
    const keyOf = (k: TileKey, part: TreePart) =>
      `${tileKeyString(k)}/${part.i}${part.j}${part.crestOnly ? 'c' : ''}`;
    for (let j = -n; j <= n; j++) {
      for (let i = -n; i <= n; i++) {
        const r2 = (i * i + j * j) * step * step;
        if (r2 > reach * reach) continue;
        d.copy(radial)
          .addScaled(east, (i * step) / R)
          .addScaled(north, (j * step) / R)
          .normalize();
        const k = tileForDirection(d, TREE_TILE_LEVEL);
        // Which part of the tile the direction falls in.
        const uv = directionToCubeFace(d);
        const part: TreePart = {
          i: Math.min(TREE_SPLIT - 1, Math.floor((uv.u * size - k.x) * TREE_SPLIT)),
          j: Math.min(TREE_SPLIT - 1, Math.floor((uv.v * size - k.y) * TREE_SPLIT)),
        };
        const full = { tile: k, part };
        if (r2 <= fullReach * fullReach) wanted.set(keyOf(k, part), full);
        else if (!wanted.has(keyOf(k, part)))
          wanted.set(keyOf(k, { ...part, crestOnly: true }), {
            tile: k,
            part: { ...part, crestOnly: true },
          });
      }
    }
    // A part wanted whole is not wanted crest-only too.
    for (const [s, w] of [...wanted])
      if (w.part.crestOnly && wanted.has(s.slice(0, -1))) wanted.delete(s);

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
      .filter(([s]) => !this.tiles.has(s))
      // Whole parts first, then the crests', each nearest first.
      .sort(
        (a, b) =>
          Number(a[1].part.crestOnly ?? false) - Number(b[1].part.crestOnly ?? false) ||
          center(a[1]) - center(b[1]),
      );
    let pending = 0;
    // The trees stand ready within the nearest whole part still missing.
    let ready = fullRange;
    const ctx: TreeContext = {
      climate: (dir, out) => this.climate.sampleAt(dir, out),
      clear: this.clearings,
      habitability: this.habitability,
      roads: this.roads,
      hedgeShare: this.hedgeShareOverride ?? undefined,
      rivers: world.rivers ? (k) => riverStretches(world.rivers!, k, R) : undefined,
    };
    for (const [s, { tile: k, part }] of missing) {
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
          this.tiles.set(s, this.build(r.value));
          done = true;
          break;
        }
      }
      if (!done) {
        pending++;
        if (!part.crestOnly)
          ready = Math.min(ready, Math.max(0, center({ tile: k, part }) * R - TREE_PART_REACH));
      }
    }
    lease.close();
    // Parts no longer wanted stop placing.
    for (const s of this.building.keys()) if (!wanted.has(s)) this.building.delete(s);
    this.stats.pending = pending;
    this.stats.ready = ready;
    // The shell keeps out of the trees' reach (D-277); the old understory is gone.
    this.terrain.canopy.treeReach.value = impostors ? Math.max(ready, 1) : 0;
    this.terrain.canopy.nearRadius.value = this.tiers.meshRange.value;

    // Place, and evict tiles not wanted for a while. A part in view is compacted again
    // once the camera has moved COMPACT_STEP m (a tenth of its distance for far parts): its
    // meshes then hold only the trees in range, each in its near or far mesh or its impostors
    // by its own distance. The nearest stale parts go first, within the frame's build budget.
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
    }
    for (const [s, tile] of this.tiles) {
      tile.seen = false;
      if (wanted.has(s)) {
        tile.lastUsed = this.frame;
        const radius = instanceSphere(tile.origin, tile.extent, ex, TREE_MARGIN, this.center);
        const inView = !view || !sphereOutsideView(this.center, radius, view);
        const nearest = this.center.distanceTo(eye) - radius;
        tile.nearest = nearest;
        tile.seen = inView && nearest < shownReach;
        const moved = Math.max(COMPACT_STEP, nearest * 0.1);
        if (tile.seen && (!tile.compactedAt || tile.compactedAt.distanceTo(eye) > moved))
          stale.push({ tile, nearest });
        // Mesh trees far behind: their buffers go.
        if (nearest > meshReach + 600) this.dropMeshes(tile);
      } else if (this.frame - tile.lastUsed > 120) {
        this.dispose(tile);
        this.tiles.delete(s);
      }
    }
    stale.sort((a, b) => a.nearest - b.nearest);
    const sorts = layerLease(this.builds, this.ownSorts, this.compactBudgetMs, 'tree sorting');
    for (const { tile } of stale) {
      if (!sorts.next()) break;
      this.compact(tile, eye, ex, tile.nearest < meshReach + COMPACT_STEP);
    }
    sorts.close();
    let instances = 0;
    let triangles = 0;
    let impostorCount = 0;
    for (const tile of this.tiles.values()) {
      for (const m of tile.meshes) {
        const g = m.geometry as InstancedBufferGeometry;
        m.visible = tile.seen && g.instanceCount > 0;
        if (!m.visible) continue;
        instances += g.instanceCount;
        if (m === tile.impostors) impostorCount += g.instanceCount;
        else triangles += g.instanceCount * (m.userData.triangles as number);
        placeCameraRelative(m, tile.origin, eye);
      }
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
    const impostorsOn = tiers.enabled.value > 0.5 && tile.impostors !== null;
    // Trees a step beyond a range stay, so the shaders' fades never run out of them before
    // the next compaction.
    const margin = Math.max(COMPACT_STEP, tile.nearest * 0.1) + 5;
    const meshOut = (tiers.meshRange.value + tiers.meshFade.value / 2 + margin) ** 2;
    const impIn = Math.max(0, tiers.meshRange.value - tiers.meshFade.value / 2 - margin) ** 2;
    const impOut = (tiers.range.value + margin) ** 2;
    const crestOut = (tiers.crestRange.value + margin) ** 2;
    const crestMin = tiers.crestRise.value * 0.5;
    let imp = 0;
    const ig = tile.impostors?.geometry as InstancedBufferGeometry | undefined;
    const iBase = ig ? (ig.getAttribute('iBase').array as Float32Array) : null;
    const iUp = ig ? (ig.getAttribute('iUp').array as Float32Array) : null;
    const iParams = ig ? (ig.getAttribute('iParams').array as Float32Array) : null;
    const iImp = ig ? (ig.getAttribute('iImpostor').array as Float32Array) : null;
    for (const list of tile.lists) {
      if (near && !list.meshes) list.meshes = this.listMeshes(tile, list);
      const d = list.data;
      const n = d.length / INSTANCE_FLOATS;
      const counts = [0, 0, 0];
      const meshes = near ? list.meshes : null;
      const nearMesh = meshes?.[0] ?? null;
      const far = meshes?.[1] ?? nearMesh;
      const bare = meshes?.[2] ?? null;
      const targets = [nearMesh, far, bare];
      const bareLayer = layerOf(BARE[list.kind] ?? '');
      const kindLayer = layerOf(list.kind);
      for (let i = 0; i < n; i++) {
        const o = i * INSTANCE_FLOATS;
        const h = Math.max(d[o + 6]!, 0) * ex;
        const dx = d[o]! + d[o + 3]! * h - ex0;
        const dy = d[o + 1]! + d[o + 4]! * h - ey0;
        const dz = d[o + 2]! + d[o + 5]! * h - ez0;
        const dist2 = dx * dx + dy * dy + dz * dz;
        // Leafless in winter: each tree below its own threshold, the
        // surface temperature the shaders compute, takes its bare model.
        let leafless = false;
        if (bareLayer >= 0 && d[o + 9]! > 0) {
          const hemisphere = Math.max(-1, Math.min(1, d[o + 4]! * 20));
          const t = d[o + 10]! + d[o + 11]! * seasonal * hemisphere + offset;
          const angle = d[o + 8]!;
          const jitter = ((angle * 3.17) % 1) - 0.5;
          leafless = t < LEAFLESS_T + 2 * LEAFLESS_JITTER * jitter;
        }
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
          iBase!.set(d.subarray(o, o + 3), imp * 3);
          iUp!.set(d.subarray(o + 3, o + 6), imp * 3);
          iParams!.set(d.subarray(o + 6, o + GPU_FLOATS), imp * 4);
          iImp![imp * 2] = leafless ? bareLayer : kindLayer;
          iImp![imp * 2 + 1] = d[o + 12]!;
          imp++;
        }
      }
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
    if (ig)
      setCount(ig, imp, [
        ['iBase', 3],
        ['iUp', 3],
        ['iParams', 4],
        ['iImpostor', 2],
      ]);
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

  /** A list's mesh trees: near, far and leafless meshes, each holding at most all its trees. */
  private listMeshes(tile: TreeTile, list: TreeList): (Mesh | null)[] {
    const count = list.data.length / INSTANCE_FLOATS;
    const out: (Mesh | null)[] = [];
    const bareId = BARE[list.kind];
    for (const lod of [0, 1, 2]) {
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

  /** Drops a part's mesh trees (far behind the mesh band); its impostors stay. */
  private dropMeshes(tile: TreeTile): void {
    let any = false;
    for (const list of tile.lists) {
      if (!list.meshes) continue;
      for (const m of list.meshes) {
        if (!m) continue;
        this.group.remove(m);
        m.geometry.dispose();
        any = true;
      }
      list.meshes = null;
    }
    if (any) tile.meshes = tile.impostors ? [tile.impostors] : [];
  }

  private build(inst: TreeInstances): TreeTile {
    const lists: TreeList[] = [];
    let total = 0;
    for (const [key, data] of inst.lists) {
      const count = data.length / INSTANCE_FLOATS;
      if (count === 0) continue;
      const [kind] = key.split('/') as [TreeKind, TreeVariant];
      lists.push({ key, kind, data, meshes: null });
      total += count;
    }
    // The impostors: one quad per tree, all kinds in one draw.
    let impostors: Mesh | null = null;
    if (total > 0) {
      const g = new InstancedBufferGeometry();
      g.setAttribute('position', this.quad.position);
      g.setIndex(this.quad.index);
      g.setAttribute('iBase', new InstancedBufferAttribute(new Float32Array(total * 3), 3));
      g.setAttribute('iUp', new InstancedBufferAttribute(new Float32Array(total * 3), 3));
      g.setAttribute('iParams', new InstancedBufferAttribute(new Float32Array(total * 4), 4));
      g.setAttribute('iImpostor', new InstancedBufferAttribute(new Float32Array(total * 2), 2));
      g.instanceCount = 0;
      impostors = new Mesh(g, this.impostorMaterial);
      impostors.userData.triangles = 2;
      impostors.frustumCulled = false;
      impostors.visible = false;
      this.group.add(impostors);
    }
    return {
      meshes: impostors ? [impostors] : [],
      lists,
      impostors,
      origin: inst.origin,
      lastUsed: this.frame,
      extent: instanceExtent([...inst.lists.values()], INSTANCE_FLOATS),
      compactedAt: null,
      seen: false,
      nearest: Infinity,
      crestOnly: inst.part.crestOnly === true,
    };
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

  /** Drops all trees (world change). */
  clear(): void {
    this.building.clear();
    for (const tile of this.tiles.values()) this.dispose(tile);
    this.tiles.clear();
  }

  dispose(): void;
  dispose(tile: TreeTile): void;
  dispose(tile?: TreeTile): void {
    if (!tile) {
      this.clear();
      this.material.dispose();
      this.impostorMaterial.dispose();
      this.atlas.color.dispose();
      this.atlas.normal.dispose();
      return;
    }
    for (const m of tile.meshes) {
      this.group.remove(m);
      m.geometry.dispose();
    }
  }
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
