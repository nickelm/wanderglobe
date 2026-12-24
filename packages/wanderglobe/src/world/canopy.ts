/**
 * The canopy height field: how high a forest's
 * crowns stand above the ground at a point, shared by everything that needs
 * to agree on it. The renderer draws its canopy shell and stands its trees on
 * it (`render/common/canopyNode.ts` is this file's TSL twin, tested to agree);
 * the world will read it for line of sight and tree strikes.
 *
 *   H(p) = cover(forest) × stand height × (1 + lump)
 *
 * - **Cover.** Closed canopy where the forest density reaches
 *   the canopy threshold, 0.42, the contour the terrain's canopy shading
 *   follows. The trees at the edge stand lower, growing to the
 *   stand's height over EDGE_RISE of density.
 * - **Stands.** A forest is a mosaic of stands: cells of a 3D Voronoi diagram
 *   over points on the sea-level sphere, sites jittered in a lattice of
 *   `STAND_CELL` m, so the sphere cuts them into irregular polygons 100–400 m
 *   across. Each stand draws its kind (conifer or broadleaf, by the
 *   climate's conifer share at the point), an age that sets its height, a
 *   young stand now and then, and a shade.
 * - **Lumps.** Value noise of `LUMP_CELL` m lifts and lowers the canopy by up
 *   to `LUMP` of its height, so the shell reads as crowns from afar.
 * - **Rough, mixed stands** (WP-2.50, D-294, D-295). The point is warped by noise before
 *   the Voronoi lookup, so a stand's border wanders; each stand holds a fraction of conifers
 *   about the climate's share, pure where the climate is, mixed in the transition; and a tree
 *   within `BORDER_MIX` m of a border may belong to the stand across it (`treeStandAt`).
 * - **Clearings and slopes** (D-296, D-297). `forestCover` opens clearings where the
 *   forest density is moderate (rarely where it is dense) and thins the forest on steep
 *   ground, in spots, from the density every consumer reads.
 *
 * All randomness is an integer hash of lattice cells and a seed: the GPU
 * reproduces it bit for bit, so CPU and GPU pick the same stands.
 */
import * as exact from '../core/exact';
import { rng } from '../core/rng';
import type { WorldSeed } from '../core/rng';

/** Forest density at which the canopy closes (`forestThreshold`). */
export const CANOPY_THRESHOLD = 0.42;
/** Stand lattice (m): one Voronoi site per cell. */
export const STAND_CELL = 220;
/** Canopy lump lattice (m) and relative amplitude. */
export const LUMP_CELL = 45;
export const LUMP = 0.12;
/** Share of young stands, and their height relative to a mature stand of their kind. */
export const YOUNG_SHARE = 0.1;
export const YOUNG_HEIGHT = 0.75;
/** Mature stand heights (m): [lowest, spread] by kind. */
export const STAND_HEIGHTS = {
  conifer: [18, 8],
  broadleaf: [14, 8],
  tropical: [28, 10],
} as const;
/** Stand shade (albedo multiplier): lowest and spread. */
export const STAND_SHADE = [0.86, 0.28] as const;
/** The stands' borders wander (D-294): the point moves by value noise of `cell` m, up to `amp` m. */
export const STAND_WARP = { cell: 130, amp: 70 } as const;
/** Within this distance of a stand's border (m) a tree may belong to the stand across it (D-294). */
export const BORDER_MIX = 45;
/**
 * Clearings (D-296): signed value noise of two octaves (cells m, weights; in about −1..1, most of
 * it within ±0.4) opens the forest where it exceeds a threshold that rises with the density,
 * from `sparse` at density 0.45 to `dense` in full forest, over `width`, lowering the density by
 * up to `depth`. About 9% of full forest opens in glades, 40% of land at density 0.7, 70% at 0.5.
 */
export const CLEARING = {
  cells: [200, 60],
  weights: [0.65, 0.35],
  sparse: -0.2,
  dense: 0.25,
  width: 0.15,
  depth: 0.8,
} as const;
/**
 * Steep ground (D-297): the forest thins over slopes (m/m) from `from` to `to`, the slope taken
 * `spots` of the clearings' noise higher or lower, so a forested mountainside is spotty.
 */
