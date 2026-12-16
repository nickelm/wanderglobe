import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { offsetPoint } from '../src/world/edits/frame';
import {
  bakePage,
  BRUSH_LIMITS,
  brushBounds,
  DEFORM,
  DeformField,
  greatestMove,
  pageOperator,
  recordCheck,
  withinLimits,
} from '../src/world/edits/deform';
import type { DeformOperator, DeformPin } from '../src/world/edits/deform';
import { foldingCheck } from '../src/world/edits/checks';
import { deformStressSet, stressPage } from '../src/world/edits/deformStress';
import { localFrame } from '../src/world/edits/frame';

const R = 500_000;
const C = new Vec3d(0.3, 0.5, 0.8).normalize();
const at = (along: number, across: number, heading = 0.4) =>
  offsetPoint(C, heading, along, across, R);

const line = (len: number, heading = 0.4): Float64Array => {
  const pts: number[] = [];
  for (let s = -len / 2; s <= len / 2 + 1e-9; s += 20) {
    const p = at(s, 0, heading);
    pts.push(p.x, p.y, p.z);
  }
  return Float64Array.from(pts);
};

/** Meters between two directions. */
const dist = (a: Vec3d, b: Vec3d) => a.distanceTo(b) * R;

describe('deformation brushes (WP-2.101a)', () => {
  it("gives each brush's limit within D-545's bounds", () => {
    for (const [brush, x] of Object.entries(BRUSH_LIMITS)) {
      expect(withinLimits(brushBounds(brush as never, x))).toBe(true);
      expect(withinLimits(brushBounds(brush as never, x * 1.02))).toBe(false);
    }
    // Push stretches by 1 − 6.75 a/Rb at the line: about 0.074 at the ends' determinant.
    expect(BRUSH_LIMITS.push).toBeGreaterThan(0.07);
    expect(BRUSH_LIMITS.push).toBeLessThan(0.09);
    expect(BRUSH_LIMITS.twist).toBeGreaterThan(1.5);
    // A twist keeps the area.
    const t = brushBounds('twist', 1);
    expect(t.jMin).toBeCloseTo(1, 12);
    expect(t.jMax).toBeCloseTo(1, 12);
  });

  it('moves the ground as each brush says', () => {
    const push: DeformOperator = {
      brush: 'push',
      footprint: { kind: 'spline', points: line(400) },
      reach: 30,
      amount: 2,
      source: { kind: 'test', ref: 0 },
    };
    const f = new DeformField(R, [push]);
    // 10 m right of the line, the ground drawn came from nearer the line.
    const x = at(0, 10);
    const s = f.source(x);
    expect(dist(s, at(0, 0))).toBeLessThan(10);
    expect(10 - dist(s, at(0, 0))).toBeCloseTo(2 * 6.75 * (1 / 3) * (2 / 3) ** 2, 3);
    // Beyond the reach and on the line itself, nothing moves.
    expect(dist(f.source(at(0, 31)), at(0, 31))).toBeLessThan(1e-6);
    expect(dist(f.source(at(0, 0)), at(0, 0))).toBeLessThan(1e-6);
    // A pull the other way.
    const pull = new DeformField(R, [{ ...push, brush: 'pull' }]);
    expect(dist(pull.source(x), at(0, 0))).toBeGreaterThan(10);
    // A twist turns about the center and keeps the distance.
    const tw = new DeformField(R, [
      {
        brush: 'twist',
        footprint: { kind: 'disc', center: C },
        reach: 200,
        amount: 0.5,
        source: { kind: 'test', ref: 1 },
      },
    ]);
    const q = at(50, 0);
    expect(dist(tw.source(q), C)).toBeCloseTo(50, 3);
    expect(dist(tw.source(q), q)).toBeGreaterThan(10);
    // A pinch across an axis keeps the axis and draws ground from farther across it.
    const pinch = new DeformField(R, [
      {
        brush: 'pinch',
        footprint: { kind: 'disc', center: C, axis: at(10, 0).sub(C).normalize() },
        reach: 300,
        amount: 0.5,
        source: { kind: 'test', ref: 2 },
      },
    ]);
    expect(dist(pinch.source(at(40, 0)), at(40, 0))).toBeLessThan(1e-6);
    expect(dist(pinch.source(at(0, 20)), C)).toBeGreaterThan(20);
    // A swell, radial: from nearer the center.
    const swell = new DeformField(R, [
      {
        brush: 'swell',
        footprint: { kind: 'disc', center: C },
        reach: 300,
        amount: 0.4,
        source: { kind: 'test', ref: 3 },
      },
    ]);
    expect(dist(swell.source(at(0, 50)), C)).toBeLessThan(50);
  });

  it('holds still inside a pin and fades over its fade', () => {
    const pin: DeformPin = { kind: 'disc', center: at(0, 10), radius: 5, fade: 20 };
    const push: DeformOperator = {
      brush: 'push',
      footprint: { kind: 'capsule', a: at(-200, 0), b: at(200, 0) },
      reach: 30,
      amount: 2,
      source: { kind: 'test', ref: 0 },
    };
    const f = new DeformField(R, [push], [pin]);
    expect(dist(f.source(at(0, 10)), at(0, 10))).toBeLessThan(1e-6);
    expect(dist(f.source(at(0, -8)), at(0, -8))).toBeGreaterThan(1);
  });

  it('finds the forward map, the inverse of the source', () => {
    const f = new DeformField(R, deformStressSet(C, R).ops);
    for (const [a, b] of [
      [0, 10],
      [30, -12],
      [-60, 40],
      [120, 5],
    ] as const) {
      const y = at(a, b);
      const x = f.forward(y);
      expect(dist(f.source(x), y)).toBeLessThan(1e-3);
    }
  });

  it('reports a record that folds, and one beyond the bounds', () => {
    const tight: DeformOperator = {
      brush: 'push',
      footprint: { kind: 'capsule', a: at(-100, 0), b: at(100, 0) },
      reach: 10,
      amount: 2,
      source: { kind: 'test', ref: 9 },
    };
    const [r] = recordCheck(new DeformField(R, [tight]));
    expect(r!.folds).toBe(true);
    expect(r!.problem).toMatch(/folds/);
    const fold = foldingCheck(new DeformField(R, [tight]), { step: 0.5 });
    expect(fold.folds).toBeGreaterThan(0);
    expect(fold.worst.det).toBeLessThanOrEqual(0);
    // A pull beyond its limit round a tight bend: outside the bounds, found on the raster.
    const pts: number[] = [];
    for (let k = 0; k <= 24; k++) {
      const a = (k / 24) * Math.PI;
      const p = at(15 * Math.sin(a), -15 * Math.cos(a));
      pts.push(p.x, p.y, p.z);
    }
    const bend: DeformOperator = {
      brush: 'pull',
      footprint: { kind: 'spline', points: Float64Array.from(pts) },
      reach: 60,
      amount: 13,
      source: { kind: 'test', ref: 10 },
    };
    const [b] = recordCheck(new DeformField(R, [bend]), 1);
    expect(b!.ok).toBe(false);
    expect(b!.folds).toBe(false);
    // Within its limits, a straight push is fine.
    const ok = recordCheck(new DeformField(R, [{ ...tight, reach: 40, amount: 2.5 }]));
    expect(ok[0]!.ok).toBe(true);
  });

  it('keeps the stress set of every brush at its bounds, overlapping, from folding', () => {
    const set = deformStressSet(C, R);
    const field = new DeformField(R, set.ops, set.pins);
    for (const r of recordCheck(field)) {
      expect(r.folds, r.problem).toBe(false);
      expect(greatestMove(field.ops[r.index]!)).toBeLessThanOrEqual(DEFORM.maxMove + 1e-9);
    }
    const fold = foldingCheck(field, { step: 2 });
    expect(fold.triangles).toBeGreaterThan(10_000);
    expect(fold.folds).toBe(0);
  });
});

