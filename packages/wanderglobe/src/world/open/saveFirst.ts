/**
 * The world's save before its scenes (WP-2.153, D-958): a page that a browser ends while it builds
 * the scenes (a phone reloads a page that asks for too much, without an error) has its world in
 * the cache, and the next visit loads it. The save is awaited, so the copy IndexedDB makes of the
 * record is gone before the scenes ask for their own memory; a browser that never answers holds
 * the build up for `SAVE_WAIT_MS` at most, and a save that fails (no storage, no room) leaves the
 * build as it would be without a cache.
 */
/** The longest a build waits for its save (ms). */
export const SAVE_WAIT_MS = 15_000;

/** How a save went: written, failed (the reason is in the console) or still under way. */
export type SaveOutcome = 'saved' | 'failed' | 'waiting';

/** Writes `record` and waits for it, at most `waitMs`; never throws. `onSaved` is told whenever it is done. */
export async function saveFirst<T>(
  store: { save: (record: T) => Promise<unknown> },
  record: T,
  waitMs = SAVE_WAIT_MS,
  onSaved?: () => void,
): Promise<SaveOutcome> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let waited = false;
  const late = new Promise<SaveOutcome>((resolve) => {
    timer = setTimeout(() => {
      waited = true;
      console.info(
        `The world is still being written after ${(waitMs / 1000).toFixed(0)} s: the build goes on beside it`,
      );
      resolve('waiting');
    }, waitMs);
  });
  // `save` may throw at once (a record the browser cannot copy), or reject (no room).
  const saving = (async () => store.save(record))().then(
    (): SaveOutcome => {
      if (waited) console.info('The write that was not waited for is done');
      onSaved?.();
      return 'saved';
    },
    (err: unknown): SaveOutcome => {
      console.warn('Could not cache the world', err);
      return 'failed';
    },
  );
  try {
    return await Promise.race([saving, late]);
  } finally {
    clearTimeout(timer);
  }
}
