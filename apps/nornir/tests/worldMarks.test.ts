import { IDBFactory } from 'fake-indexeddb';
import { WorldStore } from '@nickelm/wanderglobe/world';
import type { OpenedWorld } from '@nickelm/wanderglobe/world';
import { describe, expect, it, vi } from 'vitest';
import type { Aqueduct, Homes, Mark, OldLand, OldRoad } from '../src/history';
import { MARK_STORE, WorldMarks } from '../src/app/worldMarks';

const mark: Mark = {
  id: 7,
  kind: 'ruin',
  name: 'Lynag',
  dir: [0, 0, 1],
  place: 'height',
  edit: { call: 'addMound', radius: 12, height: 3 } as unknown as Mark['edit'],
  roads: [],
  years: 400,
  base: 'norse',
  tree: 'oak-dead',
  look: { color: '#928E89', moss: 0.5, soot: 0, dust: 0.5 },
};
const road: OldRoad = {
  id: 9,
  part: 0,
  name: 'the Old Lynag Road',
  from: [0, 0, 1],
  to: [0, 0.1, 0.99],
  ends: ['mark-7', null],
  width: 5,
  state: 'weathered',
};
const land: OldLand = {
  seats: Float32Array.of(0, 0, 1),
  tenures: [[{ base: 'norse', from: 100, to: 900, per: 0.5 }]],
  speed: Float32Array.of(1),
  covers: Uint8Array.of(0),
  color: ['#928E89'],
  damp: Float32Array.of(0.5),
  reach: Float32Array.of(30),
  starts: Float32Array.of(0, 0, 1),
  now: 3000,
};
const aqueduct: Aqueduct = {
  id: 11,
  name: 'the Aqueduct of Lynag',
  dir: [0, 0, 1],
  ruin: 7,
  runs: false,
  state: 'broken',
  cut: true,
  look: { color: '#928E89', moss: 0.5, soot: 0, dust: 0.5 },
};
const homes: Homes = {
  homes: [],
  n: 1,
  land: new Uint8Array(6),
  folk: new Uint8Array(0),
  tribes: [],
  free: new Uint8Array(0),
  shards: [],
};
const remains = { marks: [mark], roads: [road], land, aqueducts: [aqueduct], homes };
const told = vi.hoisted(() => ({ times: 0, from: null as unknown }));
vi.mock('../src/app/worldHistory', () => ({
  tellHistory: (from: unknown) => {
    told.times++;
    told.from = from;
    return Promise.resolve({ given: {}, ...remains });
  },
}));
const world = { key: 'w', params: { seed: 4 }, tectonicN: 96 } as unknown as OpenedWorld;

describe("a world's marks (P-079)", () => {
  it('are those kept with it, beside the world cache', async () => {
    const db = new IDBFactory();
    const marks = new WorldMarks(db);
    await marks.keep('w', remains);
    expect(await marks.of(world, () => false)).toMatchObject(remains);
    expect(told.times).toBe(0);
    // The world cache opens the same database after it.
    expect(await new WorldStore(db, [MARK_STORE]).load('w')).toBeNull();
  });

  it('are told once more, from the seed, for a world of an older build', async () => {
    const marks = new WorldMarks(new IDBFactory());
    expect(await marks.of(world, () => false)).toMatchObject(remains);
    expect(told.from).toEqual({ params: world.params, resolution: 96 });
    expect(await marks.of(world, () => false)).toMatchObject(remains);
    expect(told.times).toBe(1);
  });
});
