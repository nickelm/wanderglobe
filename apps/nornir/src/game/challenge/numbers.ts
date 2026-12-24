/**
 * The challenge's numbers in one table (WP-2.125a; D-695, D-696): which village and which peak, the
 * clock, and what counts as reaching the top. SI units (Rule 1); every figure is a tuning value.
 */
import { Biome } from '@nickelm/wanderglobe/query';

const DEG = Math.PI / 180;

/** What a village and a peak must meet under one rule. */
export interface ChallengeBands {
  /** From the village to the peak, in a straight line (m). */
  distance: readonly [number, number];
  /** The peak's top over the village (m). */
  climb: readonly [number, number];
  /** How far the top stands over the ground nearer than the mountain (rad). */
  overHorizon: number;
  /** The mean slope within `village.slopeReach` of the village at most (rad). */
  slope: number;
  /** A river at most this far from the village (m). */
  river: number;
}

export const CHALLENGE = {
  /** D-695's bands, then the same widened once and twice. */
  bands: [
    {
      distance: [4000, 12_000],
      climb: [500, 2000],
      overHorizon: 1 * DEG,
      slope: 12 * DEG,
      river: 2000,
    },
    {
      distance: [3000, 14_000],
      climb: [350, 2500],
      overHorizon: 0.7 * DEG,
      slope: 15 * DEG,
      river: 4000,
    },
    {
      distance: [2500, 16_000],
      climb: [200, 3000],
      overHorizon: 0.4 * DEG,
      slope: 18 * DEG,
      river: 8000,
    },
  ] satisfies ChallengeBands[],
  village: {
    /** The people a village has fewer than, and a hamlet (D-067). */
    most: 1000,
    hamlet: 100,
    /** The mild biomes and how cozy each is, 0 to 1. */
    mild: new Map<number, number>([
      [Biome.TemperateForest, 1],
      [Biome.TemperateGrassland, 1],
      [Biome.Shrubland, 0.85],
      [Biome.TemperateRainforest, 0.75],
    ]),
    slopeReach: 1000,
    /** The slope is sampled this far apart (m). */
    slopeStep: 200,
  },
  peak: {
    /** A height is a peak from this much prominence (m). */
    prominence: 150,
    /** Unnamed heights are looked for on a grid of this step (m). */
    step: 200,
    /** The mountain's top is looked for within this of the peak's place (m). */
    top: 600,
  },
  sight: {
    /** The eye over the ground in the village (m). */
    eye: 1.7,
    /** The ray goes to a point this far under the top (m). */
    under: 20,
    /** The mountain's own flank begins at this share of the way. */
    flank: 0.85,
    /** The ground nearer than this share of the way is the horizon the top stands over. */
    near: 0.6,
    /** The skyline: a ray this far over the top meets no ground out to `skyline` m. */
    over: 0.2 * DEG,
    skyline: 50_000,
    /** The rays' steps before the top and behind it (m): level-6 samples are 48 m apart. */
    step: 48,
    farStep: 150,
    /** The first meters are the village's own square (m). */
    from: 30,
  },
  /** No more than this share of the straight way may lie in the sea. */
  water: 0.1,
  /** The last meters under the top, looked at along this many straight ways up, on this step. */
  approach: { reach: 600, ways: 16, step: 60 },
  /** How many pairs are looked at on the fine ground under one rule, and how many that pass are weighed. */
  tries: 40,
  enough: 4,
  /** The coziest villages are searched for unnamed heights this many at a time, */
  cozy: 8,
  /** and so many times over before the bands widen. */
  rounds: 4,
  /** The drawn top is looked for within this of the peak's place, on this grid (m). */
  top: { reach: 30, step: 3, fine: 1, moves: 6 },
  /** The clock (D-696). */
  clock: {
    /** The straight way's time stands for the way round times this (P-048's least detour factor). */
    detour: 1.3,
    /** Time the fights will take (s): none before the director (WP-2.128). */
    fights: 0,
    /** The budget: the estimate times `slack` plus `extra`, no less than `least`, no more than `most` (s). */
    slack: 1.6,
    extra: 5 * 60,
    least: 25 * 60,
    most: 60 * 60,
    /** A way estimated longer than this is no challenge under D-695's own bands (s). */
    longest: 34 * 60,
  },
  /** At the top: the feet within this of it, across and up or down (m). */
  reached: { across: 15, up: 5 },
  /** Autosaves while an attempt runs (s). */
  autosave: 60,
  /** The last minutes in which the screen says how long it is to nightfall (s, D-713). */
  lastCall: 5 * 60,
} as const;
