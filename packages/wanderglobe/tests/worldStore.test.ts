import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { generateWorld } from '../src/world/pipeline';
import {
  DB_NAME,
  DB_VERSION,
  GameStore,
  GENERATOR_VERSION,
  WorldStore,
  worldKey,
} from '../src/world/worldStore';
import type { GameStoreSpec, StoredWorld } from '../src/world/worldStore';
import type { FinishResult } from '../src/world/finishWorld';
import { Vec3d } from '../src/core/vec3d';
import { decodeSeams, encodeSeams } from '../src/world/edits/seams';
import type { Seam } from '../src/world/edits/seams';
import { SEAM_BAKE } from '../src/world/networks/seamBake';

describe('worldKey', () => {
  it('changes with any parameter or resolution, and not otherwise', () => {
    const p = DEFAULT_PLANET_PARAMS;
    const k = worldKey(p, 256, 1024);
    expect(worldKey({ ...p }, 256, 1024)).toBe(k);
    expect(worldKey({ ...p, moistureScale: 1.1 }, 256, 1024)).not.toBe(k);
    expect(worldKey({ ...p, seed: 'x' }, 256, 1024)).not.toBe(k);
    expect(worldKey(p, 128, 1024)).not.toBe(k);
    expect(worldKey(p, 256, 2048)).not.toBe(k);
    // A history of its own gives a world of its own; none leaves the key as it was (P-059).
    expect(worldKey(p, 256, 1024, undefined, undefined)).toBe(k);
    const told = worldKey(p, 256, 1024, undefined, 'saga-1');
    expect(told).not.toBe(k);
    expect(worldKey(p, 256, 1024, undefined, 'saga-2')).not.toBe(told);
    expect(k.startsWith(`${p.seed}-`)).toBe(true);
  });
});

describe('WorldStore', () => {
  it('round-trips a world with its typed arrays', async () => {
    const store = new WorldStore(indexedDB);
    const tectonic = generateWorld(DEFAULT_PLANET_PARAMS, { resolution: 8 });
    const n = 16;
    const cells = 6 * n * n;
    const finish = {
      drainage: {
        receiver: new Int32Array(cells).fill(-1),
        discharge: new Float32Array(cells),
        lakeDepth: new Float32Array(cells),
      },
      rivers: {
        count: 0,
        offsets: new Uint32Array(1),
        cells: new Int32Array(0),
        points: new Float64Array(0),
        discharge: new Float32Array(0),
        width: new Float32Array(0),
        downstream: new Int32Array(0),
      },
      biome: new Uint8Array(cells).fill(3),
      forest: new Uint8Array(cells).fill(200),
      treeline: new Float32Array(cells).fill(300),
      display: {
        height: new Float32Array(6 * 8 * 8),
        biome: new Uint8Array(6 * 8 * 8),
        discharge: new Float32Array(6 * 8 * 8),
        lakeDepth: new Float32Array(6 * 8 * 8),
      },
      timings: [],
    } satisfies FinishResult;
    const key = worldKey(DEFAULT_PLANET_PARAMS, 8, n);
    const anchor = new Vec3d(0.1, 0.2, 1).normalize().scale(6.4e6);
    const seam: Seam = {
      id: 5,
      kind: 'opening',
      owner: { kind: 'tunnel', ref: 2 },
      closed: true,
      levels: [8, 12],
      anchor,
      frame: [new Vec3d(1, 0, 0), new Vec3d(0, 1, 0), new Vec3d(0, 0, 1)],
      vertices: Float32Array.from([0, 0, 0, 1.5, 0.25, -0.125, 3, 1, 2]),
    };
    const rec: StoredWorld = {
      key,
      version: GENERATOR_VERSION,
      savedAt: 1,
      tectonic,
      global: {
        n,
        height: new Float32Array(cells).fill(7),
        uplift: new Float32Array(cells),
        finish,
      },
      // The tunnels' seams (WP-2.96b), stored with the world as their record's bytes.
      seams: { version: SEAM_BAKE.version, alignment: 8, buffer: encodeSeams([seam]) },
    };
    await store.save(rec);
    const back = await store.load(key);
    expect(back).not.toBeNull();
    expect(back!.global.height).toBeInstanceOf(Float32Array);
    expect(back!.global.height[5]).toBe(7);
    expect(back!.global.finish.biome[0]).toBe(3);
    expect(back!.tectonic.maps.height).toEqual(tectonic.maps.height);
    expect(back!.seams!.alignment).toBe(8);
    const [again] = decodeSeams(back!.seams!.buffer);
    expect(again!.anchor).toEqual(seam.anchor);
    expect(Array.from(again!.vertices)).toEqual(Array.from(seam.vertices));
    expect(again!.owner).toEqual(seam.owner);
    expect(await store.keys()).toContain(key);
    expect(await store.load('missing')).toBeNull();
    await store.clear();
    expect(await store.load(key)).toBeNull();
  });

  it('writes nothing once closed for the page closing (D-642)', async () => {
    const factory = new IDBFactory();
    const store = new WorldStore(factory);
    const tectonic = generateWorld(DEFAULT_PLANET_PARAMS, { resolution: 8 });
    const rec = (key: string) =>
      ({ key, version: GENERATOR_VERSION, savedAt: 1, tectonic }) as unknown as StoredWorld;
    await store.save(rec('before'));
    store.close();
    await store.save(rec('after'));
    // A store opened afresh sees the first world only.
    expect(await new WorldStore(factory).keys()).toEqual(['before']);
  });
});

