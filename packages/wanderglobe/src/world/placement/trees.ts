/**
 * Where the trees stand (WP-2.46 to WP-2.109; moved here from the renderer's forest layer in
 * WP-2.119): the placement of the tree kit per quarter of a level-9 tile (about 770 m),
 * deterministic from `rng(seed, "trees").fork(tileKey)`, headless. The forest layer
 * (`src/render/world/forest/`) draws these instances and the obstacle records
 * (`src/world/obstacles/`) stand on them, so what blocks is what is drawn.
 *
 * - Closed forest (density over the canopy threshold) on a jittered lattice of `CROWN_SPACING` m,
 *   so the crowns close. Each tree takes its stand (world/canopy.ts): conifer stands grow fir and
 *   pine, broadleaf stands broadleaf, oak and birch; its top stands at the canopy height there,
 *   the height the shell and the world use. Trees whose neighborhood is all closed forest are the
 *   `crown` variant.
 * - Open land and the forest's fringe on a sparser lattice: shrubs, birch, broadleaf, oak or
 *   acacia by climate, more of them toward the forest edge, gathered in groves.
 * - Hedgerows along the fields' boundaries, woods along rivers, and lone landmarks.
 */
import * as exact from '../../core/exact';
import { cubeFaceUvToDirection, directionToCubeFace, projectToCubeFace } from '../../core/coords';
import { rng } from '../../core/rng';
import type { WorldSeed } from '../../core/rng';
import { tileKey, tileKeyString, TILE_BORDER, TILE_STRIDE, TILE_TEXELS } from '../../core/tiles';
import type { TileKey } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import { Biome } from '../biomes';
import {
  CANOPY_THRESHOLD,
  canopyLumpAt,
  canopySeed,
  cellHash,
  coniferShare,
  EDGE_TREES,
  edgeDraw,
  edgeRise,
  fieldAt,
  forestCover,
  hashBits,
  hedgeShare,
  pineShare,
  regionalTerm,
  standTop,
  treeStandAt,
  tropicalShare,
} from '../canopy';
import { naturalBank, waterDistance } from '../channels/naturalBanks';
import { EDGE_REACH } from '../water/plannedWater';
import { earthElevation, LAPSE_RATE } from '../climate';
import { FIELD_BIOMES } from '../farmland/furlongs';
import { TREELINE_WARMEST_MONTH } from '../forest';
import { MAX_BAKED_LEVEL, NO_LAKE } from '../gpu/tileSynth';
import type { TileData } from '../gpu/tileSynth';
import type { PlacementGround } from './ground';
import type { FallenGiants } from './giants';
import type { RiverStretch } from './rivers';
import type { ShapeSite } from './treeShapes';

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
/**
 * A big tree's roots run out some three radii of its trunk, just under level ground, so down a slope
 * their ends would stand in the air. The tree stands lower by what the ground falls over that way.
 */
const ROOTS = {
  /** From this foot on (m), over this many feet, and never lower than so many feet (`treeFoot`). */
  from: 0.5,
  reach: 2.1,
  most: 1.1,
  /** And by this much more on a slope, a root's own thickness at its end. */
  under: 0.14,
  /** The bake's slope counts from this on, over this many meters to each side. */
  level: 0.06,
  over: 12,
} as const;
/** Hedgerows: lattice (m), half-width of the band along a field boundary (m), share of trees. */
export const HEDGE_SPACING = 3.5;
export const HEDGE_HALF_WIDTH = 1.6;
export const HEDGE_TREES = 0.1;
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
  'tree-palm-green',
] as const;
export type TreeKind = (typeof TREE_KINDS)[number];
/**
 * Palms (WP-2.235): how tall they grow (m), and to what height over the sea the shore's reach. On a
 * warm beach, where no other tree stands, they gather in groves on ground between the heights of
 * `beach` (m: over most tides; from where to where there are most; the last), no farther than `inland` m from the sea; the
 * open lattice keeps `grove` of its places in a grove and `between` of them between.
 */
export const PALMS = {
  top: 12.5,
  shore: [12, 45],
  beach: [2.5, 4, 12, 20],
  inland: [130, 260],
  grove: 0.5,
  between: 0.05,
} as const;

/**
 * The share of palms among the trees of open land (0 to 1): most on low ground by a warm sea, some
 * on any wet tropical ground, none where it is cool. `h` in m over the sea.
 */
export function palmShare(meanT: number, tropical: number, moisture: number, h: number): number {
  return Math.max(0.3 * tropical * smooth(0.12, 0.35, moisture), shorePalms(meanT, moisture, h));
}

