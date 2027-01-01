/**
 * The clock of each world (WP-3.38; Niklas, 2027-01-01: one clock, shared between all). A world has one time
 * for everybody in it: a hero taken up again finds the hour the world has come to, by whoever played in it
 * since, and not the one it was left at.
 *
 * It goes by the seed, so that a world made anew by a later build keeps its time. It runs while somebody
 * plays (D-164).
 */
import { GameStore } from '@nickelm/wanderglobe/world';
import type { GameStoreSpec } from '@nickelm/wanderglobe/world';

export const CLOCK_STORE: GameStoreSpec = { name: 'clocks', keyPath: 'seed' };

interface ClockRecord {
  seed: string;
  v: 1;
  /** World time (s). */
  time: number;
}

export class WorldClocks {
  private readonly store: GameStore<ClockRecord>;

  /** `factory` defaults to the global indexedDB; tests pass fake-indexeddb. */
  constructor(factory: IDBFactory = indexedDB) {
    this.store = new GameStore<ClockRecord>(CLOCK_STORE, factory);
  }

  /** The time a world has come to; null where nobody has played in it. */
  async at(seed: string | number | bigint): Promise<number | null> {
    const kept = await this.store.get(String(seed));
    return kept && Number.isFinite(kept.time) ? kept.time : null;
  }

  set(seed: string | number | bigint, time: number): Promise<void> {
    return this.store.put({ seed: String(seed), v: 1, time });
  }
}
