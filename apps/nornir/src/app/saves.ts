/**
 * Nornir's saves (WP-1.4; moved out of the engine's world store by WP-2.116, D-685).
 *
 * A save names its world by seed, parameters, resolutions and generator version, never by a
 * stored world, so it survives a cleared world cache and the world regenerates from its seed.
 * The records live in the engine's world database, in the object store this module names
 * (`SAVE_STORE`): the name and key path are those the engine used before the move, so a save
 * written by an older build loads after it.
 *
 * **Formats** (WP-2.130, D-712, D-866). Format 1 (WP-1.4) is the world, the character's place and
 * heading, the world time and the weather. Format 2 adds the versioned `game` field
 * (`src/game/save/`): health and vigor, the attempt a save is the slot of, and the challenge
 * (WP-2.125a); the exploration chunks and the director's clocks join it later as optional
 * sub-records with their own versions, without another format. A record is read through
 * `migrateSave`, which brings format 1 up (its `game` field the defaults: health and vigor in
 * full, no attempt) and refuses a format it cannot read with the reason in words; it never
 * throws. A migrated record is written back in format 2 only when it is next saved.
 *
 * Besides the shell's walks in a world (`SaveRecord`), the same store holds the proving ground's
 * attempts (`src/app/proving/saves.ts`), under their own profile and ids, so the shell's list,
 * which is per profile, never shows them.
 */
import { GameStore, GENERATOR_VERSION, worldKey } from '@nickelm/wanderglobe/world';
import type { GameStoreSpec, PlanetParams } from '@nickelm/wanderglobe/world';
import type { WeatherPreset } from '@nickelm/wanderglobe/weather';
import { CHARACTER_READERS } from '../game/character/player';
import type { CharacterRecord } from '../game/character/record';
import { historyKey } from '../history/version';
import { defaultGameState, readGameState } from '../game/save';
import type { GameState } from '../game/save';

/** The saves' object store in the world database; its name and key path never change. */
export const SAVE_STORE: GameStoreSpec = { name: 'saves', keyPath: 'id' };

/**
 * Bump when the shape of a record changes, with a migration of the older formats in
 * `migrateSave`. Format 2 (WP-2.130) added the `game` field.
 */
export const SAVE_FORMAT = 2;
/** The oldest format `migrateSave` brings up. */
export const OLDEST_SAVE_FORMAT = 1;
/** The one profile until profiles arrive (D-047: a profile holds a world and its characters). */
export const DEFAULT_PROFILE = 'default';

/** What every record in the store has, whatever it saves a place in. */
export interface SaveHeader {
  /** Unique; the store's key. */
  id: string;
  format: number;
  /** Shown in the list; the player's choice. */
  name: string;
  /** The profile that holds the world (D-047); the proving ground has its own. */
  profile: string;
  /** When the save was written: seconds since the Unix epoch. */
  savedAt: number;
  /** The game's part (format 2 on): health, vigor, the attempt; `src/game/save/`. */
  game: GameState;
}

/**
 * One saved game: which world, where the character stands and when. Everything else (the
 * calendar's epoch, the weather's state, the world's graph) follows from the world's seed.
 */
