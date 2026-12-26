/**
 * How far a culture has drifted toward an aspect since it was born (D-206, P-031): one definition,
 * for the soak and the tests.
 */
import { BENDS } from '../sim/culture';
import type { Aspect, Culture, HistoryRecord, Traits } from '../record/types';

/**
 * The traits the aspect bends (`BENDS`), each now minus at birth, weighted by how hard and which way
 * the aspect bends it. Above 0 is toward the aspect; 1 is a whole step along its axis.
 */
export function drift(culture: Pick<Culture, 'traits' | 'traitsAtBirth'>, aspect: Aspect): number {
  let sum = 0;
  let weight = 0;
  for (const [axis, by] of Object.entries(BENDS[aspect]) as [keyof Traits, number][]) {
    sum += by * (culture.traits[axis] - culture.traitsAtBirth[axis]);
    weight += Math.abs(by);
  }
  return sum / weight;
}

export interface Drift {
  faction: number;
  aspect: Aspect;
  culture: number;
  /** Years since that culture was born. */
  age: number;
  by: number;
}

/** The drift of each faction's leading culture toward its patron's aspect. */
export function driftOf(record: HistoryRecord): Drift[] {
  return record.factions.map((f) => {
    const culture = record.cultures[f.culture];
    const { aspect } = record.shards[f.shard];
    return {
      faction: f.id,
      aspect,
      culture: f.culture,
      age: record.endYear - culture.born,
      by: drift(culture, aspect),
    };
  });
}

/**
 * The same for each faction's largest culture today. The patron and the leading culture are chosen
 * also by the mark the shard has left (`sim/factions.ts`), so that `driftOf` can hardly find a
 * faction that has not drifted; nobody chooses the largest culture by its mark.
 */
export function driftOfLargest(record: HistoryRecord): number[] {
  const { culture: log, people, sampleYears } = record.regions;
  const count = people.length / sampleYears.length;
  const today = new Int16Array(count).fill(-1);
  for (let i = 0; i < log.region.length; i++) today[log.region[i]] = log.value[i];
  return record.factions.map((f) => {
    const sum = new Map<number, number>();
    for (const i of f.regions) {
      if (today[i] < 0) continue;
      sum.set(today[i], (sum.get(today[i]) ?? 0) + people[people.length - count + i]);
    }
    const [largest] = [...sum].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0] ?? [f.culture];
    return drift(record.cultures[largest], record.shards[f.shard].aspect);
  });
}