/** The share of palms among the trees by a warm sea, in open land and at the forest's edge. */
function shorePalms(meanT: number, moisture: number, h: number): number {
  const low = 1 - smooth(PALMS.shore[0], PALMS.shore[1], h);
  return 0.75 * low * smooth(19.5, 22.5, meanT) * smooth(0.12, 0.35, moisture);
}

export type TreeVariant = 'whole' | 'crown';
/**
 * Height of each kit model (m), for scaling a tree's top to the canopy height; a test holds them
 * equal to the built specs' (`src/data/models/tree-*.json`), whose lumps are jittered.
 */
export const TREE_HEIGHT: Readonly<Record<TreeKind, number>> = {
  'tree-fir': 19,
  'tree-pine': 17.839996871370822,
  'tree-oak': 15.908398477267474,
  'tree-broadleaf': 15.481363189481199,
  'tree-birch': 15.36087829049863,
  'tree-poplar': 19.380120000327004,
  'tree-acacia': 9.053573917393573,
  'tree-shrub': 1.9250976303019562,
  'tree-dead': 9.433845620943195,
  'tree-palm-green': 7.807770729064941,
};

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
  /** With `TreeContext.shape`: which of its kind's shapes each tree has, a byte an instance. */
  shapes?: Map<string, Uint8Array>;
}

/**
 * The placement lattices (m; WP-2.107, D-558): the closed forest's and the open land's, the
 * constants by default.
 */
export interface TreeSpacing {
  crownSpacing?: number;
  openSpacing?: number;
}

/** What placement needs beyond the tile's data. */
export interface TreeContext {
  /** Climate at a direction: (sea-level °C, half-range K, moisture, valley floor m). */
  climate: (d: Readonly<Vec3d>, out: Float32Array) => Float32Array;
  /** Directions where no tree may stand (towns, pads, roads), widened by `extra` m. */
  clear?: (d: Readonly<Vec3d>, extra?: number) => boolean;
  /** The world graph's habitability 0..1 at a direction: hedges grow on farmland. */
  habitability?: (d: Readonly<Vec3d>) => number;
  /** A fixed share of hedged field boundaries in place of the climate's (previews, the GUI). */
  hedgeShare?: number;
  /** River stretches near a level-9 tile: woods along their banks. */
  rivers?: (tile: TileKey) => readonly RiverStretch[];
  /** Which of its kind's shapes a tree has (`treeShaper`, treeShapes.ts); none are told apart without. */
  shape?: (kind: TreeKind, at: Readonly<ShapeSite>) => number;
  /** How wide a tree of a shape stands on the ground (m, `treeFoot`): its foot keeps off ways, not only its middle. */
  foot?: (kind: TreeKind, shape: number, scale: number) => number;
  /** The fallen giants, for which the trees of a wood give way (WP-2.248c); none do without. */
  giants?: FallenGiants;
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

/** Places the trees of part `part` of the level-9 tile `at.tile`, deterministically. */
export function plantTrees(
  at: PlacementGround,
  seed: WorldSeed,
  ctx: TreeContext,
  part: TreePart = { i: 0, j: 0 },
  spacing: TreeSpacing = {},
): TreeInstances {
  const it = treePlanter(at, seed, ctx, part, spacing);
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}

/**
 * The forest's cover at a level-9 tile's sample (D-296, D-297), as the trees read it: the map's
 * density through the clearings and the steep ground, the slope from the bake's heights SLOPE_STEP m
 * either side. A crown stands on its lattice's site where this is over `CANOPY_THRESHOLD`, a tree of
 * the open lattice only where it is under it (WP-2.231a: the forest's floor asks the same).
 */
export function forestCoverOf(
  at: PlacementGround,
  cSeed: number,
): (sx: number, sy: number) => number {
  const { tile: t, radius: R, data } = at;
  const size = TILE_TEXELS * (1 << t.level);
  const k = SLOPE_STEP / (((Math.PI / 2) * R) / size);
  const coverDir = new Vec3d();
  const heightAt = (sx: number, sy: number) => {
    const [fx, fy] = at.source(sx, sy);
    return bakeHeightAt(data, fx, fy);
  };
  return (sx, sy) => {
    const [fx, fy] = at.source(sx, sy);
    const f = at.forest(fx, fy);
    if (f <= 0) return 0;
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
      exact.hypot(gx, gy),
      cSeed,
    );
  };
}

/**
 * `plantTrees` a lattice row at a time: yields after each row, so a caller can
 * spread a part's placement over frames (a dense part takes tens of
 * milliseconds); returns the instances.
 */
