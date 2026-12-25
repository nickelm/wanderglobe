import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { HistoryRecord } from '../src/history';
import {
  Chronicle,
  decodeSnapshot,
  nameOf,
  PEOPLES,
  settlementPlan,
  simulateHistory,
  statsOf,
} from '../src/history';
import { createNaming } from '../src/naming';
import { Land } from '../src/history/sim/land';
import { Sim } from '../src/history/sim/state';
import { DWELLS, outside, roomsOf } from '../src/history/sim/under';

const snapshot = decodeSnapshot(
  readFileSync(join(import.meta.dirname, '../assets/history/snapshot-1983.json'), 'utf8'),
);
const land = new Land(snapshot);

describe('the land under the ground', () => {
  const sim = new Sim(land, createNaming('table'), 'table', 3000);
  const regions = Array.from({ length: land.count }, (_, i) => i);

  it('takes dvärgar only into mountains and vättar only under banks', () => {
    const halls = regions.filter((i) => sim.under.suits(i, 'dvärgar'));
    const banks = regions.filter((i) => sim.under.suits(i, 'vättar'));
    expect(halls.length).toBeGreaterThan(80);
    expect(halls.length).toBeLessThan(0.2 * land.count);
    expect(banks.length).toBeGreaterThan(0.4 * land.count);
    expect(regions.every((i) => sim.under.suits(i, 'människor'))).toBe(true);
    for (const i of halls) expect(land.sitesOf(i, 'hall').length).toBeGreaterThan(0);
  });

  it('feeds more dvärgar in a mountain than its slopes feed farmers', () => {
    const halls = regions.filter((i) => sim.under.suits(i, 'dvärgar'));
    const more = halls.filter((i) => sim.carries(i, 'dvärgar') > sim.carries(i, 'människor'));
    expect(more.length).toBeGreaterThan(0.6 * halls.length);
    const lowland = regions.find((i) => !sim.under.suits(i, 'dvärgar') && sim.ground.capacity[i] > 2000)!; // prettier-ignore
    expect(sim.carries(lowland, 'dvärgar')).toBeLessThan(sim.carries(lowland, 'människor'));
  });

  it('digs deeper with people and years, slower in granite than in tuff', () => {
    const rooms = (dug: number, rock = 'sandstone', cave = 0): number =>
      roomsOf({ dwelling: 'hall', dug, rock, cave }).levels;
    expect(rooms(0)).toBe(1);
    expect(rooms(500 * 2500)).toBeGreaterThan(rooms(500 * 500));
    expect(rooms(5000 * 2500)).toBeGreaterThan(rooms(500 * 2500));
    expect(rooms(1000 * 1000, 'granite')).toBeLessThan(rooms(1000 * 1000, 'tuff'));
    expect(rooms(0, 'limestone', 4)).toBeGreaterThan(1);
    expect(roomsOf({ dwelling: 'bank', dug: 1e9, rock: 'loess', cave: 0 }).levels).toBe(3);
    expect(roomsOf({ dwelling: 'above', dug: 1e9, rock: 'loess', cave: 0 }).depth).toBe(0);
  });

  it('leaves a few over the ground, and nobody of a village over itself', () => {
    expect(outside('above', 1, 1)).toBe(0);
    for (const dwelling of ['hall', 'bank'] as const) {
      expect(outside(dwelling, 0.1, 0)).toBeGreaterThan(0);
      expect(outside(dwelling, 1, 1)).toBeLessThan(0.35);
    }
  });
});

describe('peoples under the ground in a history of seed 1983', () => {
  let record: HistoryRecord;
  beforeAll(() => {
    record = simulateHistory(snapshot);
  }, 120_000);

  it('has all five kinds, and those who dig live below', () => {
    const s = statsOf(record, snapshot);
    for (const kind of PEOPLES) expect(s.kinds[kind], kind).toBeGreaterThan(0.002);
    expect(s.under.dvärgar.share).toBeGreaterThan(0.7);
    expect(s.under.vättar.share).toBeGreaterThan(0.7);
    expect(s.kinds.dvärgar).toBeLessThan(0.25);
    expect(s.relief!.dvärgar).toBeGreaterThan(2 * s.relief!.land);
  });

  it('founds each people’s settlements where it lives', () => {
    const { places } = snapshot;
    for (const s of record.settlements) {
      const site = land.sites[s.region].find((x) => x.place === s.place)!;
      expect(site.dwelling).toBe(DWELLS[record.cultures[s.culture].people]);
      expect(s.cave).toBe(places.cave[s.place]);
    }
  });

  it('hands its halls and rooms to the world’s builder', () => {
    const { settlements } = settlementPlan(record, snapshot);
    const under = settlements.filter((s) => s.under);
    expect(under.length).toBeGreaterThan(50);
    for (const s of settlements) {
      expect(s.under).toBe(['mountain hall', 'low hill', 'cave'].includes(s.kind));
      expect(s.levels > 0).toBe(s.under);
      expect(s.above).toBeLessThanOrEqual(s.under ? 0.5 * s.people : 0);
    }
    const halls = under.filter((s) => s.kind === 'mountain hall');
    expect(Math.max(...halls.map((s) => s.levels))).toBeGreaterThan(5);
    // Rooms lived in are asked of the ground as those left are.
    const asked = new Map(record.traces.map((t) => [`${t.kind} ${t.settlement}`, t]));
    for (const s of halls.filter((x) => record.settlements[x.id].peak >= 90)) {
      const t = asked.get(`hall ${s.id}`)!;
      expect(t.left).toBe(-1);
      expect(t.edit).toMatchObject({ call: 'addUnderground', form: 'hall', levels: s.levels });
    }
  });

  it('knows what each cave was for, and why', () => {
    const c = new Chronicle(record);
    const uses = record.caves.flatMap((x) => x.uses);
    expect(new Set(uses.map((u) => u.use))).toEqual(
      new Set(['home', 'shrine', 'refuge', 'burial', 'lair']),
    );
    for (const x of record.caves) {
      expect(x.region).toBe(snapshot.caves.region[x.cave]);
      expect(nameOf(record, `cave/${x.cave}`)).not.toBe('?');
      for (const u of x.uses) expect(c.isRooted(u.event)).toBe(true);
    }
  });
});
