/** The heroes' store, its copies and files, and the session that keeps one (WP-3.37, P-097). */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { GameStore, WorldStore } from '@nickelm/wanderglobe/world';
import { defaultPlayer, recordOf } from '../src/game/character/player';
import { EMPTY_PACK } from '../src/game/finds';
import { trainingOf } from '../src/game/hero';
import type { HeroRecord, PlacePart } from '../src/game/hero';
import { HeroKeeper, KEEP_EVERY, worldIsNew } from '../src/app/hero/keeper';
import { LastWords } from '../src/app/hero/lastWord';
import { COPIES, COPY_STORE, HERO_STORE, HeroStore } from '../src/app/hero/store';
import { SAVE_STORE, SaveStore } from '../src/app/saves';

const FILE = readFileSync(join(import.meta.dirname, 'data', 'heroes', '2027-01-v1.json'), 'utf8');
const FOUND = (
  JSON.parse(
    readFileSync(join(import.meta.dirname, 'data', 'heroes', '2027-01c-v1.json'), 'utf8'),
  ) as { hero: { character: { equipment: { items: Record<string, unknown> } } } }
).hero;
const place = (JSON.parse(FILE) as { hero: { place: PlacePart } }).hero.place;
const looks = (name: string) => {
  const c = recordOf(defaultPlayer());
  return { ...c, appearance: { ...c.appearance, name } };
};

/** A page with its own keeper on a browser's store. */
function page(factory = new IDBFactory()) {
  const store = new HeroStore(factory);
  const at = { level: 1, busy: false, clock: 1000 };
  const said: string[] = [];
  const clock: number[] = [];
  const keeper = new HeroKeeper(
    store,
    () =>
      at.busy
        ? null
        : {
            training: trainingOf({ class: 'tank', level: at.level }),
            place: { ...place, time: at.clock },
          },
    (t) => said.push(t),
    () => (at.clock += 1),
    ({ time }) => clock.push(time),
  );
  const stored = async (): Promise<HeroRecord> => {
    const r = await store.get(keeper.hero!.id);
    if (!r?.ok) throw new Error('not there');
    return r.hero;
  };
  return { factory, store, at, said, clock, keeper, stored };
}

describe('a page that closes', () => {
  const small = () => {
    const m = new Map<string, string>();
    return {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k),
    };
  };

  it('leaves its hero as it is, and the next page takes it up', async () => {
    const { keeper, at, store, stored } = page();
    const words = new LastWords(small());
    await keeper.make(looks('Ylva'));
    expect(keeper.asItIs()).toBeNull();
    keeper.set('norse');
    at.level = 3;
    const last = keeper.asItIs()!;
    words.set(last.hero, last.known);
    expect((await stored()).training).toBeUndefined();
    const [word] = words.take();
    expect((await store.hear(word!))?.place?.time).toBe(last.hero.place!.time);
    expect(await stored()).toMatchObject({ realm: 'norse', training: { level: 3 } });
    expect(words.take()).toEqual([]);
  });

  it('gives way to what stands newer, and brings nobody back who was let go', async () => {
    const { keeper, at, store, stored } = page();
    await keeper.make(looks('Ylva'));
    keeper.set('norse');
    const { hero, known } = keeper.asItIs()!;
    at.level = 2;
    await keeper.keep();
    expect(await store.hear({ hero, known })).toBeNull();
    expect((await stored()).training?.level).toBe(2);
    await store.remove(hero.id);
    expect(await store.hear({ hero, known: 1e9 })).toBeNull();
    expect(await store.all()).toEqual([]);
  });

  it('lives with a small store that holds nonsense, or with none', () => {
    const s = small();
    s.setItem('nornir.lastWord', '[oops');
    expect(new LastWords(s).take()).toEqual([]);
    expect(new LastWords(null).take()).toEqual([]);
  });
});