export const STEEP = { from: 0.5, to: 1.0, spots: 0.45 } as const;
/**
 * The edge's roughness (D-299): value noise of `cell` m moves the density by up to `amp` times
 * 4f(1 − f), most at density 0.5 and none at 0 or 1. The density map steps from open land to
 * forest within about one of its 48 m samples, so the edge wanders within that ramp, about ±20 m
 * (a standard deviation of 13 m), enough to break the straight runs between the samples.
 */
export const EDGE_ROUGH = { cell: 40, amp: 1.2 } as const;

/** The 32-bit seed the canopy hash uses for a world. */
export function canopySeed(worldSeed: WorldSeed): number {
  return Math.floor(rng(worldSeed, 'canopy').nextFloat() * 2 ** 32) >>> 0;
}

/** Integer hash of a lattice cell and a seed, as an unsigned 32-bit value. */
export function cellHash(ix: number, iy: number, iz: number, seed: number): number {
  let h =
    Math.imul(ix | 0, 0x8da6b343) ^
    Math.imul(iy | 0, 0xd8163841) ^
    Math.imul(iz | 0, 0xcb1ab31f) ^
    (seed | 0);
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Ten bits of a hash, from bit `shift`, as [0, 1]. Exact in float32 too. */
export function hashBits(h: number, shift: number): number {
  return ((h >>> shift) & 1023) / 1023;
}

/** Seeds of the hash's uses, so they do not correlate. */
export const SEED_SITE = 0;
export const SEED_STAND = 0x51ed27;
export const SEED_LUMP = 0x2c1b3c;
export const SEED_SHADE = 0x7a3d91;
export const SEED_WARP = 0x2b7e15;
export const SEED_CLEARING = 0x4c1e3a;
export const SEED_EDGE = 0x5d3b29;

export interface Stand {
  /** The stand's lattice cell, for seeding what grows in it. */
  cell: [number, number, number];
  /** The stand's hash (SEED_STAND), for further draws. */
  hash: number;
  /** 1 for a stand of mostly conifers, 0 for mostly broadleaf. */
  conifer: number;
  /** The stand's share of conifers, 0..1 (D-295). */
  coniferFrac: number;
  /** Mature canopy height of the stand (m), before lumps. */
  height: number;
  /** Albedo multiplier. */
  shade: number;
}

const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** Conifer share of stands at an annual mean temperature (°C), as the terrain's canopy shading. */
export function coniferShare(meanT: number): number {
  return smooth(CONIFER_T[0], CONIFER_T[1], meanT);
}

/**
 * Annual mean temperatures (°C) between which stands turn from broadleaf to
 * conifer: all conifer in the cold. The terrain's canopy
 * shading uses the same pair.
 */
export const CONIFER_T = [11, 6] as const;

/**
 * Share of pines among a conifer stand's trees: none in the cold, where stands
 * are all pointed firs, up to 40% in warm conifer forest.
 */
export function pineShare(meanT: number): number {
  return 0.4 * smooth(4, 9, meanT);
}

/**
 * How far the canopy has risen at a forest density: 0 on the
 * edge's contour, 1 a little inside it. The canopy shell rises from the ground
 * at the edge by this; trees there stand at EDGE_TREES of the stand's height
 * and grow to full height inside.
 */
export const EDGE_RISE = 0.12;
export const EDGE_TREES = 0.55;
export function edgeRise(forest: number): number {
  return smooth(CANOPY_THRESHOLD, CANOPY_THRESHOLD + EDGE_RISE, forest);
}

/** Tropical share at an annual mean temperature (°C). */
export function tropicalShare(meanT: number): number {
  return smooth(18, 24, meanT);
}

/**
 * The stand at point `p` on the sea-level sphere (planet-centered m: the unit
 * direction times the radius), given the conifer and tropical shares there.
 */
/** The nearest site of a jittered-lattice Voronoi diagram, and how far the boundary is. */
export interface VoronoiCell {
  /** The nearest site's lattice cell. */
  cell: [number, number, number];
  /** The second-nearest site's lattice cell. */
  cell2: [number, number, number];
  /** Distance (m) from the point to the bisector between the two sites: 0 on a boundary. */
  edge: number;
}

/**
 * The cell of point (x, y, z) (m) in a 3D Voronoi diagram with one site per
 * lattice cell of `size` m, jittered within its cell by `cellHash` (seed
 * `seed`). Points on the sea-level sphere cut it into irregular polygons. The
 * TSL twin `voronoiCellNode` finds the same nearest site.
 */
export function voronoi(x: number, y: number, z: number, size: number, seed: number): VoronoiCell {
  const qx = x / size;
  const qy = y / size;
  const qz = z / size;
  const ix = Math.floor(qx);
  const iy = Math.floor(qy);
  const iz = Math.floor(qz);
  const fx = qx - ix;
  const fy = qy - iy;
  const fz = qz - iz;
  let best = Infinity;
  let second = Infinity;
  const b = [0, 0, 0, 0, 0, 0];
  const b2 = [0, 0, 0, 0, 0, 0];
  for (let dz = -1; dz <= 1; dz++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const h = cellHash(ix + dx, iy + dy, iz + dz, seed);
        const sx = dx + 0.1 + 0.8 * hashBits(h, 0);
        const sy = dy + 0.1 + 0.8 * hashBits(h, 10);
        const sz = dz + 0.1 + 0.8 * hashBits(h, 20);
        const rx = sx - fx;
        const ry = sy - fy;
        const rz = sz - fz;
        const d = rx * rx + ry * ry + rz * rz;
        if (d < best) {
          second = best;
          b2.splice(0, 6, ...b);
          best = d;
          b.splice(0, 6, dx, dy, dz, sx, sy, sz);
        } else if (d < second) {
          second = d;
          b2.splice(0, 6, dx, dy, dz, sx, sy, sz);
        }
      }
    }
  }
  // The bisector's distance: (|p − s2|² − |p − s1|²) / (2 |s2 − s1|), in cells, then meters.
  const gap = exact.hypot(b2[3]! - b[3]!, b2[4]! - b[4]!, b2[5]! - b[5]!);
  return {
    cell: [ix + b[0]!, iy + b[1]!, iz + b[2]!],
    cell2: [ix + b2[0]!, iy + b2[1]!, iz + b2[2]!],
    edge: ((second - best) / (2 * Math.max(gap, 1e-9))) * size,
  };
}

