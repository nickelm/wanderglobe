/**
 * The history of a world, told while the world opens (P-059): the engine hands over the land, a
 * worker runs the three millennia, and the towns, roads and names of today go back to be built.
 */
import type { PhysicalWorld, WorldGiven } from '@nickelm/wanderglobe/contract';
import type { Aqueduct, Homes, Mark, OldLand, OldRoad } from '../history';
import type { LandOf, SettleAnswer } from '../workers/settle.worker';

/** How often a history that is under way looks whether it is still wanted (ms). */
const LOOK = 200;

/** What the history of a land leaves: its towns, roads and names, its ruins and mounds, and its old roads. */
export interface Told {
  given: WorldGiven;
  marks: Mark[];
  roads: OldRoad[];
  /** How many lived where and when, for the small remains. */
  land: OldLand;
  /** The water brought to its towns from the hills (WP-3.14). */
  aqueducts: Aqueduct[];
  /** Where its realms are at home, and the villages a hero could begin in (P-089). */
  homes: Homes;
}

/** `from` is the land as the engine hands it over, or the seed of a world opened before. */
export function tellHistory(
  from: PhysicalWorld | LandOf,
  on: { progress(fraction: number, year: number): void; cancelled(): boolean },
): Promise<Told> {
  const worker = new Worker(new URL('../workers/settle.worker.ts', import.meta.url), {
    type: 'module',
  });
  let looking = 0;
  const told = new Promise<Told>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<SettleAnswer>) => {
      if (data.kind === 'progress') on.progress(data.fraction, data.year);
      else if (data.kind === 'given') {
        const { kind: _, ...told } = data;
        resolve(told);
      } else reject(new Error(`The history: ${data.message}`));
    };
    worker.onerror = (e) => reject(new Error(`The history's worker: ${e.message}`));
    looking = window.setInterval(() => {
      if (on.cancelled()) reject(new Error('The history is not wanted any more.'));
    }, LOOK);
    worker.postMessage(from);
  });
  return told.finally(() => {
    clearInterval(looking);
    worker.terminate();
  });
}
