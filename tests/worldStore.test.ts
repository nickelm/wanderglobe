import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { generateWorld } from '../src/world/pipeline';
import {
  DB_NAME,
  DB_VERSION,
  DEFAULT_PROFILE,
  GENERATOR_VERSION,
  newSaveId,
  SAVE_FORMAT,
  SaveStore,
  saveIsStale,
  saveWorldKey,
  WorldStore,
  worldKey,
} from '../src/world/worldStore';
import type { SaveRecord, StoredWorld } from '../src/world/worldStore';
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

describe('SaveStore', () => {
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
    ...over,
  });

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

  it('leaves out saves of another format', async () => {
    const saves = new SaveStore(new IDBFactory());
    const old = save({ format: SAVE_FORMAT + 1 });
    await saves.put(old);
    expect(await saves.get(old.id)).toBeNull();
    expect(await saves.list()).toEqual([]);
  });

  it('survives a cleared world cache, which keeps clearing the worlds', async () => {
    const factory = new IDBFactory();
    const worlds = new WorldStore(factory);
    const saves = new SaveStore(factory);
    const s = save();
    await saves.put(s);
    const key = saveWorldKey(s);
    await worlds.save({
      key,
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
    expect(await worlds.keys()).toEqual([key]);
    await worlds.clear();
    expect(await worlds.keys()).toEqual([]);
    expect(await saves.get(s.id)).toEqual(s);
  });

  it('adds the saves to a database of version 1 without losing its worlds', async () => {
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
    const saves = new SaveStore(factory);
    const s = save();
    await saves.put(s);
    expect(await saves.list()).toEqual([s]);
    expect(await new WorldStore(factory).keys()).toEqual(['old-world']);
    expect(DB_VERSION).toBe(2);
  });

  it('gives distinct ids within one second', () => {
    const ids = new Set(Array.from({ length: 50 }, () => newSaveId(1_700_000_000.25)));
    expect(ids.size).toBe(50);
  });
});
