import { describe, expect, it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { DEG } from '../src/core/units';
import { SECTION_WORDS, undulationAt } from '../src/world/edits/organic';
import { CLASS_KEYS, classOfCode } from '../src/world/networks/link';
import {
  ORGANIC_ROADS,
  ORGANIC_SWITCHES,
  UNDULATION_GRADE,
  WOBBLE_CURVE,
  applyOffsets,
  organicSwitches,
  pinAt,
  pinField,
  planPins,
  roadSection,
  wobbleOffsets,
} from '../src/world/networks/organicRoads';
import { ROUTE_CLASSES } from '../src/world/networks/router';

const R = 6_371_000;

/** A straight plan due east along a parallel, `n` points `step` m apart, of one class. */
function straight(n: number, step: number, cls: string) {
  const points = new Float64Array(n * 3);
  const s = new Float64Array(n);
  const lat = 40 * DEG;
  for (let i = 0; i < n; i++) {
    const d = latLonToDirection(lat, (10 * DEG) + (i * step) / (R * Math.cos(lat)));
    points.set([d.x, d.y, d.z], i * 3);
    s[i] = i * step;
  }
  const code = CLASS_KEYS.indexOf(cls as (typeof CLASS_KEYS)[number]);
  return {
    network: 0,
    line: 7,
    points,
    s,
    cls: new Uint8Array(n).fill(code),
    crossings: [] as { lo: number; hi: number; record: number[] }[],
  };
}

describe('organic roads (WP-2.104a)', () => {
  it('reads the switches: one name each, organic=0 for all, absent the default', () => {
    expect(organicSwitches(() => null)).toEqual(ORGANIC_SWITCHES);
    const off = organicSwitches((k) => (k === 'all' ? '0' : null));
    expect(Object.values(off).every((v) => !v)).toBe(true);
    const one = organicSwitches((k) => (k === 'all' ? '0' : k === 'camber' ? '1' : null));
    expect(one).toEqual({ wobble: false, undulation: false, camber: true, width: false });
  });

  it('pins the field to 0 at a run and fades it to 1 beyond the outer distance', () => {
    const pins = [[100, 200, 10, 40] as const];
    expect(pinAt(150, pins)).toBe(0);
    expect(pinAt(205, pins)).toBe(0);
    expect(pinAt(250, pins)).toBe(1);
    expect(pinAt(60, pins)).toBe(1);
    const mid = pinAt(225, pins);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
  });

  for (const cls of ['main', 'local', 'mountainRoad'] as const) {
    it(`wobbles a ${cls} within its amplitude and its curvature budget, still at its ends`, () => {
      const step = 10;
      const plan = straight(600, step, cls);
      const pin = pinField(plan.s, plan.cls, classOfCode, planPins(plan.s, plan.crossings));
      const off = wobbleOffsets(plan, '1983', R, classOfCode, pin);
      const o = ORGANIC_ROADS[cls]!;
      const budget = WOBBLE_CURVE / ROUTE_CLASSES[cls].minRadius;
      let most = 0;
      let bend = 0;
      for (let i = 0; i < off.length; i++) most = Math.max(most, Math.abs(off[i]!));
      for (let i = 1; i + 1 < off.length; i++)
        bend = Math.max(bend, Math.abs(off[i + 1]! - 2 * off[i]! + off[i - 1]!) / (step * step));
      expect(off[0]).toBe(0);
      expect(off[off.length - 1]).toBe(0);
      expect(most).toBeLessThanOrEqual(o.wobble.amp + 1e-9);
      expect(most).toBeGreaterThan(0.2 * o.wobble.amp);
      // The pin's fade adds a little bend of its own over its tens of meters.
      expect(bend).toBeLessThanOrEqual(1.5 * budget);
      // The same seed gives the same offsets; another line its own.
      expect(Array.from(wobbleOffsets(plan, '1983', R, classOfCode, pin))).toEqual(
        Array.from(off),
      );
      const other = wobbleOffsets({ ...plan, line: 8 }, '1983', R, classOfCode, pin);
      expect(Array.from(other)).not.toEqual(Array.from(off));
      // The moved plan keeps its points' count, and its length within a meter per km.
      const moved = applyOffsets(plan, off, R);
      expect(moved.s.length).toBe(plan.s.length);
      const L = plan.s[plan.s.length - 1]!;
      expect(Math.abs(moved.s[moved.s.length - 1]! - L)).toBeLessThan(L / 1000);
    });
  }

  it('keeps the undulated profile within the class grade, pinned at the run ends', () => {
    for (const cls of ['main', 'local', 'track'] as const) {
      const n = 200;
      const step = 10;
      const plan = straight(n, step, cls);
      const g = ROUTE_CLASSES[cls].maxGrade;
      // A design climbing near its bound, then level: the headroom shrinks the undulation.
      const design = new Float64Array(n);
      for (let i = 1; i < n; i++) design[i] = design[i - 1]! + (i < 100 ? 0.97 * g : 0) * step;
      const sec = roadSection(
        {
          key: cls,
          points: plan.points,
          station: plan.s,
          design,
          ground: design,
          side: null,
          first: 0,
          span: [0, plan.s[n - 1]!],
          fade: ORGANIC_ROADS[cls]!.pin,
          halfWidth: 3,
          seed: '1983',
          link: 3,
          switches: { camber: true, width: true, undulation: true },
        },
        R,
      )!;
      expect(sec).not.toBeNull();
      const lift = (i: number) =>
        sec.section[i * SECTION_WORDS + 2]! * undulationAt(sec.waves, 0, plan.s[i]!);
      expect(Math.abs(lift(0))).toBe(0);
      expect(Math.abs(lift(n - 1))).toBe(0);
      let steepest = 0;
      let moved = 0;
      for (let i = 0; i + 1 < n; i++) {
        const z0 = design[i]! + lift(i);
        const z1 = design[i + 1]! + lift(i + 1);
        steepest = Math.max(steepest, Math.abs(z1 - z0) / step);
        moved = Math.max(moved, Math.abs(lift(i)));
      }
      expect(steepest).toBeLessThanOrEqual(UNDULATION_GRADE * g + 1e-9);
      expect(moved).toBeGreaterThan(0);
      // The width only widens, by at most the class's share.
      for (let i = 0; i < n; i++) {
        expect(sec.halfWidth[i]).toBeGreaterThanOrEqual(3);
        expect(sec.halfWidth[i]).toBeLessThanOrEqual(3 * (1 + ORGANIC_ROADS[cls]!.width) + 1e-9);
      }
    }
  });
});