export function* treePlanter(
  at: PlacementGround,
  seed: WorldSeed,
  ctx: TreeContext,
  part: TreePart = { i: 0, j: 0 },
  spacing: TreeSpacing = {},
): Generator<void, TreeInstances, void> {
  const { tile: t, data, radius: R, reliefScale } = at;
  const size = TILE_TEXELS * (1 << t.level);
  const sampleM = ((Math.PI / 2) * R) / size;
  // The placement lattices: the options override, the constants default (WP-2.107, D-558).
  const crownSpacing = spacing.crownSpacing ?? CROWN_SPACING;
  const openSpacing = spacing.openSpacing ?? OPEN_SPACING;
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
  const shapes = new Map<string, number[]>();
  const d = new Vec3d();
  const climate = new Float32Array(4);
  const reach = INTERIOR_REACH / sampleM;
  // Layer 0 (WP-2.101b, D-646): the forest, the bake's heights and the biome where the ground
  // came from, so the trees go with a pushed bank; the trees stand on the drawn ground (`ground`).
  const density = (sx: number, sy: number) => {
    const [fx, fy] = at.source(sx, sy);
    return at.forest(fx, fy);
  };
  /** The bake's raw height, bilinear, at sample (sx, sy). */
  const heightAt = (sx: number, sy: number) => {
    const [fx, fy] = at.source(sx, sy);
    return bakeHeightAt(data, fx, fy);
  };
  const crestStep = CREST_REACH / sampleM;
  const RING = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [
    exact.cos((k * Math.PI) / 4) * crestStep,
    exact.sin((k * Math.PI) / 4) * crestStep,
  ]);
  /** Crest height at sample (sx, sy): its ground over the mean of a ring CREST_REACH m out. */
  const crestAt = (sx: number, sy: number) => {
    let sum = 0;
    for (const [dx, dy] of RING) sum += heightAt(sx + dx!, sy + dy!);
    return heightAt(sx, sy) - sum / 8;
  };
  /** How near the sea is at sample (sx, sy): 1 within `PALMS.inland[0]`, 0 past the second. */
  const seaNear = (sx: number, sy: number): number => {
    for (const [k, reach] of PALMS.inland.entries()) {
      const q = reach / CREST_REACH;
      for (const [dx, dy] of RING)
        if (heightAt(sx + dx! * q, sy + dy! * q) <= 0) return k ? 0.4 : 1;
    }
    return 0;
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
    const [fx, fy] = at.source(sx, sy);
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

  /** The forest's cover at sample (sx, sy) (D-296, D-297). */
  const coverAt = forestCoverOf(at, cSeed);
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
      exact.hypot(gapOf((t.x * TILE_TEXELS + sx) / step), gapOf((t.y * TILE_TEXELS + sy) / step)) *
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
    const h = at.ground(sx, sy, d);
    const level = at.lake(sx, sy);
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
    meanT = climate[0]! - earthElevation(h, climate[3]!, reliefScale) * LAPSE_RATE;
    warmestT = meanT + climate[1]!;
  };
  /** Whether the current site is in a wood, as the floor under a giant is asked. */
  const inWood = (): boolean => {
    const { face, u, v } = directionToCubeFace(d);
    return (
      face === t.face &&
      density(u * size - t.x * TILE_TEXELS, v * size - t.y * TILE_TEXELS) >= CANOPY_THRESHOLD
    );
  };
  /**
   * How much lower than its ground `h` a tree of this foot stands at the current site (m): the bake
   * says which way is down, and the ground is asked once, there. On level land it is not asked.
   */
  const rootFall = (h: number, foot: number): number => {
    const { u, v } = directionToCubeFace(d);
    const [sx, sy] = [u * size - t.x * TILE_TEXELS, v * size - t.y * TILE_TEXELS];
    const k = ROOTS.over / sampleM;
    const gx = heightAt(sx + k, sy) - heightAt(sx - k, sy);
    const gy = heightAt(sx, sy + k) - heightAt(sx, sy - k);
    const g = Math.sqrt(gx * gx + gy * gy);
    if (g < ROOTS.level * 2 * ROOTS.over) return 0;
    const step = (ROOTS.reach * foot) / (sampleM * g);
    const [x, y] = [sx - gx * step, sy - gy * step];
    const fall = h - at.ground(x, y, scratchDir(x, y));
    return Math.min(Math.max(fall + ROOTS.under * foot, 0), ROOTS.most * foot);
  };
  /** `open` tells the shape's choice how far the tree stands from a closed stand's inside. */
  const push = (
    kind: TreeKind,
    variant: TreeVariant,
    h: number,
    scale: number,
    angle: number,
    shade: number,
    open = 1,
    lone = false,
  ) => {
    if (ctx.giants?.over(d) && inWood()) return;
    const key = `${kind}/${variant}`;
    if (ctx.shape) {
      const shape = ctx.shape(kind, { x: d.x * R, y: d.y * R, z: d.z * R, scale, open, lone });
      const foot = ctx.foot?.(kind, shape, scale) ?? 0;
      if (foot > 0 && ctx.clear?.(d, foot)) return;
      if (foot >= ROOTS.from) h -= rootFall(h, foot);
      let own = shapes.get(key);
      if (!own) shapes.set(key, (own = []));
      own.push(shape);
    }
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
      // By a warm sea the forest's edge is palms for the most part (WP-2.235).
      const palms = shorePalms(meanT, climate[2]!, h) * (interior ? 0.6 * (1 - edgeRise(f)) : 1);
      if (size01 < palms) {
        const tall = (PALMS.top / TREE_HEIGHT['tree-palm-green']) * (0.8 + 0.4 * pick);
        push('tree-palm-green', 'whole', h, tall, angle, tone * (tropical > 0.5 ? -1 : 1));
        continue;
      }
      push(
        kind,
        interior ? 'crown' : 'whole',
        h,
        top / TREE_HEIGHT[kind],
        angle,
        // Tropical trees keep their leaves: a negative shade marks them evergreen.
        stand.shade * tone * (tropical > 0.5 ? -1 : 1),
        interior ? 1 - edgeRise(f) : 1,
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
  /** A palm on open sand by a warm sea, by its draw `keep`, at a place of the open lattice. */
  const beachPalms = (
    sx: number,
    sy: number,
    keep: number,
    scale: number,
    angle: number,
    tone: number,
  ): void => {
    if (crestOnly || keep >= PALMS.grove) return;
    const [wash, low, high, last] = PALMS.beach;
    const raw = heightAt(sx, sy);
    if (raw <= 0 || raw > last + 5) return;
    const grove = PALMS.between + (PALMS.grove - PALMS.between) * groveAt(sx, sy);
    if (keep >= grove) return;
    const h = site(sx, sy);
    if (h === null) return;
    climateHere(h);
    const level = smooth(wash, low, h) * (1 - smooth(high, last, h));
    const most = (grove * level * shorePalms(meanT, climate[2]!, h)) / 0.75;
    if (keep >= most || keep >= most * seaNear(sx, sy)) return;
    crest = crestAt(sx, sy);
    const tall = (PALMS.top / TREE_HEIGHT['tree-palm-green']) * scale;
    push('tree-palm-green', 'whole', h, tall, angle, tone * (tropicalShare(meanT) > 0.5 ? -1 : 1));
  };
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
      if (f >= CANOPY_THRESHOLD) continue;
      if (f < 0.03) {
        beachPalms(sx, sy, kindPick, scale, angle, tone);
        continue;
      }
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
      let size = scale * treelineSize(warmestT);
      if (fringe > 0.25 && pick >= 0.3) {
        // The fringe takes after the forest beside it: the stand's kinds, lower.
        const tropical = tropicalShare(meanT);
        const stand = treeStandAt(d.x * R, d.y * R, d.z * R, conifers, tropical, cSeed, standPick);
        const own = (pick - 0.3) / 0.7;
        // A palm here and there before the forest's edge, below its crowns.
        if (own < 0.5 * palmShare(meanT, tropical, moisture, h)) {
          const tall = (PALMS.top / TREE_HEIGHT['tree-palm-green']) * scale;
          push('tree-palm-green', 'whole', h, tall, angle, tone * (tropical > 0.5 ? -1 : 1));
          continue;
        }
        const kind = standTree(stand, tropical, own, kindPick);
        const top =
          stand.height *
          EDGE_TREES *
          (0.75 + (0.35 * (scale - 0.8)) / 0.45) *
          treelineSize(warmestT);
        const evergreen = tropical > 0.5 ? -1 : 1;
        push(kind, 'whole', h, top / TREE_HEIGHT[kind], angle, stand.shade * tone * evergreen);
        continue;
      }
      let kind: TreeKind;
      const biome = biomeAt(sx, sy);
      const tropics = tropicalShare(meanT);
      if (pick < 0.4) kind = 'tree-shrub';
      else if (
        biome !== Biome.Savanna &&
        (pick - 0.4) / 0.6 < palmShare(meanT, tropics, moisture, h)
      )
        kind = 'tree-palm-green';
      // Acacias in savanna only, not before other forest.
      else if (biome === Biome.Savanna)
        kind = pick < 0.95 || f > 0.15 ? 'tree-acacia' : 'tree-dead';
      else if (meanT > 18 && moisture < 0.3) kind = 'tree-shrub';
      // The cold is all conifer: firs and shrubs, no birch.
      else if (conifers > 0.9) kind = 'tree-fir';
      else if (conifers > 0.5) kind = pick < 0.75 ? 'tree-fir' : 'tree-birch';
      else if (tropics > 0.5) kind = 'tree-broadleaf';
      else kind = pick < 0.6 ? 'tree-birch' : pick < 0.85 ? 'tree-broadleaf' : 'tree-oak';
      const evergreen = tropics > 0.5 ? -1 : 1;
      if (kind === 'tree-palm-green') size *= PALMS.top / TREE_HEIGHT[kind];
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
        const mx = sx + exact.cos(turn) * dist;
        const my = sy + exact.sin(turn) * dist;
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
      climate[0]! - earthElevation(Math.max(0, climate[3]!), climate[3]!, reliefScale) * LAPSE_RATE,
      0.05,
      regionalTerm(d.x * R, d.y * R, d.z * R, cSeed),
    );
  };
  const placed = (): TreeInstances => {
    const lists = new Map<string, Float32Array>();
    for (const [k, v] of out) lists.set(k, Float32Array.from(v));
    if (!ctx.shape) return { tile: t, part, origin, lists };
    const own = new Map<string, Uint8Array>();
    for (const [k, v] of shapes) own.set(k, Uint8Array.from(v));
    return { tile: t, part, origin, lists, shapes: own };
  };
  // A crest-only part ends here: hedges, woods along rivers and landmarks stand low.
  if (crestOnly) return placed();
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
        if (!FIELD_BIOMES.has(biomeAt(sx, sy))) continue;
        const hab = ctx.habitability(d);
        if (hab < 0.35) continue;
        crest = crestAt(sx, sy);
        const h = site(sx, sy);
        if (h === null) continue;
        climateHere(h);
        // Farmland is flat lowland: about 7° and 1.5 km at most.
        const step1 = 1;
        const hx = at.ground(sx + step1, sy, scratchDir(sx + step1, sy));
        const hy = at.ground(sx, sy + step1, scratchDir(sx, sy + step1));
        cubeFaceUvToDirection(
          t.face,
          (t.x * TILE_TEXELS + sx) / size,
          (t.y * TILE_TEXELS + sy) / size,
          d,
        );
        const slope = exact.hypot(hx - h, hy - h) / (step1 * sampleM);
        if (slope > 0.12) continue;
        if (earthElevation(h, climate[3]!, reliefScale) > 1500) continue;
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

  // Woods along rivers and streams: rows of trees out from each bank, the
  // nearest row nearly full, the outer ones thinning; in open land below the tree line
  // only (forest is already there). Willow-like broadleaf, poplar and birch in temperate
  // land, firs with a few birches in the cold, broadleaf (evergreen) in the tropics and in
  // hot, dry land, where the gallery may be the only trees.
  for (const st of stretches) {
    const length = st.a.distanceTo(st.b) * R;
    if (length < 1 || st.bare) continue;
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
          const h0 = at.ground(
            ouv.u * size - t.x * TILE_TEXELS,
            ouv.v * size - t.y * TILE_TEXELS,
            on,
          );
          const rr = R + Math.max(h0, 0);
          const bank = st.edge
            ? { offset: 0, swell: 1 + EDGE_REACH, rough: 0 }
            : naturalBank(on.x * rr, on.y * rr, on.z * rr, st.width / 2);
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
          // Hot country's rivers have palms among the broadleaf trees, the drier the more.
          const palms =
            smooth(18, 21, meanT) * (0.25 + 0.35 * (1 - smooth(0.15, 0.4, climate[2]!)));
          const palm = pick < palms;
          const kind: TreeKind = palm
            ? 'tree-palm-green'
            : tropical > 0.5 || meanT > 18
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
          const scale =
            (0.75 + 0.4 * hashBits(cellHash(draw, 1, 0, 0), 0)) *
            (palm ? PALMS.top / TREE_HEIGHT[kind] : 1);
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
        else if (coniferShare(meanT) > 0.7)
          push('tree-fir', 'whole', h, big * 0.9, angle, 1, 1, true);
        else if (tropical > 0.5) push('tree-broadleaf', 'whole', h, big, angle, evergreen, 1, true);
        else push('tree-oak', 'whole', h, big, angle, 1, 1, true);
      }
    }
  }

  return placed();
}

function smooth(e0: number, e1: number, x: number): number {
  const k = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return k * k * (3 - 2 * k);
}
