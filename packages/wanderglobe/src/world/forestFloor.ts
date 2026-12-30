/**
 * The forest floor (WP-2.231a): what lies and grows under the canopy, as pure functions of the
 * site. Two layers of it, which `placement/floor.ts` puts on the ground:
 *
 * - **The thin cover** (`floorMix`): ferns, moss, branches, stones, bushes, saplings and
 *   mushrooms, per cell of the cover's lattice (about 6 m). The forest's kind, its water and its
 *   rock set the shares, and patterns 25 to 300 m wide move them, so a walk leads from a fern bed
 *   over bare litter into a mossy place and one forest is not like the next.
 * - **The set pieces** (`FLOOR_PIECES`): groups a walker remembers, 40 to 150 m apart, each where
 *   the site gives it a reason (`pieceWeights`): boulders under a slope they came down, a nurse
 *   log where it is wet, ferns in a hollow, a ring of old stumps on level ground.
 *
 * One draw of the world's stream makes the floors' seed (`floorSeed`); all else is integer hashes
 * and value noise of the place (`canopyLumpAt`), as the ground cover's.
 */
import * as exact from '../core/exact';
import { rng } from '../core/rng';
import type { WorldSeed } from '../core/rng';
import { canopyLumpAt } from './canopy';

/** The floor's own models (data/models/floor-*.json) and what it takes from the cover's kit. */
export const FLOOR_KINDS = [
  'floor-fern',
  'floor-moss',
  'floor-branch',
  'floor-cones',
  'floor-log',
  'floor-boulder',
  'floor-boulder-tall',
  'floor-boulder-low',
  'floor-erratic',
  'floor-stump',
  'floor-giant-fir',
  'floor-giant-broad',
  'floor-nurse',
  'floor-snag',
  'floor-sapling-fir',
  'floor-sapling-leaf',
  'floor-bush',
  'cover-mushrooms-brown',
  'cover-mushrooms-red',
] as const;
export type FloorKind = (typeof FLOOR_KINDS)[number];

/** Each kind's height at scale 1 (m): the top of its model (tests check them against the specs). */
export const FLOOR_HEIGHT: Readonly<Record<FloorKind, number>> = {
  'floor-fern': 0.68,
  'floor-moss': 0.2,
  'floor-branch': 0.36,
  'floor-cones': 0.08,
  'floor-log': 0.88,
  'floor-boulder': 1.28,
  'floor-boulder-tall': 1.89,
  'floor-boulder-low': 0.7,
  'floor-erratic': 4.54,
  'floor-stump': 0.31,
  'floor-giant-fir': 3.57,
  'floor-giant-broad': 4.42,
  'floor-nurse': 0.98,
  'floor-snag': 6.73,
  'floor-sapling-fir': 1.75,
  'floor-sapling-leaf': 1.9,
  'floor-bush': 1.035,
  'cover-mushrooms-brown': 0.15,
  'cover-mushrooms-red': 0.12,
};

/** Rock: its own color, no sway. */
export const FLOOR_ROCKS: ReadonlySet<string> = new Set([
  'floor-boulder',
  'floor-boulder-tall',
  'floor-boulder-low',
  'floor-erratic',
]);
/** Wood and mushrooms: neither rock nor plant. */
export const FLOOR_SOLIDS: ReadonlySet<string> = new Set([
  'floor-cones',
  'floor-branch',
  'floor-log',
  'floor-stump',
  'floor-giant-fir',
  'floor-giant-broad',
  'floor-nurse',
  'floor-snag',
  'cover-mushrooms-brown',
  'cover-mushrooms-red',
]);

/** A place under the canopy, as the floor's rules read it. */
export interface FloorSite {
  /** The climate's moisture (0..1). */
  moisture: number;
  /** Annual mean temperature (°C). */
  meanT: number;
  /** The stand's share of conifers (0..1) and how tropical the forest is (0..1). */
  conifer: number;
  tropical: number;
  /** Slope of the ground (m/m). */
  steep: number;
  /** How far the ground lies under its surroundings 24 m off (m; negative on a rise). */
  hollow: number;
}

