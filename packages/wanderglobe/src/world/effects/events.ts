/**
 * The effect events: what a game tells the renderer happened, so it can draw smoke,
 * fire and explosions. Plain, serializable records (positions as world-frame tuples in
 * meters, times in world seconds), so they can cross from a worker in a message as well
 * as be made on the main thread.
 *
 * Effects are cosmetic. Nothing that consumes these events may change game state, and
 * nothing in a game may depend on whether they were consumed. A long-lived fire is keyed,
 * so the renderer can draw it again after the camera has left and come back; the game
 * layer's own states stay the source of truth (`fire-started` is a hint that one began,
 * and `EffectsSystem.setColumns` takes the whole set).
 */

/** A world-frame position or direction (m), planet-centered. */
export type Vec3Tuple = readonly [number, number, number];

/** Where a blast happens: in the air, on the ground, on water, or a store of lamp oil. */
export type ExplosionKind = 'air' | 'ground' | 'water' | 'fuel';

/** What burns for a long time. */
export type FireKind = 'fuel' | 'building' | 'wood';

export type EffectEvent =
  | {
      type: 'explosion';
      time: number;
      at: Vec3Tuple;
      /** Energy released (J): a spell's, a firework's, a dragon's breath; the blast's size goes with its cube root. */
      energy: number;
      kind: ExplosionKind;
    }
  | {
      type: 'fire-started';
      time: number;
      /** Stable key of what burns (a building, a woodpile, an oil store). */
      key: string;
      at: Vec3Tuple;
      kind: FireKind;
      /** 0..1: how hard it burns. */
      intensity: number;
    }
  | { type: 'fire-extinguished'; time: number; key: string };

/** Whatever takes effect events: the renderer's effects system, a queue, a test. */
export interface EffectSink {
  handle(event: EffectEvent): void;
}

/**
 * A queue of effect events: the producer pushes, the consumer drains once a frame. Holds
 * at most `capacity` events, dropping the oldest, so a paused consumer never grows it.
 */
export class EffectQueue implements EffectSink {
  private readonly events: EffectEvent[] = [];

  constructor(readonly capacity = 1024) {}

  handle(event: EffectEvent): void {
    if (this.events.length >= this.capacity) this.events.shift();
    this.events.push(event);
  }

  get length(): number {
    return this.events.length;
  }

  /** Hands every queued event to `sink`, oldest first, and empties the queue. */
  drain(sink: EffectSink): number {
    const n = this.events.length;
    for (const e of this.events.splice(0)) sink.handle(e);
    return n;
  }
}

/** A long-lived column the game layer knows of: what burns where, how hard. */
export interface FireColumn {
  key: string;
  at: Vec3Tuple;
  kind: FireKind;
  /** 0..1. */
  intensity: number;
}
