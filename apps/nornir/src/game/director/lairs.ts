/**
 * Who lives at what one sees (P-101, WP-3.43): a wild troll at some of the great boulders, vildvättar under
 * some of the fallen giants, the ghosts of those who lived there in some of the ruins, and a draug in some
 * of the old graves. The host says what stands where; whether somebody lives there follows from its key, so
 * that it is the same at every visit.
 */
import { rng, Vec3d } from '@nickelm/wanderglobe/core';
import type { Rng, WorldSeed } from '@nickelm/wanderglobe/core';
import { offsetPoint } from '@nickelm/wanderglobe/edits';
import type { Triple } from '../../history/homes';
import { kindsOf } from '../../history/record/kinds';
import type { Base } from '../../history/record/types';
import type { Country } from './country';
import { BODY } from './haunts';
import type { Haunt } from './haunts';
import { HAUNTS } from './numbers';

/** Something that stands in the land. */
export interface Landmark {
  /** The same at every visit. */
  readonly key: string;
  readonly kind: 'boulder' | 'giant' | 'ruin' | 'grave';
  readonly at: Readonly<Vec3d>;
  /** How far it reaches (m). */
  readonly radius: number;
  /** Who built it, where somebody did. */
  readonly base?: Base | null;
}

/** What stands within reach (m) of a place, as far as it is known there yet. */
export type Landmarks = (at: Readonly<Vec3d>, reach: number) => Iterable<Landmark>;

export const LAIRS = {
  /** How many of each kind are lived in, and from which level of the land on. */
  boulder: { share: 0.4, from: 4 },
  giant: { share: 0.35, from: 3, count: [4, 6] },
  ruin: { share: 0.45, from: 1, count: [1, 3] },
  grave: { share: 0.4, from: 4 },
  /** When one that was killed is back (s), and how far off (m) the hero must be. */
  again: { boulder: 900, giant: 80, ruin: 420, grave: 900 },
  unseen: { boulder: 120, giant: 18, ruin: 60, grave: 120 },
  /** From its edge outward (m), so far off they stand. */
  off: 2.5,
} as const;

/** Those who live at a landmark, each a group of its own, so that one fight is with one; none at most. */
export function lairOf(
  mark: Landmark,
  seed: WorldSeed,
  country: Pick<Country, 'outside' | 'levelAt'>,
  radius: number,
): Haunt[] {
  const r: Rng = rng(seed, 'nornir-lairs').fork(mark.key);
  const { kind, at } = mark;
  const dir: Triple = [at.x, at.y, at.z];
  const { share, from } = LAIRS[kind];
  if (r.nextFloat() >= share || country.outside(...dir) < HAUNTS.clear) return [];
  const level = country.levelAt(dir, r);
  if (level === null || level < from) return [];
  const made = (
    k: number,
    n: number,
    more: Pick<Haunt, 'kind' | 'hard'> & Partial<Haunt>,
  ): Haunt => {
    // Round it, each on its own side.
    const turn = (2 * Math.PI * (k + r.nextFloat() * 0.6)) / n;
    const d = offsetPoint(at, turn, mark.radius + LAIRS.off + 2 * r.nextFloat(), 0, radius);
    return {
      id: `m${mark.key}.${k}`,
      dir: [d.x, d.y, d.z],
      by: kind === 'ruin' || kind === 'grave' ? 'ruin' : 'landmark',
      count: 1,
      close: true,
      level,
      again: LAIRS.again[kind],
      unseen: LAIRS.unseen[kind],
      ...more,
    };
  };
  const some = ([low, high]: readonly [number, number], one: (k: number, n: number) => Haunt) => {
    const n = low + r.int(high - low + 1);
    return Array.from({ length: n }, (_, k) => one(k, n));
  };
  switch (kind) {
    case 'boulder':
      return [made(0, 1, { kind: 'vildtroll', people: 'troll', hard: true })];
    case 'giant':
      return some(LAIRS.giant.count, (k, n) =>
        made(k, n, { kind: 'vildvatte', people: 'vatte', hard: false }),
      );
    case 'grave':
      return [made(0, 1, { kind: 'draug', hard: level <= HAUNTS.gentle })];
    case 'ruin': {
      const races = kindsOf(mark.base ?? null);
      return some(LAIRS.ruin.count, (k, n) =>
        made(k, n, { kind: 'gast', people: BODY[r.pick(races)], hard: false }),
      );
    }
  }
}
