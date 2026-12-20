/**
 * What the page lets go of when it closes (D-642): on a `pagehide` that does not keep the
 * page in the back-forward cache, each step runs once, at once and in order — stop the frame
 * loop, stop the build in progress and its workers, close the audio, close the world cache —
 * and nothing waits: a step's promise is left to settle on its own, and a step that throws
 * does not keep the next from running. The browser shuts the page down after its handlers
 * return, so the handler must return quickly; and a world build or a frame left running into
 * the shutdown only delays it.
 */

/** The `pagehide` event's one field read here. */
interface PageHide {
  readonly persisted: boolean;
}

/** The window, or a stand-in in tests. */
export interface PageCloseTarget {
  addEventListener(type: 'pagehide', listener: (e: PageHide) => void): void;
  removeEventListener(type: 'pagehide', listener: (e: PageHide) => void): void;
}

/** A named step: its name goes into the console if it fails. */
export type PageCloseStep = readonly [name: string, run: () => unknown];

/**
 * Runs `steps` when the page closes (once; a persisted `pagehide` leaves the page as it is,
 * as it may come back). Returns a function that unhooks them.
 */
export function onPageClose(target: PageCloseTarget, steps: readonly PageCloseStep[]): () => void {
  let done = false;
  const listener = (e: PageHide) => {
    if (e.persisted || done) return;
    done = true;
    for (const [name, run] of steps) {
      try {
        const r = run();
        // Never awaited: a promise (the audio's close, say) settles after the handler returns.
        if (r instanceof Promise) r.catch((err: unknown) => warn(name, err));
      } catch (err) {
        warn(name, err);
      }
    }
  };
  target.addEventListener('pagehide', listener);
  return () => target.removeEventListener('pagehide', listener);
}

function warn(name: string, err: unknown): void {
  console.warn(`Closing the page: ${name} failed`, err);
}
