/** The level map as the game reads it (P-089), and what it is made from. */
import type { WorldGraph, Zones } from '@nickelm/wanderglobe/contract';
import type { WorldSeed } from '@nickelm/wanderglobe/core';
import type { Homes, Triple } from '../../history/homes';

/** Something in the land worth a walk, which the history knows: a ruin, a mound, an aqueduct. */
export interface Sight {
  dir: Triple;
  name: string;
  kind: string;
}

/** What the host measured of the ground a start stands on; the graph does not know it. */
export interface StartGround {
  /** Index into the given settlements, as in `HomeStart`. */
  given: number;
  /** The mean slope (rise over run) within `START.within` of its middle. */
  slope: number;
}

export interface DirectorWorld {
  seed: WorldSeed;
  /** The planet's radius (m). */
  radius: number;
  graph: Pick<WorldGraph, 'settlements' | 'roads' | 'tracks' | 'features'>;
  zones: Pick<Zones, 'zone' | 'records'>;
  homes: Homes;
  sights: readonly Sight[];
  /** Absent, the starts are chosen without having seen their ground. */
  grounds?: readonly StartGround[];
}

/** What an area has its name from. */
export type NamedBy =
  { kind: 'settlement' | 'feature' | 'sight' | 'zone'; index: number } | { kind: 'none' };

/** A piece of land with one band of levels. */
export interface Area {
  id: number;
  name: string;
  by: NamedBy;
  /** Its middle, and how wide it is meant to be (m). */
  dir: Triple;
  size: number;
  /** Its band of levels, both ends in it. */
  low: number;
  high: number;
  /** The zone it is cut from. */
  zone: number;
  /** The way it lies on, an index into `ways`, and its place along it; −1 off the ways. */
  way: number;
  step: number;
}

/** A realm's way from level 1 to 50. */
export interface Way {
  /** Index into `Homes.homes`. */
  home: number;
  /** The village it begins in: an index into the graph's settlements. */
  start: number;
  /** Its line, unit directions, xyz interleaved, and the distance by road at each point (m). */
  points: Float64Array;
  at: Float64Array;
  length: number;
  /** What the curve's distances are multiplied by where the roads end too soon; 1 on a whole way. */
  scale: number;
  /** Whether it passes through its realm's capital. */
  capital: boolean;
  /** Its areas in order. */
  areas: number[];
}

export interface LevelMap {
  areas: Area[];
  ways: Way[];
  /** Realms without a start, each with the reason. */
  without: { home: number; because: string }[];
}
