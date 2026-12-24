import { describe, expect, it } from 'vitest';
import type { RockFunction, RockSample } from '../src/world/geology/rockAt';
import { newRockSample } from '../src/world/geology/rockAt';
import { RockKind } from '../src/world/geology/rocks';
import {
  chooseFalls,
  FALL_TUNING,
  hangingFall,
  levelAt,
  placeFalls,
  RAPID_TUNING,
  rockFalls,
  stepRapids,
} from '../src/world/water/falls';
import type { FallSite } from '../src/world/water/falls';
import { LP, LP_FIELDS } from '../src/world/water/lines';
import { EX_FLAGS } from '../src/world/water/types';
import { column, highestRise, LINE_RADIUS, waterLine } from './helpers/waterLine';

const steep = () => waterLine({ length: 12_000, level: (s) => 300 - 0.012 * s });
const site = (s: number, drop: number): FallSite => ({
  s,
  drop,
  cause: 'caprock',
  rock: RockKind.Basalt,
});

/** Beds that change along the line: `at(station)` gives the rock and its domain. */
const beds = (length: number, at: (s: number) => [RockKind, number]) =>
  ({
    sample(d: { x: number; z: number }, _h: number, out: RockSample) {
      const [rock, domain] = at(length + Math.atan2(d.x, d.z) * LINE_RADIUS);
      return Object.assign(out, newRockSample(), { rock, bedrock: rock, domain });
    },
  }) as unknown as RockFunction;

describe('waterfalls', () => {
  it('form where hard rock gives way to soft, and at faults, and nowhere else', () => {
    const L = steep();
    let caprock = 0;
    let fault = 0;
    for (let key = 0; key < 40; key++) {
      const cap = rockFalls(
        L,
        beds(12_000, (s) => [s < 5000 ? RockKind.Quartzite : RockKind.Shale, 1]),
        7,
        key,
      );
      const split = rockFalls(
        L,
        beds(12_000, (s) => (s < 5000 ? [RockKind.Quartzite, 1] : [RockKind.Shale, 2])),
        7,
        key,
      );
      for (const f of [...cap, ...split]) {
        expect(Math.abs(f.s - 5000)).toBeLessThanOrEqual(FALL_TUNING.step);
        expect(f.drop).toBeGreaterThanOrEqual(FALL_TUNING.drop[0]);
        expect(f.drop).toBeLessThanOrEqual(FALL_TUNING.drop[1]);
        expect(f.rock).toBe(RockKind.Quartzite);
      }
      expect(cap.every((f) => f.cause === 'caprock')).toBe(true);
      expect(split.every((f) => f.cause === 'fault')).toBe(true);
      caprock += cap.length;
      fault += split.length;
      // From soft rock onto hard, along one rock, or where the river hardly falls: none.
      const back = beds(12_000, (s) => [s < 5000 ? RockKind.Shale : RockKind.Quartzite, 1]);
      expect(rockFalls(L, back, 7, key)).toEqual([]);
      expect(
        rockFalls(
          L,
          beds(12_000, () => [RockKind.Granite, 1]),
          7,
          key,
        ),
      ).toEqual([]);
      const flat = waterLine({ length: 12_000, level: (s) => 20 - 0.0005 * s });
      expect(
        rockFalls(
          flat,
          beds(12_000, (s) => [s < 5000 ? RockKind.Quartzite : RockKind.Shale, 1]),
          7,
          key,
        ),
      ).toEqual([]);
    }
    expect(caprock).toBeGreaterThan(5);
    expect(fault).toBeGreaterThan(5);
  });

  it('keep the tallest where the gorges of two would meet', () => {
    const L = steep();
    // A drop of 20 m on this slope: a gorge of about 1.85 km.
    const kept = chooseFalls(L, [site(2000, 12), site(3000, 20), site(4500, 9), site(6000, 8)]);
    expect(kept.map((f) => f.s)).toEqual([3000, 6000]);
    expect(chooseFalls(L, [site(6000, 8), site(1000, 10)]).map((f) => f.s)).toEqual([1000, 6000]);
  });

  it('stand as a lip, a face, a foot and a pool, over a gorge that only lowers the river', () => {
    const L = steep();
    const { line, marks } = placeFalls(L, [site(3000, 18), site(8000, 6)]);
    expect(marks).toHaveLength(2);
    const surf = column(line, 'surf');
    const s = column(line, 'station');
    const type = column(line, 'type');
    expect(highestRise(surf)).toBeLessThanOrEqual(0);
    for (let i = 1; i < s.length; i++) expect(s[i]!).toBeGreaterThan(s[i - 1]!);
    marks.forEach((k, i) => {
      const lip = k.point;
      const foot = lip + 1;
      expect(s[lip]).toBeCloseTo([3000, 8000][i]!, 9);
      expect(type[lip]! & EX_FLAGS.fall).toBeTruthy();
      expect(type[foot]! & EX_FLAGS.foot).toBeTruthy();
      expect(surf[lip]).toBeCloseTo(levelAt(L, s[lip]!), 9);
      expect(surf[lip]! - surf[foot]!).toBeCloseTo(k.drop, 9);
      expect(s[foot]! - s[lip]!).toBeCloseTo(
        Math.max(FALL_TUNING.faceMin, FALL_TUNING.face * k.drop),
        9,
      );
      // The pool below is deeper and wider than the river over the fall.
      const pool = (lip + 2) * LP_FIELDS;
      expect(line[pool + LP.depth]!).toBeGreaterThan(line[lip * LP_FIELDS + LP.depth]!);
      expect(line[pool + LP.width]!).toBeGreaterThan(line[lip * LP_FIELDS + LP.width]!);
    });
    expect(type.filter((t) => (t & EX_FLAGS.fall) !== 0)).toHaveLength(2);
    // Nowhere over the old river, deeper in its valley where it is lower, and the same past the gorges.
    let cut = 0;
    surf.forEach((w, i) => {
      const old = levelAt(L, s[i]!);
      expect(w).toBeLessThanOrEqual(old + 1e-9);
      if (old - w < 0.01) return;
      cut++;
      expect(line[i * LP_FIELDS + LP.cut]!).toBeGreaterThan(5);
    });
    expect(cut).toBeGreaterThan(15);
    expect(surf[0]).toBe(300);
    expect(surf[surf.length - 1]).toBeCloseTo(300 - 0.012 * 12_000, 9);
    expect(L).toEqual(steep());
  });

  it('are left out where the line ends too soon for them', () => {
    expect(placeFalls(steep(), [site(11_990, 10)]).marks).toEqual([]);
  });

  it('hang where a small valley ends high over a deeper one', () => {
    const L = steep();
    const end = levelAt(L, 12_000) - 40;
    const f = hangingFall(L, 300, end, RockKind.Granite)!;
    expect(f.cause).toBe('hanging');
    expect(f.s).toBe(11_700);
    expect(levelAt(L, f.s) - f.drop).toBeGreaterThan(end);
    expect(f.drop).toBeGreaterThan(35);
    expect(hangingFall(L, 300, levelAt(L, 12_000), RockKind.Granite, 5)).toBeNull();
    expect(hangingFall(L, 11_990, end, RockKind.Granite)).toBeNull();
  });
});

