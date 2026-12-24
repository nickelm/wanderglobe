/**
 * What the foes tell their host besides the combat events (WP-2.161), as the wolves do: the page
 * drains these each frame and draws them. Every event carries the rules' clock (`time`, s) and
 * the foe it concerns (`id`, its fighter's).
 */
import type { FigureShape } from '../character/shapes';
import type { FoeKindId } from './kinds';

/**
 * What a foe is doing. The base machine of every two-legged foe has rest, alert, chase, held,
 * flee, return and dead; the others are a kind's own: the draug lies `dormant` and takes a while
 * to `rise`, the bjära stops to `watch` and bites when `cornered`.
 */
export type FoeState =
  | 'rest'
  | 'alert'
  | 'chase'
  | 'held'
  | 'flee'
  | 'return'
  | 'dead'
  | 'dormant'
  | 'rise'
  | 'watch'
  | 'cornered';

/** A mood over the state, for the kinds that have one: the bärsärk's and the ulvhedin's. */
export type FoeMood = 'calm' | 'rouse' | 'rage' | 'spent';

export type FoeEvent =
  | {
      type: 'spawn';
      time: number;
      id: string;
      group: number;
      kind: FoeKindId;
      /** The people of its body, null for a body that is no people's. */
      people: string | null;
    }
  | { type: 'state'; time: number; id: string; state: FoeState; from: FoeState }
  | { type: 'mood'; time: number; id: string; mood: FoeMood; from: FoeMood }
  /** It goes into a shape (P-056), or with null out of it: its body is the beast's from here on. */
  | {
      type: 'shape';
      time: number;
      id: string;
      shape: FigureShape | null;
      from: FigureShape | null;
    }
  /** Something the player should see coming, `duration` s ahead: the roar or the howl, the rise. */
  | { type: 'telegraph'; time: number; id: string; what: 'rouse' | 'rise'; duration: number }
  /** The first of a group to see its target calls the others. */
  | { type: 'shout'; time: number; id: string; target: string }
  /** It has left the fight and the scene. */
  | { type: 'gone'; time: number; id: string };