describe('the keeper of a hero', () => {
  it('makes one and keeps it, and what is played of it every minute', async () => {
    const { keeper, at, stored, store } = page();
    await keeper.make(looks('Ylva'));
    expect((await stored()).character.appearance.name).toBe('Ylva');
    keeper.play(KEEP_EVERY + 1);
    expect(keeper.hero!.played).toBe(0);
    keeper.set('norse');
    at.level = 2;
    for (let s = 0; s < KEEP_EVERY; s++) keeper.play(1);
    await vi.waitFor(async () => expect((await stored()).training?.level).toBe(2));
    expect(await stored()).toMatchObject({ realm: 'norse', played: KEEP_EVERY });
    expect(await store.all()).toHaveLength(1);
  });

  it('keeps nothing in a fight, and keeps it after', async () => {
    const { keeper, at, stored } = page();
    await keeper.make(looks('Ylva'));
    keeper.set();
    at.busy = true;
    keeper.play(KEEP_EVERY * 3);
    expect(await keeper.keep()).toBe(false);
    at.busy = false;
    keeper.play(0.1);
    await vi.waitFor(async () => expect((await stored()).place).toBeDefined());
  });

  it('keeps a hero at the next quiet moment when something has happened, and tells the time of it', async () => {
    const { keeper, at, clock } = page();
    await keeper.make(looks('Ylva'));
    expect(clock).toEqual([]);
    keeper.set();
    at.busy = true;
    keeper.soon();
    keeper.play(0.1);
    at.busy = false;
    keeper.play(0.1);
    await vi.waitFor(() => expect(clock).toHaveLength(1));
  });

  it('leaves the hero alone on a visit, but for its looks', async () => {
    const { keeper, at, stored } = page();
    await keeper.make(looks('Ylva'));
    keeper.set();
    await keeper.leave();
    at.level = 50;
    keeper.play(KEEP_EVERY * 2);
    expect(await keeper.keep()).toBe(false);
    await keeper.dress(looks('Ylva the Red'));
    const h = await stored();
    expect(h.training?.level).toBe(1);
    expect(h.character.appearance.name).toBe('Ylva the Red');
  });

  it('loses no find when it is dressed anew: what it took off is in its bag', async () => {
    const { keeper, stored } = page();
    const { cloak } = FOUND.character.equipment.items;
    const dressed = { ...looks('Ylva'), equipment: FOUND.character.equipment };
    await keeper.make(dressed);
    // In the creator, which knows of no bag.
    await keeper.dress(looks('Ylva'));
    expect((await stored()).pack?.items).toEqual([cloak]);
    // Nor are its starting clothes kept, which cost nothing there.
    expect((await stored()).pack?.items).toHaveLength(1);
    // In the world the bag says itself what is in it.
    keeper.set('norse');
    await keeper.dress(dressed, { ...EMPTY_PACK, coins: 7 });
    expect((await stored()).pack).toEqual({ ...EMPTY_PACK, coins: 7 });
    // And on a visit what lies in a bag there is not the hero's.
    await keeper.leave();
    await keeper.dress(looks('Ylva'), { ...EMPTY_PACK, coins: 999 });
    expect((await stored()).pack).toMatchObject({ coins: 7, items: [cloak] });
  });

  it('stops where another window plays the same hero', async () => {
    const one = page();
    await one.keeper.make(looks('Ylva'));
    const two = page(one.factory);
    two.at.clock = 5000;
    two.keeper.take(await one.stored());
    two.keeper.set();
    two.at.level = 9;
    expect(await two.keeper.keep()).toBe(true);
    one.keeper.set();
    expect(await one.keeper.keep()).toBe(false);
    expect(one.said[0]).toMatch(/another window/);
    expect(one.keeper.onJourney).toBe(false);
    expect((await one.stored()).training?.level).toBe(9);
  });

  it('puts a copy by for each visit and each level, and lets the oldest go', async () => {
    const { keeper, at, store } = page();
    const { id } = await keeper.make(looks('Ylva'));
    keeper.set();
    for (at.level = 1; at.level < 16; at.level++) await keeper.keep();
    await keeper.leave();
    const copies = await store.copiesOf(id);
    expect(copies).toHaveLength(COPIES);
    expect(copies[0].why).toBe('at level 15');
    const back = await store.restore(copies[3], (at.clock += 100));
    if (!back.ok) throw new Error(back.reason);
    expect(back.hero.training?.level).toBe(12);
    // How it was before that is the newest of them.
    expect((await store.copiesOf(id))[0].hero).toMatchObject({ training: { level: 16 } });
  });
});

