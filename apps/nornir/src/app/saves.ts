/**
 * Nornir's saves (WP-1.4; moved out of the engine's world store by WP-2.116, D-685).
 *
 * A save names its world by seed, parameters, resolutions and generator version, never by a
 * stored world, so it survives a cleared world cache and the world regenerates from its seed.
 * The records live in the engine's world database, in the object store this module names
 * (`SAVE_STORE`): the name and key path are those the engine used before the move, so a save
 * written by an older build loads after it.
 */
import { GameStore, GENERATOR_VERSION, worldKey } from '@nickelm/wanderglobe/world';
import type { GameStoreSpec, PlanetParams } from '@nickelm/wanderglobe/world';
import type { WeatherPreset } from '@nickelm/wanderglobe/weather';

/** The saves' object store in the world database; its name and key path never change. */
export const SAVE_STORE: GameStoreSpec = { name: 'saves', keyPath: 'id' };

/** Bump when the shape of SaveRecord changes; older saves are then migrated or refused. */
export const SAVE_FORMAT = 1;
/** The one profile until profiles arrive (D-047: a profile holds a world and its characters). */
export const DEFAULT_PROFILE = 'default';

/**
 * One saved game: which world, where the character stands and when. Everything else (the
 * calendar's epoch, the weather's state, the world's graph) follows from the world's seed.
 */
export interface SaveRecord {
  /** Unique; the store's key. */
  id: string;
  format: number;
  /** Shown in the list; the player's choice. */
  name: string;
  /** The profile that holds the world (D-047). */
  profile: string;
  /** The world: enough to find it in the cache or regenerate it from its seed. */
  world: {
    params: PlanetParams;
    /** The coarse (tectonic) and global grid resolutions the world was built at. */
    tectonicN: number;
    globalN: number;
    /** GENERATOR_VERSION when the save was written; another one may give another world. */
    generatorVersion: number;
  };
  /** The character's state; phase 5 adds class, level and gear. */
  character: {
    /** On the ground, planet-centered, float64 meters (CLAUDE.md, rule 3). */
    position: [number, number, number];
    /** Radians clockwise from north. */
    heading: number;
  };
  /** World time (s since the world's epoch). */
  worldTime: number;
  /** The weather preset the walk had. */
  weather: WeatherPreset;
  /** When the save was written: seconds since the Unix epoch. */
  savedAt: number;
}

/** The cache key of a save's world under the current generator. */
export function saveWorldKey(save: Pick<SaveRecord, 'world'>): string {
  return worldKey(save.world.params, save.world.tectonicN, save.world.globalN);
}

/** Whether a save was written by another generator, so its world may have changed under it. */
export function saveIsStale(save: Pick<SaveRecord, 'world'>): boolean {
  return save.world.generatorVersion !== GENERATOR_VERSION;
}

/** A new id: the time in base 36 and a counter, unique within a session and sorted by time. */
let saveCounter = 0;
export function newSaveId(nowSeconds: number): string {
  saveCounter = (saveCounter + 1) % 1296;
  return `${Math.floor(nowSeconds * 1000).toString(36)}-${saveCounter.toString(36).padStart(2, '0')}`;
}

export class SaveStore {
  private readonly store: GameStore<SaveRecord>;

  /** `factory` defaults to the global indexedDB; tests pass fake-indexeddb. */
  constructor(factory: IDBFactory = indexedDB) {
    this.store = new GameStore<SaveRecord>(SAVE_STORE, factory);
  }

  put(save: SaveRecord): Promise<void> {
    return this.store.put(save);
  }

  /** The save under `id`, or null if there is none or it is of another format. */
  async get(id: string): Promise<SaveRecord | null> {
    const rec = await this.store.get(id);
    return rec && rec.format === SAVE_FORMAT ? rec : null;
  }

  /** The saves of a profile, newest first; records of another format are left out. */
  async list(profile = DEFAULT_PROFILE): Promise<SaveRecord[]> {
    return (await this.store.getAll())
      .filter((s) => s.format === SAVE_FORMAT && s.profile === profile)
      .sort((a, b) => b.savedAt - a.savedAt);
  }

  delete(id: string): Promise<void> {
    return this.store.delete(id);
  }
}