export interface SaveRecord extends SaveHeader {
  /** The world: enough to find it in the cache or regenerate it from its seed. */
  world: {
    params: PlanetParams;
    /** The coarse (tectonic) and global grid resolutions the world was built at. */
    tectonicN: number;
    globalN: number;
    /** GENERATOR_VERSION when the save was written; another one may give another world. */
    generatorVersion: number;
    /** The key of the history that settled it (`historyKey`); absent, the engine settled it itself. */
    history?: string;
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
}

/**
 * A record read: the record at the current format and what the reading left out or brought up,
 * in words (empty when it read as written); or the reason it cannot be loaded.
 */
export type SaveRead<T> = { ok: true; save: T; notes: string[] } | { ok: false; reason: string };

const isObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/**
 * Brings a stored record of any format up to SAVE_FORMAT, or says why it cannot; never throws.
 * Format 1 gains the `game` field's defaults (health and vigor in full) with a note; format 2's
 * field is read by `readGameState`, which leaves out what it cannot read with a note. A newer
 * format, a missing one or a record without its header is refused with the reason.
 */
export function migrateSave(raw: unknown): SaveRead<SaveHeader & Record<string, unknown>> {
  if (!isObject(raw)) return { ok: false, reason: 'The save is unreadable.' };
  const { id, format } = raw;
  if (typeof id !== 'string' || id === '')
    return { ok: false, reason: 'The save is unreadable: it has no id.' };
  if (!finite(format) || format < OLDEST_SAVE_FORMAT || Math.floor(format) !== format)
    return { ok: false, reason: 'The save is unreadable: its format is unknown.' };
  if (format > SAVE_FORMAT)
    return {
      ok: false,
      reason: `The save was written by a newer build (format ${format}); this one reads formats ${OLDEST_SAVE_FORMAT} to ${SAVE_FORMAT}.`,
    };
  const header = {
    ...raw,
    id,
    format: SAVE_FORMAT,
    name: typeof raw.name === 'string' ? raw.name : 'Unnamed',
    profile: typeof raw.profile === 'string' ? raw.profile : DEFAULT_PROFILE,
    savedAt: finite(raw.savedAt) ? raw.savedAt : 0,
  };
  if (format === 1) {
    // WP-1.4's record, before the game field: health and vigor in full, no attempt.
    return {
      ok: true,
      save: { ...header, game: defaultGameState() },
      notes: ['an older save (format 1): health and vigor start full'],
    };
  }
  const { game, notes } = readGameState(raw.game, CHARACTER_READERS);
  return { ok: true, save: { ...header, game }, notes };
}

const isWeather = (x: unknown): x is WeatherPreset => typeof x === 'string' && x !== '';

/**
 * Reads a stored record as the shell's walk in a world (`SaveRecord`), migrated; refuses one of
 * another kind (the proving ground's) or one whose world or place cannot be read. Never throws.
 */
export function readWorldSave(raw: unknown): SaveRead<SaveRecord> {
  const m = migrateSave(raw);
  if (!m.ok) return m;
  const r = m.save;
  const w = r.world;
  const c = r.character;
  if (
    !isObject(w) ||
    !isObject(w.params) ||
    !finite(w.tectonicN) ||
    !finite(w.globalN) ||
    !finite(w.generatorVersion) ||
    (w.history !== undefined && typeof w.history !== 'string')
  )
    return { ok: false, reason: 'The save names no world this build can read.' };
  if (
    !isObject(c) ||
    !Array.isArray(c.position) ||
    c.position.length !== 3 ||
    !c.position.every(finite) ||
    !finite(c.heading)
  )
    return { ok: false, reason: 'The save has no place this build can read.' };
  if (!finite(r.worldTime) || !isWeather(r.weather))
    return { ok: false, reason: 'The save has no time or weather this build can read.' };
  return { ok: true, save: r as unknown as SaveRecord, notes: m.notes };
}

/** The cache key of a save's world under the current generator and, where it has one, history. */
export function saveWorldKey(save: Pick<SaveRecord, 'world'>): string {
  const { params, tectonicN, globalN, history } = save.world;
  return worldKey(params, tectonicN, globalN, undefined, history && historyKey());
}

/** Whether another generator or history made a save's world, so it may have changed under it. */
export function saveIsStale(save: Pick<SaveRecord, 'world'>): boolean {
  const { generatorVersion, history } = save.world;
  return generatorVersion !== GENERATOR_VERSION || (!!history && history !== historyKey());
}

/** A new id: the time in base 36 and a counter, unique within a session and sorted by time. */
let saveCounter = 0;
export function newSaveId(nowSeconds: number): string {
  saveCounter = (saveCounter + 1) % 1296;
  return `${Math.floor(nowSeconds * 1000).toString(36)}-${saveCounter.toString(36).padStart(2, '0')}`;
}

/** A record of the store as a list shows it: read, or refused with its reason. */
export type SaveEntry<T> =
  | { id: string; ok: true; save: T; notes: string[] }
  | { id: string; ok: false; reason: string; name: string; savedAt: number };

export class SaveStore {
  private readonly store: GameStore<SaveHeader>;

  /** `factory` defaults to the global indexedDB; tests pass fake-indexeddb. */
  constructor(factory: IDBFactory = indexedDB) {
    this.store = new GameStore<SaveHeader>(SAVE_STORE, factory);
  }

  /** Writes a record at the current format, replacing one of the same id. */
  put(save: SaveHeader): Promise<void> {
    return this.store.put({ ...save, format: SAVE_FORMAT });
  }

  /** The record under `id` read by `read` (migrated, or refused with a reason); null if none. */
  async read<T>(id: string, read: (raw: unknown) => SaveRead<T>): Promise<SaveRead<T> | null> {
    const raw = await this.store.get(id);
    return raw === null ? null : read(raw);
  }

  /** The shell's save under `id`, migrated, or the reason it cannot load; null if there is none. */
  load(id: string): Promise<SaveRead<SaveRecord> | null> {
    return this.read(id, readWorldSave);
  }

  /** The shell's save under `id`, migrated; null if there is none or it cannot be read. */
  async get(id: string): Promise<SaveRecord | null> {
    const r = await this.load(id);
    return r?.ok ? r.save : null;
  }

  /**
   * Every record of a profile read by `read`, newest first; the ones it refuses come with their
   * reason, so a list can show them.
   */
  async entries<T>(profile: string, read: (raw: unknown) => SaveRead<T>): Promise<SaveEntry<T>[]> {
    const out: (SaveEntry<T> & { at: number })[] = [];
    for (const raw of (await this.store.getAll()) as unknown[]) {
      const r = raw as Partial<SaveHeader> | null;
      if (!r || typeof r !== 'object' || r.profile !== profile || typeof r.id !== 'string')
        continue;
      const at = finite(r.savedAt) ? r.savedAt : 0;
      const got = read(raw);
      out.push(
        got.ok
          ? { id: r.id, ok: true, save: got.save, notes: got.notes, at }
          : {
              id: r.id,
              ok: false,
              reason: got.reason,
              name: typeof r.name === 'string' ? r.name : 'Unnamed',
              savedAt: at,
              at,
            },
      );
    }
    return out.sort((a, b) => b.at - a.at).map(({ at: _at, ...e }) => e as SaveEntry<T>);
  }

  /** The shell's saves of a profile, newest first, migrated; ones it cannot read are left out. */
  async list(profile = DEFAULT_PROFILE): Promise<SaveRecord[]> {
    return (await this.entries(profile, readWorldSave)).flatMap((e) => (e.ok ? [e.save] : []));
  }

  /** Puts another character into a save that is there and leaves the rest of it as it was. */
  async setCharacter(id: string, character: CharacterRecord): Promise<void> {
    const r = await this.load(id);
    if (r?.ok) await this.put({ ...r.save, game: { ...r.save.game, character } });
  }

  delete(id: string): Promise<void> {
    return this.store.delete(id);
  }
}
