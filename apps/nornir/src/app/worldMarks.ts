/**
 * The history's ruins and mounds in the open world (P-079), the roads nobody keeps up, the land
 * whose farms it only counted and the aqueducts of its towns (P-080): kept in the
 * world database beside the world, and handed to the world view, which lays them when the player comes
 * near.
 *
 * The history hands them over while it settles a new world. A world from the cache of an older
 * build has none: its history is told once more in the background, from its seed.
 */
import { GameStore } from '@nickelm/wanderglobe/world';
import type { GameStoreSpec, OpenedWorld } from '@nickelm/wanderglobe/world';
import type { Homes } from '../history/homes';
import type { Aqueduct } from '../history/writer/aqueducts';
import type { Mark } from '../history/writer/marks';
import type { OldLand } from '../history/writer/oldLand';
import type { OldRoad } from '../history/writer/oldRoads';
import { tellHistory } from './worldHistory';

/** The marks' object store in the world database. */
export const MARK_STORE: GameStoreSpec = { name: 'marks', keyPath: 'key' };
/** Bump when a mark's shape or what the history leaves on the same land changes: older ones are told anew. */
export const MARK_FORMAT = 8;

/** What the history left on the land for the world view to lay, and what the levels are laid from (P-089). */
export interface Remains {
  marks: Mark[];
  roads: OldRoad[];
  land: OldLand;
  aqueducts: Aqueduct[];
  homes: Homes;
}

interface StoredMarks extends Remains {
  /** The world's own key (`OpenedWorld.key`). */
  key: string;
  format: number;
}

export class WorldMarks {
  private readonly store: GameStore<StoredMarks>;

  constructor(factory: IDBFactory = indexedDB) {
    this.store = new GameStore<StoredMarks>(MARK_STORE, factory);
  }

  /** Keeps what the history left on a new world. */
  async keep(key: string, { marks, roads, land, aqueducts, homes }: Remains): Promise<void> {
    await this.store.put({ key, format: MARK_FORMAT, marks, roads, land, aqueducts, homes });
  }

  /** The remains in an open world: those kept, or told once more; the same seed tells the same history. */
  async of(world: OpenedWorld, cancelled: () => boolean): Promise<Remains> {
    const kept = await this.store.get(world.key).catch(() => null);
    if (kept?.format === MARK_FORMAT) return kept;
    const told = await tellHistory(
      { params: world.params, resolution: world.tectonicN },
      { progress: () => undefined, cancelled },
    );
    await this.keep(world.key, told).catch((err: unknown) =>
      console.warn('Could not keep the ruins', err),
    );
    return told;
  }
}
