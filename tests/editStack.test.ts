/**
 * The edit stack (WP-2.92, P-042): every old edit kind, ported to operators, reproduces the
 * surface of the composer before it (tests/helpers/legacyEdits.ts, generator 25) within 1 cm
 * away from the old defects' sites — the medial bands inside a spline's bends, where the old
 * nearest-segment rule stepped, and the forced fades, where a bank still off the ground was
 * faded to nothing. The stack is commutative within a layer, and continuous across a hairpin.
 * A road holds its own design within its half-width against another's reach (the beds' hold,
 * WP-2.93b).
 */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import {
  BED,
  CATCH,
  CATCH_EXTEND,
  CORRIDOR_BANKS,
  MEDIAL,
  PAD_PRIORITY,
  padOperator,
  TerrainEdits,
} from '../src/world/edits';
import type { ChannelSource, CorridorEdit, EditOperator, PadEdit } from '../src/world/edits';
import { BORE_HOLD } from '../src/world/edits/boreHold';
import type { BoreHoldEdit } from '../src/world/edits/boreHold';
import { boreHoldOperator, corridorOperator } from '../src/world/edits/operators';
import { alignmentCorridors, mouthTerraform } from '../src/world/networks/alignments';
import { boreHolds, tunnelRecords } from '../src/world/networks/tunnels';
import { RIVER_SEGMENT_FIELDS } from '../src/world/riverIndex';
import { LegacyEdits } from './helpers/legacyEdits';
import { frame, R, sampleAlignments, STRAIGHT, WINDING } from './helpers/tunnelSample';

/** D-079's bound: the reproduction holds within a centimeter. */
const CM = 0.01;

/** Rolling ground in the sample's plane (m). */
const rolling = (x: number, y: number) =>
  100 + 15 * Math.sin(x / 170) + 10 * Math.cos(y / 90) + 0.05 * y;

/** A polyline in the plane: its points every `step` m of x along y(x). */
function plane(y: (x: number) => number, from: number, to: number, step = 10): [number, number][] {
  const out: [number, number][] = [];
  for (let x = from; x <= to + 1e-9; x += step) out.push([x, y(x)]);
  return out;
}

function corridorOf(
  pts: readonly [number, number][],
  z: (x: number, y: number) => number,
  over: Partial<CorridorEdit> = {},
): CorridorEdit {
  return {
    points: Float64Array.from(
      pts.flatMap(([x, y]) => {
        const q = frame.toSphere(x, y);
        return [q.x, q.y, q.z];
      }),
    ),
    elevation: Float64Array.from(pts.map(([x, y]) => z(x, y))),
    halfWidth: 5,
    ...CORRIDOR_BANKS,
    reach: 60,
    priority: 0,
    ...over,
  };
}

/**
 * Whether (x, y) lies in a medial band of polyline `pts` of half-width `hw`: two of its
 * segments whose feet are interior (the bends' insides) are within the blend's band of the
 * nearest — the sites where the old surface stepped (D-518).
 */
function inMedialBand(pts: readonly [number, number][], hw: number, x: number, y: number): boolean {
  const sds: { sd: number; interior: boolean }[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = pts[i]!;
    const [bx, by] = pts[i + 1]!;
    const ex = bx - ax;
    const ey = by - ay;
    const raw = ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey);
    const t = Math.min(1, Math.max(0, raw));
    sds.push({
      sd: Math.hypot(x - ax - t * ex, y - ay - t * ey) - hw,
      interior: raw > -0.02 && raw < 1.02,
    });
  }
  const sdMin = Math.min(...sds.map((s) => s.sd));
  // Twice the band and a margin: the old rule's choice flips anywhere in it.
  const band = 2 * (MEDIAL.base + MEDIAL.share * Math.max(0, sdMin)) + 0.5;
  return sds.filter((s) => s.interior && s.sd < sdMin + band).length >= 2;
}

/** The lines of edits (corridors, bores) in the sample's plane. */
function linesOf(edits: readonly { points: Float64Array }[]): [number, number][][] {
  return edits.map((e) => {
    const out: [number, number][] = [];
    for (let i = 0; i < e.points.length; i += 3)
      out.push(frame.toPlane(new Vec3d(e.points[i]!, e.points[i + 1]!, e.points[i + 2]!)));
    return out;
  });
}

