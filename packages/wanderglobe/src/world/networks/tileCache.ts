/**
 * The ground tiles a laying of links shares (`build.ts`, `pathLayer.ts`): made on the GPU as they
 * are asked for, one call at a time, and kept for the links after.
 */
import { tileKeyString } from '../../core/tiles';
import type { TileKey } from '../../core/tiles';

/**
 * A cache of synthesized tiles shared by the stage's lanes: `ensure` returns the tiles of
 * `keys`, synthesizing those not cached on the one GPU chain (`gpu`), most recently used
 * kept, the rest evicted past `capacity` unless a lane holds them. A lane waits for its own tiles
 * alone, those another lane has queued among them, and not at all where every one is cached
 * (WP-2.174a). `capacity` and `batch` (tiles per call) are read anew each time.
 */
export function tileCache<T>(
  synthesize: (keys: TileKey[]) => Promise<T[]>,
  capacity: number | (() => number),
  batch: number | (() => number),
  gpu: { chain: Promise<unknown> },
): {
  ensure: (keys: TileKey[]) => Promise<[string, T][]>;
  synthesized: () => number;
  /** Lets every tile go; to be called when no lane will ask again. */
  release: () => void;
} {
  const most = typeof capacity === 'number' ? () => capacity : capacity;
  const at = typeof batch === 'number' ? () => batch : batch;
  const cache = new Map<string, T>();
  let synthesized = 0;
  // Tiles a lane is waiting for or about to hand out are pinned: another lane's
  // eviction must not drop them in between (it did, with 16 lanes).
  const pinned = new Map<string, number>();
  /** The call that makes a tile not made yet. */
  const queued = new Map<string, Promise<void>>();
  const ensure = async (keys: TileKey[]): Promise<[string, T][]> => {
    const want = keys.map((k) => tileKeyString(k));
    for (const s of want) pinned.set(s, (pinned.get(s) ?? 0) + 1);
    try {
      const missing = keys.filter((_, i) => !cache.has(want[i]!) && !queued.has(want[i]!));
      if (missing.length) {
        const job = gpu.chain.then(async () => {
          try {
            for (let i = 0; i < missing.length;) {
              const part = missing.slice(i, i + at());
              const tiles = await synthesize(part);
              part.forEach((k, j) => cache.set(tileKeyString(k), tiles[j]!));
              synthesized += part.length;
              i += part.length;
            }
          } finally {
            for (const k of missing) queued.delete(tileKeyString(k));
          }
        });
        for (const k of missing) queued.set(tileKeyString(k), job);
        gpu.chain = job.catch(() => undefined);
      }
      const jobs = new Set(want.flatMap((s) => queued.get(s) ?? []));
      if (jobs.size > 0) await Promise.all(jobs);
      return want.map((s) => {
        const h = cache.get(s);
        if (h === undefined) throw new Error(`alignment: tile ${s} was not synthesized`);
        // Most recently used last.
        cache.delete(s);
        cache.set(s, h);
        return [s, h];
      });
    } finally {
      for (const s of want) {
        const n = pinned.get(s)! - 1;
        if (n > 0) pinned.set(s, n);
        else pinned.delete(s);
      }
      const capacity = most();
      for (const s of cache.keys()) {
        if (cache.size <= capacity) break;
        if (!pinned.has(s)) cache.delete(s);
      }
    }
  };
  return { ensure, synthesized: () => synthesized, release: () => cache.clear() };
}
