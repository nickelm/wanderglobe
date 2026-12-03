/**
 * The painted ground's coordinates at planet scale (WP-2.43b): the paint coordinate is the
 * camera-relative position plus the eye modulo PAINT_PERIOD (float64 on the CPU), both rounded
 * to float32 as the GPU holds them. A point on the ground must keep its texel, to a small part
 * of one, however the camera moves, far from the planet's center and across the period's wrap.
 */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import {
  PAINT_PERIOD,
  paintOrigin,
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

/** The paint coordinate (m) of ground point `g` seen from `eye`, as the shader computes it. */
function shaderCoordinate(g: Vec3d, eye: Vec3d): [number, number, number] {
  const o = paintOrigin(eye);
  // The camera-relative position reaches the fragment as float32 (the vertex is placed to well
  // under a millimeter: tests/cutGrid.test.ts), the origin as a float32 uniform.
  const rel = [f32(g.x - eye.x), f32(g.y - eye.y), f32(g.z - eye.z)];
  const org = [f32(o.x), f32(o.y), f32(o.z)];
  return [f32(rel[0]! + org[0]!), f32(rel[1]! + org[1]!), f32(rel[2]! + org[2]!)];
}

describe('the painted ground at planet scale', () => {
  // A point on the ground far from every axis, and eyes near it.
  const g = new Vec3d(0.61, 0.47, 0.637).normalize().scale(PLANET_RADIUS + 312.7);
  const up = g.clone().normalize();
  const east = new Vec3d(0, 1, 0).cross(up).normalize();
  const north = up.clone().cross(east);
  const eyeAt = (e: number, n: number, h: number) =>
    g.clone().addScaled(east, e).addScaled(north, n).addScaled(up, h);
  const eyes = [
    eyeAt(0, -3, 1.7),
    eyeAt(0.37, -2.2, 1.71),
    eyeAt(-41.3, 27.9, 1.69),
    eyeAt(160.2, -210.5, 2.4),
    eyeAt(-371.9, 288.1, 25),
  ];

  it('keeps a point in its texel, within a hundredth of one, as the camera moves', () => {
    let worst = 0;
    for (const m of PAINT_MATERIALS) {
      const texel = m.period / PAINT_SIZE;
      const ref = shaderCoordinate(g, eyes[0]!);
      for (const eye of eyes.slice(1)) {
        const q = shaderCoordinate(g, eye);
        for (let k = 0; k < 3; k++) {
          // The first tiling, and the second (turned, SECOND_TILES tiles across).
          worst = Math.max(
            worst,
            (wrapGap(q[k]! / m.period, ref[k]! / m.period) * m.period) / texel,
          );
        }
        const turn = (c: [number, number, number], a: number, b: number) =>
          [
            (SECOND_TURN[0][0] * c[a]! + SECOND_TURN[0][1] * c[b]!) / (m.period * SECOND_TILES),
            (SECOND_TURN[1][0] * c[a]! + SECOND_TURN[1][1] * c[b]!) / (m.period * SECOND_TILES),
          ] as const;
        for (const [a, b] of [
          [1, 2],
          [0, 2],
          [0, 1],
        ] as const) {
          const p = turn(q, a, b);
          const r = turn(ref, a, b);
          for (let k = 0; k < 2; k++)
            worst = Math.max(
              worst,
              (wrapGap(p[k]!, r[k]!) * m.period * SECOND_TILES) / (texel * SECOND_TILES),
            );
        }
      }
    }
    expect(worst).toBeLessThan(0.01);
  });

  it('would swim without the origin: planet coordinates in float32 miss by texels', () => {
    // The same point from planet coordinates held in float32, as a shader without the origin
    // would have them (the eye's float32 position plus the float32 relative position).
    const texel = 4 / PAINT_SIZE;
    const naive = (eye: Vec3d) => f32(f32(eye.x) + f32(g.x - eye.x));
    let worst = 0;
    for (const eye of eyes) worst = Math.max(worst, Math.abs(naive(eye) - g.x) / texel);
    expect(worst).toBeGreaterThan(1);
  });

  it('repeats every tiling with the period, so the wrap of the eye never shows', () => {
    for (const m of PAINT_MATERIALS) {
      expect(PAINT_PERIOD % m.period).toBe(0);
      expect(PAINT_PERIOD % (m.period * SECOND_TILES)).toBe(0);
    }
    // An eye on either side of a multiple of the period along x: the origin jumps by it.
    const base = Math.ceil(g.x / PAINT_PERIOD) * PAINT_PERIOD - g.x;
    const a = shaderCoordinate(g, g.clone().add(new Vec3d(base - 0.4, 0, 0)));
    const b = shaderCoordinate(g, g.clone().add(new Vec3d(base + 0.4, 0, 0)));
    expect(Math.abs(Math.abs(a[0] - b[0]) - PAINT_PERIOD)).toBeLessThan(1e-3);
    for (const m of PAINT_MATERIALS)
      expect((wrapGap(a[0] / m.period, b[0] / m.period) * PAINT_SIZE) / 1).toBeLessThan(0.01);
  });
});
