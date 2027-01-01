/** The numbers of the level map (P-089): tuning values, all lengths in meters. */

/** Bump when the same world would get another level map: kept ones are made anew. */
export const DIRECTOR_VERSION = 1;

/** Marks a cell without an area where the areas are told by cell: the sea. */
export const NO_AREA = 0xffff;

/** A line through points, level beyond both ends: `[x, y]` with x rising. */
export type Line = readonly (readonly [x: number, y: number])[];

export function along(line: Line, x: number): number {
  if (x <= line[0]![0]) return line[0]![1];
  for (let i = 1; i < line.length; i++) {
    const [x1, y1] = line[i]!;
    if (x > x1) continue;
    const [x0, y0] = line[i - 1]!;
    return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return line[line.length - 1]![1];
}

export const LEVELS = {
  top: 50,
  /** The level a way has reached at a distance by road from its start. */
  curve: [
    [0, 1],
    [2_500, 5],
    [8_000, 10],
    [25_000, 20],
    [55_000, 30],
    [95_000, 40],
    [150_000, 50],
  ] as Line,
  /** How wide an area of a level is. */
  size: [
    [1, 3_000],
    [5, 3_200],
    [10, 4_500],
    [20, 6_000],
    [30, 11_000],
    [40, 16_500],
    [50, 17_500],
  ] as Line,
  /** The fewest levels in a band. */
  band: 3,
  /**
   * Beside the ways: the level of a place by how peopled the country round it is. The homelands are
   * ranked by it, so that every world has land for all: a tenth of them, the most peopled, for levels up
   * to 20, and so on to the emptiest.
   */
  wild: [
    [0, 50],
    [0.12, 46],
    [0.4, 38],
    [0.7, 29],
    [0.9, 20],
    [1, 11],
  ] as Line,
  /** How far (m) a settlement is felt, and a town's own fields, which count for more. */
  felt: 45_000,
  fields: 12_000,
  /** Round a shard the land is for the highest: from the first distance on it falls to what it would be. */
  shard: [10_000, 35_000],
  /** How far beyond its own area a way's level is felt. */
  pull: 9_000,
  /** What the ground near a start costs over the way as the crow flies. */
  winding: 1.25,
} satisfies Record<string, unknown>;

export const WAY = {
  length: 150_000,
  /** How much longer a way may be for the sake of what lies on it. */
  most: 172_000,
  /** A way shorter than this has no room for fifty levels: its curve is not stretched any further. */
  least: 90_000,
  /** The capital lies on the way where the road to it is within these. */
  capital: [18_000, 105_000],
  /** Steps in which a way is looked at. */
  step: 2_000,
  /** How near something must lie to be a sight of the way. */
  sight: 3_500,
  /** Two parts of a way this far apart by road should not come nearer than this. */
  apart: [25_000, 9_000],
  /** From the first distance along it on, a way should lie this share of the distance from its start. */
  outward: [35_000, 0.45],
  /** How many ends are looked at. */
  ends: 240,
} satisfies Record<string, unknown>;

export const START = {
  /** A start's ground: the slope (rise over run) a start may have within `within`, its mean. */
  slope: 0.15,
  within: 500,
  /** People above the ground that make it a village rather than a few houses. */
  people: 120,
  /** Below this the engine gives a village no inn (D-1554). */
  inn: 90,
  /** The country round it (m) that should be land. */
  room: 7_000,
} satisfies Record<string, unknown>;

/** How fast a hero runs (m/s), for what is told in minutes. */
export const RUN = 9;

/** Who camps in the land (WP-3.22). */
export const HAUNTS = {
  /** One place for a group in every square this wide, somewhere in its inner part, and how often it has one. */
  every: 620,
  inner: 0.7,
  share: 0.88,
  /**
   * None within this of a village's houses. How far those reach goes by the root of its people: measured on 40
   * villages of each size from 20 to 900 people, none reaches farther than this.
   */
  clear: 150,
  houses: { base: 40, root: 9, town: 13 },
  /** Beyond its houses a village's fields: bjäror keep to them, from this level on. */
  fields: 900,
  bjara: 5,
  /** How many of the ruins, graves, battlefields and villas have their dead, and how many their robbers. */
  dead: 0.35,
  robbed: 0.3,
  /**
   * Beside a way: one group in every stretch this long (two minutes and a half at a run), put off its middle by up
   * to half this share of it, so far from the road, and no other group nearer to the road than `own`.
   */
  road: { every: 1_350, waver: 0.4, off: [60, 125], own: 330 },
  /** Another group keeps this far from a place of the past that has one. */
  apart: 260,
  /** Up to this level a hero alone meets what it can beat, and little else, which keeps off the way. */
  gentle: 5,
  hard: { early: 0.06, later: 0.22, off: 300, from: 3 },
  /** Jättevargar lead a pack from this level on. */
  leader: 12,
} satisfies Record<string, unknown>;
