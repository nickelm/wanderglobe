/**
 * The challenge as the rest of the game reads it, and the two seams round its choice (WP-2.125a): what
 * the choice asks of the world (`ChallengeWorld`, given by the host) and what makes it
 * (`ChallengePick`). WP-2.125b's generator, on the walkability field and the paths, is another
 * `ChallengePick`; the attempt (`attempt.ts`), the clock and the shell see only a `Challenge`.
 */
import type { WorldGraph } from '@nickelm/wanderglobe/contract';
import type { Vec3d, WorldSeed } from '@nickelm/wanderglobe/core';

/** A height over the sea (m) at a unit direction. */
export type HeightAt = (d: Readonly<Vec3d>) => number;

/** What the choice asks of a world. */
export interface ChallengeWorld {
  seed: WorldSeed;
  /** The planet's radius (m). */
  radius: number;
  graph: WorldGraph;
  /** The global grid's height (m): coarse, for a first look only. */
  coarse: HeightAt;
  /** The biome's code (`Biome`) at a settlement. */
  biome(settlement: number): number;
  /** The forest's density there, 0 to 1. */
  forest(d: Readonly<Vec3d>): number;
  /** The distance to the nearest river (m), Infinity where none lies within `reach`. */
  river(d: Readonly<Vec3d>, reach: number): number;
  /**
   * Makes the fine ground ready at every place given (the level-6 tiles, 48 m a sample) and answers
   * with its height, a lake's or the sea's surface where water covers it.
   */
  fine(places: readonly Readonly<Vec3d>[]): Promise<HeightAt>;
  /** The same for the ground as drawn, its smallest shapes and edits included. */
  drawn(places: readonly Readonly<Vec3d>[]): Promise<HeightAt>;
}

/** Which rule gave a challenge, from the strictest to the last resort. */
export type ChallengeRule =
  | 'named'
  | 'unnamed'
  | 'wider named'
  | 'wider unnamed'
  | 'widest named'
  | 'widest unnamed'
  | 'highest in sight'
  | 'highest';

/** What each rule says, for a report. */
export const RULE_TEXT: Readonly<Record<ChallengeRule, string>> = {
  named: 'a named peak within the bands',
  unnamed: 'an unnamed height within the bands',
  'wider named': 'a named peak, the bands widened once',
  'wider unnamed': 'an unnamed height, the bands widened once',
  'widest named': 'a named peak, the bands widened twice',
  'widest unnamed': 'an unnamed height, the bands widened twice',
  'highest in sight': 'the highest ground in sight of the coziest village',
  highest: 'the highest ground near the coziest village, out of sight',
};

export type Triple = [number, number, number];

export interface ChallengeVillage {
  /** Its index in the graph's settlements. */
  settlement: number;
  name: string;
  kind: 'village' | 'hamlet' | 'town';
  /** Its middle: a unit direction, and the ground's height there (m). */
  spot: Triple;
  height: number;
}

export interface ChallengePeak {
  /** Its named feature in the graph, −1 for a height without a name of its own. */
  feature: number;
  name: string;
  /** The drawn top: a unit direction and its height (m). */
  spot: Triple;
  height: number;
}

/** A village, a peak, and what the way between them asks. */
export interface Challenge {
  rule: ChallengeRule;
  village: ChallengeVillage;
  peak: ChallengePeak;
  /** In a straight line (m), and the top over the village (m). */
  distance: number;
  climb: number;
  /** The way's estimated time (s), and the time an attempt has until nightfall (s). */
  estimate: number;
  budget: number;
}

/** What was measured of a choice, for a report. */
export interface ChallengeFacts {
  /** The village's biome, its mean slope (rad) and its river's distance (m). */
  biome: number;
  slope: number;
  river: number;
  /** The top's angle over the level, and over the ground nearer than the mountain (rad). */
  angle: number;
  overHorizon: number;
  inSight: boolean;
  onSkyline: boolean;
  /** The steepest grade on the gentlest straight way up the last 600 m (rad): a hint, no route. */
  approach: number;
  /** Pairs looked at on the fine ground. */
  looked: number;
}

export interface Picked {
  challenge: Challenge;
  facts: ChallengeFacts;
}

/** Chooses a world's challenge: the same for the same world, and always one. */
export type ChallengePick = (world: ChallengeWorld) => Promise<Picked>;
