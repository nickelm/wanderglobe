/**
 * The loop between the land and its history (P-059, D-1140): the engine's land, the history told on
 * it, and the world built on what the history leaves, all three on seed 1983.
 */
import { buildWorld, DEFAULT_PLANET_PARAMS } from '@nickelm/wanderglobe/contract';
import type { PhysicalWorld } from '@nickelm/wanderglobe/contract';
import { describe, expect, it } from 'vitest';
import { historyKey, settlementPlan, simulateHistory, worldGiven } from '../src/history';
import type { HistoryRecord, HistorySnapshot } from '../src/history';
import { styleOf } from '../src/history/given';
import { buildSnapshot } from '../src/history/snapshot/build';

let land!: PhysicalWorld;
let snapshot!: HistorySnapshot;
let record!: HistoryRecord;
const world = buildWorld(
  { ...DEFAULT_PLANET_PARAMS, seed: 1983 },
  {
    given: (l) => {
      land = l;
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
  });

  it('builds every place of the plan, with its people and its name, and nothing else on roads', () => {
    const plan = settlementPlan(record, snapshot).settlements;
    const built = new Map([...s.given!].flatMap((k, i) => (k < 0 ? [] : [[k, i] as const])));
    expect(built.size).toBe(plan.length);
    plan.forEach((p, k) => {
      const i = built.get(k)!;
      expect(s.names[i]).toBe(p.name);
      expect(s.population[i]).toBeCloseTo(p.people, 0);
      expect(s.culture![i]).toBe(p.culture);
    });
    // The largest cities of the world are the history's.
    expect([...s.given!.subarray(0, 50)].every((k) => k >= 0)).toBe(true);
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
  });

  it('calls rivers, ranges and seas as the people who found them do', () => {
    for (const { feature, names } of record.features) {
      const id = snapshot.features[feature].id;
      expect(features.names[id]).toBe(record.names[names.at(-1)!.name].text);
    }
  });

  it('builds as each culture says its people build', () => {
    for (const c of record.cultures) expect(styleOf(c.building), c.building).toBeDefined();
    expect(s.style!.every((x) => x !== 255)).toBe(true);
  });

  it('gives the same answer each time, and a key that is known beforehand', () => {
    const again = buildSnapshot(structuredClone(land));
    expect(again.digest).toBe(snapshot.digest);
    expect(historyKey()).toBe('nornir-1');
    expect(historyKey('x')).toBe('nornir-1-x');
  });
});
