/**
 * The wolves' night from the world's (WP-2.122, D-696): hunting at night begins with the `night`
 * phase and ends with `dawn`, as `WorldEvents` tells them, and after a jump of the clock
 * (`events.jump`, a loaded save) with the phase that holds then.
 */
import type { EventPlace, WorldEvents } from '@nickelm/wanderglobe/query';
import type { Wolves } from './wolves';

/**
 * Sets `wolves.night` from the phase that holds at `time` and keeps it by the events; returns what
 * ends it. Call it again after `events.jump`.
 */
export function followNight(
  events: Pick<WorldEvents, 'on' | 'phase'>,
  wolves: Pick<Wolves, 'night'>,
  time: number,
  place: EventPlace,
): () => void {
  wolves.night = events.phase(time, place) === 'night';
  return events.on('phase', (e) => {
    if (e.phase === 'night') wolves.night = true;
    else if (e.phase === 'dawn' || e.phase === 'day') wolves.night = false;
  });
}
