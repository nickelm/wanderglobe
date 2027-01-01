/** Small remains of the past (P-080, WP-3.12): where the history's farms stood, and what is left. */
import { readFileSync } from 'node:fs';
import { Vec3d } from '@nickelm/wanderglobe/core';
import { describe, expect, it } from 'vitest';
import {
  decodeSnapshot,
  oldLandOf,
  REMAINS,
  REMAINS_TUNING,
  remainsOn,
  simulateHistory,
} from '../src/history';
import type { Remain, RemainKind } from '../src/history';
import { offsetBy } from '../src/history/writer/site';
import type { SiteLand } from '../src/history/writer/site';
import { finish } from '../src/history/writer/writer';

const snapshot = decodeSnapshot(
  readFileSync(new URL('../assets/history/snapshot-1983.json', import.meta.url), 'utf8'),
);
const R = snapshot.source.radius;
const record = simulateHistory(snapshot);
const land = oldLandOf(record, snapshot);
const field = remainsOn(land, record.seed, R, [], () => null);
const flat: SiteLand = {
  radius: R,
  *prepare() {},
  height: () => 20,
  wet: () => false,
  forest: () => 0,
  taken: () => false,
};
const seat = (r: number): Vec3d => new Vec3d(...land.seats.subarray(3 * r, 3 * r + 3)).normalize();
const yearsOf = (r: number): number => land.tenures[r].reduce((sum, t) => sum + t.to - t.from, 0);
/** How many remains lie within 300 m of a walk of 5 km from a district's seat. */
const passed = (r: number, way: number): number => {
  const from = seat(r);
  const steps = Array.from({ length: 26 }, (_, k) =>
    offsetBy(from, 200 * k * Math.cos(way), 200 * k * Math.sin(way), R),
  );
  return field
    .remains(steps[13], 3200)
    .filter((x) => steps.some((d) => d.distanceTo(x.seat) * R < 300)).length;
};
const districts = land.tenures.map((_, r) => r);