/** The nearest point of polyline `line` (stations `st`) to (x, y): its distance and station. */
function nearestOn(
  line: readonly [number, number][],
  st: Float64Array,
  x: number,
  y: number,
): { d: number; s: number } {
  let best = { d: Infinity, s: 0 };
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, ay] = line[i]!;
    const [bx, by] = line[i + 1]!;
    const ex = bx - ax;
    const ey = by - ay;
    const t = Math.min(1, Math.max(0, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey)));
    const d = Math.hypot(x - ax - t * ex, y - ay - t * ey);
    if (d < best.d) best = { d, s: st[i]! + (st[i + 1]! - st[i]!) * t };
  }
  return best;
}

/** Whether (x, y) lies in a medial band of any of `lines` (half-width `hw`). */
const inAnyBand = (lines: [number, number][][], hw: number) => (x: number, y: number) =>
  lines.some((l) => inMedialBand(l, hw, x, y));

/** The worst difference of the two composers over a grid, skipping the points `skip` names. */
function worstOver(
  stack: TerrainEdits,
  legacy: LegacyEdits,
  ground: (x: number, y: number) => number,
  xs: [number, number, number],
  ys: [number, number, number],
  skip: (x: number, y: number) => boolean = () => false,
): { worst: number; at: [number, number]; checked: number; edited: number } {
  let worst = 0;
  let at: [number, number] = [0, 0];
  let checked = 0;
  let edited = 0;
  for (let x = xs[0]; x <= xs[1]; x += xs[2])
    for (let y = ys[0]; y <= ys[1]; y += ys[2]) {
      if (skip(x, y)) continue;
      const d = frame.toSphere(x, y);
      const h = ground(x, y);
      const a = stack.apply(d, h);
      const b = legacy.apply(d, h);
      checked++;
      if (Math.abs(b - h) > 0.01) edited++;
      if (Math.abs(a - b) > worst) {
        worst = Math.abs(a - b);
        at = [x, y];
      }
    }
  return { worst, at, checked, edited };
}

/**
 * The stack and the old composer over the same edits. The stack's corridors keep the old fade
 * (no catch, D-519) and hold no beds (D-569): the catch changes the surface only at the forced
 * fades and the beds only where one corridor's reach meets another's bed, which their own tests
 * check.
 */
function both(o: ConstructorParameters<typeof LegacyEdits>[0]): [TerrainEdits, LegacyEdits] {
  const operators: EditOperator[] = (o.corridors ?? []).map((c, i) => {
    const op = corridorOperator(c, i);
    return { ...op, shoulder: { ...op.shoulder!, catchExtend: 0 }, bed: false };
  });
  // The rock hold alone, as the old kind was: the bores' roof (D-737) is new with WP-2.133.
  for (const [i, b] of (o.bores ?? []).entries()) operators.push(boreHoldOperator(b, i));
  return [new TerrainEdits({ ...o, corridors: [], bores: [], operators }), new LegacyEdits(o)];
}