/**
 * A stand's share of conifers (D-295): about the climate's share `conifer`, spread by the
 * stand's draw `u` (0..1) up to the nearer of 0 and 1, pushed toward the ends so some stands are
 * pure; the mean over stands is the climate's share, and the cold and the warmth stay pure.
 */
export function coniferFraction(conifer: number, u: number): number {
  const v = smooth(0, 1, smooth(0, 1, u));
  return Math.min(1, Math.max(0, conifer + (v - 0.5) * 2 * Math.min(conifer, 1 - conifer)));
}

/** The point the stands' lattice reads for sea-level point (x, y, z): warped (D-294). */
export function standPoint(
  x: number,
  y: number,
  z: number,
  seed: number,
): [number, number, number] {
  const s = seed ^ SEED_WARP;
  const { cell, amp } = STAND_WARP;
  return [
    x + amp * canopyLumpAt(x, y, z, cell, s),
    y + amp * canopyLumpAt(x, y, z, cell, s ^ 0x1f3),
    z + amp * canopyLumpAt(x, y, z, cell, s ^ 0x2e7),
  ];
}

/** The stand of lattice cell `cell`, given the conifer and tropical shares. */
export function standOfCell(
  cell: [number, number, number],
  conifer: number,
  tropical: number,
  seed: number,
): Stand {
  const h = cellHash(cell[0], cell[1], cell[2], seed ^ SEED_STAND);
  const coniferFrac = coniferFraction(conifer, hashBits(h, 0));
  const isConifer = coniferFrac >= 0.5 ? 1 : 0;
  const age = hashBits(h, 10);
  const kind = isConifer ? STAND_HEIGHTS.conifer : STAND_HEIGHTS.broadleaf;
  let height = kind[0] + kind[1] * age;
  height += (STAND_HEIGHTS.tropical[0] + STAND_HEIGHTS.tropical[1] * age - height) * tropical;
  if (hashBits(h, 20) < YOUNG_SHARE) height *= YOUNG_HEIGHT;
  const shade =
    STAND_SHADE[0] +
    STAND_SHADE[1] * hashBits(cellHash(cell[0], cell[1], cell[2], seed ^ SEED_SHADE), 0);
  return { cell, hash: h, conifer: isConifer, coniferFrac, height, shade };
}

