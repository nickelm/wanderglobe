/**
 * The history's ruins and mounds in the open world (P-079): kept in the world database beside the
 * world, and handed to the world view as sites it lays when the player comes near.
 *
 * The history hands them over while it settles a new world. A world from the cache of an older
 * build has none: its history is told once more in the background, from its seed.
 */
import { GameStore } from '@nickelm/wanderglobe/world';
import type { GameStoreSpec, OpenedWorld } from '@nickelm/wanderglobe/world';
import type { Mark } from '../history/writer/marks';
import { tellHistory } from './worldHistory';

/** The marks' object store in the world database. */
export const MARK_STORE: GameStoreSpec = { name: 'marks', keyPath: 'key' };
/** Bump when a mark's shape or what the history leaves on the same land changes: older ones are told anew. */
export const MARK_FORMAT = 1;

interface StoredMarks {
  /** The world's own key (`OpenedWorld.key`). */
  key: string;
  format: number;
  marks: Mark[];
}

export class WorldMarks {
  private readonly store: GameStore<StoredMarks>;

  constructor(factory: IDBFactory = indexedDB) {
    this.store = new GameStore<StoredMarks>(MARK_STORE, factory);
  }

  /** Keeps what the history left on a new world. */
  async keep(key: string, marks: Mark[]): Promise<void> {
    await this.store.put({ key, format: MARK_FORMAT, marks });
  }

  /** The marks of an open world: those kept, or told once more; the same seed tells the same history. */
  async of(world: OpenedWorld, cancelled: () => boolean): Promise<Mark[]> {
    const kept = await this.store.get(world.key).catch(() => null);
    if (kept?.format === MARK_FORMAT) return kept.marks;
    const { marks } = await tellHistory(
      { params: world.params, resolution: world.tectonicN },
      { progress: () => undefined, cancelled },
    );
    await this.keep(world.key, marks).catch((err: unknown) =>
      console.warn('Could not keep the ruins', err),
    );
    return marks;
  }
}