describe('the edit stack reproduces the old edit kinds (WP-2.92)', () => {
  it('a straight corridor', () => {
    const pts = plane(() => 0, -600, 600, 300);
    const road = corridorOf(pts, (x) => rolling(x, 0) + 6 * Math.sin(x / 80));
    const [s, l] = both({ radius: R, corridors: [road] });
    const r = worstOver(s, l, rolling, [-650, 650, 13], [-80, 80, 1.3]);
    expect(r.edited).toBeGreaterThan(1000);
    expect(r.worst, `at ${r.at}`).toBeLessThan(CM);
  });

  it('a winding corridor, away from the medial bands inside its bends', () => {
    const y = (x: number) => 42 * Math.sin(x / 58);
    const pts = plane(y, -400, 400);
    const road = corridorOf(pts, (x) => rolling(x, y(x)) + 4 * Math.cos(x / 60));
    const [s, l] = both({ radius: R, corridors: [road] });
    const r = worstOver(s, l, rolling, [-450, 450, 7], [-110, 110, 1.9], (x, yy) =>
      inMedialBand(pts, road.halfWidth, x, yy),
    );
    expect(r.edited).toBeGreaterThan(1000);
    expect(r.worst, `at ${r.at}`).toBeLessThan(CM);
  });

  it('corridors painted by priority, and averaged within one', () => {
    const a = corridorOf(
      plane(() => 0, -500, 500, 250),
      (x) => rolling(x, 0) + 3,
      { priority: 1 },
    );
    const b = corridorOf(
      plane((x) => 0.8 * x, -300, 300, 150),
      (x) => rolling(x, 0.8 * x) - 4,
      {
        priority: 2,
        halfWidth: 4,
        reach: 45,
      },
    );
    // Of b's priority, crossing it: averaged with it where both reach.
    const c = corridorOf(
      plane((x) => -0.6 * x + 30, -300, 300, 150),
      (x) => rolling(x, 30 - 0.6 * x),
      {
        priority: 2,
        halfWidth: 3,
        reach: 40,
      },
    );
    const [s, l] = both({ radius: R, corridors: [a, b, c] });
    const r = worstOver(s, l, rolling, [-350, 350, 5], [-250, 250, 5]);
    expect(r.edited).toBeGreaterThan(1000);
    expect(r.worst, `at ${r.at}`).toBeLessThan(CM);
  });

  it("a road's mouth cones over its corridor, with the grade run on past the apex", () => {
    for (const sample of [STRAIGHT, WINDING]) {
      const al = sampleAlignments(sample);
      const corridors = alignmentCorridors(al, null);
      const [s, l] = both({ radius: R, corridors });
      const r = worstOver(
        s,
        l,
        sample.ground,
        [sample.from - 50, sample.to + 50, 3],
        [-120, 150, 1.7],
        inAnyBand(linesOf(corridors), 7),
      );
      expect(r.edited).toBeGreaterThan(500);
      expect(r.worst, `at ${r.at}`).toBeLessThan(CM);
    }
  });

  it("a bore's rock hold on one chord, and on many away from its chords' overlaps", () => {
    // One chord (under BORE_MAX_SEGMENT, so the old hold did not split it): the old hold exactly.
    const a = frame.toSphere(-110, 10);
    const b = frame.toSphere(110, -10);
    const single: BoreHoldEdit = {
      points: Float64Array.from([a.x, a.y, a.z, b.x, b.y, b.z]),
      elevation: Float64Array.from([95, 101]),
      s: Float64Array.from([0, 221]),
      portals: [20, 200],
      halfWidth: 5.5,
      crown: 6,
    };
    const [s1, l1] = both({ radius: R, bores: [single] });
    const r1 = worstOver(s1, l1, () => 90, [-150, 150, 3.1], [-60, 60, 1.3]);
    expect(r1.edited).toBeGreaterThan(1000);
    expect(r1.worst, `at ${r1.at}`).toBeLessThan(CM);
    // Many chords (10 m, as the records' points): the old hold applied every chord in turn, so
    // where several reach a point their weights compounded, and the 60 m ramp and the 18 m
    // fade leaked toward the faces and outward by the chords' overlap (the defect: the hold
    // lifted ground in front of the faces it was to leave to the mouths). The stack weighs the
    // nearest point once: never above the old surface, and the same on the cap's plateau.
    for (const sample of [STRAIGHT, WINDING]) {
      const bores = boreHolds(tunnelRecords(sampleAlignments(sample)));
      expect(bores.length).toBe(1);
      const bore = bores[0]!;
      const line = linesOf([bore])[0]!;
      const core = bore.halfWidth + BORE_HOLD.capExtra;
      const low = (x: number, y: number) => sample.ground(x, y) - 40;
      const [s, l] = both({ radius: R, bores });
      let grade = 0;
      for (let i = 1; i < bore.s.length; i++)
        grade = Math.max(
          grade,
          Math.abs(bore.elevation[i]! - bore.elevation[i - 1]!) / (bore.s[i]! - bore.s[i - 1]!),
        );
      let plateau = 0;
      for (let x = sample.from; x <= sample.to; x += 3)
        for (let y = -120; y <= 150; y += 1.3) {
          const d = frame.toSphere(x, y);
          const h = low(x, y);
          const ns = s.apply(d, h);
          const os = l.apply(d, h);
          expect(ns).toBeLessThanOrEqual(os + CM);
          const n = nearestOn(line, bore.s, x, y);
          const ramp = BORE_HOLD.alongFade + core + BORE_HOLD.fade;
          if (n.d < core - 1 && n.s > bore.portals[0] + ramp && n.s < bore.portals[1] - ramp) {
            plateau++;
            // The old cap was the highest of the chords' within the core: the grade over it.
            expect(Math.abs(ns - os), `at ${x}, ${y}`).toBeLessThan(grade * (core + 10) + CM);
          }
        }
      expect(plateau).toBeGreaterThan(50);
    }
  });

  it("the mouths' terraform, alone and under the road's corridors", () => {
    for (const sample of [STRAIGHT, WINDING]) {
      const al = sampleAlignments(sample);
      const mouths = mouthTerraform(al);
      expect(mouths.length).toBe(2);
      for (const corridors of [[], alignmentCorridors(al, null)]) {
        const [s, l] = both({ radius: R, mouths, corridors });
        const r = worstOver(
          s,
          l,
          sample.ground,
          [sample.from, sample.to, 3],
          [-120, 150, 1.7],
          inAnyBand(linesOf(corridors), 7),
        );
        expect(r.edited).toBeGreaterThan(100);
        expect(r.worst, `at ${r.at}`).toBeLessThan(CM);
      }
    }
  });

  it("a channel's protection under an embankment", () => {
    const road = corridorOf(
      plane(() => 0, -600, 600, 300),
      () => 112,
      { reach: 50 },
    );
    const [s, l] = both({ radius: R, corridors: [road], channels: river() });
    const r = worstOver(s, l, carved, [-120, 120, 0.9], [-60, 60, 1.1]);
    expect(r.edited).toBeGreaterThan(1000);
    expect(r.worst, `at ${r.at}`).toBeLessThan(CM);
  });

  it('a pad', () => {
    const pad: PadEdit = {
      center: frame.toSphere(20, -30),
      heading: 0.7,
      along0: -60,
      along1: 40,
      across0: -25,
      across1: 35,
      elevation: 104,
      margin: 30,
    };
    const [s, l] = both({ radius: R, pads: [pad] });
    const r = worstOver(s, l, rolling, [-150, 150, 1.7], [-150, 150, 1.9]);
    expect(r.edited).toBeGreaterThan(1000);
    expect(r.worst, `at ${r.at}`).toBeLessThan(CM);
  });

  it('the catch changes the old surface only at the forced fades: a bank faded off the ground', () => {
    // A fill 40 m over the plain: its bank meets the ground at 5 + 60 m, past the reach.
    const road = corridorOf(
      plane(() => 0, -600, 600, 300),
      () => 140,
      { reach: 50 },
    );
    const flat = () => 100;
    const stack = new TerrainEdits({ radius: R, corridors: [road] });
    const legacy = new LegacyEdits({ radius: R, corridors: [road] });
    let changed = 0;
    for (let y = 0; y <= 90; y += 0.25) {
      const d = frame.toSphere(0, y);
      const a = stack.apply(d, 100);
      const b = legacy.apply(d, 100);
      if (Math.abs(a - b) < CM) continue;
      changed++;
      // Only in the old fade (reach − fade to reach) and the catch beyond it, and only where
      // the bank had not met the ground: there the old surface was forced down to the plain.
      expect(y).toBeGreaterThan(road.reach - road.fade);
      expect(y).toBeLessThan(road.reach + CATCH_EXTEND);
      expect(140 - (y - road.halfWidth) / road.fillRun).toBeGreaterThan(flat() + CATCH.lo);
      // The catch holds the bank: never below the old surface, never above the bank.
      expect(a).toBeGreaterThan(b);
      expect(a).toBeLessThanOrEqual(140 - (y - road.halfWidth) / road.fillRun + 1e-6);
    }
    expect(changed).toBeGreaterThan(10);
  });

  it('a whole tunnel: its corridors, cones, terraform and hold together', () => {
    for (const sample of [STRAIGHT, WINDING]) {
      const al = sampleAlignments(sample);
      const o = {
        radius: R,
        corridors: alignmentCorridors(al, null),
        mouths: mouthTerraform(al),
        bores: boreHolds(tunnelRecords(al)),
      };
      const [s, l] = both(o);
      // Away from the holds: the old hold's chords compounded (the test above), and the stack
      // holds after the mouths' grading (layer 4 after layer 3) where the old cut after it.
      const [noHoldStack, noHold] = both({ ...o, bores: [] });
      const band = inAnyBand(linesOf(o.corridors), 7);
      const r = worstOver(
        s,
        l,
        sample.ground,
        [sample.from, sample.to, 3],
        [-120, 150, 1.7],
        (x, y) => {
          const d = frame.toSphere(x, y);
          const h = sample.ground(x, y);
          return (
            band(x, y) ||
            Math.abs(l.apply(d, h) - noHold.apply(d, h)) > 1e-6 ||
            Math.abs(s.apply(d, h) - noHoldStack.apply(d, h)) > 1e-6
          );
        },
      );
      expect(r.checked).toBeGreaterThan(10000);
      expect(r.worst, `at ${r.at}`).toBeLessThan(CM);
    }
  });
});