export function standAt(
  x: number,
  y: number,
  z: number,
  conifer: number,
  tropical: number,
  seed: number,
): Stand {
  const [wx, wy, wz] = standPoint(x, y, z, seed);
  const { cell } = voronoi(wx, wy, wz, STAND_CELL, seed ^ SEED_SITE);
  return standOfCell(cell, conifer, tropical, seed);
}

/**
 * The share of trees at a point that belong to the stand across the nearest border: a half on
 * the border, none `BORDER_MIX` m inside (D-294).
 */
export function borderShare(edge: number): number {
  return 0.5 * (1 - smooth(0, BORDER_MIX, edge));
}

/**
 * The stand a tree at (x, y, z) belongs to, by its draw `pick` (0..1): its own stand's, or near a
 * border, by `borderShare`, the neighbor's, so the border between two stands is a band where
 * their trees mix, not a line (D-294).
 */
export function treeStandAt(
  x: number,
  y: number,
  z: number,
  conifer: number,
  tropical: number,
  seed: number,
  pick: number,
): Stand {
  const [wx, wy, wz] = standPoint(x, y, z, seed);
  const v = voronoi(wx, wy, wz, STAND_CELL, seed ^ SEED_SITE);
  return standOfCell(pick < borderShare(v.edge) ? v.cell2 : v.cell, conifer, tropical, seed);
}

/** The clearings' noise at a sea-level point, in about [-1, 1] (D-296). */
export function clearingNoise(x: number, y: number, z: number, seed: number): number {
  const s = seed ^ SEED_CLEARING;
  return (
    CLEARING.weights[0] * canopyLumpAt(x, y, z, CLEARING.cells[0], s) +
    CLEARING.weights[1] * canopyLumpAt(x, y, z, CLEARING.cells[1], s ^ 0x9e37)
  );
}

/**
 * The forest's cover at a sea-level point (D-296, D-297, D-299): the map's density `forest`,
 * roughened at its edge (EDGE_ROUGH), thinned on
 * ground steeper than STEEP (slope in m/m) and opened in clearings where the clearings' noise
 * exceeds a threshold that rises with the density. Every consumer (the trees, the canopy
 * height, the shell, the terrain's canopy shading) reads the density through this.
 */
export function forestCover(
  x: number,
  y: number,
  z: number,
  forest: number,
  slope: number,
  seed: number,
): number {
  if (forest <= 0) return 0;
  const bell = 4 * forest * (1 - Math.min(forest, 1));
  forest = Math.min(
    1,
    Math.max(
      0,
      forest + EDGE_ROUGH.amp * bell * canopyLumpAt(x, y, z, EDGE_ROUGH.cell, seed ^ SEED_EDGE),
    ),
  );
  const n = clearingNoise(x, y, z, seed);
  const t0 = CLEARING.sparse + (CLEARING.dense - CLEARING.sparse) * smooth(0.45, 0.95, forest);
  const gap = smooth(t0, t0 + CLEARING.width, n);
  const steep = smooth(STEEP.from, STEEP.to, slope + STEEP.spots * n);
  return Math.max(0, forest * (1 - steep) - CLEARING.depth * gap);
}

/** Canopy lumps: value noise in [-1, 1] with a lattice of LUMP_CELL m. */
export function canopyLump(x: number, y: number, z: number, seed: number): number {
  return canopyLumpAt(x, y, z, LUMP_CELL, seed ^ SEED_LUMP);
}

/** Value noise in [-1, 1] on a lattice of `cell` m, hashed with `seed` as given. */
export function canopyLumpAt(x: number, y: number, z: number, cell: number, seed: number): number {
  const qx = x / cell;
  const qy = y / cell;
  const qz = z / cell;
  const ix = Math.floor(qx);
  const iy = Math.floor(qy);
  const iz = Math.floor(qz);
  const s = (t: number) => t * t * (3 - 2 * t);
  const ux = s(qx - ix);
  const uy = s(qy - iy);
  const uz = s(qz - iz);
  const at = (dx: number, dy: number, dz: number) =>
    hashBits(cellHash(ix + dx, iy + dy, iz + dz, seed), 0);
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const x0 = lerp(lerp(at(0, 0, 0), at(1, 0, 0), ux), lerp(at(0, 1, 0), at(1, 1, 0), ux), uy);
  const x1 = lerp(lerp(at(0, 0, 1), at(1, 0, 1), ux), lerp(at(0, 1, 1), at(1, 1, 1), ux), uy);
  return lerp(x0, x1, uz) * 2 - 1;
}

