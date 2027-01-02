/** The list of worlds and its words (P-094, WP-2.292a). */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { HeroRecord } from '../src/game/hero';
import { seedOf, WorldList, worldsOf } from '../src/app/first/worldList';
import type { ListedHero } from '../src/app/first/worldList';

const { hero: RECORD } = JSON.parse(
  readFileSync(join(import.meta.dirname, 'data', 'heroes', '2027-01-v1.json'), 'utf8'),
) as { hero: HeroRecord };
const hero = (id: string, seed: string | number | null, savedAt: number): ListedHero => {
  const { place, ...rest } = RECORD;
  const world = { ...place!.world, params: { ...place!.world.params, seed: seed ?? '' } };
  return {
    ok: true,
    id,
    notes: [],
    hero: { ...rest, id, savedAt, ...(seed === null ? {} : { place: { ...place!, world } }) },
  } as ListedHero;
};

describe('the worlds and their heroes', () => {
  it('puts the world played last first, and its heroes in it', () => {
    const { worlds, homeless } = worldsOf(
      [
        { seed: 'old', v: 1, madeAt: 100 },
        { seed: 'new', v: 1, madeAt: 200, picture: 'data:x' },
      ],
      [hero('a', 'old', 300), hero('b', null, 250), hero('c', 'old', 50)],
    );
    expect(worlds.map((w) => w.seed)).toEqual(['old', 'new']);
    expect(worlds[0].heroes.map((h) => h.id)).toEqual(['a', 'c']);
    expect(worlds[1].picture).toBe('data:x');
    expect(homeless.map((h) => h.id)).toEqual(['b']);
  });

  it('lists the world of a hero that came from a file, a number for a seed or not', () => {
    const { worlds } = worldsOf(
      [{ seed: '4', v: 1, madeAt: 1 }],
      [hero('a', 4, 9), hero('b', 7, 8)],
    );
    expect(worlds.map((w) => [w.seed, w.heroes.length])).toEqual([
      ['4', 1],
      ['7', 1],
    ]);
  });

  it('keeps a picture when the world is opened again, and forgets what is deleted', async () => {
    const list = new WorldList(new IDBFactory());
    await list.add('1983', 10);
    await list.paint('1983', 'data:globe', 11);
    await list.add('1983', 20);
    expect(await list.all()).toEqual([{ seed: '1983', v: 1, madeAt: 10, picture: 'data:globe' }]);
    await list.remove('1983');
    expect(await list.all()).toEqual([]);
  });

  it('reads a seed without the spaces round it', () => {
    expect(seedOf('  Aarhus ')).toBe('Aarhus');
    expect(seedOf('   ')).toBeNull();
  });
});