describe('the edit stack', () => {
  it('is commutative within a layer: any input order, the same surface', () => {
    const y = (x: number) => 42 * Math.sin(x / 58);
    const ops: EditOperator[] = [
      corridorOperator(
        corridorOf(plane(y, -300, 300), (x) => rolling(x, y(x)) + 3, { priority: 1 }),
        0,
      ),
      corridorOperator(
        corridorOf(
          plane((x) => 0.5 * x, -300, 300, 100),
          () => 98,
          { priority: 1 },
        ),
        1,
      ),
      corridorOperator(
        corridorOf(
          plane((x) => -x, -200, 200, 100),
          () => 104,
          { priority: 2 },
        ),
        2,
      ),
      padOperator(
        {
          center: frame.toSphere(-60, 40),
          heading: 0.2,
          along0: -20,
          along1: 20,
          across0: -10,
          across1: 10,
          elevation: 101,
          margin: 15,
        },
        3,
      ),
    ];
    const a = new TerrainEdits({ radius: R, operators: ops });
    const b = new TerrainEdits({ radius: R, operators: [ops[3]!, ops[2]!, ops[0]!, ops[1]!] });
    for (let x = -300; x <= 300; x += 4.3)
      for (let yy = -150; yy <= 150; yy += 3.7) {
        const d = frame.toSphere(x, yy);
        expect(b.apply(d, rolling(x, yy))).toBe(a.apply(d, rolling(x, yy)));
      }
  });

  it('is continuous across a hairpin, where the old surface stepped between the legs', () => {
    // Two legs 24 m apart on a 10 % grade joined by a half circle (as the benchmark's
    // switchbacks): between them both legs' banks meet, and the old nearest-segment rule chose
    // one leg's profile or the other's.
    const pts: [number, number][] = [];
    for (let x = -300; x <= 0; x += 20) pts.push([x, -12]);
    for (let k = 1; k < 12; k++) {
      const t = (k / 12) * Math.PI;
      pts.push([12 * Math.sin(t), -12 * Math.cos(t)]);
    }
    for (let x = 0; x >= -300; x -= 20) pts.push([x, 12]);
    let s = 0;
    const station = pts.map(
      (p, i) => (s += i > 0 ? Math.hypot(p[0] - pts[i - 1]![0], p[1] - pts[i - 1]![1]) : 0),
    );
    const road = corridorOf(pts, () => 0, { halfWidth: 4, reach: 40 });
    road.elevation = Float64Array.from(station.map((st) => 100 + 0.1 * st));
    const ground = (x: number, y: number) => 120 + 0.02 * x + 0.3 * y;
    const [stack, legacy] = both({ radius: R, corridors: [road] });
    const steps = (e: TerrainEdits | LegacyEdits) => {
      let worst = 0;
      for (const x of [-250, -150, -60, -20])
        for (let y = -30, last = NaN; y <= 30; y += 0.01) {
          const h = e.apply(frame.toSphere(x, y), ground(x, y));
          if (!Number.isNaN(last)) worst = Math.max(worst, Math.abs(h - last));
          last = h;
        }
      return worst;
    };
    // D-513's step: more than 0.3 m across a centimeter.
    expect(steps(legacy)).toBeGreaterThan(0.3);
    // The spread band (D-518): about 3 / MEDIAL.spread m/m at the steepest, 54 m apart.
    expect(steps(stack)).toBeLessThan(0.1);
  });
});

