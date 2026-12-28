/**
 * Nornir's saves (WP-1.4, moved out of the engine's world store by WP-2.116, D-685). The engine's
 * world cache and the object stores a game names are tested in
 * packages/wanderglobe/tests/worldStore.test.ts.
 */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PLANET_PARAMS,
  GameStore,
  GENERATOR_VERSION,
  WorldStore,
  worldKey,
} from '@nickelm/wanderglobe/world';
import type { StoredWorld } from '@nickelm/wanderglobe/world';
import { defaultGameState } from '../src/game/save';
import { historyKey } from '../src/history/version';
import {
  DEFAULT_PROFILE,
  newSaveId,
  readWorldSave,
  SAVE_FORMAT,
  SAVE_STORE,
  SaveStore,
  saveIsStale,
  saveWorldKey,
} from '../src/app/saves';
import type { SaveRecord } from '../src/app/saves';

/**
 * Saves written before WP-2.116 by the engine's `SaveStore` at f4b9dfa: the database as that code
 * left it (its name, version and object stores with their key paths) and the records it wrote,
 * dumped from fake-indexeddb in a worktree of that commit (`tests/data/pre-move-saves.json`).
 */
interface PreMove {
  writtenBy: string;
  database: {
    name: string;
    version: number;
    stores: { name: string; keyPath: string }[];
  };
  worldKeys: string[];
  /** Format 1's records, without the game field (WP-2.130). */
  saves: Omit<SaveRecord, 'game'>[];
}
const PRE_MOVE = JSON.parse(
  readFileSync(join(import.meta.dirname, 'data', 'pre-move-saves.json'), 'utf8'),
) as PreMove;

const save = (over: Partial<SaveRecord> = {}): SaveRecord => ({
  id: newSaveId(over.savedAt ?? 100),
  format: SAVE_FORMAT,
  name: 'By the river',
  profile: DEFAULT_PROFILE,
  world: {
    params: { ...DEFAULT_PLANET_PARAMS, seed: 'amber' },
    tectonicN: 256,
    globalN: 1024,
    generatorVersion: GENERATOR_VERSION,
  },
  character: { position: [1.25e5, 3.5e5, -4.75e5], heading: 1.1 },
  worldTime: 2 * 86_400 + 37_800.5,
  weather: 'rain',
  savedAt: 100,
  game: defaultGameState(),
  ...over,
});

/** A format-1 record as the build before WP-2.130 read it, migrated: format 2, the game's defaults. */
const migrated = (s: Omit<SaveRecord, 'game'>): SaveRecord => ({
  ...s,
  format: SAVE_FORMAT,
  game: defaultGameState(),
});

function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

/**
 * The database's version and its object stores with their key paths, as a page finds them under
 * the name the saves had before the move: were the engine's name to change, this finds none.
 */
async function layout(factory: IDBFactory) {
  const db = await request(factory.open(PRE_MOVE.database.name));
  const names = [...db.objectStoreNames];
  const tx = db.transaction(names);
  const stores = names.map((name) => ({ name, keyPath: tx.objectStore(name).keyPath }));
  const version = db.version;
  db.close();
  return { name: db.name, version, stores };
}

describe('SaveStore', () => {
  it('round-trips a save, lists newest first per profile, and deletes', async () => {
    const saves = new SaveStore(new IDBFactory());
    const a = save({ savedAt: 100 });
    const b = save({ savedAt: 200, name: 'Second' });
    const other = save({ savedAt: 300, profile: 'someone-else' });
    for (const s of [a, b, other]) await saves.put(s);
    expect(await saves.get(a.id)).toEqual(a);
    expect((await saves.list()).map((s) => s.id)).toEqual([b.id, a.id]);
    expect((await saves.list('someone-else')).map((s) => s.id)).toEqual([other.id]);
    await saves.put({ ...a, name: 'Renamed', savedAt: 400 });
    expect((await saves.list()).map((s) => s.name)).toEqual(['Renamed', 'Second']);
    await saves.delete(a.id);
    expect(await saves.get(a.id)).toBeNull();
    expect((await saves.list()).map((s) => s.id)).toEqual([b.id]);
  });

  it('keeps the float64 position and the world exactly', async () => {
    const saves = new SaveStore(new IDBFactory());
    const s = save({ character: { position: [0.1 + 0.2, 499_999.000001, -1 / 3], heading: -2 } });
    await saves.put(s);
    const back = (await saves.get(s.id))!;
    expect(back.character.position).toEqual([0.1 + 0.2, 499_999.000001, -1 / 3]);
    expect(saveWorldKey(back)).toBe(worldKey(s.world.params, 256, 1024));
    expect(saveIsStale(back)).toBe(false);
    expect(saveIsStale({ world: { ...back.world, generatorVersion: GENERATOR_VERSION - 1 } })).toBe(
      true,
    );
  });

  it('knows the history that settled its world, and an older telling of it', () => {
    const own = save();
    const told = { world: { ...own.world, history: historyKey() } };
    expect(saveWorldKey(told)).not.toBe(saveWorldKey(own));
    expect(saveIsStale(told)).toBe(false);
    // Another version's world is not this build's: it is told anew.
    const older = { world: { ...own.world, history: 'nornir-0' } };
    expect(saveWorldKey(older)).toBe(saveWorldKey(told));
    expect(saveIsStale(older)).toBe(true);
    const bad = { ...own, world: { ...own.world, history: 3 } };
    expect(readWorldSave(bad).ok).toBe(false);
  });

  it('refuses a newer format with its reason, lists it so, and leaves it out of the list', async () => {
    const factory = new IDBFactory();
    const saves = new SaveStore(factory);
    const newer = { ...save(), format: SAVE_FORMAT + 1, game: { version: 7, map: 'x' } };
    // Written as a later build would, past `put`, which writes the current format.
    await new GameStore(SAVE_STORE, factory).put(newer);
    expect(await saves.get(newer.id)).toBeNull();
    const read = await saves.load(newer.id);
    expect(read).toEqual({
      ok: false,
      reason: `The save was written by a newer build (format ${SAVE_FORMAT + 1}); this one reads formats 1 to ${SAVE_FORMAT}.`,
    });
    expect(await saves.list()).toEqual([]);
    const entries = await saves.entries(DEFAULT_PROFILE, readWorldSave);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ id: newer.id, ok: false, name: 'By the river' });
    expect(await saves.load('no-such-id')).toBeNull();
  });

  it('survives a cleared world cache, which keeps clearing the worlds', async () => {
    const factory = new IDBFactory();
    const worlds = new WorldStore(factory, [SAVE_STORE]);
    const saves = new SaveStore(factory);
    const s = save();
    await saves.put(s);
    const key = saveWorldKey(s);
    await worlds.save({ key, version: GENERATOR_VERSION, savedAt: 1 } as unknown as StoredWorld);
    expect(await worlds.keys()).toEqual([key]);
    await worlds.clear();
    expect(await worlds.keys()).toEqual([]);
    expect(await saves.get(s.id)).toEqual(s);
  });

  it('gives distinct ids within one second', () => {
    const ids = new Set(Array.from({ length: 50 }, () => newSaveId(1_700_000_000.25)));
    expect(ids.size).toBe(50);
  });
});

