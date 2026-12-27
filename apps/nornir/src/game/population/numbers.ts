/**
 * The numbers of the population (P-027), in one table. Rates are per world day of 24 hours, of which
 * an adventurer is active eight; levels are those of `../classes` (1 to 50).
 */
import { CLASS_IDS } from '../classes';

export const POPULATION = {
  /** Adventurers per inhabitant (P-027, section 1). */
  share: 0.02,
  /** Ten bands of five levels. */
  bands: 10,
  bandLevels: 5,
  /** Nobody is above this level when the game begins (section 8). */
  startLevel: 30,
  /** Hours from one tick of the field to the next; a tick falls on a whole multiple of it. */
  tickHours: 24,
  /** Days the field runs before the player arrives, and the hour of day 0 at which they do. */
  warmUpDays: 30,
  startHour: 8,
  activeHours: 8,
  /** Lost lives per active hour (section 6: half survive 250 active hours), before the land's danger. */
  hazard: 0.0028,
  /** What the land makes of it: behind the borders, and in cells that touch a hostile side's. */
  danger: { heartland: 0.85, borderland: 1.5, mean: 1 },
  /** Days a band takes to level through: 80 to 110 active hours each, some 800 to the last level. */
  bandDays: [9, 9, 10, 10, 10, 11, 11, 12, 12, 14],
  /** How far luck moves one hero's progress in one tick: a factor between 1 − luck and 1 + luck. */
  luck: 0.5,
  /** Those who lay it down, per day: of anyone, and of those in the last band. */
  retire: { any: 0.001, last: 0.07 },
  /** Pull of the target on the arrivals: the share of a shortfall made good in a day. */
  refill: 0.05,
  move: {
    /** Chance a day to go to a neighboring cell: wherever one is, and where a neighbor fits better. */
    any: 0.08,
    misfit: 0.45,
    /** Levels of difference that make a cell e times less attractive. */
    levels: 6,
    /** Meters that do the same. */
    far: 60_000,
    road: 1.4,
    /** Another side's land: how welcome an adventurer is there. */
    welcome: { own: 1, nobody: 0.6, allied: 0.5, friendly: 0.4, wary: 0.2, hostile: 0.2 },
  },
  /** Straight-line speed on a journey (m/s): 7.2 km/h, a mount at a walk and trot with its rests. */
  speed: 2,
  /** Nobody is ever seen to go faster than this (m/s). */
  topSpeed: 3,
  /** Hunting grounds, roads and inns lie within this of the settlement one keeps to (m). */
  round: 2_500,
  reach: 100_000,
  roll: 100,
  camps: {
    each: 2,
    /** Chance a day that one adventurer of fitting level clears it, and that it fills again. */
    clear: 0.012,
    refill: 0.1,
    /** Most that go together. */
    company: 5,
  },
  past: {
    /** Deeds a newly met hero may claim, and the chance to take one that fits, by its level. */
    most: 3,
    chance: [0.25, 0.7],
    kin: 0.08,
    /** Levels a year in the quiet years before the game. */
    pace: [1.2, 3],
    age: [16, 25],
    /** Meters a day a past may cover between two deeds. */
    stride: 60_000,
  },
  /** A followed hero of one's own side who loses a fight comes out of it alive this often (section 6). */
  escape: 0.6,
  region: {
    radius: 175_000,
    /** Least share of a region's people for a side to have adventurers in it (section 8). */
    least: 0.15,
  },
} as const;

export const CLASSES_OF = CLASS_IDS;
export const BANDS = POPULATION.bands;
export const CLASS_COUNT = CLASS_IDS.length;

export const ACTIVITIES = [
  'resting',
  'hunting',
  'questing',
  'delving',
  'traveling',
  'skirmishing',
] as const;
export type Activity = (typeof ACTIVITIES)[number];

/**
 * Shares of the activities by time of day, in the order of `ACTIVITIES`. World events come with
 * phase 9. Skirmishes happen in the borderlands alone; elsewhere their share goes to the hunt.
 */
export const RHYTHM: readonly { until: number; shares: readonly number[] }[] = [
  { until: 6, shares: [0.94, 0.02, 0.01, 0.01, 0.01, 0.01] },
  { until: 9, shares: [0.45, 0.17, 0.16, 0.04, 0.15, 0.03] },
  { until: 17, shares: [0.16, 0.32, 0.24, 0.1, 0.12, 0.06] },
  { until: 21, shares: [0.5, 0.16, 0.12, 0.08, 0.1, 0.04] },
  { until: 24, shares: [0.85, 0.05, 0.03, 0.03, 0.03, 0.01] },
];

export const bandOf = (level: number): number =>
  Math.min(BANDS - 1, Math.floor((level - 1) / POPULATION.bandLevels));
/** First level of a band. */
export const firstOf = (band: number): number => band * POPULATION.bandLevels + 1;