describe('baked deformation pages (WP-2.101b)', () => {
  const { east, north } = localFrame(C);
  /** The direction `e` m east and `n` m north of C on its tangent plane, as a page reads it. */
  const pt = (e: number, n: number) => {
    const up = Math.sqrt(R * R - e * e - n * n) - R;
    return C.clone().scale(R).addScaled(east, e).addScaled(north, n).addScaled(C, up).normalize();
  };

  it('bakes a flow and inverts it: the source of where ground flowed to is where it stood', () => {
    // A uniform shift of 10 m east inside a bump: the ground at y flows to Φ(y).
    const v = (e: number, n: number): [number, number] => {
      const r2 = (e * e + n * n) / 300 ** 2;
      return r2 >= 1 ? [0, 0] : [10 * (1 - r2) ** 2, 0];
    };
    const page = bakePage(C, 320, v, { spacing: 8 });
    expect(page.residual).toBeLessThan(1e-3);
    expect(page.maxMove).toBeGreaterThan(8);
    expect(page.maxMove).toBeLessThan(10.01);
    const f = new DeformField(R, [pageOperator(page)]);
    // Flow a point by small Euler steps and read its source back.
    for (const [e0, n0] of [
      [0, 0],
      [-100, 40],
      [150, -120],
    ] as const) {
      let e = e0;
      let n = n0;
      for (let k = 0; k < 4000; k++) {
        const [a, b] = v(e, n);
        e += a / 4000;
        n += b / 4000;
      }
      const s = f.source(pt(e, n));
      // Bilinear at 8 m between the nodes: within a few centimeters.
      expect(dist(s, pt(e0, n0))).toBeLessThan(0.05);
    }
    // Off the grid nothing moves.
    expect(dist(f.source(pt(400, 0)), pt(400, 0))).toBeLessThan(1e-9);
  });

  it('refuses a page whose field does not end inside it', () => {
    expect(() => bakePage(C, 100, () => [1, 0])).toThrow(/border/);
  });

  it('checks a page on a raster, and finds one that folds', () => {
    const good = new DeformField(R, [pageOperator(stressPage(C))]);
    const [r] = recordCheck(good);
    expect(r!.brush).toBe('page');
    expect(r!.ok, r!.problem).toBe(true);
    expect(greatestMove(good.ops[0]!)).toBeGreaterThan(15);
    expect(greatestMove(good.ops[0]!)).toBeLessThanOrEqual(DEFORM.maxMove);
    // A shear too steep for its width: the flow overturns the ground.
    const steep = bakePage(
      C,
      200,
      (e, n) => {
        const r2 = (e * e + n * n) / 180 ** 2;
        return r2 >= 1 ? [0, 0] : [40 * (1 - r2) ** 2 * Math.sin(n / 8), 0];
      },
      { iterations: 50 },
    );
    const bad = new DeformField(R, [pageOperator(steep)]);
    expect(recordCheck(bad, 2)[0]!.ok).toBe(false);
    expect(foldingCheck(bad, { step: 2 }).outside).toBeGreaterThan(0);
  });

  it('keeps the stress set with its page from folding', () => {
    const set = deformStressSet(C, R);
    expect(set.ops.some((o) => o.brush === 'page')).toBe(true);
    const field = new DeformField(R, set.ops, set.pins);
    const page = recordCheck(field).find((r) => r.brush === 'page')!;
    expect(page.folds, page.problem).toBe(false);
    const fold = foldingCheck(field, { step: 4 });
    expect(fold.folds).toBe(0);
    expect(fold.jMin).toBeGreaterThan(0.25);
  });
});