/** The canopy top above the ground in a stand (m): its height with the lumps. */
export function standTop(stand: Stand, x: number, y: number, z: number, seed: number): number {
  return stand.height * (1 + LUMP * canopyLump(x, y, z, seed));
}

/**
 * The canopy height field H (m above the ground) at sea-level sphere point
 * `p`: zero where the forest's cover (the map's density `forestMap` through `forestCover`, with
 * the ground's slope in m/m) is under the threshold, the stand's lumpy top where the canopy
 * is closed.
 */
export function canopyHeight(
  x: number,
  y: number,
  z: number,
  forestMap: number,
  meanT: number,
  seed: number,
  slope = 0,
): number {
  const forest = forestCover(x, y, z, forestMap, slope, seed);
  if (forest < CANOPY_THRESHOLD) return 0;
  const stand = standAt(x, y, z, coniferShare(meanT), tropicalShare(meanT), seed);
  return standTop(stand, x, y, z, seed) * (EDGE_TREES + (1 - EDGE_TREES) * edgeRise(forest));
}

// ---- Fields, hedgerows and tree rows ----

/** Field lattice (m): one Voronoi site per cell, so fields are about this wide. */
export const FIELD_CELL = 256;
export const SEED_FIELD = 0x3f1a77;
export const SEED_CROP = 0x5b2e19;
export const SEED_HEDGE = 0x6d40c3;
export const SEED_REGION = 0x1e9b55;

/** The field at sea-level point p, and how far its boundary is (m). */
export function fieldAt(x: number, y: number, z: number, seed: number): VoronoiCell {
  return voronoi(x, y, z, FIELD_CELL, seed ^ SEED_FIELD);
}

/** A field boundary's draw in [0, 1], the same seen from either field. */
export function edgeDraw(a: readonly number[], b: readonly number[], seed: number): number {
  const ha = cellHash(a[0]!, a[1]!, a[2]!, seed ^ SEED_HEDGE);
  const hb = cellHash(b[0]!, b[1]!, b[2]!, seed ^ SEED_HEDGE);
  return hashBits(cellHash(ha ^ hb, (ha + hb) | 0, 0, seed ^ SEED_HEDGE), 0);
}

/** Regions over which field traditions differ (m): the lattice of `regionalTerm`. */
export const REGION_CELL = 400_000;

/** A smooth regional term in [0, 1] (value noise on a lattice of REGION_CELL m). */
export function regionalTerm(x: number, y: number, z: number, seed: number): number {
  return canopyLumpAt(x, y, z, REGION_CELL, seed ^ SEED_REGION) * 0.5 + 0.5;
}

/**
 * The share of field boundaries hedged. Hedgerows follow
 * the climate, not the biome: temperate maritime climates (a seasonal half-range
 * under about 6.5–11 K, wet: Normandy's is about 6 K) are hedged like bocage, more
 * on rolling ground, by a regional term so similar climates differ; continental
 * plains (the Midwest's half-range is about 14 K) keep a few shelterbelts.
 */
export function hedgeShare(
  halfRange: number,
  moisture: number,
  meanT: number,
  slope: number,
  region: number,
): number {
  // Temperate only: tropical climates have small seasonal ranges too (annual mean 4–16 °C).
  const temperate = smooth(2, 6, meanT) * smooth(18, 14, meanT);
  const maritime = smooth(11, 6.5, halfRange) * smooth(0.3, 0.55, moisture) * temperate;
  const rolling = 0.6 + 0.4 * smooth(0.01, 0.06, slope);
  const bocage = maritime * rolling * smooth(0.4, 0.6, region);
  const shelterbelts = 0.12 * smooth(10, 13, halfRange) * smooth(0.15, 0.3, moisture);
  return Math.max(bocage, shelterbelts);
}
