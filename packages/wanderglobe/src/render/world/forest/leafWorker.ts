/**
 * The grown trees' leaf atlas from the forest kit's worker (WP-2.248c): painting it takes a second,
 * which the page does not have as a world opens. The undergrowth's comes from there too (WP-2.159).
 */
import { workerFromBase } from '../../../core/assets';
import type { ForestKitRequest } from '../../../workers/forestKit';
import type { LeafAtlas } from '../../../workers/leafKit';

/** The painted atlas, or null where there is no worker to paint it (Node, or one that failed). */
export function leavesFromWorker(what: ForestKitRequest): Promise<LeafAtlas | null> {
  if (typeof Worker === 'undefined' || typeof window === 'undefined') return Promise.resolve(null);
  return new Promise((done) => {
    const over = (atlas: LeafAtlas | null, worker?: Worker) => {
      worker?.terminate();
      done(atlas);
    };
    try {
      const worker =
        workerFromBase('forestKit') ??
        new Worker(new URL('../../../workers/forestKit.worker.ts', import.meta.url), {
          type: 'module',
        });
      worker.onmessage = (e: MessageEvent<LeafAtlas>) => over(e.data, worker);
      worker.onerror = () => over(null, worker);
      worker.postMessage(what);
    } catch {
      over(null);
    }
  });
}
