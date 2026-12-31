import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Vec3d } from '@nickelm/wanderglobe/core';
import { terrainEditsFor } from '@nickelm/wanderglobe/contract';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Ground, HistoryRecord, Mark, Trace, Written } from '../src/history';
import {
  decodeSnapshot,
  finish,
  graveyardNear,
  markOf,
  simulateHistory,
  writeMark,
  writeTrace,
} from '../src/history';
import { sine } from '../src/history/maths';
import { headingTo, offsetBy } from '../src/history/writer/site';

/** A rolling country with a river along the meridian of `at`, the same for the same direction. */
function country(at: Vec3d, radius: number): Ground & { river: number } {
  const east = offsetBy(at, 1, 0, radius).sub(at).normalize();
  const north = offsetBy(at, 0, 1, radius).sub(at).normalize();
  const river = 25;
  return {
    radius,
    river,
    height: (d) => {
      const x = d.dot(east) * radius;
      const y = d.dot(north) * radius;
      return 60 + 9 * Math.sin(x / 700) + 6 * Math.cos(y / 900) + 0.01 * x;
    },
    wet: (d) => Math.abs(d.dot(east) * radius) < river,
  };
}

describe("the historian's writer", () => {
  let record: HistoryRecord;
  let radius = 0;
  beforeAll(() => {
    const snapshot = decodeSnapshot(
      readFileSync(join(import.meta.dirname, '../assets/history/snapshot-1983.json'), 'utf8'),
    );
    radius = snapshot.source.radius;
    record = simulateHistory(snapshot, { years: 2000 });
  }, 60_000);

  const first = (call: Trace['edit']['call'], also: (t: Trace) => boolean = () => true): Trace =>
    record.traces.find((t) => t.edit.call === call && also(t))!;
  const write = (t: Trace, line?: Parameters<typeof writeTrace>[3]): [Written, Ground] => {
    const ground = country(new Vec3d(...t.dir), radius);
    const w = writeTrace(record, t, ground, line);
    if (typeof w === 'string') throw new Error(w);
    return [w, ground];
  };
  /** The ground with the marks on it, less the ground without. */
  const raised = (w: Written, ground: Ground): ((d: Vec3d) => number) => {
    const edits = terrainEditsFor({ radius, operators: w.operators });
    return (d) => edits.apply(d, ground.height(d)) - ground.height(d);
  };

  it('writes the same marks for the same trace', () => {
    const t = first('addRuin');
    expect(write(t)[0]).toEqual(write(t)[0]);
  });

  it('puts a ruin on dry ground, by the water where it was a river town', () => {
    const t = first('addRuin', (x) => record.settlements[x.settlement].kind === 'river bank');
    const [w, ground] = write(t);
    const at = new Vec3d(...w.dir);
    const edge = Array.from({ length: 24 }, (_, k) =>
      offsetBy(at, w.radius * sine(k / 3.82), w.radius * sine(k / 3.82 + Math.PI / 2), radius),
    );
    expect(edge.some((d) => ground.wet(d))).toBe(false);
    expect(
      Math.abs(at.dot(offsetBy(new Vec3d(...t.dir), 1, 0, radius).sub(new Vec3d(...t.dir)))) *
        radius,
    ).toBeLessThan(w.radius + 90 + 25 + 1);
    expect(w.moved).toBeLessThanOrEqual(3000);
  });

  it('looks for open land where a wood stands on the place', () => {
    const t = first('addMound');
    const ground = country(new Vec3d(...t.dir), radius);
    const east = offsetBy(new Vec3d(...t.dir), 1, 0, radius)
      .sub(new Vec3d(...t.dir))
      .normalize();
    // Forest everywhere but in a band of 600 m, a kilometer to the east.
    const forest = (d: Readonly<Vec3d>): number =>
      Math.abs(d.dot(east) * radius - 1200) < 300 ? 0 : 0.8;
    const w = writeTrace(record, t, { ...ground, forest });
    if (typeof w === 'string') throw new Error(w);
    expect(forest(new Vec3d(...w.dir))).toBe(0);
  });

  it('rings a walled ruin with a bank that has its gates, and leaves the land outside alone', () => {
    const t = first('addRuin', (x) => x.edit.call === 'addRuin' && x.edit.walls > 0);
    const [w, ground] = write(t);
    const up = raised(w, ground);
    const at = new Vec3d(...w.dir);
    const crest = Array.from({ length: 180 }, (_, k) => {
      const a = (k / 180) * 2 * Math.PI;
      // The ring is not quite round: the highest a little either side of its radius.
      return Math.max(
        ...[0.88, 0.94, 1, 1.06, 1.12].map((f) =>
          up(offsetBy(at, f * w.radius * sine(a), f * w.radius * sine(a + Math.PI / 2), radius)),
        ),
      );
    });
    expect(crest.filter((h) => h > 0.4).length).toBeGreaterThan(100);
    expect(crest.filter((h) => h < 0.15).length).toBeGreaterThan(1);
    expect(Math.max(...crest)).toBeLessThan(4.5);
    expect(up(offsetBy(at, 1.5 * w.radius, 0, radius))).toBeCloseTo(0, 6);
    expect(w.stones.every((s) => s.size.every((x) => x > 0))).toBe(true);
  });

  it('leaves a gable or a tower of a town of a thousand high enough to be seen from 1 km', () => {
    const towns = record.traces.filter((t) => t.edit.call === 'addRuin' && t.edit.guild > 0);
    expect(towns.length).toBeGreaterThan(5);
    for (const t of towns.slice(0, 40)) {
      const [w] = write(t);
      const tall = w.stones.filter((s) => s.shape === 'gable' || s.shape === 'tower');
      // Seven meters at 1 km are a third of a degree, half as high again as the moon's radius.
      expect(Math.max(...tall.map((s) => s.size[2])), String(t.id)).toBeGreaterThan(7);
      // The temple's gable and the guild hall's, and all of both inside the walls.
      expect(tall.length).toBeGreaterThanOrEqual(2);
      const at = new Vec3d(...w.dir);
      for (const s of tall)
        expect(at.distanceTo(new Vec3d(...s.dir)) * radius).toBeLessThan(0.95 * w.radius);
    }
  });

  it('gives a village no hall that it never had', () => {
    const t = first('addRuin', (x) => x.edit.call === 'addRuin' && x.edit.temple === 0);
    const [w] = write(t);
    expect(w.stones.every((s) => s.shape === 'wall' || s.shape === 'floor')).toBe(true);
  });

  it('buries the dead of every town with a temple beside it, round an open middle', () => {
    const R = radius;
    const far = (a: readonly number[], b: readonly number[]): number =>
      new Vec3d(a[0], a[1], a[2]).distanceTo(new Vec3d(b[0], b[1], b[2])) * R;
    const ruins = record.traces.filter((t) => t.edit.call === 'addRuin');
    let [with_, lying, headstones] = [0, 0, 0];
    for (const t of ruins) {
      if (t.edit.call !== 'addRuin') continue;
      if (t.edit.temple === 0 && t.id % 9 > 0) continue;
      const w = writeTrace(record, t, country(new Vec3d(...t.dir), radius));
      if (typeof w === 'string') continue;
      const graves = w.stones.filter((s) => s.what === 'grave');
      expect(w.graveyard !== undefined).toBe(t.edit.temple > 0);
      if (!w.graveyard) {
        expect(graves.length).toBe(0);
        continue;
      }
      with_++;
      const yard = w.graveyard;
      expect(graves.length, t.state).toBeGreaterThan(3);
      for (const g of graves) {
        expect(far(g.dir, yard.dir)).toBeGreaterThan(2.9);
        expect(far(g.dir, yard.dir)).toBeLessThan(yard.radius + 1);
        if (Math.abs(g.lean) > 1) lying++;
        if (g.shape === 'headstone') headstones++;
      }
      // A wall goes round them, with ways in, and no grave stands in it.
      const fence = w.stones.filter((s) => s.what === 'fence');
      expect(fence.length, t.state).toBeGreaterThan(5);
      for (const s of fence) {
        expect(far(s.dir, yard.dir)).toBeGreaterThan(8);
        expect(s.size[2]).toBeLessThan(1.3);
        for (const g of graves) expect(far(s.dir, g.dir)).toBeGreaterThan(1.2);
      }
      // No wall of a house stands on them.
      for (const s of w.stones)
        if (s.what === 'wall')
          for (const g of graves) expect(far(s.dir, g.dir)).toBeGreaterThan(1.5);
    }
    expect(with_).toBeGreaterThan(50);
    expect(lying).toBeGreaterThan(20);
    expect(headstones).toBeGreaterThan(20);
  });

  it('finds the nearest graveyard for whoever asks, and none beyond their range', async () => {
    const marks = record.traces.flatMap((t) => {
      const m = markOf(record, t);
      return typeof m === 'string' ? [] : [m];
    });
    const laid = new Map<string, Written | string>();
    const want = (key: string): Promise<Written | string | null> => {
      const m = marks.find((x) => key === `mark-${x.id}`)!;
      if (!laid.has(key)) laid.set(key, finish(writeMark(record.seed, m, country(new Vec3d(...m.dir), radius)))); // prettier-ignore
      return Promise.resolve(laid.get(key)!);
    };
    const t = first('addRuin', (x) => x.edit.call === 'addRuin' && x.edit.temple > 0);
    const at = offsetBy(new Vec3d(...t.dir), 400, 0, radius);
    const found = (await graveyardNear(at, 20_000, marks, radius, want))!;
    const away = (d: readonly [number, number, number]): number => new Vec3d(...d).distanceTo(at);
    for (const w of laid.values())
      if (typeof w !== 'string' && w.graveyard)
        expect(away(w.graveyard.dir)).toBeGreaterThanOrEqual(away(found.dir));
    expect(marks.find((m) => m.id === found.ruin)!.name).toBe(found.name);
    expect(laid.size).toBeLessThan(12);
    expect(await graveyardNear(at, 1, marks, radius, want)).toBeNull();
  });

  it('leaves dead trees by age: many where a town fell within living memory, and none in a desert', () => {
    const t = first('addRuin', (x) => x.edit.call === 'addRuin' && x.edit.temple > 0);
    const mark = markOf(record, t) as Mark;
    const trees = (change: Partial<Mark>): number => {
      const w = finish(writeMark(record.seed, { ...mark, ...change }, country(new Vec3d(...t.dir), radius))); // prettier-ignore
      if (typeof w === 'string') throw new Error(w);
      return w.trees!.length;
    };
    expect(trees({ years: 60 })).toBeGreaterThan(trees({ years: 900 }) + 1);
    expect(trees({ years: 900 })).toBeLessThanOrEqual(1);
    expect(trees({ years: 60, tree: null })).toBe(0);
  });

  it('leaves walls to hide behind in every ruin of a town, and keeps grass off its floors', () => {
    const ruins = record.traces.filter((t) => t.edit.call === 'addRuin');
    let paved = 0;
    for (const t of ruins.filter((_, k) => k % 12 === 0)) {
      if (t.edit.call !== 'addRuin') continue;
      const [w] = write(t);
      const even = w.stones.filter((s) => s.even && s.what === 'wall');
      if (t.edit.radius > 90) expect(even.length, String(t.id)).toBeGreaterThan(1);
      for (const s of even) {
        expect(s.size[2]).toBeGreaterThanOrEqual(2.3);
        expect(s.lean).toBe(0);
      }
      const floors = w.stones.filter((s) => s.shape === 'floor');
      paved += floors.length;
      // One strip a floor, as wide as it and over its middle.
      expect(w.clear).toHaveLength(floors.length);
      floors.forEach((s, k) => {
        const { a, b, reach } = w.clear![k];
        const middle = new Vec3d(...a).add(new Vec3d(...b)).normalize();
        expect(middle.distanceTo(new Vec3d(...s.dir)) * radius).toBeLessThan(0.1);
        expect(reach).toBeCloseTo(s.size[1] / 2, 6);
        const long = new Vec3d(...a).distanceTo(new Vec3d(...b)) * radius + 2 * reach;
        expect(long).toBeCloseTo(Math.max(s.size[0], s.size[1]), 1);
      });
      if (t.edit.temple > 0) expect(Math.max(...floors.map((s) => s.size[0]))).toBeGreaterThan(12);
    }
    expect(paved).toBeGreaterThan(50);
  });

  it('lines the pool of a villa, deeper than its bottom lies', () => {
    const [w, ground] = write(first('addVilla'));
    const pool = w.stones.find((s) => s.shape === 'basin')!;
    const deep = raised(w, ground)(new Vec3d(...pool.dir));
    expect(deep).toBeLessThan(-1.6);
    // Its kerb stands a hand or two over the yard.
    expect(deep + pool.size[2]).toBeGreaterThan(0.1);
    expect(deep + pool.size[2]).toBeLessThan(0.6);
  });

  it('builds a villa inside its yard, with its bath sunk and its rooms raised', () => {
    const villas = record.traces.filter((t) => t.edit.call === 'addVilla');
    expect(villas.length).toBeGreaterThan(20);
    for (const t of villas.slice(0, 30)) {
      if (t.edit.call !== 'addVilla') continue;
      const [w, ground] = write(t);
      const at = new Vec3d(...w.dir);
      const far = w.stones.map((s) => at.distanceTo(new Vec3d(...s.dir)) * radius);
      expect(Math.max(...far)).toBeLessThan(1.1 * t.edit.radius);
      expect(w.stones.filter((s) => s.shape === 'gable')).toHaveLength(1);
      expect(w.stones.length).toBeGreaterThan(12);
      const up = raised(w, ground);
      const moved = Array.from({ length: 900 }, (_, k) =>
        up(offsetBy(at, ((k % 30) - 14.5) * 2, (Math.floor(k / 30) - 14.5) * 2, radius)),
      );
      expect(Math.max(...moved)).toBeGreaterThan(0.4);
      expect(Math.min(...moved)).toBeLessThan(-0.3);
      expect(up(offsetBy(at, 2 * t.edit.radius, 0, radius))).toBeCloseTo(0, 6);
    }
  });

  it('opens its first gate toward the oldest road that led there', () => {
    const flat = { radius, height: () => 60, wet: () => false };
    // Each way out of the ruin, as its first two points.
    const from = (t: Trace): [Vec3d, Vec3d][] => {
      const here = new Vec3d(...t.dir);
      return record.traces.flatMap((x) =>
        (x.edit.call === 'addRoad' ? [...x.edit.kept, ...x.edit.legs] : []).flatMap((w) => {
          const at = (k: number): Vec3d => new Vec3d(w[3 * k], w[3 * k + 1], w[3 * k + 2]);
          const n = w.length / 3;
          return (
            [
              [at(0), at(1)],
              [at(n - 1), at(n - 2)],
            ] as [Vec3d, Vec3d][]
          ).filter(([a]) => a.clone().sub(here).length() * radius < 20);
        }),
      );
    };
    const ruins = record.traces.filter((t) => t.edit.call === 'addRuin' && from(t).length > 0);
    // As many as there are ruins at the end of a road: none is missed for the record's precision.
    const ended = new Set(
      record.traces.flatMap((t) => (t.edit.call === 'addRoad' ? t.edit.ends : [])),
    );
    expect(ruins.length).toBeGreaterThan(2);
    expect(ruins.length).toBeGreaterThanOrEqual(
      record.traces.filter(
        (t) =>
          t.edit.call === 'addRuin' &&
          ended.has(t.settlement) &&
          // A hall's ruin above the ground lies beside it, and the road went to its gate.
          !record.settlements[t.settlement].under,
      ).length,
    );
    for (const t of ruins.slice(0, 8)) {
      const [here, next] = from(t)[0];
      const written = writeTrace(record, t, flat);
      if (typeof written === 'string') throw new Error(written);
      const gate = headingTo(new Vec3d(...written.dir), new Vec3d(...written.gates[0]));
      const off = Math.abs(gate - headingTo(here, next));
      expect(Math.min(off, 2 * Math.PI - off)).toBeLessThan(0.02);
    }
  });

  it('raises a mound of the height asked for, less what the years took, with a ditch round it', () => {
    const t = first('addMound');
    if (t.edit.call !== 'addMound') throw new Error();
    const [w, ground] = write(t);
    const up = raised(w, ground);
    const at = new Vec3d(...w.dir);
    expect(up(at)).toBeGreaterThan(0.65 * t.edit.height);
    expect(up(at)).toBeLessThanOrEqual(1.001 * t.edit.height);
    const across = Array.from({ length: 80 }, (_, k) =>
      up(offsetBy(at, k * 0.05 * w.radius, 0, radius)),
    );
    expect(Math.min(...across)).toBeLessThan(-0.05);
    expect(across[79]).toBeCloseTo(0, 6);
  });

  it('lays an old road along its line, broken where the years took it, and not over water', () => {
    const t = first('addRoad', (x) => x.edit.call === 'addRoad' && x.edit.legs.length > 0);
    const at = new Vec3d(...t.dir);
    const ground = country(at, radius);
    const n = 300;
    const points = new Float64Array(n * 3);
    const design = new Float64Array(n);
    const carried = new Uint8Array(n);
    for (let k = 0; k < n; k++) {
      const d = offsetBy(at, (k - n / 2) * 50, 400, radius);
      points.set([d.x, d.y, d.z], 3 * k);
      design[k] = ground.height(d);
      carried[k] = Math.abs((k - n / 2) * 50) < 100 ? 1 : 0;
    }
    expect(writeTrace(record, t, ground)).toMatch(/aligner/);
    const w = writeTrace(record, t, ground, { points, design, carried }) as Written;
    const up = raised(w, ground);
    const over = Array.from({ length: n }, (_, k) =>
      up(new Vec3d(points[3 * k], points[3 * k + 1], points[3 * k + 2])),
    );
    const laid = over.filter((h) => h > 0.1).length;
    expect(laid).toBeGreaterThan(0.2 * n);
    expect(laid).toBeLessThan(n);
    expect(Math.abs(over[n / 2])).toBeLessThan(1e-6);
    expect(w.notes.join()).toMatch(/1 crossings left open/);
  });

  it('says why where a trace cannot be written', () => {
    const t = first('addRuin');
    const sea: Ground = { radius, height: () => -5, wet: () => true };
    expect(writeTrace(record, t, sea)).toMatch(/no dry/);
    expect(writeTrace(record, first('addScar'), sea)).toMatch(/no hand/);
  });
});
