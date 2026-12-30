import { IDBFactory } from 'fake-indexeddb';
import { WorldStore } from '@nickelm/wanderglobe/world';
import type { OpenedWorld } from '@nickelm/wanderglobe/world';
import { describe, expect, it, vi } from 'vitest';
import type { Mark } from '../src/history';
import { MARK_STORE, WorldMarks } from '../src/app/worldMarks';

const mark: Mark = {
  id: 7,
  kind: 'ruin',
  name: 'Lynag',
  dir: [0, 0, 1],
  place: 'height',
  edit: { call: 'addMound', radius: 12, height: 3 } as unknown as Mark['edit'],
  roads: [],
};
const told = vi.hoisted(() => ({ times: 0, from: null as unknown }));
vi.mock('../src/app/worldHistory', () => ({
  tellHistory: (from: unknown) => {
    told.times++;
    told.from = from;
    return Promise.resolve({ given: {}, marks: [mark] });
  },
}));
const world = { key: 'w', params: { seed: 4 }, tectonicN: 96 } as unknown as OpenedWorld;

describe("a world's marks (P-079)", () => {
  it('are those kept with it, beside the world cache', async () => {
    const db = new IDBFactory();
    const marks = new WorldMarks(db);
    await marks.keep('w', [mark]);
    expect(await marks.of(world, () => false)).toEqual([mark]);
    expect(told.times).toBe(0);
    // The world cache opens the same database after it.
    expect(await new WorldStore(db, [MARK_STORE]).load('w')).toBeNull();
  });

  it('are told once more, from the seed, for a world of an older build', async () => {
    const marks = new WorldMarks(new IDBFactory());
    expect(await marks.of(world, () => false)).toEqual([mark]);
    expect(told.from).toEqual({ params: world.params, resolution: 96 });
    expect(await marks.of(world, () => false)).toEqual([mark]);
    expect(told.times).toBe(1);
  });
});