describe('the store of heroes', () => {
  it('writes a hero to a file and reads it in another browser', async () => {
    const here = page();
    const { id } = await here.keeper.make(looks('Ylva'));
    here.keeper.set();
    await here.keeper.keep();
    const there = page();
    const read = await there.store.take((await here.store.file(id))!, 9000);
    if (!read.ok) throw new Error(read.reason);
    expect({ ...read.hero, savedAt: 0 }).toEqual({ ...(await here.stored()), savedAt: 0 });
    for (const bad of ['', '{}', '[1]', 'null', '{"kind":"nornir-hero"}', '{"kind":"x","hero":{}}'])
      expect((await there.store.take(bad)).ok).toBe(false);
    expect(await there.store.all()).toHaveLength(1);
  });

  it('puts a hero by before its file takes its place', async () => {
    const { store } = page();
    await store.take(FILE, 10);
    await store.take(FILE, 20);
    const [copy] = await store.copiesOf('hero-made-before-wp-3.38');
    expect(copy.why).toMatch(/file/);
  });

  it('gives a hero back that was let go', async () => {
    const { store } = page();
    await store.take(FILE, 10);
    await store.remove('hero-made-before-wp-3.38');
    expect(await store.all()).toEqual([]);
    const [gone] = await store.gone();
    expect((await store.restore(gone, 30)).ok).toBe(true);
    expect(await store.all()).toHaveLength(1);
    expect(await store.gone()).toEqual([]);
  });

  it('lists one it cannot read with the reason, and leaves it as it is', async () => {
    const { store, factory } = page();
    const raw = new GameStore<Record<string, unknown>>(HERO_STORE, factory);
    await raw.put({ v: 7, id: 'later', savedAt: 5 });
    expect(await store.all()).toMatchObject([{ id: 'later', ok: false }]);
    expect(await raw.get('later')).toEqual({ v: 7, id: 'later', savedAt: 5 });
  });

  it('stands beside the worlds and the saves of an older build, and survives a cleared cache', async () => {
    const factory = new IDBFactory();
    const saves = new SaveStore(factory);
    await saves.list();
    const worlds = new WorldStore(factory, [SAVE_STORE, HERO_STORE, COPY_STORE]);
    const { keeper, store } = page(factory);
    await keeper.make(looks('Ylva'));
    await worlds.clear();
    expect(await store.all()).toHaveLength(1);
    expect(await saves.list()).toEqual([]);
  });
});

it('knows a world that is made otherwise now', () => {
  const { generatorVersion: generator, history } = place.world;
  expect(worldIsNew(place, { generator, history: history! })).toBe(false);
  expect(worldIsNew(place, { generator: generator + 1, history: history! })).toBe(true);
  expect(worldIsNew(place, { generator, history: 'nornir-99' })).toBe(true);
});

describe('the class of a hero', () => {
  it('is chosen as it is made and kept with it, and may become another', async () => {
    const { keeper, stored } = page();
    await keeper.make(looks('Sigurd'), { training: trainingOf({ class: 'tank', level: 1 }) });
    expect((await stored()).training).toMatchObject({ class: 'tank', level: 1 });
    await keeper.become(trainingOf({ class: 'lightTank', level: 3 }));
    expect((await stored()).training).toMatchObject({ class: 'lightTank', level: 3 });
  });
});
