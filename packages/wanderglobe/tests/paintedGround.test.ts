/**
 * The painted ground's coordinates at planet scale (WP-2.43b, WP-2.44): a paint coordinate is
 * the camera-relative position along the paint frame's axes plus the eye's own coordinates,
 * kept modulo PAINT_PERIOD in float64 on the CPU (`PaintFrame`, D-244), both rounded to float32
 * as the GPU holds them. The frame's third axis is the local up at the camera, carried from eye
 * to eye by parallel transport. A point on the ground must keep its texel, to a small part of
 * one, as the camera moves, far from the planet's center and across the period's wrap; level
 * ground must take the projection along the up unstretched, and a point the geomorph moves up or
 * down must keep its place in it.
 */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import {
  PAINT_PERIOD,
  PaintFrame,
  SECOND_TILES,
  SECOND_TURN,
} from '../src/render/world/terrain/paintedGround';
import { PAINT_MATERIALS, PAINT_SIZE } from '../src/workers/paintKit';
import { PLANET_RADIUS } from '../src/core/units';

const f32 = Math.fround;
const frac = (x: number) => x - Math.floor(x);
/** The shortest distance between two tile coordinates on the wrap, in tiles. */
const wrapGap = (a: number, b: number) => {
  const d = Math.abs(frac(a) - frac(b));
  return Math.min(d, 1 - d);
};
/** The finest texel of the kit (m). */
const TEXEL = Math.min(...PAINT_MATERIALS.map((m) => m.period)) / PAINT_SIZE;

/** The paint coordinates (m) of ground point `g` from `eye` as the shader computes them. */
function shaderCoordinate(frame: PaintFrame, g: Vec3d, eye: Vec3d): [number, number, number] {
  // The camera-relative position reaches the fragment as float32 (the vertex is placed to well
  // under a millimeter: tests/cutGrid.test.ts), the axes and the origin as float32 uniforms.
  const rel = [f32(g.x - eye.x), f32(g.y - eye.y), f32(g.z - eye.z)];
  return [0, 1, 2].map((i) => {
    const a = frame.axes[i]!;
    const d = f32(f32(f32(rel[0]! * f32(a.x)) + f32(rel[1]! * f32(a.y))) + f32(rel[2]! * f32(a.z)));
    return f32(d + f32(frame.base[i]!));
  }) as [number, number, number];
}

/**
 * The largest gap (texels) between two points' coordinates across the up over every tiling of
 * every material. Along the up the shader takes the ground's height, a function of the point.
 */
function texelGap(q: readonly number[], ref: readonly number[]): number {
  let worst = 0;
  for (const m of PAINT_MATERIALS) {
    const texel = m.period / PAINT_SIZE;
    for (let k = 0; k < 2; k++)
      worst = Math.max(worst, (wrapGap(q[k]! / m.period, ref[k]! / m.period) * m.period) / texel);
    // The second tiling (turned, SECOND_TILES tiles across) on the plane across the up.
    const turn = (c: readonly number[], a: number, b: number) => [
      (SECOND_TURN[0][0] * c[a]! + SECOND_TURN[0][1] * c[b]!) / (m.period * SECOND_TILES),
      (SECOND_TURN[1][0] * c[a]! + SECOND_TURN[1][1] * c[b]!) / (m.period * SECOND_TILES),
    ];
    const p = turn(q, 0, 1);
    const r = turn(ref, 0, 1);
    for (let k = 0; k < 2; k++)
      worst = Math.max(worst, (wrapGap(p[k]!, r[k]!) * PAINT_SIZE * SECOND_TILES) / SECOND_TILES);
  }
  return worst;
}

