import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import {
  archProfile,
  ChordCutter,
  FieldCutter,
  profileSdf,
  ShaftCutter,
  slopeCutter,
} from '../src/world/edits/cutters';
import {
  decodeSeams,
  encodeSeams,
  SEAM,
  seamEdgeStray,
  seamFromTrace,
  seamLoops,
  seamPoint,
  traceSeam,
} from '../src/world/edits/seams';
import type { SeamHeight } from '../src/world/edits/seams';
import { archHeight } from '../src/world/edits/openings';
import { localFrame } from '../src/world/edits/frame';
import { seamDebugLines } from '../src/world/networks/editsDebug';

const R = 500_000;
/** Unit direction `x` m east and `y` m north of lat 0, lon 0 (+Z). */
const at = (x: number, y: number) => new Vec3d(x / R, y / R, 1).normalize();
/** East and north offsets (m) of a unit direction, on the tangent plane at +Z. */
const plan = (d: Readonly<Vec3d>) => ({ x: (d.x / d.z) * R, y: (d.y / d.z) * R });
const HW = 4.5;
const SPRING = 3.2;
const FLOOR = 100;
/** A straight bore north from the face at the origin, 40 m long, on a level floor. */
const bore = () =>
  new ChordCutter(
    [0, 8, 16, 24, 32, 40].map((y) => at(0, y).scale(R + FLOOR)),
    archProfile(HW, SPRING),
  );
/** Level ground at the floor before the face, rising 1 : 1 into the hill behind it. */
const ramp: SeamHeight = (d) => FLOOR + Math.max(0, plan(d).y);

describe('the profile', () => {
  it('is negative inside, zero on the arch, and a distance', () => {
    const pr = archProfile(HW, SPRING);
    expect(profileSdf(pr, 0, 1)).toBeLessThan(0);
    expect(profileSdf(pr, 0, -1.5)).toBeCloseTo(0.5, 9);
    expect(profileSdf(pr, 5.5, 1)).toBeCloseTo(1, 9);
    for (const u of [0, 1, 2.5, 4, 4.4]) {
      const top = archHeight(HW, SPRING, u);
      expect(Math.abs(profileSdf(pr, u, top))).toBeLessThan(1e-6);
      expect(profileSdf(pr, u, top - 0.01)).toBeLessThan(0);
      expect(profileSdf(pr, u, top + 0.01)).toBeGreaterThan(0);
    }
    // A distance: no steeper than 1 between near points.
    for (let k = 0; k < 200; k++) {
      const u = -6 + (12 * k) / 200;
      const v = -2 + (10 * ((k * 37) % 200)) / 200;
      const a = profileSdf(pr, u, v);
      const b = profileSdf(pr, u + 0.01, v + 0.01);
      expect(Math.abs(a - b)).toBeLessThanOrEqual(Math.SQRT2 * 0.01 + 1e-9);
    }
  });
});

describe('the bore cutter', () => {
  it('is the profile behind the face, capped at it', () => {
    const c = bore();
    const p = (x: number, y: number, v: number) => at(x, y).scale(R + FLOOR + v);
    expect(c.sdf(p(0, 10, 2))).toBeLessThan(0);
    expect(c.sdf(p(0, -0.5, 2))).toBeCloseTo(0.5, 3);
    expect(Math.abs(c.sdf(p(HW, 10, 1)))).toBeLessThan(1e-3);
    expect(c.sdf(p(0, 10, SPRING + 2.8 + 0.2))).toBeCloseTo(0.2, 3);
    // Open past its last point.
    expect(c.sdf(p(0, 60, 2))).toBeLessThan(0);
  });

  it('is continuous across the joints on a graded bend', () => {
    // An arc of 40 m radius in chords of 8 m, the floor climbing 10%: the sweep neither steps
    // nor gaps at the joints — no steeper than 1 between near points anywhere round it.
    const pts: Vec3d[] = [];
    for (let k = 0; k <= 8; k++) {
      const a = (k * 8) / 40;
      pts.push(at(40 - 40 * Math.cos(a), 40 * Math.sin(a)).scale(R + FLOOR + 0.1 * k * 8));
    }
    const c = new ChordCutter(pts, archProfile(HW, SPRING), true);
    for (const off of [-HW - 0.5, -HW + 0.2, 0, HW - 0.2, HW + 0.5])
      for (const v of [0.5, 3, 5.5]) {
        let prev: Vec3d | null = null;
        let dPrev = 0;
        for (let k = 1; k < 600; k++) {
          const a = (k / 600) * (56 / 40);
          const rad = 40 - off;
          const q = at(40 - rad * Math.cos(a), rad * Math.sin(a)).scale(
            R + FLOOR + 0.1 * 40 * a + v,
          );
          const d = c.sdf(q);
          if (prev)
            expect(Math.abs(d - dPrev)).toBeLessThanOrEqual(q.distanceTo(prev) * 1.02 + 1e-6);
          prev = q;
          dPrev = d;
        }
      }
  });
});

