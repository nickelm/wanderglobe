import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeSnapshot } from '../src/history';
import { Land } from '../src/history/sim/land';
import { WorkedLand } from '../src/history/sim/workedLand';

const snapshot = decodeSnapshot(
  readFileSync(join(import.meta.dirname, '../assets/history/snapshot-1983.json'), 'utf8'),
);
const land = new Land(snapshot);

/** The ways a stage could read the bare land where works may have changed it. */
const PAST_THE_WORKS: readonly RegExp[] = [
  /natural(Ways|Capacity)|goodsAt/,
  /(?<!\bground\s*)\.concepts\(/,
  /(?<!\bground\s*)\.harbor\b/,
  /[\w)\]]\[['"`](harbor|port|edges|crossings|naturalWays|naturalCapacity)['"`]\]/,
  // Taken out of an object, under its own name or another: only ever out of `ground`.
  /\{[^{}]*\bharbor\b[^{}]*\}\s*=(?!\s*sim\.ground\b)/,
  /\{[^{}]*\b(port|edges|crossings)\b[^{}'"`]*\}\s*=\s*/,
  /\.(port|edges|crossings|flags)\b|PLACE_PORT/,
];

/** Two shores of one landmass, neither a harbor, far from each other by every way there is. */
function farShores(ground: WorkedLand): [number, number] {
  const { coast, harbor, landmass } = snapshot.regions;
  const shores = Array.from({ length: land.count }, (_, i) => i).filter(
    (i) => coast[i] > 0 && harbor[i] < 0.5 && landmass[i] === 0,
  );
  const a = shores[0];
  const cost = ground.reach([a]);
  const b = shores.reduce((x, i) => (cost[i] > cost[x] && cost[i] < Infinity ? i : x), a);
  expect(cost[b]).toBeGreaterThan(500);
  return [a, b];
}

const stateOf = (g: WorkedLand): unknown => ({
  ways: g.ways,
  capacity: [...g.capacity],
  harbor: [...g.harbor],
  goods: g.ways.map((_, i) => g.goods(i)),
});

describe('the land as works leave it', () => {
  it('begins as the land of the snapshot', () => {
    const ground = new WorkedLand(land);
    expect(ground.ways).toEqual(land.naturalWays);
    expect(ground.capacity).toEqual(land.naturalCapacity);
    expect(ground.harbor).toEqual(snapshot.regions.harbor);
    expect(ground.revision).toBe(0);
  });

  it('travels by a way a work opened, both ways, until it is closed', () => {
    const ground = new WorkedLand(land);
    const [a, b] = farShores(ground);
    const cost = ground.reach([a]);
    const path = ground.path(a, b);
    expect(path.length).toBeGreaterThan(5);

    ground.openWay(7, a, b, 30, true);
    expect(ground.path(a, b)).toEqual([a, b]);
    expect(ground.path(b, a)).toEqual([b, a]);
    const now = ground.reach([a]);
    expect(now[b]).toBe(30);
    // What lies beyond the far shore is nearer too, and nothing is farther than before.
    expect(now.filter((c, i) => c < cost[i]).length).toBeGreaterThan(5);
    expect(now.every((c, i) => c <= cost[i])).toBe(true);
    // It is a way by sea like others: a limit, a dearer sea and closed districts hold for it.
    expect(ground.reach([a], 29)[b]).toBe(Infinity);
    expect(ground.reach([a], Infinity, undefined, 1.2)[b]).toBe(36);
    expect(ground.reach([a], Infinity, (i) => i !== b)[b]).toBe(Infinity);
    expect(ground.revision).toBe(1);

    ground.closeWay(7);
    expect(ground.revision).toBe(2);
    expect(ground.reach([a])).toEqual(cost);
    expect(ground.path(a, b)).toEqual(path);
    ground.closeWay(7);
    expect(ground.revision).toBe(2);
  });

  it('feeds more or fewer for a work, and never fewer than nobody', () => {
    const ground = new WorkedLand(land);
    const i = land.naturalCapacity.findIndex((c, k) => c > 900 && c < 1500 && !land.isDry(k));
    const natural = land.naturalCapacity[i];
    expect(ground.goods(i)).not.toContain('grain');
    ground.feed(1, i, 700);
    ground.feed(2, i, -50);
    expect(ground.capacity[i]).toBe(natural + 650);
    expect(ground.goods(i)).toContain('grain');
    ground.feed(1, i, 100);
    expect(ground.capacity[i]).toBe(natural + 50);
    ground.feed(2, i, -1e6);
    expect(ground.capacity[i]).toBe(0);
  });

  it('gives a place a landing and its district a harbor', () => {
    const ground = new WorkedLand(land);
    const [a] = farShores(ground);
    const site = land.sites[a].find((s) => !s.port)!;
    ground.openPort(3, a, 0.8, site.place);
    expect(ground.isPort(site)).toBe(true);
    expect(ground.harbor[a]).toBeCloseTo(0.8);
    expect(ground.concepts(a, site).map((c) => c[0])).toContain('harbor');
    ground.closePort(3);
    expect(ground.isPort(site)).toBe(false);
    expect(ground.harbor[a]).toBe(snapshot.regions.harbor[a]);
  });

  it('takes back what one work did and leaves what another did', () => {
    const ground = new WorkedLand(land);
    const [a, b] = farShores(ground);
    ground.openWay(1, a, b, 40, true);
    ground.feed(1, a, 200);
    const one = stateOf(ground);
    ground.openWay(2, a, b, 25, false);
    ground.feed(2, a, 300);
    ground.feed(2, b, -300);
    ground.openPort(2, b, 0.9);
    expect(stateOf(ground)).not.toEqual(one);
    ground.undo(2);
    expect(stateOf(ground)).toEqual(one);
    ground.undo(1);
    expect(stateOf(ground)).toEqual(stateOf(new WorkedLand(land)));
  });

  it('never changes the land itself, nor another run', () => {
    const before = stateOf(new WorkedLand(land));
    const ground = new WorkedLand(land);
    const [a, b] = farShores(ground);
    ground.openWay(1, a, b, 10, true);
    ground.feed(1, a, 500);
    ground.openPort(1, a, 1);
    expect(stateOf(new WorkedLand(land))).toEqual(before);
  });

  it('knows a stage that goes past it', () => {
    for (const code of [
      'const { harbor } = land.s.regions;',
      'const { harbor: h, coast } = r;',
      'x.s.regions.harbor[i]',
      "r['harbor'][i]",
      'const s = sim.land.sites[i]; if (s.port) go();',
      'const { port, dir } = site;',
      'sim.land.s.crossings.count',
      'const l = sim.land; l.concepts(i)',
      'places.flags[i] & PLACE_PORT',
    ])
      expect(PAST_THE_WORKS.some((x) => x.test(code)), code).toBe(true); // prettier-ignore
    for (const code of [
      'sim.ground.harbor[i] > 0.4',
      'const { harbor } = sim.ground;',
      'sim.ground.concepts(region, site)',
      'sim.portIn(at)',
    ])
      expect(PAST_THE_WORKS.some((x) => x.test(code)), code).toBe(false); // prettier-ignore
  });

  it('is the only one the stages ask', () => {
    // The record keeps the capacity of the land without works; everything else asks for today's.
    // `workSites.ts` is part of the land's survey: where a canal or a causeway could go follows from
    // the ways there are without one. `cradles.ts` chooses the three homelands before anyone has built.
    const dir = join(import.meta.dirname, '../src/history/sim');
    for (const file of readdirSync(dir)) {
      if (['land.ts', 'workedLand.ts', 'workSites.ts', 'cradles.ts'].includes(file)) continue;
      const code = readFileSync(join(dir, file), 'utf8').replace(
        /capacity: Float32Array\.from\(land\.naturalCapacity\)/,
        '',
      );
      for (const past of PAST_THE_WORKS) expect(code, file).not.toMatch(past);
    }
  });
});
