/**
 * The history of a world, told while the world opens (P-059): the engine hands over the land, a
 * worker runs the three millennia, and the towns, roads and names of today go back to be built.
 */
import type { PhysicalWorld, WorldGiven } from '@nickelm/wanderglobe/contract';
import type { SettleAnswer } from '../workers/settle.worker';

/** How often a history that is under way looks whether it is still wanted (ms). */
const LOOK = 200;

export function settleLand(
  land: PhysicalWorld,
  on: { progress(fraction: number, year: number): void; cancelled(): boolean },
): Promise<WorldGiven> {
  const worker = new Worker(new URL('../workers/settle.worker.ts', import.meta.url), {
    type: 'module',
  });
  let looking = 0;
  const told = new Promise<WorldGiven>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<SettleAnswer>) => {
      if (data.kind === 'progress') on.progress(data.fraction, data.year);
      else if (data.kind === 'given') resolve(data.given);
      else reject(new Error(`The history: ${data.message}`));
    };
    worker.onerror = (e) => reject(new Error(`The history's worker: ${e.message}`));
    looking = window.setInterval(() => {
      if (on.cancelled()) reject(new Error('The history is not wanted any more.'));
    }, LOOK);
    worker.postMessage(land);
  });
  return told.finally(() => {
    clearInterval(looking);
    worker.terminate();
  });
}