/** Lays the pre-move database out again in `factory`, record for record. */
async function writePreMove(factory: IDBFactory): Promise<void> {
  const { database, saves } = PRE_MOVE;
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const r = factory.open(database.name, database.version);
    r.onupgradeneeded = () => {
      for (const s of database.stores) r.result.createObjectStore(s.name, { keyPath: s.keyPath });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['saves', 'worlds'], 'readwrite');
    for (const s of saves) tx.objectStore('saves').put(s);
    tx.objectStore('worlds').put({ key: PRE_MOVE.worldKeys[0], version: GENERATOR_VERSION });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

describe('saves written before the move', () => {
  it('name the same database, version and store', () => {
    expect(PRE_MOVE.database).toMatchObject({ name: 'wanderglobe-worlds', version: 2 });
    expect(PRE_MOVE.database.stores).toEqual([SAVE_STORE, { name: 'worlds', keyPath: 'key' }]);
  });

  it('load after it, at the same spot, and the layout stays as it was', async () => {
    const factory = new IDBFactory();
    await writePreMove(factory);
    const before = await layout(factory);
    const saves = new SaveStore(factory);
    const worlds = new WorldStore(factory, [SAVE_STORE]);
    const [a, b, other] = PRE_MOVE.saves;
    // Each save comes back whole: the same position to the last bit, heading, time and world,
    // migrated from format 1 (WP-2.130) with the game's defaults.
    for (const s of PRE_MOVE.saves) expect(await saves.get(s.id)).toEqual(migrated(s));
    expect((await saves.get(a!.id))!.character.position).toEqual(a!.character.position);
    expect((await saves.list()).map((s) => s.id)).toEqual([b!.id, a!.id]);
    expect((await saves.list('someone-else')).map((s) => s.id)).toEqual([other!.id]);
    // The same world, found in the cache under the same key while the generator is the one that
    // wrote it; a later generator's key is another, and its world is made again from the seed.
    const keyAt = ({ world: w }: (typeof PRE_MOVE.saves)[number]) =>
      worldKey(w.params, w.tectonicN, w.globalN, w.generatorVersion);
    expect(PRE_MOVE.saves.map(keyAt)).toEqual(PRE_MOVE.worldKeys);
    expect(PRE_MOVE.saves.map((s) => saveWorldKey(s) !== keyAt(s))).toEqual(
      PRE_MOVE.saves.map((s) => saveIsStale(s)),
    );
    expect(saveIsStale(a!)).toBe(a!.world.generatorVersion !== GENERATOR_VERSION);
    expect(await worlds.keys()).toEqual([PRE_MOVE.worldKeys[0]]);
    // A save written after the move sits beside them; nothing was upgraded or renamed.
    await saves.put(save({ savedAt: 2_000_000_000 }));
    expect(await layout(factory)).toEqual(before);
    expect(before.version).toBe(PRE_MOVE.database.version);
  });

  it('match a new database: the same layout, whichever store opens it first', async () => {
    for (const first of ['worlds', 'saves'] as const) {
      const factory = new IDBFactory();
      if (first === 'worlds') await new WorldStore(factory, [SAVE_STORE]).keys();
      else await new SaveStore(factory).list();
      const fresh = await layout(factory);
      expect(fresh.version).toBe(PRE_MOVE.database.version);
      expect(fresh.stores).toEqual(PRE_MOVE.database.stores);
    }
  });
});