describe("the beds' hold (WP-2.93b, D-569, D-570)", () => {
  /** A straight corridor along y(x) from `from` to `to` (points every 50 m) at design z(x, y). */
  const road = (
    y: (x: number) => number,
    from: number,
    to: number,
    z: number,
    over: Partial<CorridorEdit> = {},
  ) => corridorOf(plane(y, from, to, 50), () => z, { halfWidth: 4, reach: 40, ...over });
  /** The stack over `corridors`, with or without the beds. */
  const stackOf = (corridors: CorridorEdit[], beds = true) =>
    new TerrainEdits({
      radius: R,
      operators: corridors.map((c, i) => {
        const op = corridorOperator(c, i);
        return { ...op, bed: beds ? op.bed : false };
      }),
    });
  const flat = () => 100;
  const at = (e: TerrainEdits, x: number, y: number) => e.apply(frame.toSphere(x, y), flat());
  /** The largest jump between samples 1 cm apart along a row from (x0, y0) to (x1, y1). */
  const jump = (e: TerrainEdits, x0: number, y0: number, x1: number, y1: number) => {
    const n = Math.round(Math.hypot(x1 - x0, y1 - y0) / 0.01);
    let worst = 0;
    let prev = at(e, x0, y0);
    for (let k = 1; k <= n; k++) {
      const h = at(e, x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n);
      worst = Math.max(worst, Math.abs(h - prev));
      prev = h;
    }
    return worst;
  };

  it("keeps a road's design within its half-width against another road's bank, of any priority", () => {
    // A on the ground; B 14 m beside it on a 12 m fill, whose bank reaches over A's bed.
    for (const priority of [2, 4]) {
      const a = road(() => 0, -400, 400, 100, { priority: 2 });
      const b = road(() => 14, -400, 400, 112, { priority, halfWidth: 3, reach: 33 });
      const held = stackOf([a, b]);
      const loose = stackOf([a, b], false);
      // Without the beds the bank lifts A's centerline by meters.
      expect(at(loose, 0, 0) - 100).toBeGreaterThan(1);
      for (let x = -300; x <= 300; x += 37)
        for (let y = -4; y <= 4; y += 0.5) expect(at(held, x, y)).toBeCloseTo(100, 6);
      // B on its own bed, and the ground between them continuous.
      expect(at(held, 0, 14)).toBeCloseTo(112, 6);
      expect(jump(held, 0, -20, 0, 30)).toBeLessThan(0.05);
    }
  });

  it('where two beds overlap, the higher priority wins and one priority holds each its own centerline', () => {
    // A along x on the ground, C along y on a 10 m fill, crossing at the origin.
    const a = road(() => 0, -300, 300, 100, { priority: 2 });
    const cOf = (priority: number) =>
      corridorOf(
        [
          [0, -300],
          [0, 300],
        ],
        () => 110,
        { halfWidth: 4, reach: 40, priority },
      );
    // One priority: each centerline holds its own beyond the other's bed and fade, the crossing
    // between them, nearer the nearer centerline.
    const same = stackOf([a, cOf(2)]);
    for (const x of [-200, -40, -7.1, 7.1, 40, 200]) expect(at(same, x, 0)).toBeCloseTo(100, 6);
    for (const y of [-200, -40, -7.1, 7.1, 40, 200]) expect(at(same, 0, y)).toBeCloseTo(110, 6);
    expect(at(same, 0, 0)).toBeCloseTo(105, 6);
    expect(at(same, 2, 0)).toBeLessThan(105);
    expect(at(same, 0, 2)).toBeGreaterThan(105);
    // A higher: A's design through the crossing, C's from its bed's edge and fade on.
    const ranked = stackOf([a, cOf(1)]);
    for (const x of [-40, -3, 0, 3, 40]) expect(at(ranked, x, 0)).toBeCloseTo(100, 6);
    expect(at(ranked, 0, 3.9)).toBeCloseTo(100, 6);
    expect(at(ranked, 0, 7.1)).toBeCloseTo(110, 6);
    // Continuous: 10 m between the designs is passed over the bed's fade, never a step.
    for (const e of [same, ranked])
      for (let r = -12; r <= 12; r += 3) {
        expect(jump(e, -15, r, 15, r)).toBeLessThan(0.1);
        expect(jump(e, r, -15, r, 15)).toBeLessThan(0.1);
      }
  });

  it('gives way past a free end: a road ending on another holds no bed beyond its end', () => {
    // B (a 6 m cutting) ends on A's centerline; A runs through on the ground.
    const a = road(() => 0, -300, 300, 100, { priority: 2 });
    const b = corridorOf(
      [
        [0, -300],
        [0, -150],
        [0, 0],
      ],
      () => 94,
      { halfWidth: 3, reach: 30, priority: 2 },
    );
    const e = stackOf([a, b]);
    // Past B's end on A's far side, and along A beyond B's bed and fade: A's design.
    expect(at(e, 0, 3.5)).toBeCloseTo(100, 6);
    for (const x of [-60, -6.1, 6.1, 60]) expect(at(e, x, 0)).toBeCloseTo(100, 6);
    // Along B away from A's bed and fade: B's design.
    for (const y of [-120, -40, -7.1]) expect(at(e, 0, y)).toBeCloseTo(94, 6);
    for (let r = -9; r <= 9; r += 3) {
      expect(jump(e, -15, r, 15, r)).toBeLessThan(0.1);
      expect(jump(e, r, -15, r, 15)).toBeLessThan(0.1);
    }
  });

  it("runs a mouth's cone on past its apex: no other bed shows through at the face", () => {
    // A mouth's cone (priority 8) ends at its apex on A's centerline, 6 m below A's design.
    const a = road(() => 0, -300, 300, 100, { priority: 4 });
    const cone = corridorOf(
      [
        [0, -300],
        [0, -150],
        [0, 0],
      ],
      () => 94,
      { halfWidth: 3, reach: 30, priority: 8 },
    );
    const e = stackOf([a, cone]);
    const ended = new TerrainEdits({
      radius: R,
      operators: [a, cone].map((c, i) => ({ ...corridorOperator(c, i), bed: true })),
    });
    for (const y of [-2, 0, 1, 2]) expect(at(e, 0, y)).toBeCloseTo(94, 6);
    // A road's free end would ease out there, and A's design would show through.
    expect(at(ended, 0, 2)).toBeGreaterThan(95);
  });

  it('changes nothing where one corridor acts alone, its branches included', () => {
    const y = (x: number) => 42 * Math.sin(x / 58);
    const c = corridorOf(plane(y, -400, 400), (x) => rolling(x, y(x)) + 4 * Math.cos(x / 60));
    const held = stackOf([c]);
    const loose = stackOf([c], false);
    for (let x = -450; x <= 450; x += 7)
      for (let yy = -110; yy <= 110; yy += 1.9) {
        const d = frame.toSphere(x, yy);
        expect(
          Math.abs(held.apply(d, rolling(x, yy)) - loose.apply(d, rolling(x, yy))),
        ).toBeLessThan(1e-9);
      }
  });

  it('is held below the pads, and only on formation splines with a profile', () => {
    expect(PAD_PRIORITY).toBeGreaterThanOrEqual(BED.top);
    const c = corridorOperator(
      road(() => 0, -100, 100, 100),
      0,
    );
    expect(c.bed).toBe(true);
    expect(
      () => new TerrainEdits({ radius: R, operators: [{ ...c, priority: BED.top }] }),
    ).toThrow();
    expect(
      () =>
        new TerrainEdits({
          radius: R,
          operators: [{ ...c, layer: 4, blend: 'max' }],
        }),
    ).toThrow();
  });
});

/** A river along y = 0 … across x = 0: 16 m wide, its water at 95 m, carved into a plain at 100. */
const RIVER_WIDTH = 16;
function carved(x: number): number {
  const d = Math.abs(x);
  if (d < RIVER_WIDTH / 2) return 93 + 2 * (d / (RIVER_WIDTH / 2)) ** 2;
  return Math.min(100, 95 + (d - RIVER_WIDTH / 2) / 10);
}
function river(): ChannelSource {
  const n = 8;
  const data = new Float64Array(n * RIVER_SEGMENT_FIELDS);
  for (let s = 0; s < n; s++) {
    const a = frame.toSphere(0, -800 + 200 * s);
    const b = frame.toSphere(0, -800 + 200 * (s + 1));
    data.set(
      [a.x, a.y, a.z, b.x, b.y, b.z, RIVER_WIDTH, RIVER_WIDTH, 95, 95, 95, 95],
      s * RIVER_SEGMENT_FIELDS,
    );
  }
  const ids = Array.from({ length: n }, (_, i) => i);
  return { segments: { count: n, data, fields: RIVER_SEGMENT_FIELDS }, forTile: () => ids };
}