/** The floor's patterns at a place, each -1..1 or so. */
export interface FloorPattern {
  /** Beds of one thing, about 25 m across. */
  bed: number;
  /** Another such, on its own. */
  spot: number;
  /** Which way this piece of the forest goes, about 90 m across. */
  drift: number;
  /** How rocky the ground is here, about 300 m across. */
  rock: number;
  /** How much old wood lies, about 260 m across. */
  old: number;
  /** What the wet floor is made of, about 500 m across: ferns below 0, moss and shrubs over it. */
  kin: number;
}

const SEED = {
  bed: 0x1b873593,
  spot: 0x2545f491,
  drift: 0x3c6ef372,
  rock: 0x5bd1e995,
  old: 0x71374491,
  kin: 0x59f111f1,
};

/** The world's seed for its floors. */
export function floorSeed(worldSeed: WorldSeed): number {
  return Math.floor(rng(worldSeed, 'forest-floor').nextFloat() * 2 ** 32) >>> 0;
}

/** The patterns at a point (m, on the sphere). */
export function floorPattern(x: number, y: number, z: number, seed: number): FloorPattern {
  const at = (cell: number, s: number) => canopyLumpAt(x, y, z, cell, (seed ^ s) | 0);
  return {
    bed: at(25, SEED.bed),
    spot: at(17, SEED.spot),
    drift: at(90, SEED.drift),
    rock: at(300, SEED.rock),
    old: at(260, SEED.old),
    kin: at(500, SEED.kin),
  };
}

