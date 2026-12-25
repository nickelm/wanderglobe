/** Runs the history simulation off the page's thread and hands the record back. */
import { simulateHistory } from '../history';
import type { HistoryRecord } from '../history/record/types';
import type { HistorySnapshot } from '../history/snapshot/format';

export interface HistoryAsk {
  snapshot: Readonly<HistorySnapshot>;
  /** The history's seed, the world's own if left out. */
  seed?: string;
}
export type HistoryAnswer =
  | { kind: 'progress'; fraction: number; year: number }
  | { kind: 'record'; record: HistoryRecord; ms: number }
  | { kind: 'error'; message: string };

const post = (answer: HistoryAnswer): void => self.postMessage(answer);

self.onmessage = (e: MessageEvent<HistoryAsk>) => {
  try {
    const t0 = performance.now();
    const { snapshot, seed } = e.data;
    const record = simulateHistory(snapshot, {
      seed,
      onProgress: (fraction, year) => post({ kind: 'progress', fraction, year }),
    });
    post({ kind: 'record', record, ms: performance.now() - t0 });
  } catch (error) {
    post({ kind: 'error', message: error instanceof Error ? error.message : String(error) });
  }
};