describe('a seam', () => {
  it('closes round a mouth on a 1 : 1 slope, on the surface and the cutter', () => {
    const c = bore();
    const start = { dir: at(0, 0.5), axis: new Vec3d(0, 1, 0) };
    const tr = traceSeam(c, ramp, start, R)!;
    expect(tr).not.toBeNull();
    expect(tr.closed).toBe(true);
    expect(tr.loops).toHaveLength(1);
    const loop = tr.loops[0]!;
    let area = 0;
    for (let k = 0; k < loop.length; k++) {
      const p = loop[k]!;
      const q = loop[(k + 1) % loop.length]!;
      // On the surface and the cutter's zero set.
      const d = p.clone().normalize();
      expect(Math.abs(p.length() - R - ramp(d))).toBeLessThan(1e-6);
      expect(Math.abs(c.sdf(p))).toBeLessThan(1.5e-3);
      expect(p.distanceTo(q)).toBeLessThanOrEqual(SEAM.spacing + 1e-6);
      const a = plan(d);
      const b = plan(q.clone().normalize());
      area += a.x * b.y - b.x * a.y;
    }
    // Clockwise seen from above (the terrain on the left), and as large as the profile's
    // section between the face and where the slope clears it.
    area /= 2;
    expect(area).toBeLessThan(0);
    const expected = 2 * HW * SPRING + (Math.PI / 2) * HW * 2.8;
    expect(Math.abs(-area - expected) / expected).toBeLessThan(0.01);
    // The sill's corners kept.
    for (const x of [-HW, HW]) {
      const near = Math.min(
        ...loop.map((p) => {
          const q = plan(p.clone().normalize());
          return Math.hypot(q.x - x, q.y);
        }),
      );
      expect(near).toBeLessThan(0.02);
    }
    expect(seamEdgeStray(c, ramp, start, R, tr.loops)).toBeLessThanOrEqual(SEAM.deviation);
  });

  it('is deterministic and survives storage', () => {
    const c = bore();
    const start = { dir: at(0, 0.5), axis: new Vec3d(0, 1, 0) };
    const a = seamFromTrace(traceSeam(c, ramp, start, R)!, 7, { kind: 'tunnel', ref: 3 });
    const b = seamFromTrace(traceSeam(c, ramp, start, R)!, 7, { kind: 'tunnel', ref: 3 });
    expect(Array.from(a.vertices)).toEqual(Array.from(b.vertices));
    const [d] = decodeSeams(encodeSeams([a, a]).slice(0));
    expect(d!.id).toBe(7);
    expect(d!.owner).toEqual({ kind: 'tunnel', ref: 3 });
    expect(d!.closed).toBe(true);
    expect(d!.levels).toEqual(SEAM.levels);
    expect(Array.from(d!.vertices)).toEqual(Array.from(a.vertices));
    expect(seamLoops(d!)).toEqual([[0, a.vertices.length / 3]]);
    // The float32 offsets round trip within a micrometer.
    for (let k = 0; k < a.vertices.length / 3; k++) {
      const p = seamPoint(d!, k);
      expect(Math.abs(p.length() - R - ramp(p.clone().normalize()))).toBeLessThan(1e-5);
    }
    // The frame is east, north and up at the anchor.
    const { east, north } = localFrame(a.anchor.clone().normalize());
    expect(d!.frame[0].distanceTo(east)).toBeLessThan(1e-15);
    expect(d!.frame[1].distanceTo(north)).toBeLessThan(1e-15);
  });

  it('keeps its spacing up a steep face', () => {
    // The hill rising 5 : 1 behind the face: crossings 0.25 m apart in plan stand 1.25 m apart.
    const steep: SeamHeight = (d) => FLOOR + 5 * Math.max(0, plan(d).y);
    const c = bore();
    const tr = traceSeam(c, steep, { dir: at(0, 0.2), axis: new Vec3d(0, 1, 0) }, R)!;
    expect(tr.closed).toBe(true);
    const loop = tr.loops[0]!;
    for (let k = 0; k < loop.length; k++) {
      expect(loop[k]!.distanceTo(loop[(k + 1) % loop.length]!)).toBeLessThanOrEqual(
        SEAM.spacing + 1e-6,
      );
      expect(Math.abs(c.sdf(loop[k]!))).toBeLessThan(1.5e-3);
    }
  });

  it('draws as debug lines round a point high over the datum', () => {
    const c = bore();
    const start = { dir: at(0, 0.5), axis: new Vec3d(0, 1, 0) };
    const seam = seamFromTrace(traceSeam(c, ramp, start, R)!, 0, { kind: 'tunnel', ref: 0 });
    const lines = seamDebugLines([seam], at(0, 50), 300, R);
    // Two segments a vertex (its edge and its tick), near the anchor.
    expect(lines.positions.length).toBe((seam.vertices.length / 3) * 4 * 3);
    for (const x of lines.positions) expect(Math.abs(x)).toBeLessThan(20);
    expect(seamDebugLines([seam], at(0, 400), 300, R).positions.length).toBe(0);
  });

  it('finds no hole where the hill stands over the crown at the face', () => {
    const cliff: SeamHeight = () => FLOOR + 20;
    expect(traceSeam(bore(), cliff, { dir: at(0, 0.5), axis: new Vec3d(0, 1, 0) }, R)).toBeNull();
  });

  it('keeps an island of ground standing inside the hole apart', () => {
    // A knob 1 m across rising through the floor 3 m in: a second loop, counterclockwise.
    const knob: SeamHeight = (d) => {
      const { x, y } = plan(d);
      return ramp(d) + (Math.hypot(x, y - 2) < 0.6 ? 8 : 0);
    };
    const tr = traceSeam(bore(), knob, { dir: at(0, 0.5), axis: new Vec3d(0, 1, 0) }, R)!;
    expect(tr.loops.length).toBe(2);
    expect(tr.closed).toBe(true);
  });

  it('is a circle round a shaft in level ground', () => {
    const shaft = { kind: 'shaft' as const, at: at(0, 0), floor: 10, top: 80, radius: 3 };
    const c = new ShaftCutter(shaft, R);
    const flat: SeamHeight = () => 50;
    const tr = traceSeam(c, flat, { dir: at(0, 0), axis: new Vec3d(1, 0, 0) }, R)!;
    expect(tr.closed).toBe(true);
    for (const p of tr.loops[0]!) {
      const q = plan(p.clone().normalize());
      expect(Math.abs(Math.hypot(q.x, q.y) - 3)).toBeLessThan(2e-3);
    }
  });

  it('closes round a mouth in a slope and a cave in a hillside', () => {
    const hill: SeamHeight = (d) => 100 + 0.8 * plan(d).y;
    const site = {
      kind: 'slope' as const,
      at: at(0, 2),
      axis: new Vec3d(0, 1, 0),
      floor: 101,
      halfWidth: 2,
      spring: 2,
      depth: 16,
      apron: 2,
    };
    const ts = traceSeam(slopeCutter(site, R), hill, { dir: at(0, 2.5), axis: site.axis }, R)!;
    expect(ts.closed).toBe(true);
    // A cave's field: a capsule into the hill and an ellipsoid chamber behind it.
    const cave = new FieldCutter({
      capsules: [{ a: at(0, 0).scale(R + 102), b: at(0, 12).scale(R + 104), radius: 2.5 }],
      ellipsoids: [
        {
          center: at(0, 16).scale(R + 106),
          axes: [new Vec3d(1, 0, 0), new Vec3d(0, 1, 0), new Vec3d(0, 0, 1)],
          radii: [6, 5, 4],
        },
      ],
      blend: 1.5,
    });
    const tc = traceSeam(cave, hill, { dir: at(0, 2), axis: new Vec3d(0, 1, 0) }, R)!;
    expect(tc.closed).toBe(true);
    for (const p of tc.loops[0]!) expect(Math.abs(cave.sdf(p))).toBeLessThan(1.5e-3);
  });
});
