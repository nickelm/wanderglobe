import { readFileSync } from 'node:fs';
import { Vec3d } from '@nickelm/wanderglobe/core';
import { describe, expect, it } from 'vitest';
import {
  AQUEDUCT,
  aqueductsIn,
  aqueductSites,
  checkRecord,
  decodeSnapshot,
  findCourse,
  finish,
  marksOf,
  simulateHistory,
} from '../src/history';
import type { Aqueduct, AqueductLaid } from '../src/history';
import { headingTo } from '../src/history/writer/site';
import type { SiteLand } from '../src/history/writer/site';

const R = 500_000;
const town = new Vec3d(0, 0, 1);
/**
 * A plain with a valley 30 m deep 1,200 m east of the town, hills from 3 km on, and a road that
 * runs north 700 m east of it. All else to the west is sea.
 */
const landAt = (x: number, y: number): number => {
  if (x < -800) return -20;
  const valley = -30 * Math.max(0, 1 - Math.abs(x - 1500) / 300);
  return 50 + valley + 0.08 * Math.max(0, x - 3000) + 2 * Math.sin(y / 400);
};
const meters = (d: Readonly<Vec3d>): [number, number] => [d.x * R, d.y * R];
const ground: SiteLand = {
  radius: R,
  *prepare() {},
  height: (d) => landAt(...meters(d)),
  wet: (d) => landAt(...meters(d)) <= 0,
  land: (d) => ({ height: landAt(...meters(d)), wet: landAt(...meters(d)) <= 0 }),
  forest: () => 0,
  taken: () => false,
  way: (d, size) => Math.abs(meters(d)[0] - 700) < 3 + size,
};
const one = (o: Partial<Aqueduct> = {}): Aqueduct => ({
  id: 3,
  name: 'the Aqueduct of Lynag',
  dir: [0, 0, 1],
  ruin: -1,
  runs: true,
  state: 'standing',
  cut: false,
  look: { color: '#928E89', moss: 0.1, soot: 0, dust: 0.5 },
  ...o,
});
const lay = (a: Aqueduct): AqueductLaid[] => {
  const [site] = aqueductSites([a], '7', R, [{ dir: town, radius: 300 }], [], () => null);
  const found = finish(site!.lay(ground));
  if (typeof found === 'string') throw new Error(found);
  return found.more!.flatMap((x) => {
    const got = finish(x.lay(ground));
    return typeof got === 'string' ? [] : [got];
  });
};
const stonesOf = (a: Aqueduct) => lay(a).flatMap((x) => x.stones);