describe('rapids', () => {
  const run = (slope: number, set?: (s: number) => { type?: number }) => {
    const make = () => waterLine({ length: 12_000, step: 12, level: (s) => 300 - slope * s, set });
    const L = make();
    return { old: make(), L, marks: stepRapids(L, 99, 5) };
  };

  it('gather the descent into steps that only lower the water and keep its fall', () => {
    const { old, L, marks } = run(0.012);
    const surf = column(L, 'surf');
    const was = column(old, 'surf');
    expect(marks.length).toBeGreaterThan(0);
    expect(highestRise(surf)).toBeLessThanOrEqual(0);
    let most = 0;
    surf.forEach((w, i) => {
      expect(w).toBeLessThanOrEqual(was[i]! + 1e-9);
      most = Math.max(most, was[i]! - w);
      if (i > 0) expect(surf[i - 1]! - w).toBeLessThan(RAPID_TUNING.drop);
    });
    expect(most).toBeGreaterThan(0.5);
    expect(most).toBeLessThanOrEqual(RAPID_TUNING.drop);
    expect(surf[surf.length - 1]).toBeCloseTo(was[was.length - 1]!, 9);
    for (const k of marks) {
      expect(k.highest).toBeLessThanOrEqual(RAPID_TUNING.drop);
      expect(k.drop).toBeGreaterThanOrEqual(k.highest - 1e-9);
      expect(k.length).toBeGreaterThan(0);
    }
  });

  it('form neither on gentle rivers nor on cascades, nor in lakes and dry beds', () => {
    for (const slope of [0.0015, 0.07]) {
      const { old, L, marks } = run(slope);
      expect(marks).toEqual([]);
      column(L, 'surf').forEach((w, i) => expect(w).toBeCloseTo(column(old, 'surf')[i]!, 6));
    }
    for (const type of [EX_FLAGS.drowned, EX_FLAGS.dry]) {
      const { old, L, marks } = run(0.012, () => ({ type }));
      expect(marks).toEqual([]);
      expect(L).toEqual(old);
    }
  });
});