function smooth(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** How wet the ground is: the climate's water, more in a hollow and less on a rise or a slope. */
export function floorWet(s: FloorSite): number {
  const lie = Math.min(0.25, Math.max(-0.25, s.hollow * 0.09)) - 0.2 * smooth(0.25, 0.7, s.steep);
  return Math.min(1, Math.max(0, s.moisture + lie));
}

/** How rocky the ground is (0..1): the country's rock, and more on a slope. */
export function floorRock(s: FloorSite, p: FloorPattern): number {
  return Math.min(1, smooth(-0.05, 0.6, p.rock) + smooth(0.22, 0.6, s.steep));
}

/** Mean items per cell of each kind of the thin cover, at full cover. */
export type FloorMix = Partial<Record<FloorKind, number>>;

/** The thin cover at a site: how many of each kind stand in a cell, on the mean. */
export function floorMix(s: FloorSite, p: FloorPattern): FloorMix {
  const wet = floorWet(s);
  const rock = floorRock(s, p);
  const frost = smooth(-3, 2, s.meanT);
  const leafy = 1 - s.conifer;
  // Ferns stand in beds with litter between them: wide ones where it is wet, a few in the dry.
  const beds = smooth(0.05, 0.45, p.bed + 0.55 * p.drift + 0.9 * (wet - 0.6));
  const ferns = beds * smooth(0.3, 0.75, wet) * frost;
  // Moss swells where the ferns do not, over rock and in the wet.
  const moss =
    smooth(0.05, 0.5, p.spot - 0.35 * p.drift + 0.7 * (wet - 0.6)) * smooth(0.4, 0.8, wet);
  // Under conifers the ground is branches and needles; under leaves the shrubs come in.
  const litter = smooth(-0.15, 0.45, -p.bed + 0.4 * p.drift);
  const shrubs = smooth(0.1, 0.5, p.spot + 0.5 * p.drift) * (0.45 + 0.55 * leafy);
  const stones = smooth(0.25, 0.8, rock) * smooth(-0.1, 0.4, p.spot);
  // Young trees come up together where light once fell.
  const young = smooth(0.35, 0.65, p.bed - 0.6 * p.drift);
  const wood = smooth(-0.3, 0.6, p.old);
  // One wet wood is known by its ferns, the next by its moss and shrubs, and the tropics' by shrubs.
  const mossy = smooth(-0.3, 0.3, p.kin + 0.35 * s.tropical);
  return {
    'floor-fern': 9 * ferns * (1 - 0.8 * mossy) * (1 - 0.25 * s.tropical),
    'floor-moss': 1.6 * moss * frost * (1 + 1.6 * mossy),
    'floor-branch': (0.35 + 0.75 * s.conifer) * litter + 0.12,
    'floor-cones': 1.5 * s.conifer * smooth(-0.35, 0.35, p.drift - 0.5 * p.bed),
    'floor-log': 0.03 + 0.06 * wood,
    'floor-boulder-low': 0.9 * stones,
    'floor-boulder': 0.35 * stones,
    'floor-bush': (0.6 + 1.3 * s.tropical) * (1 + mossy) * shrubs * smooth(0.15, 0.45, wet),
    'floor-sapling-fir': 1.1 * young * s.conifer * smooth(0.25, 0.5, wet),
    'floor-sapling-leaf': 0.8 * young * leafy * smooth(0.25, 0.5, wet) * (1 + 0.6 * mossy),
    'cover-mushrooms-brown': 0.5 * smooth(0.2, 0.6, p.spot - p.bed) * wet * frost,
    'cover-mushrooms-red': 0.3 * smooth(0.3, 0.6, p.bed - p.spot) * s.conifer * wet * frost,
  };
}

/** The set pieces. */
export const FLOOR_PIECES = [
  /** A great tree down, its root plate torn up, ferns in the pit behind it. */
  'giant',
  /** Mossy boulders under the slope they came down. */
  'boulders',
  /** A ring of old, low stumps, mushrooms inside it. */
  'stumps',
  /** An old log, sunk and broken, young trees growing along its back. */
  'nurse',
  /** A natural hollow full of tall ferns. */
  'hollow',
  /** One very large boulder on its own, with a few that broke off it. */
  'erratic',
  /** A trunk snapped high, its top lying where it fell. */
  'snag',
] as const;
export type FloorPieceKind = (typeof FLOOR_PIECES)[number];

/** What a set piece's place offers besides its `FloorSite`. */
export interface PieceSite extends FloorSite {
  /** How the ground rises uphill of it, 30 to 60 m off (m/m): what rolls down stops here. */
  above: number;
  /** How far under a ring 16 m off it lies (m). */
  bowl: number;
}

/** How well each piece suits a place (0: not at all), before the draw. */
export function pieceWeights(s: PieceSite, p: FloorPattern): Record<FloorPieceKind, number> {
  const wet = floorWet(s);
  const rock = floorRock(s, p);
  const level = 1 - smooth(0.12, 0.25, s.steep);
  const lies = 1 - smooth(0.28, 0.42, s.steep);
  return {
    giant: 2.2 * lies * (0.6 + 0.6 * smooth(-0.4, 0.5, p.old)),
    boulders: (3 * smooth(0.18, 0.4, s.above) + 0.9 * rock) * (1 - smooth(0.6, 0.8, s.steep)),
    stumps: 0.75 * level * (1 - s.tropical) * smooth(-0.2, 0.5, p.old),
    nurse: 1.3 * lies * smooth(0.45, 0.8, wet),
    hollow: 5 * smooth(0.5, 1.3, s.bowl) * smooth(0.4, 0.65, wet),
    erratic: (0.25 + 0.8 * rock) * (1 - smooth(0.25, 0.4, s.steep)),
    snag: 0.45 * lies * (0.7 + 0.6 * (1 - wet)),
  };
}

/**
 * What a stretch of forest has more of, about 600 m across: a factor on each piece's weight, from a
 * quarter to four times, so one forest is known by its boulders and the next by its fallen giants.
 */
export function pieceTaste(
  x: number,
  y: number,
  z: number,
  seed: number,
): Record<FloorPieceKind, number> {
  const out = {} as Record<FloorPieceKind, number>;
  FLOOR_PIECES.forEach((kind, i) => {
    out[kind] = exact.exp(
      1.9 * canopyLumpAt(x, y, z, 600, (seed ^ Math.imul(i + 1, 0x9e3779b1)) | 0),
    );
  });
  return out;
}
