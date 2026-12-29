/** What the cache says and forgets of worlds that older versions made (WP-2.175). */
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { packSights, unpackSights } from '../src/world/geology/storedSights';
import type { CheckedSights, StoredSights } from '../src/world/geology/storedSights';
import type { StoredLinks } from '../src/world/open/linkShelf';
import { megabytes, olderWorlds, whyGenerated } from '../src/world/open/olderWorlds';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { GameStore, GENERATOR_VERSION, worldKey, WorldStore } from '../src/world/worldStore';
import type { StoredWorld } from '../src/world/worldStore';

const params = { ...DEFAULT_PLANET_PARAMS, seed: '1983' };
const asked = { params, resolution: 128, globalResolution: 512, history: 'nornir-9' };
const keyOf = (v: number, history?: string, p = params, n = 512) => worldKey(p, 128, n, v, history);
const V = GENERATOR_VERSION;

const OLD = [
  keyOf(V - 2, 'nornir-8'),
  keyOf(V, 'nornir-8'),
  keyOf(V - 1),
  keyOf(V - 1, 'nornir-9'),
];
const KEPT = [
  keyOf(V, 'nornir-9'),
  // Without its history, on other grids, of other parameters, of a newer build, of another seed.
  keyOf(V),
  keyOf(V, 'nornir-9', params, 128),
  keyOf(V - 1, 'nornir-9', { ...params, plateCount: params.plateCount + 1 }),
  keyOf(V + 1, 'nornir-9'),
  keyOf(V, 'nornir-10'),
  keyOf(V - 1, 'nornir-8', { ...params, seed: '198' }),
];

describe('the worlds of older versions', () => {
  it('are told by their keys, and nothing else is', () => {
    const got = olderWorlds([...KEPT, ...OLD], asked);
    expect(got.map((o) => o.key).sort()).toEqual([...OLD].sort());
    expect(got).toContainEqual({ key: OLD[0], generator: V - 2, history: 'nornir-8' });
    // A world without a history leaves those with one.
    const plain = olderWorlds([...KEPT, ...OLD], { ...asked, history: undefined });
    expect(plain.map((o) => o.key)).toEqual([keyOf(V - 1)]);
  });

  it('say why a world is generated', () => {
    expect(whyGenerated([], asked)).toBe(
      `No stored world 1983 for generator ${V}, history nornir-9: generating it; stored of this seed: none`,
    );
    expect(whyGenerated([OLD[0]!, keyOf(V)], asked)).toMatch(
      new RegExp(`seed: generator ${V - 2}, history nornir-8; 1 with other settings$`),
    );
    expect(megabytes({ a: new Float32Array(500_000), b: [new Uint8Array(1e6)] })).toBe(3);
  });

  it('go with their links and sights, and the saves stay', async () => {
    const factory = new IDBFactory();
    const store = new WorldStore(factory);
    const saves = new GameStore<{ id: string }>({ name: 'saves', keyPath: 'id' }, factory);
    await saves.put({ id: 'mine' });
    for (const key of [...KEPT, ...OLD]) {
      await store.save({ key, version: V } as StoredWorld);
      await store.saveLinks({ key: `${key}/links/0` } as unknown as StoredLinks);
      await store.saveSights({ key: `${key}/sights-1`, world: key } as StoredSights);
    }
    for (const o of olderWorlds(await store.keys(), asked)) await store.delete(o.key);
    expect((await store.keys()).sort()).toEqual([...KEPT].sort());
    expect((await store.linkKeys()).length).toBe(KEPT.length);
    expect(await store.loadSights(`${OLD[0]}/sights-1`)).toBeNull();
    expect(await store.loadSights(`${KEPT[1]}/sights-1`)).not.toBeNull();
    expect(await saves.get('mine')).toEqual({ id: 'mine' });
  });

  it('keeps the checked sights as they were', () => {
    const at = new Vec3d(0.1, 0.2, 0.3);
    const sights = {
      summit: { at, height: 10, tile: { at, height: 11 } },
      landforms: [{ at, eyes: [{ eye: at }], rise: undefined }],
    } as unknown as CheckedSights;
    const back = unpackSights(structuredClone(packSights(sights)));
    expect(back).toEqual(sights);
    expect(back.landforms[0]!.eyes[0]!.eye).toBeInstanceOf(Vec3d);
  });
});
