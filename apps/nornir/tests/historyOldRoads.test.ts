/** The roads nobody keeps up (WP-3.8b): which there are, and what the years have left of one. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Vec3d } from '@nickelm/wanderglobe/core';
import { beforeAll, describe, expect, it } from 'vitest';
import type { HistoryRecord, Mark, OldRoad } from '../src/history';
import {
  decodeSnapshot,
  marksOf,
  oldRoadsOf,
  roadHost,
  roadLeft,
  roadSites,
  simulateHistory,
} from '../src/history';
import { offsetBy } from '../src/history/writer/site';

describe('the old roads of a history', () => {
  let record: HistoryRecord;
  let marks: Mark[];
  let roads: OldRoad[];
  let radius = 0;
  beforeAll(() => {
    const snapshot = decodeSnapshot(
      readFileSync(join(import.meta.dirname, '../assets/history/snapshot-1983.json'), 'utf8'),
    );
    radius = snapshot.source.radius;
    record = simulateHistory(snapshot);
    marks = marksOf(record, snapshot);
    roads = oldRoadsOf(record, marks);
  }, 60_000);

  /** 3 km of a line that bends a little. */
  const line = (): Vec3d[] => {
    const at = new Vec3d(...roads[0].from);
    return Array.from({ length: 121 }, (_, i) =>
      offsetBy(at, 25 * i, 60 * Math.sin(i / 15), radius),
    );
  };
  const left = (state: OldRoad['state'], piece = 0) =>
    roadLeft(record.seed, { ...roads[0], state }, piece, line(), radius);
  const gone = (state: OldRoad['state']) => {
    // Over many pieces, for the shares.
    let [kept, all] = [0, 0];
    for (let p = 0; p < 40; p++)
      for (const l of left(state, p).line.left) {
        all++;
        if (l > 0.5) kept++;
      }
    return 1 - kept / all;
  };

  it('are the stretches of the record, and end at ruins that the marks know', () => {
    expect(roads.length).toBeGreaterThan(50);
    const keys = new Set(marks.map((m) => `mark-${m.id}`));
    const ends = roads.flatMap((r) => r.ends).filter((e) => e !== null);
    expect(ends.length).toBeGreaterThan(20);
    for (const e of ends) expect(keys.has(e)).toBe(true);
    expect(new Set(roads.map((r) => `${r.id}/${r.part}`)).size).toBe(roads.length);
    // The best kept first: a stretch that two share is laid as the first one's.
    const order = ['standing', 'weathered', 'broken', 'overgrown', 'buried'];
    const at = roads.map((r) => order.indexOf(r.state));
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });

  it('are left the same each time, and another way in another piece', () => {
    expect(left('broken')).toEqual(left('broken'));
    expect(left('broken', 1).line.left).not.toEqual(left('broken').line.left);
  });

  it('are left in stretches along the whole line, the fewer the longer they lay', () => {
    const { line: l } = left('weathered');
    expect(l.points).toHaveLength(3 * l.left.length);
    expect(l.left.every((x) => x > 0 && x <= 1)).toBe(true);
    expect(gone('standing')).toBeLessThan(gone('broken'));
    expect(gone('broken')).toBeLessThan(gone('buried'));
  });

  it('have their stones beside them, and a milestone about every kilometer', () => {
    const { stones } = left('standing');
    const pts = line();
    for (const s of stones) {
      const d = new Vec3d(...s.dir);
      const off = Math.min(...pts.map((p) => p.distanceTo(d) * radius));
      expect(off).toBeLessThan(20);
    }
    const miles = stones.filter((s) => s.what === 'milestone');
    expect(miles.length).toBeGreaterThan(0);
    expect(miles.length).toBeLessThanOrEqual(4);
  });

  it('are laid a stretch at a time, dry and out of the towns', () => {
    const { stones } = left('standing');
    const sites = roadSites('road', stones, radius);
    expect(new Set(sites.map((s) => s.key)).size).toBe(sites.length);
    expect(sites.every((s) => s.reach < 1200)).toBe(true);
    const lay = (wet: boolean) => {
      const run = sites[0].lay({
        radius,
        height: () => 10,
        wet: () => wet,
        taken: () => false,
        *prepare() {},
      } as unknown as Parameters<(typeof sites)[0]['lay']>[0]);
      for (;;) {
        const step = run.next();
        if (step.done) return step.value;
      }
    };
    expect(typeof lay(true)).toBe('string');
    const dry = lay(false);
    if (typeof dry === 'string') throw new Error(dry);
    expect(dry.stones.length).toBeGreaterThan(0);
    expect(dry.operators).toEqual([]);
  });

  it('end at the gate nearest to where they come from', async () => {
    const at = new Vec3d(...roads[0].from);
    const gates = [offsetBy(at, 200, 0, radius), offsetBy(at, -200, 0, radius)];
    const arr = (d: Vec3d): number[] => [d.x, d.y, d.z];
    const host = roadHost(roads, record.seed, radius, async (key) =>
      key === 'gone' ? 'refused' : { dir: arr(at), gates: gates.map(arr) },
    );
    const from = offsetBy(at, -5000, 0, radius);
    expect((await host.endAt('there', from))!.distanceTo(gates[1])).toBeLessThan(1e-12);
    expect(await host.endAt('gone', from)).toBeNull();
  });
});