describe('an aqueduct on its ground (WP-3.14)', () => {
  const course = finish(findCourse(one(), '7', ground, town, 340))!;

  it('falls all the way from its spring to its town', () => {
    const { bays } = course;
    expect(bays.length).toBeGreaterThan(150);
    // From the town outward, so always higher.
    for (let k = 1; k < bays.length; k++) expect(bays[k]!.top).toBeGreaterThan(bays[k - 1]!.top);
    // It begins where the water comes out of the hill: the channel at the ground's own height.
    const spring = bays.at(-1)!;
    expect(Math.abs(landAt(spring.x, spring.y) - spring.top)).toBeLessThan(3);
    // And comes in over the first houses.
    expect(bays[0]!.top - landAt(bays[0]!.x, bays[0]!.y)).toBeGreaterThan(6);
  });

  it('has no gap between its bays', () => {
    const { bays } = course;
    for (let k = 1; k < bays.length; k++) {
      const [a, b] = [bays[k - 1]!, bays[k]!];
      const gap = Math.hypot(
        b.x - 0.5 * b.long * b.ex - a.x - 0.5 * a.long * a.ex,
        b.y - 0.5 * b.long * b.ey - a.y - 0.5 * a.long * a.ey,
      );
      expect(gap).toBeLessThan(0.01);
    }
  });

  it('stands on arches over the valley, in two rows where it is deep', () => {
    const inValley = stonesOf(one()).filter((s) => {
      const [x] = meters(new Vec3d(...s.dir));
      return s.shape === 'arch' && Math.abs(x - 1500) < 40;
    });
    expect(inValley.length).toBeGreaterThan(4);
    expect(new Set(inValley.map((s) => s.size[1])).size).toBeGreaterThan(1);
  });

  it('leaves no pier on a road, and spans it', () => {
    const stones = stonesOf(one());
    const onRoad = (d: readonly number[], more: number) => Math.abs(d[0]! * R - 700) < 3 + more;
    for (const s of stones.filter((x) => x.shape === 'block'))
      expect(onRoad(s.dir, 0.2), JSON.stringify(s)).toBe(false);
    expect(stones.some((s) => s.shape === 'arch' && onRoad(s.dir, 14))).toBe(true);
  });

  it('is the same whichever stretch is laid first', () => {
    const [site] = aqueductSites([one({ runs: false, state: 'broken' })], '7', R, [{ dir: town, radius: 300 }], [], () => null); // prettier-ignore
    const found = finish(site!.lay(ground)) as AqueductLaid;
    const all = (order: number[]) =>
      order.map((k) => [k, finish(found.more![k]!.lay(ground))] as const);
    const n = found.more!.length;
    const there = new Map(all(Array.from({ length: n }, (_, k) => k)));
    for (const [k, got] of all(Array.from({ length: n }, (_, k) => n - 1 - k)))
      expect(got).toEqual(there.get(k));
  });

  it('has less of it left the longer nobody has mended it, and a gap where an army came', () => {
    const channels = (a: Aqueduct) => stonesOf(a).filter((s) => s.shape === 'conduit').length;
    const [runs, stood, broken, buried] = [
      one(),
      one({ runs: false }),
      one({ runs: false, state: 'broken' }),
      one({ runs: false, state: 'buried' }),
    ].map(channels);
    expect(runs).toBeGreaterThan(stood!);
    expect(stood).toBeGreaterThan(broken!);
    expect(broken).toBeGreaterThan(buried!);
    const { bays } = finish(findCourse(one({ runs: false, cut: true }), '7', ground, town, 340))!;
    let longest = 0;
    for (let k = 0, n = 0; k < bays.length; k++)
      longest = Math.max(longest, (n = bays[k]!.whole ? 0 : n + 1));
    expect(longest).toBeGreaterThanOrEqual(AQUEDUCT.gap[0]);
  });

  it('holds up every arch it still has', () => {
    for (const state of ['weathered', 'overgrown', 'buried'] as const) {
      const stones = stonesOf(one({ runs: false, state }));
      const piers = stones.filter((s) => s.shape === 'block');
      const arches = stones.filter((s) => s.shape === 'arch');
      expect(arches.length).toBeGreaterThan(5);
      for (const s of arches) {
        const foot = s.stands!.top - s.size[2];
        if (foot < s.stands!.ground + 2) continue; // its feet may stand in the ground
        const under = piers.filter(
          (p) =>
            p.stands!.top > foot - 0.3 &&
            Math.hypot(...p.dir.map((x, i) => x - s.dir[i]!)) * R < s.size[0] / 2 + 0.5,
        );
        expect(under.length, `${state} ${JSON.stringify(s)}`).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('is refused where no hill stands high enough', () => {
    const plain: SiteLand = {
      ...ground,
      land: () => ({ height: 50, wet: false }),
      height: () => 50,
    };
    expect(finish(findCourse(one(), '7', plain, town, 340))).toBeNull();
  });
});

describe('the aqueducts of a history', () => {
  const file = new URL('../assets/history/snapshot-1983.json', import.meta.url);
  const snapshot = decodeSnapshot(readFileSync(file, 'utf8'));
  const record = simulateHistory(snapshot);
  const all = aqueductsIn(record, marksOf(record, snapshot), snapshot);

  it('are many, some running and some long dry, each with who built it and why', () => {
    expect(checkRecord(record)).toEqual([]);
    expect(all.length).toBeGreaterThan(30);
    expect(all.some((a) => a.runs)).toBe(true);
    expect(all.some((a) => a.cut)).toBe(true);
    for (const t of record.traces.filter((x) => x.kind === 'aqueduct')) {
      const built = record.events[t.origin]!;
      expect(built.kind).toBe('aqueduct-built');
      expect(built.because.length).toBeGreaterThan(1);
      expect(t.person).toBeGreaterThanOrEqual(0);
    }
  });

  it('lead to a town of today, or to the ruin of one', () => {
    for (const a of all) {
      if (a.ruin < 0) continue;
      expect(a.runs).toBe(false);
      expect(record.traces[a.ruin]!.edit.call).toBe('addRuin');
    }
    expect(headingTo(town, town)).toBe(0);
  });
});
