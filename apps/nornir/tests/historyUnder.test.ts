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
import { findHome, foundPeoples, settleHomelands } from '../src/history/sim/peoples';
import { Sim } from '../src/history/sim/state';
import { START_TUNING } from '../src/history/sim/starts';
import { DWELLS, outside, roomsOf } from '../src/history/sim/under';

const snapshot = decodeSnapshot(
  readFileSync(join(import.meta.dirname, '../assets/history/snapshot-1983.json'), 'utf8'),
);
const land = new Land(snapshot);

describe('the land under the ground', () => {
  const sim = new Sim(land, createNaming('table'), 'table', 3000);
  const regions = Array.from({ length: land.count }, (_, i) => i);

  it('takes dvärgar only into mountains and folk of the banks only under banks', () => {
    const halls = regions.filter((i) => sim.under.suits(i, 'dvärgar'));
    const banks = regions.filter((i) => sim.under.suits(i, 'kobolds'));
    expect(halls.length).toBeGreaterThan(80);
    expect(halls.length).toBeLessThan(0.2 * land.count);
    expect(banks.length).toBeGreaterThan(0.4 * land.count);
    expect(regions.every((i) => sim.under.suits(i, 'humans'))).toBe(true);
    for (const i of halls) expect(land.sitesOf(i, 'hall').length).toBeGreaterThan(0);
  });

  it('feeds more dvärgar in a mountain than its slopes feed farmers', () => {
    const halls = regions.filter((i) => sim.under.suits(i, 'dvärgar'));
    const more = halls.filter((i) => sim.carries(i, 'hall') > sim.carries(i, 'field'));
    expect(more.length).toBeGreaterThan(0.6 * halls.length);
    const lowland = regions.find((i) => !sim.under.suits(i, 'dvärgar') && sim.ground.capacity[i] > 2000)!; // prettier-ignore
    expect(sim.carries(lowland, 'hall')).toBeLessThan(sim.carries(lowland, 'field'));
  });

  it('digs deeper with people and years, slower in granite than in tuff', () => {
    const rooms = (dug: number, rock = 'sandstone', cave = 0, deep = 200): number =>
      roomsOf({ dwelling: 'hall', dug, rock, cave, deep }).levels;
    expect(rooms(0)).toBe(1);
    expect(rooms(500 * 2500)).toBeGreaterThan(rooms(500 * 500));
    expect(rooms(5000 * 2500)).toBeGreaterThan(rooms(500 * 2500));
    expect(rooms(1000 * 1000, 'granite')).toBeLessThan(rooms(1000 * 1000, 'tuff'));
    expect(rooms(0, 'limestone', 4)).toBeGreaterThan(1);
    expect(roomsOf({ dwelling: 'bank', dug: 1e9, rock: 'loess', cave: 0, deep: 60 }).levels).toBe(
      3,
    );
    // Never deeper than the rock stands and the sea lies.
    expect(rooms(1e9, 'sandstone', 0, 60)).toBe(5);
    expect(rooms(1e9, 'sandstone', 0, 4)).toBe(1);
    expect(roomsOf({ dwelling: 'above', dug: 1e9, rock: 'loess', cave: 0, deep: 60 }).depth).toBe(
      0,
    );
  });

  it('leaves a few over the ground, and nobody of a village over itself', () => {
    expect(outside('above', 1, 1)).toBe(0);
    for (const dwelling of ['hall', 'bank'] as const) {
      expect(outside(dwelling, 0.1, 0)).toBeGreaterThan(0);
      expect(outside(dwelling, 1, 1)).toBeLessThan(0.35);
    }
  });
});

describe('what a hall buys and suffers', () => {
  it('asks again what the land round it carries after a work has changed it', () => {
    const sim = new Sim(land, createNaming('bread'), 'bread', 3000);
    foundPeoples(sim, findHome(sim));
    settleHomelands(sim, sim.emit('sundering', -1, 'It broke', { because: [{ fact: 'so' }] }).id);
    const hall = sim.cultures.find((c) => c.rec.people === 'dvärgar')!.rec.homeland;
    const [{ to }] = sim.ground.ways[hall].filter((w) => !w.bySea);
    const farmers = sim.cultures.find((c) => c.rec.people === 'humans')!.rec.id;
    for (let i = 0; i < land.count; i++) if (i !== hall) sim.people[i] = 0;
    sim.people[to] = 2000;
    sim.setCulture(to, farmers, 0);
    const bread = (people: number): number => {
      sim.ground.feed(1, to, people - land.naturalCapacity[to]);
      for (let k = 0; k < 60; k++) sim.under.buy();
      return sim.under.bread[hall];
    };
    expect(bread(0)).toBeLessThan(1);
    const some = bread(2000);
    expect(some).toBeGreaterThan(5);
    expect(bread(6000)).toBeGreaterThan(2.5 * some);
  });

  it('lays its hunger on the halls and not on the farms beside them', () => {
    const sim = new Sim(land, createNaming('blows'), 'blows', 3000);
    sim.strike(3, 0, 'no grain had come', 0.5, 'hall');
    sim.strike(3, 1, 'armies had passed', 0.4);
    expect(sim.blowsOn(3, 'hall').map((b) => b.event)).toEqual([0, 1]);
    expect(sim.blowsOn(3, 'above').map((b) => b.event)).toEqual([1]);
  });
});

