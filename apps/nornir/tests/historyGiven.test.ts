/**
 * The loop between the land and its history (P-059, D-1140): the engine's land, the history told on
 * it, and the world built on what the history leaves, all three on seed 1983.
 */
import { buildWorld, DEFAULT_PLANET_PARAMS } from '@nickelm/wanderglobe/contract';
import type { PhysicalWorld } from '@nickelm/wanderglobe/contract';
import { describe, expect, it } from 'vitest';
import { historyKey, homesOf, settlementPlan, simulateHistory, worldGiven } from '../src/history';
import type { HistoryRecord, HistorySnapshot } from '../src/history';
import { peopleAbove, styleOf } from '../src/history/given';
import { buildSnapshot } from '../src/history/snapshot/build';

let land!: PhysicalWorld;
let snapshot!: HistorySnapshot;
let record!: HistoryRecord;
let unnamed = false;
const world = buildWorld(
  { ...DEFAULT_PLANET_PARAMS, seed: 1983 },
  {
    given: (l) => {
      land = l;
      unnamed = l.graph.features.names.every((name) => name === '');
      snapshot = buildSnapshot(l);
      record = simulateHistory(snapshot);
      return worldGiven(record, snapshot);
    },
  },
);
const { settlements: s, roads, features, bridges } = world.graph;

describe('a world settled by its history', () => {
  it('has no town, road or name before its history', () => {
    const { graph } = land;
    expect('settlements' in graph || 'roads' in graph).toBe(false);
    expect(unnamed).toBe(true);
  });

  it('builds every place of the plan, with its people and its name, and no town of its own', () => {
    const whole = settlementPlan(record, snapshot).settlements;
    const plan = whole.filter((p) => !p.under || p.above >= 12);
    expect(plan.some((p) => p.under)).toBe(true);
    // What it leaves out are the few places with no village of their own over them, however many a
    // world has: no hall or dwelling that many live in vanishes, and hardly anyone loses a home.
    const out = whole.filter((p) => p.under && p.above < 12);
    for (const p of out) expect(p.people, p.name).toBeLessThan(250);
    const below = (list: typeof whole): number =>
      list.filter((p) => p.under).reduce((n, p) => n + p.people, 0);
    expect(below(out)).toBeLessThan(0.01 * below(whole));
    const built = new Map([...s.given!].flatMap((k, i) => (k < 0 ? [] : [[k, i] as const])));
    expect(built.size).toBe(plan.length);
    plan.forEach((p, k) => {
      const i = built.get(k)!;
      expect(s.names[i]).toBe(p.name);
      expect(s.population[i]).toBeCloseTo(peopleAbove(p), 0);
      expect(s.culture![i]).toBe(p.culture);
    });
    // What the engine adds is no larger than an outlying village.
    s.given!.forEach((k, i) => k < 0 && expect(s.population[i]).toBeLessThan(650));
    expect(roads.count).toBeGreaterThan(300);
    expect(bridges.names.every((n) => n !== '')).toBe(true);
  });

  it('names each hamlet in the tongue of its culture, with a gloss in the record', () => {
    const names = new Map(record.names.map((n) => [n.text, n]));
    let hamlets = 0;
    s.given!.forEach((k, i) => {
      if (k >= 0) return;
      const name = names.get(s.names[i]);
      expect(name, s.names[i]).toBeDefined();
      expect(name!.gloss).not.toBe('');
      expect(name!.entity).toMatch(new RegExp(`^hamlet/${s.culture![i]}/`));
      hamlets++;
    });
    expect(hamlets).toBeGreaterThan(5000);
    // Namesakes live well apart.
    const near = Math.cos(10e3 / world.graph.radius);
    const bearers = new Map<string, number[]>();
    s.names.forEach((n, i) => bearers.set(n, [...(bearers.get(n) ?? []), i]));
    const dot = (i: number, j: number) =>
      [0, 1, 2].reduce((sum, k) => sum + s.points[i * 3 + k]! * s.points[j * 3 + k]!, 0);
    for (const [name, at] of bearers)
      at.forEach((i, k) =>
        at.slice(0, k).forEach((j) => expect(dot(i, j), name).toBeLessThan(near)),
      );
  });

  it('calls rivers, ranges and seas as the people who found them do', () => {
    for (const { feature, names } of record.features) {
      const id = snapshot.features[feature].id;
      expect(features.names[id]).toBe(record.names[names.at(-1)!.name].text);
    }
  });

  it('gives every realm starts with people enough over the ground for an inn (D-1554)', () => {
    const { homes } = homesOf(record, snapshot);
    const { population, names } = worldGiven(record, snapshot).settlements;
    expect(homes).toHaveLength(3);
    for (const h of homes) {
      expect(h.starts.length).toBeGreaterThan(0);
      for (const s of h.starts)
        expect(population![s.given], names![s.given]).toBeGreaterThanOrEqual(90);
    }
  });

  it('builds nothing of a village whose last people have left (seed 99)', () => {
    const { settlements } = settlementPlan(record, snapshot);
    const gone = settlements.find((s) => !s.under && s.people < 200)!;
    const empty = {
      ...record,
      settlements: record.settlements.map((s) =>
        s.id === gone.id ? { ...s, people: [...s.people, { year: record.endYear, people: 0 }] } : s,
      ),
    };
    const given = worldGiven(empty, snapshot).settlements;
    expect(Math.min(...given.population!)).toBeGreaterThanOrEqual(1);
    expect(given.names).not.toContain(gone.name);
  });

  it('builds as each culture says its people build', () => {
    for (const c of record.cultures) expect(styleOf(c.building), c.building).toBeDefined();
    expect(s.style!.every((x) => x !== 255)).toBe(true);
  });

  it('gives each realm the houses of its roots, and those of no realm none of them', () => {
    const houses = {
      norse: 'norse-longhouses',
      celtic: 'celtic-greens',
      english: 'medieval-north',
    };
    const packs = worldGiven(record, snapshot).cultures.map((c) => c.pack);
    expect(packs).toEqual(record.cultures.map((c) => (c.base ? houses[c.base] : undefined)));
    expect(new Set(packs)).toEqual(new Set([...Object.values(houses), undefined]));
    for (const c of record.cultures)
      if (c.building === 'longhouses under turf') expect(c.base).toBe('norse');
    expect(record.cultures.some((c) => c.building === 'longhouses under turf')).toBe(true);
  });

  it('gives the same answer each time, and a key that is known beforehand', () => {
    const again = buildSnapshot(structuredClone(land));
    expect(again.digest).toBe(snapshot.digest);
    expect(worldGiven(simulateHistory(again), again)).toEqual(worldGiven(record, snapshot));
    expect(historyKey()).toBe('nornir-17');
    expect(historyKey('x')).toBe('nornir-17-x');
  });
});
