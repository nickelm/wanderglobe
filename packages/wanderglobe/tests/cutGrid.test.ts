import { describe, expect, it } from 'vitest';
import { cubeFaceUvToDirection } from '../src/core/coords';
import type { CubeFace } from '../src/core/coords';
import {
  CUT_EDGE,
  CUT_VALUES,
  CUT_VERTEX_WORDS,
  CUT_VERTICES,
  cutIndex,
  cutLocal,
  cutLocalWgsl,
  cutLocalNear,
  faceFrames,
  octDecode12,
  octEncode12,
  packCutNormals,
  packCutVertex,
  packSlopeGap,
  seamTable,
  unpackCutNormals,
  unpackCutVertex,
  unpackSlopeGap,
} from '../src/render/common/terrain/cutGrid';
import { rng } from '../src/core/rng';
import { Vec3d } from '../src/core/vec3d';

const R = 500_000;
const f32 = Math.fround;

describe('the shared grid', () => {
  it('maps every point on a face edge onto the face across it', () => {
    const seam = seamTable();
    for (let f = 0; f < 6; f++) {
      for (let e = 0; e < 4; e++) {
        const [g, ou, su, ov, sv] = seam.slice((f * 4 + e) * 6, (f * 4 + e) * 6 + 5) as number[];
        expect(g).not.toBe(f);
        for (const t of [0, 0.125, 0.5, 0.875, 1]) {
          const [u, v] = e === 0 ? [t, 0] : e === 1 ? [t, 1] : e === 2 ? [0, t] : [1, t];
          const a = cubeFaceUvToDirection(f as CubeFace, u, v);
          const b = cubeFaceUvToDirection(g! as CubeFace, ou! + su! * t, ov! + sv! * t);
          expect(a.distanceTo(b)).toBeLessThan(1e-12);
        }
      }
    }
  });

  it("offsets a vertex from its face's anchor to a micrometer in float32 near the eye", () => {
    // A level-12 vertex 50 m from an anchor near the eye, and one 30 km away.
    const n = 64 * 2 ** 12;
    const [ua, va] = [f32(0.3141), f32(0.6273)];
    const anchor = cubeFaceUvToDirection(2, ua, va).scale(R);
    for (const [di, dj] of [
      [3, -2],
      [120, 77],
      [-600, 410],
    ]) {
      const gx = Math.round(ua * n) + di;
      const gy = Math.round(va * n) + dj;
      const exact = cubeFaceUvToDirection(2, gx / n, gy / n)
        .scale(R)
        .sub(anchor);
      const single = cutLocal(2, gx / n, gy / n, ua, va, R, f32);
      // Relative to the offset itself, as precise as float32 allows, not to the planet's radius.
      expect(single.distanceTo(exact)).toBeLessThan(2e-6 * exact.length() + 1e-6);
      expect(cutLocal(2, gx / n, gy / n, ua, va, R).distanceTo(exact)).toBeLessThan(1e-7);
    }
  });

  it("takes no builtin sine for that offset, whose error at small angles is a card's own", () => {
    // 1.5e-7 on the card of D-432: 8 cm of every vertex, another 8 cm at each step of the eye.
    expect(cutLocalWgsl(R)).not.toMatch(/\bsin\(/);
    // The series in its place holds over a whole face.
    const exact = cubeFaceUvToDirection(2, 1, 0.02).sub(cubeFaceUvToDirection(2, 0, 0.9));
    expect(cutLocal(2, 1, 0.02, 0, 0.9, 1).distanceTo(exact)).toBeLessThan(2e-7);
  });

  it('offsets a vertex from a lattice anchor to a micrometer in float32 through the tangent addition', () => {
    // The detail kernel's form (D-432): the same vertices, all within a lattice cell of the
    // anchor (about 3 km) and a stencil step, where the tangent addition replaces the sine.
    const n = 64 * 2 ** 12;
    const [ua, va] = [f32(0.3141), f32(0.6273)];
    const anchor = cubeFaceUvToDirection(2, ua, va).scale(R);
    for (const [di, dj] of [
      [3, -2],
      [120, 77],
      [-600, 410],
    ]) {
      const gx = Math.round(ua * n) + di;
      const gy = Math.round(va * n) + dj;
      const exact = cubeFaceUvToDirection(2, gx / n, gy / n)
        .scale(R)
        .sub(anchor);
      const single = cutLocalNear(2, gx / n, gy / n, ua, va, R, f32);
      // Relative to the offset itself, as precise as float32 allows, not to the planet's radius.
      expect(single.distanceTo(exact)).toBeLessThan(2e-6 * exact.length() + 1e-6);
      expect(cutLocalNear(2, gx / n, gy / n, ua, va, R).distanceTo(exact)).toBeLessThan(1e-7);
    }
  });

  it('puts each face anchor on the sphere at float32 face coordinates', () => {
    const eye = cubeFaceUvToDirection(4, 0.27, 0.81).scale(R + 1200);
    const frames = faceFrames(eye, R, 4096);
    expect(frames).toHaveLength(6);
    const own = frames[4]!;
    expect(own.u).toBe(f32(own.u));
    expect(own.rel.length()).toBeLessThan(1300);
    const back = cubeFaceUvToDirection(4, own.u, own.v).scale(R);
    expect(back.clone().sub(eye).distanceTo(own.rel)).toBeLessThan(1e-9);
    // The far face's anchor is its center.
    expect([frames[5]!.u, frames[5]!.v]).toEqual([0.5, 0.5]);
    for (const fr of frames)
      for (const k of ['x', 'y', 'z'] as const) expect(fr.wrap[k]).toBeGreaterThanOrEqual(0);
  });

  it('draws the grid counterclockwise from outside, two triangles per quad', () => {
    const idx = cutIndex();
    expect(idx.length).toBe((CUT_EDGE - 1) ** 2 * 6);
    expect(Math.max(...idx)).toBe(CUT_VERTICES - 1);
    // On face 4 (+Z, u along +X, v along +Y), counterclockwise seen from +Z.
    const p = (k: number) =>
      cubeFaceUvToDirection(4, (k % CUT_EDGE) / 64, Math.floor(k / CUT_EDGE) / 64);
    for (let t = 0; t < idx.length; t += 6 * 97) {
      const [a, b, c] = [p(idx[t]!), p(idx[t + 1]!), p(idx[t + 2]!)];
      const n = b.clone().sub(a).cross(c.clone().sub(a));
      expect(n.dot(a)).toBeGreaterThan(0);
    }
  });

  it('keeps a smooth normal to a few hundredths of a degree in 12-bit octahedral coordinates', () => {
    const r = rng('test', 'oct');
    let worst = 0;
    for (let k = 0; k < 20000; k++) {
      const n = new Vec3d(
        r.nextFloat() * 2 - 1,
        r.nextFloat() * 2 - 1,
        r.nextFloat() * 2 - 1,
      ).normalize();
      const [a, b] = octEncode12(n.x, n.y, n.z);
      expect(a).toBeGreaterThanOrEqual(0);
      expect(b).toBeLessThanOrEqual(4095);
      worst = Math.max(worst, Math.acos(Math.min(1, octDecode12(a, b).dot(n))));
    }
    expect((worst * 180) / Math.PI).toBeLessThan(0.06);
  });

  it("packs the two normals beside the canopy's edge without disturbing a value", () => {
    const values = Array.from({ length: CUT_VALUES }, (_, k) => 0.25 * k - 1.5);
    const words = new Uint32Array(CUT_VERTEX_WORDS);
    packCutVertex(values, words, 0);
    const own = new Vec3d(0.3, 0.9, -0.2).normalize();
    const parent = new Vec3d(-0.6, 0.1, -0.7).normalize();
    packCutNormals([own.x, own.y, own.z], [parent.x, parent.y, parent.z], words, 0);
    expect(Array.from(unpackCutVertex(words, 0))).toEqual(
      Array.from(unpackCutVertex(packWithout(values), 0)),
    );
    const [a, b] = unpackCutNormals(words, 0);
    expect(a.dot(own)).toBeGreaterThan(Math.cos(0.001));
    expect(b.dot(parent)).toBeGreaterThan(Math.cos(0.001));
  });
});

describe("the slot's slope (WP-2.15a)", () => {
  it("packs the parent's change beside the color without disturbing it", () => {
    const values = Array.from({ length: CUT_VALUES }, (_, k) => (k === 9 ? 0 : 0.25 * k - 1.5));
    const words = new Uint32Array(CUT_VERTEX_WORDS);
    for (const [a, b] of [
      [0, 0],
      [0.46, -0.31],
      [-1.9, 1.3],
      [-5, 5],
    ] as const) {
      packCutVertex(values, words, 0);
      packSlopeGap(a, b, words, 0);
      const got = unpackSlopeGap(words, 0);
      expect(Math.abs(got[0] - Math.max(-2, a))).toBeLessThan(0.008);
      expect(Math.abs(got[1] - Math.min(2, b))).toBeLessThan(0.008);
      expect(unpackCutVertex(words, 0)[10]).toBe(1);
    }
  });
});

function packWithout(values: number[]): Uint32Array {
  const words = new Uint32Array(CUT_VERTEX_WORDS);
  packCutVertex(values, words, 0);
  return words;
}