describe('the painted ground at planet scale', () => {
  // A point on the ground far from every axis, and the local frame there.
  const g = new Vec3d(0.61, 0.47, 0.637).normalize().scale(PLANET_RADIUS + 312.7);
  const up = g.clone().normalize();
  const east = new Vec3d(0, 1, 0).cross(up).normalize();
  const north = up.clone().cross(east);
  /** A point `e` m east, `n` m north of `g` and `h` m over the sphere through it. */
  const at = (e: number, n: number, h: number) => {
    const p = g.clone().addScaled(east, e).addScaled(north, n);
    return p.normalize().scale(g.length() + h);
  };
  /** Walks a frame from (e0, n0) to (e1, n1) at height h in steps of `step` m; returns the eye. */
  const walk = (
    frame: PaintFrame,
    from: readonly [number, number],
    to: readonly [number, number],
    h: number,
    step = 0.5,
    ground = g.length(),
  ) => {
    const len = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const n = Math.max(1, Math.ceil(len / step));
    let eye = at(from[0], from[1], h);
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      eye = at(from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, h);
      frame.update(eye, ground);
    }
    return eye;
  };

  it('keeps a point in its texel as the walker moves', () => {
    const frame = new PaintFrame();
    const eye0 = walk(frame, [0, -3], [0, -3], 1.7);
    const ref = shaderCoordinate(frame, g, eye0);
    let worst = 0;
    // A walk of 60 m round the point, at walking height.
    for (const leg of [
      [2.2, -1.5],
      [-12.4, 8.9],
      [20.3, 15.1],
      [-1.1, -2.6],
    ] as const) {
      const eye = walk(frame, [0, -3], leg, 1.7);
      worst = Math.max(worst, texelGap(shaderCoordinate(frame, g, eye), ref));
    }
    // The frame pivots on the ground under the eye: ground at its height creeps by its distance
    // squared over twice the radius times the angle walked, nothing to speak of; the float32
    // coordinates add their rounding.
    expect(worst).toBeLessThan(0.01);
  });

  it('keeps the creep of ground above or below the pivot to its height times the angle', () => {
    // The pivot `h` m over or under the point, a camera flying 470 m: the point creeps by at
    // most h × 470 m / R across the up.
    for (const h of [25, -120, 300]) {
      const frame = new PaintFrame();
      const ground = g.length() + h;
      const eye0 = walk(frame, [0, 0], [0, 0], h, 2, ground);
      const ref = frame.coordinates(g);
      const eye = walk(frame, [0, 0], [371.9, -288.1], h, 2, ground);
      const q = frame.coordinates(g);
      const creep = Math.hypot(
        ...[0, 1].map((k) => {
          const d = Math.abs(q[k]! - ref[k]!) % PAINT_PERIOD;
          return Math.min(d, PAINT_PERIOD - d);
        }),
      );
      const angle = eye.distanceTo(eye0) / PLANET_RADIUS;
      expect(creep).toBeLessThan(Math.abs(h) * angle * 1.05 + 1e-4);
    }
  });

  it('holds float32 precision to a hundredth of a texel out to the paint range', () => {
    const frame = new PaintFrame();
    const eye = walk(frame, [0, 0], [137.5, -61.2], 1.7);
    let worst = 0;
    for (const [e, n] of [
      [0, 0],
      [150, 100],
      [-300, 250],
      [380, -90],
    ] as const) {
      const p = at(e, n, Math.sin(e) * 40);
      worst = Math.max(worst, texelGap(shaderCoordinate(frame, p, eye), frame.coordinates(p)));
    }
    expect(worst).toBeLessThan(0.01);
  });

  it('would swim without the frame: planet coordinates in float32 miss by texels', () => {
    // The same point from planet coordinates held in float32, as a shader without the origin
    // would have them (the eye's float32 position plus the float32 relative position).
    const naive = (eye: Vec3d) => f32(f32(eye.x) + f32(g.x - eye.x));
    let worst = 0;
    for (const eye of [at(0, -3, 1.7), at(-41.3, 27.9, 1.69), at(160.2, -210.5, 2.4)])
      worst = Math.max(worst, Math.abs(naive(eye) - g.x) / TEXEL);
    expect(worst).toBeGreaterThan(1);
  });

  it('projects level ground along the local up, unstretched, and keeps it as the ground moves', () => {
    const frame = new PaintFrame();
    walk(frame, [0, 0], [10, 5], 1.7);
    const [a, b, u] = frame.axes;
    const plane = (p: Vec3d) => [frame.coordinates(p)[0], frame.coordinates(p)[1]] as const;
    // A meter of level ground in any direction, out to the paint's range: a meter on the plane.
    for (const [e, n] of [
      [10, 5],
      [200, 5],
      [10, -380],
      [-250, 260],
    ] as const)
      for (const turn of [0, 1, 2, 3]) {
        const angle = (turn * Math.PI) / 4;
        const p = at(e, n, 0);
        const q = at(e + Math.cos(angle), n + Math.sin(angle), 0);
        const [x0, y0] = plane(p);
        const [x1, y1] = plane(q);
        expect(Math.abs(Math.hypot(x1 - x0, y1 - y0) - p.distanceTo(q))).toBeLessThan(1e-3);
      }
    // The frame is orthonormal and its up the local up.
    expect(Math.abs(a.dot(b)) + Math.abs(a.dot(u)) + Math.abs(b.dot(u))).toBeLessThan(1e-12);
    expect(u.dot(at(10, 5, 1.7).normalize())).toBeGreaterThan(1 - 1e-12);
    // The geomorph moves the ground along its own up: a meter moves a point 100 m away by a
    // thousandth of that on the plane (the up's turn over 100 m), where a world-axis projection
    // slid it by up to 0.7 m.
    const p = at(110, 5, 0);
    const q = at(110, 5, 1);
    const [x0, y0] = plane(p);
    const [x1, y1] = plane(q);
    expect(Math.hypot(x1 - x0, y1 - y0)).toBeLessThan(110 / PLANET_RADIUS + 1e-6);
  });

  it('repeats every tiling with the period, so the wrap never shows', () => {
    for (const m of PAINT_MATERIALS) {
      expect(PAINT_PERIOD % m.period).toBe(0);
      expect(PAINT_PERIOD % (m.period * SECOND_TILES)).toBe(0);
    }
    // Walk until the origin wraps along the first axis, checking the point's texel each step.
    const frame = new PaintFrame();
    let eye = walk(frame, [0, 0], [0, 0], 1.7);
    const ref = shaderCoordinate(frame, g, eye);
    let wrapped = false;
    let worst = 0;
    let last = frame.base[0]!;
    for (let k = 1; k <= 1100 && !wrapped; k++) {
      eye = at(k * 0.5, 0, 1.7);
      frame.update(eye, g.length());
      if (Math.abs(frame.base[0]! - last) > PAINT_PERIOD / 2) wrapped = true;
      last = frame.base[0]!;
      worst = Math.max(worst, texelGap(shaderCoordinate(frame, g, eye), ref));
    }
    expect(wrapped).toBe(true);
    // Up to 550 m from the point: its creep by the curvature, a few hundredths of a texel.
    expect(worst).toBeLessThan(0.05);
  });

  it('starts afresh after a jump, the same for the same eye', () => {
    const a = new PaintFrame();
    const b = new PaintFrame();
    a.update(at(5000, 0, 2));
    a.update(at(0, 0, 1.7));
    b.update(at(-30000, 0, 2));
    b.update(at(0, 0, 1.7));
    expect(a.coordinates(g)).not.toEqual(b.coordinates(g));
    const c = new PaintFrame();
    c.update(at(0, 0, 1.7));
    b.update(at(30000, 0, 2));
    b.update(at(0, 0, 1.7));
    expect(b.coordinates(g)).toEqual(c.coordinates(g));
  });
});