describe('the small remains of the past', () => {
  it('lie along a walk through land that was farmed for a thousand years', () => {
    const per = (r: number): number => land.tenures[r].reduce((sum, t) => sum + t.per, 0);
    const old = districts.filter((r) => yearsOf(r) >= 1000);
    expect(old.length).toBeGreaterThan(600);
    const walks = (of: number[]): number[] =>
      of.filter((r) => r % 5 === 0).flatMap((r) => [0, 2, 4].map((a) => passed(r, a)));
    const mean = (of: number[]): number => of.reduce((a, b) => a + b, 0) / of.length;
    const enough = (of: number[]): number => of.filter((n) => n >= 2).length / of.length;
    const all = walks(old);
    const full = walks(old.filter((r) => per(r) > 0.9));
    if (process.env.SHOW)
      console.log(all.length, mean(all), enough(all), '|', full.length, mean(full), enough(full));
    // One remain every one to two kilometers, and more where more people lived.
    expect(5 / mean(all)).toBeGreaterThan(1);
    expect(5 / mean(all)).toBeLessThan(2);
    expect(enough(all)).toBeGreaterThan(0.8);
    expect(enough(full)).toBeGreaterThan(0.9);
  });

  it('are none where nobody ever lived', () => {
    const empty = districts.filter((r) => land.tenures[r].length === 0);
    expect(empty.length).toBeGreaterThan(20);
    for (const r of empty.slice(0, 60))
      for (const x of field.remains(seat(r), 2000))
        expect(land.tenures[x.region].length).toBeGreaterThan(0);
  });

  const some = districts.filter((r) => r % 9 === 0).flatMap((r) => field.remains(seat(r), 4000));

  it('are the same from wherever they are asked for, and as many as the land has', () => {
    const at = seat(districts.find((r) => yearsOf(r) > 2500)!);
    const here = field.remains(at, 3000);
    expect(here.length).toBeGreaterThan(5);
    const again = remainsOn(land, record.seed, R, [], () => null);
    const beside = again.remains(offsetBy(at, 900, -700, R), 5000);
    for (const x of here) expect(beside).toContainEqual(x);
    expect(new Set(some.map((x) => x.key)).size).toBe(some.length);
  });

  it('are of the people who lived there then, in every kind', () => {
    for (const x of some) {
      const { base } = REMAINS[x.kind];
      if (base !== null) expect(x.base).toBe(base);
      expect(x.year).toBeLessThanOrEqual(record.endYear - 40);
      expect(land.tenures[x.region].some((t) => t.base === x.base && t.from <= x.year)).toBe(true);
    }
    expect(new Set(some.map((x) => x.kind)).size).toBe(Object.keys(REMAINS).length);
  });

  it('stand within their reach, over the ground, and out of brooks', () => {
    const kinds = new Map<RemainKind, Remain>();
    for (const x of some) kinds.set(x.kind, kinds.get(x.kind) ?? x);
    for (const [kind, x] of kinds) {
      const site = field.near(x.seat, 10).find((s) => s.key === x.key)!;
      const laid = finish(site.lay(flat));
      if (typeof laid === 'string') throw new Error(laid);
      expect(laid.stones.length + laid.operators.length, kind).toBeGreaterThan(0);
      for (const s of laid.stones) {
        const far = new Vec3d(...s.dir).distanceTo(new Vec3d(...laid.dir)) * R;
        expect(far, kind).toBeLessThan(REMAINS[kind].radius);
        for (const m of s.size) expect(m, kind).toBeGreaterThan(0.15);
      }
      expect(laid).toEqual(finish(site.lay(flat)));
      // No tree grows among the stones of a holy place; over a farm they may.
      const holy = ['stone circle', 'stone ship', 'rune stone', 'shrine'].includes(kind);
      expect(laid.clear, kind).toHaveLength(holy ? 1 : 0);
      for (const { a, b, reach, grown } of laid.clear) {
        expect(grown).toBe(true);
        const [from, to] = [new Vec3d(...a), new Vec3d(...b)];
        for (const s of laid.stones) {
          const d = new Vec3d(...s.dir);
          const line = to.clone().sub(from);
          const t = line.dot(d.clone().sub(from)) / Math.max(1e-30, line.dot(line));
          const near = from.clone().addScaled(line, Math.min(1, Math.max(0, t)));
          expect(near.distanceTo(d) * R, kind).toBeLessThan(reach);
        }
      }
      expect(finish(site.lay({ ...flat, wet: () => true }))).toBeTypeOf('string');
      expect(finish(site.lay({ ...flat, taken: () => true }))).toBeTypeOf('string');
    }
  });

  it('lie close together round a starting village, and thin out to what is usual', () => {
    const starts = record.factions.flatMap((f) => f.starts.map((x) => record.settlements[x.settlement])); // prettier-ignore
    expect(starts.length).toBeGreaterThan(5);
    /** The way from one to the next (m) for whoever walks round `at` in a circle of radius `far`. */
    const every = (far: number): number => {
      let [way, met] = [0, 0];
      for (const s of starts) {
        const at = new Vec3d(...s.dir);
        const n = Math.ceil((2 * Math.PI * far) / 100);
        const walk = Array.from({ length: n }, (_, k) =>
          offsetBy(at, far * Math.cos((2 * Math.PI * k) / n), far * Math.sin((2 * Math.PI * k) / n), R),
        ); // prettier-ignore
        way += 2 * Math.PI * far;
        met += field
          .remains(at, far + 400)
          .filter((x) => walk.some((d) => d.distanceTo(x.seat) * R < 300)).length;
      }
      return way / met;
    };
    const by = [600, 1000, 1500, 1900, 3000, 4800, 6000].map(every);
    if (process.env.SHOW) console.log(starts.length, by.map(Math.round));
    // About one in twenty then finds no ground in the world.
    for (const m of by.slice(0, 4)) {
      expect(m).toBeGreaterThan(290);
      expect(m).toBeLessThan(400);
    }
    expect(by[4]).toBeGreaterThan(by[3]);
    expect(by[5]).toBeGreaterThan(900);
  });

  it('never stand in one another, however close they lie', () => {
    for (const s of record.factions.flatMap((f) => f.starts)) {
      const all = field.remains(new Vec3d(...record.settlements[s.settlement].dir), 4500);
      expect(new Set(all.map((x) => x.key)).size).toBe(all.length);
      expect(new Set(all.map((x) => x.ref)).size).toBe(all.length);
      for (const [i, a] of all.entries())
        for (const b of all.slice(0, i))
          expect(a.seat.distanceTo(b.seat) * R).toBeGreaterThan(
            REMAINS[a.kind].radius + REMAINS[b.kind].radius,
          );
    }
  });

  it("keep clear of the record's ruins, which are laid first", () => {
    const x = some[0];
    const at = x.seat;
    const ruin = { key: 'mark-1', at: [at.x, at.y, at.z] as const, reach: 3200 };
    const stands = { dir: ruin.at, radius: 90 };
    const beside = remainsOn(land, record.seed, R, [ruin], (key) =>
      key === 'mark-1' ? stands : null,
    );
    const site = beside.near(at, 10).find((s) => s.key === x.key)!;
    expect(site.after).toEqual(['mark-1']);
    const laid = finish(site.lay(flat));
    if (typeof laid !== 'string')
      expect(new Vec3d(...laid.dir).distanceTo(at) * R).toBeGreaterThan(90 + laid.radius);
    expect(site.reach).toBeLessThan(REMAINS_TUNING.range);
  });
});