describe('peoples under the ground in a history of seed 1983', () => {
  let record: HistoryRecord;
  beforeAll(() => {
    record = simulateHistory(snapshot);
  }, 120_000);

  it('has all eleven races, and those who dig live below', () => {
    const s = statsOf(record, snapshot);
    for (const kind of PEOPLES) expect(s.kinds[kind], kind).toBeGreaterThan(0.002);
    // Dvärgar by those counted in halls that have a name.
    expect(s.under.hall.named).toBeGreaterThan(0.7);
    // Of the folk of the banks most live alone beneath some farm, and how many of those are inside is a rule
    // of `peopleUnder`; a history shows only that they have dwellings all over the land.
    expect(s.under.bank.settlements).toBeGreaterThan(50);
    expect(s.kinds.dvärgar).toBeLessThan(0.25);
    expect(s.relief!.hall).toBeGreaterThan(2 * s.relief!.land);
  });

  it('founds each people’s settlements where it lives', () => {
    const { places } = snapshot;
    for (const s of record.settlements) {
      const site = land.sites[s.region].find((x) => x.place === s.place)!;
      expect(site.dwelling).toBe(DWELLS[record.cultures[s.culture].people]);
      expect(s.cave).toBe(places.cave[s.place]);
    }
  });

  it('says who lives in a hall and who in the village over it', () => {
    const { settlements } = settlementPlan(record, snapshot);
    let shared = 0;
    for (const s of settlements) {
      const { people } = record.cultures[s.culture];
      expect(DWELLS[people], `settlement ${s.id}`).toBe(DWELLS[record.cultures[s.builders].people]);
      if (record.regions.minority[record.settlements[s.id].region] === s.culture) shared++;
    }
    expect(shared).toBeGreaterThan(0);
  });

  it('puts wheels by rivers and shipwrights in ports', () => {
    const wheels = record.events.filter((e) => e.kind === 'craft');
    expect(wheels.length).toBeGreaterThan(5);
    for (const e of wheels) {
      const site = land.sites[e.region].find((x) => x.place === record.settlements[e.settlement!].place)!; // prettier-ignore
      if (/ wheel in the river /.test(e.text)) expect(site.river).toBe(true);
      if (/^Shipwrights /.test(e.text)) expect(site.port).toBe(true);
    }
  });

  it('hands its halls and rooms to the world’s builder', () => {
    const { settlements } = settlementPlan(record, snapshot);
    const under = settlements.filter((s) => s.under);
    const starts = new Set(record.factions.flatMap((f) => f.starts.map((s) => s.settlement)));
    expect(under.length).toBeGreaterThan(50);
    for (const s of settlements) {
      expect(s.under).toBe(['mountain hall', 'low hill', 'cave'].includes(s.kind));
      expect(s.levels > 0).toBe(s.under);
      // Over a hall where heroes set out live enough for an inn (D-1554).
      const most = starts.has(s.id) ? Math.max(START_TUNING.least, 0.5 * s.people) : 0.5 * s.people;
      expect(s.above).toBeLessThanOrEqual(s.under ? most : 0);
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
    // Burial is for peoples whose own custom it is, and not every history has one near a cave.
    for (const use of ['home', 'shrine', 'refuge', 'lair'] as const)
      expect(uses.some((u) => u.use === use), use).toBe(true); // prettier-ignore
    for (const u of uses.filter((x) => x.use === 'burial'))
      expect(record.cultures[Number(u.by!.split('/')[1])].burial).toMatch(/caves/);
    for (const x of record.caves) {
      expect(x.region).toBe(snapshot.caves.region[x.cave]);
      expect(nameOf(record, `cave/${x.cave}`)).not.toBe('?');
      for (const u of x.uses) expect(c.isRooted(u.event)).toBe(true);
    }
  });
});