/** The database's version and its object stores with their key paths, as a page finds them. */
async function layout(factory: IDBFactory): Promise<{ version: number; stores: string[] }> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const r = factory.open(DB_NAME);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  const names = [...db.objectStoreNames];
  const tx = db.transaction(names);
  const stores = names.map((n) => `${n}:${String(tx.objectStore(n).keyPath)}`);
  const version = db.version;
  db.close();
  return { version, stores };
}

// The object stores a game names in the world database (WP-2.116, D-685); Nornir's saves and
// their compatibility with the saves written before the move are tested in apps/nornir.
describe('GameStore', () => {
  const NOTES: GameStoreSpec = { name: 'notes', keyPath: 'id' };
  interface Note {
    id: string;
    text: string;
    at: [number, number, number];
  }

  it('round-trips records, lists them in key order, and deletes', async () => {
    const notes = new GameStore<Note>(NOTES, new IDBFactory());
    const b: Note = { id: 'b', text: 'second', at: [0.1 + 0.2, 499_999.000001, -1 / 3] };
    const a: Note = { id: 'a', text: 'first', at: [1, 2, 3] };
    await notes.put(b);
    await notes.put(a);
    expect(await notes.get('b')).toEqual(b);
    expect(await notes.get('missing')).toBeNull();
    expect((await notes.getAll()).map((n) => n.id)).toEqual(['a', 'b']);
    await notes.put({ ...a, text: 'renamed' });
    expect((await notes.get('a'))!.text).toBe('renamed');
    await notes.delete('a');
    expect(await notes.getAll()).toEqual([b]);
  });

  it("may not take the world cache's name", () => {
    expect(() => new GameStore({ name: 'worlds', keyPath: 'id' }, new IDBFactory())).toThrow();
  });

  it('creates its store beside the worlds at DB_VERSION, whichever opens first', async () => {
    for (const first of ['worlds', 'game'] as const) {
      const factory = new IDBFactory();
      const worlds = new WorldStore(factory, [NOTES]);
      const notes = new GameStore<Note>(NOTES, factory);
      if (first === 'worlds') await worlds.keys();
      await notes.put({ id: 'x', text: '', at: [0, 0, 0] });
      await worlds.keys();
      expect(await layout(factory)).toEqual({
        version: DB_VERSION,
        stores: ['notes:id', 'worlds:key'],
      });
    }
  });

  it('survives a cleared world cache, which keeps clearing the worlds', async () => {
    const factory = new IDBFactory();
    const worlds = new WorldStore(factory, [NOTES]);
    const notes = new GameStore<Note>(NOTES, factory);
    const n: Note = { id: 'n', text: 'kept', at: [4, 5, 6] };
    await notes.put(n);
    await worlds.save({
      key: 'w',
      version: GENERATOR_VERSION,
      savedAt: 1,
      tectonic: generateWorld(DEFAULT_PLANET_PARAMS, { resolution: 4 }),
      global: {
        n: 1,
        height: new Float32Array(6),
        uplift: new Float32Array(6),
        finish: {} as FinishResult,
      },
    });
    expect(await worlds.keys()).toEqual(['w']);
    await worlds.clear();
    expect(await worlds.keys()).toEqual([]);
    expect(await notes.get('n')).toEqual(n);
  });

  it('adds its store to a database of version 1 without losing its worlds', async () => {
    const factory = new IDBFactory();
    const v1 = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = factory.open(DB_NAME, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('worlds', { keyPath: 'key' });
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = v1.transaction('worlds', 'readwrite');
      tx.objectStore('worlds').put({ key: 'old-world', version: GENERATOR_VERSION });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    v1.close();
    const notes = new GameStore<Note>(NOTES, factory);
    await notes.put({ id: 'n', text: '', at: [0, 0, 0] });
    expect(await notes.getAll()).toHaveLength(1);
    expect(await new WorldStore(factory).keys()).toEqual(['old-world']);
    expect(DB_VERSION).toBe(2);
    expect((await layout(factory)).version).toBe(2);
  });

  it('gains its store at the next version in a database opened without it', async () => {
    const factory = new IDBFactory();
    // A page that names no store (an engine tool) creates the database and stays open.
    const worlds = new WorldStore(factory);
    await worlds.save({
      key: 'w',
      version: GENERATOR_VERSION,
      savedAt: 1,
    } as unknown as StoredWorld);
    expect(await layout(factory)).toEqual({ version: DB_VERSION, stores: ['worlds:key'] });
    const notes = new GameStore<Note>(NOTES, factory);
    await notes.put({ id: 'n', text: 'late', at: [0, 0, 0] });
    expect(await layout(factory)).toEqual({
      version: DB_VERSION + 1,
      stores: ['notes:id', 'worlds:key'],
    });
    // The world store's connection gave way to the upgrade and opens again, past DB_VERSION.
    expect(await worlds.keys()).toEqual(['w']);
    expect(await new WorldStore(factory, [NOTES]).keys()).toEqual(['w']);
    expect((await notes.get('n'))!.text).toBe('late');
  });

  it('gains the stores of two connections that open in the same moment', async () => {
    const factory = new IDBFactory();
    const worlds = new WorldStore(factory);
    await worlds.keys();
    const notes = new GameStore<Note>(NOTES, factory);
    const marks = new GameStore<Note>({ ...NOTES, name: 'marks' }, factory);
    const note = { id: 'n', text: 'both', at: [0, 0, 0] } as Note;
    await Promise.all([notes.put(note), marks.put(note)]);
    expect((await notes.get('n'))!.text).toBe('both');
    expect((await marks.get('n'))!.text).toBe('both');
  });
});
