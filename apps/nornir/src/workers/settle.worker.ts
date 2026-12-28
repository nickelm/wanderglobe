/** Tells the history of a land off the page's thread, and answers with what stands there today. */
import type { PhysicalWorld, WorldGiven } from '@nickelm/wanderglobe/contract';
import { simulateHistory, worldGiven } from '../history';
import { buildSnapshot } from '../history/snapshot/build';

export type SettleAnswer =
  | { kind: 'progress'; fraction: number; year: number }
  | { kind: 'given'; given: WorldGiven }
  | { kind: 'error'; message: string };

const post = (answer: SettleAnswer): void => self.postMessage(answer);

self.onmessage = (e: MessageEvent<PhysicalWorld>) => {
  try {
    const snapshot = buildSnapshot(e.data);
    const record = simulateHistory(snapshot, {
      onProgress: (fraction, year) => post({ kind: 'progress', fraction, year }),
    });
    post({ kind: 'given', given: worldGiven(record, snapshot) });
  } catch (error) {
    post({ kind: 'error', message: error instanceof Error ? error.message : String(error) });
  }
};
