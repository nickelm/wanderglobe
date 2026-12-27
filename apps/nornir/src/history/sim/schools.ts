/**
 * The schools of magic over the land (P-030, section 2; D-202, D-203): how strong each shard's school
 * is in every region, and where two are strong enough at once for a third to grow out of them.
 *
 * **The field.** A shard has a **home**: the part of its landmass that lies nearer to it, by way, than
 * to any other shard there. In it the school falls from 1 at the shard to 0.8 at the farthest place.
 * Outside it falls on from 0.8, to 1/e of that over `fades` of travel from the home's border, over
 * land and sea alike. A shard alone on its continent has all of it for a home, as P-030 has it. Several
 * share theirs: with a home as wide as the continent for each, nearly everyone would live under every
 * school of the world, and no land would have a magic of its own (D-1170).
 *
 * **Hybrids.** Where two fields both exceed a half, a hybrid school exists. What it is follows from
 * what its parents are like: each aspect has a vector of properties, and the hybrid is the word
 * nearest to the mean of its parents'. No pair needs an entry of its own.
 *
 * The fields follow from the land and the places of the shards alone, not from what peoples did there.
 */
import { exp } from '../maths';
import type { HistoryRecord } from '../record/types';
import type { HistorySnapshot } from '../snapshot/format';
import { Land } from './land';
import { WorkedLand } from './workedLand';

export const SCHOOL_TUNING = {
  /** The least a field is in its home. */
  home: 0.8,
  /** Travel (km of easy walking) from the border of its home over which a school falls to 1/e. */
  fades: 200,
  /** How strong both parents of a hybrid are. */
  hybrid: 0.5,
} as const;

export interface Field {
  /** The regions of its home. */
  home: number[];
  /** Strength in every region, 0..1. */
  strength: Float32Array;
}

/** For every region the part of its landmass, by the ways over land alone. */
export function landmasses(land: Land): Int32Array {
  const of = new Int32Array(land.count).fill(-1);
  let next = 0;
  for (let i = 0; i < land.count; i++) {
    if (of[i] >= 0) continue;
    const stack = [i];
    of[i] = next;
    while (stack.length > 0)
      for (const w of land.naturalWays[stack.pop()!])
        if (!w.bySea && of[w.to] < 0) {
          of[w.to] = next;
          stack.push(w.to);
        }
    next++;
  }
  return of;
}

/** The field of a school for each shard, by the region it lies in. */
export function schoolFields(land: Land, shards: readonly number[]): Field[] {
  const T = SCHOOL_TUNING;
  const ways = new WorkedLand(land);
  const mass = landmasses(land);
  // To a home the way goes over its own land.
  const far = shards.map((at) => ways.reach([at], Infinity, (i) => mass[i] === mass[at]));
  const homes: number[][] = shards.map(() => []);
  for (let i = 0; i < land.count; i++) {
    let best = -1;
    shards.forEach((at, k) => {
      if (mass[at] === mass[i] && (best < 0 || far[k][i] < far[best][i])) best = k;
    });
    if (best >= 0) homes[best].push(i);
  }
  return shards.map((_, k) => {
    const home = homes[k];
    const widest = Math.max(1, ...home.map((i) => far[k][i]));
    const beyond = ways.reach(home);
    const strength = Float32Array.from(beyond, (x) => T.home * exp(-x / T.fades));
    for (const i of home) strength[i] = 1 - ((1 - T.home) * far[k][i]) / widest;
    return { home, strength };
  });
}

/** The fields of a history's shards, by their numbers in its record: for any reader of a record. */
export const schoolsOf = (record: HistoryRecord, snapshot: Readonly<HistorySnapshot>): Field[] =>
  schoolFields(
    new Land(snapshot),
    record.shards.map((s) => s.region),
  );
