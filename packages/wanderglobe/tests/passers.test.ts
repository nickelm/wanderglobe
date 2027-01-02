/**
 * Plants that give way (WP-2.228b), without a GPU: the bend's CPU twin (`bentPoint`) moves no root
 * and nothing out of reach, goes over without a step, keeps a stalk as long as it was and takes it
 * out of who passes; the passers' wake brings plants back in about a second, a standing figure lets
 * them rest, and the eight nearest are kept without a jump.
 */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import {
  bentPoint,
  PASSER_FLOATS,
  Passers,
  PASSERS,
  pushAt,
  reachOf,
} from '../src/render/world/ground/passers';
import type { Passer } from '../src/render/world/ground/passers';

type P3 = readonly [number, number, number];
const UP: P3 = [0, 1, 0];
/** Planet-centered place of a plain's (x, y up, z); the eye is the plain's middle. */
const R = 500_000;
const eye = new Vec3d(0, R, 0);
const at = (x: number, z: number, y = 0) => new Vec3d(x, R + y, z);
const walker = (x: number, z: number, y = 0): Passer => ({
  id: 'walker',
  feet: at(x, z, y),
  radius: 0.35,
  height: 1.8,
});
const REACH = reachOf(0.35);
const DT = 1 / 60;

/** Walks from (0, −8) at `speed` m/s along +z to the middle, or stands there. */
function passing(speed = 0): Passers {
  const p = new Passers();
  if (speed === 0) {
    p.set([walker(0, 0)]);
    p.update(eye, DT);
    return p;
  }
  const n = Math.ceil(8 / (speed * DT));
  for (let k = n; k >= 0; k--) {
    p.set([walker(0, -k * speed * DT)]);
    p.update(eye, DT);
  }
  return p;
}
const len = (a: P3, b: P3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const stalk = (x: number, z: number, height = 0.6) => ({
  foot: [x, 0, z] as P3,
  up: UP,
  height,
  flex: 1,
});
const tip = (p: Passers, x: number, z: number, height = 0.6) =>
  bentPoint(p, [x, height, z], stalk(x, z, height));

describe('the bend', () => {
  it('takes the fronds of the ferns round a figure out of its body', () => {
    // Points along arching fronds of ferns whose feet stand 0.3 to 1.5 m off, in the body's core.
    const inBody = (q: P3) => Math.hypot(q[0], q[2]) < 0.2 && q[1] > 0.05 && q[1] < 1.8;
    const through = (p: Passers, height: number) => {
      let before = 0;
      let after = 0;
      for (let d = 0.3; d <= 1.5; d += 0.1) {
        for (let a = 0; a < 12; a++) {
          const [fx, fz] = [Math.cos((a * Math.PI) / 6) * d, Math.sin((a * Math.PI) / 6) * d];
          const plant = { ...stalk(fx, fz, height), flex: 1 };
          for (let f = 0; f < 17; f++) {
            const turn = (f * 2 * Math.PI) / 17;
            for (let t = 0.1; t <= 1; t += 0.05) {
              const out = height * 1.1 * t ** 1.5;
              const q: P3 = [
                fx + Math.cos(turn) * out,
                height * t * (1.5 - 0.6 * t),
                fz + Math.sin(turn) * out,
              ];
              if (inBody(q)) before++;
              if (inBody(bentPoint(p, q, plant))) after++;
            }
          }
        }
      }
      return after / before;
    };
    for (const height of [0.6, 1.3]) {
      expect(through(passing(), height)).toBeLessThan(0.05);
      expect(through(passing(1.4), height)).toBeLessThan(0.15);
      // At a run plants lie forward under the runner, and some cross the legs for a moment.
      expect(through(passing(4), height)).toBeLessThan(0.45);
    }
  });

  it('leaves the root, all beyond the reach, and everything where nobody is', () => {
    const p = passing();
    expect(len(bentPoint(p, [0.2, 0, 0.1], stalk(0.2, 0.1)), [0.2, 0, 0.1])).toBeLessThan(1e-6);
    for (const a of [0, 1, 2.5, 4]) {
      const [x, z] = [Math.cos(a) * (REACH + 0.01), Math.sin(a) * (REACH + 0.01)];
      expect(tip(p, x, z)).toEqual([x, 0.6, z]);
    }
    // Over the head, and under the feet of one who jumps.
    expect(bentPoint(p, [0.3, 2.3, 0], stalk(0.3, 0, 2.3))).toEqual([0.3, 2.3, 0]);
    const high = new Passers();
    high.set([walker(0, 0, 1.8)]);
    high.update(eye, DT);
    expect(tip(high, 0.3, 0)).toEqual([0.3, 0.6, 0]);
    expect(tip(new Passers(), 0.3, 0)).toEqual([0.3, 0.6, 0]);
    p.enabled = false;
    p.update(eye, DT);
    expect([p.count, p.near.radius]).toEqual([0, 0]);
  });

  it('takes a stalk out of who stands by it, away and down, and keeps its length', () => {
    for (const speed of [0, 1.4, 6]) {
      const p = passing(speed);
      for (const height of [0.4, 0.8, 1.2])
        for (let a = 0; a < 6.28; a += 0.4)
          for (const d of [0.05, 0.25, 0.5, 0.9]) {
            const [x, z] = [Math.cos(a) * d, Math.sin(a) * d];
            const plant = stalk(x, z, height);
            let long = 0;
            let was = plant.foot;
            for (let k = 1; k <= 40; k++) {
              const q = bentPoint(p, [x, (height * k) / 40, z], plant);
              long += len(q, was);
              was = q;
            }
            expect(long / height).toBeGreaterThan(0.94);
            expect(long / height).toBeLessThan(1.05);
            expect(was[1]).toBeLessThan(height);
            expect(was[1]).toBeGreaterThan(0.2 * height);
            if (speed === 0 && d > 0.3) expect(Math.hypot(was[0], was[2])).toBeGreaterThan(d);
          }
      // Right under the figure a stalk lies the way it goes.
      if (speed > 0) expect(tip(p, 0, 0)[2]).toBeGreaterThan(0.25);
    }
  });

  it('shoves a frond that points at the figure home, and none into the ground', () => {
    const p = passing();
    for (const rise of [0.1, 0.3, 0.6]) {
      const foot: P3 = [0.9, 0, 0];
      const q = bentPoint(p, [0.25, rise, 0], { foot, up: UP, height: 0.7, flex: 1 });
      // A low frond goes down, a high one up and over; either way its tip leaves the figure.
      if (rise < 0.2) expect(q[1]).toBeLessThan(0.75 * rise);
      expect(q[1]).toBeGreaterThan(0.1 * rise);
      expect(q[0]).toBeGreaterThan(0.36);
      expect(len(q, foot)).toBeLessThan(1.02 * Math.hypot(0.65, rise));
    }
  });

  it('goes over without a step, in place and in time', () => {
    const p = passing(6);
    // A centimeter on, a stalk's tip moves by centimeters, across the wake and along it.
    let most = 0;
    for (let x = -2; x < 2; x += 0.01)
      for (const z of [-4, -2.5, -1.2, -0.2, 0, 0.1, 0.7]) {
        most = Math.max(most, len(tip(p, x, z), tip(p, x + 0.01, z)));
        most = Math.max(most, len(tip(p, z, x), tip(p, z, x + 0.01)));
      }
    expect(most).toBeLessThan(0.12);
    // As it slows and stops, no tip goes faster than the figure did.
    let fastest = 0;
    const places = [-3, -1.5, -0.6, 0.2, 0.8].flatMap((z) => [-0.6, 0.1, 0.5].map((x) => [x, z]));
    let was = places.map(([x, z]) => tip(p, x!, z!));
    for (let k = 0; k < 240; k++) {
      p.update(eye, DT);
      const now = places.map(([x, z]) => tip(p, x!, z!));
      now.forEach((q, i) => (fastest = Math.max(fastest, len(q, was[i]!) / DT)));
      was = now;
    }
    expect(fastest).toBeLessThan(6);
  });
});

describe('the passers', () => {
  it('let plants come back in half a second to a second and a half', () => {
    for (const speed of [1.4, 3, 6]) {
      const p = passing(speed);
      const bent = () => len(tip(p, 0.3, 0), [0.3, 0.6, 0]);
      const full = bent();
      expect(full).toBeGreaterThan(0.3);
      let half = 0;
      let back = 0;
      for (let k = 1; k < 200 && !back; k++) {
        p.set([walker(0, k * speed * DT)]);
        p.update(eye, DT);
        if (!half && bent() < full / 2) half = k * DT;
        if (bent() < 0.01) back = k * DT;
      }
      expect(half).toBeGreaterThan(0.15);
      expect(back).toBeGreaterThan(0.45);
      expect(back).toBeLessThan(1.5);
    }
  });

  it('let plants rest round a figure that stands', () => {
    const p = passing(1.4);
    for (let k = 0; k < 600; k++) p.update(eye, DT);
    const before = [...p.data];
    p.update(eye, DT);
    const off = Math.max(...before.map((v, i) => Math.abs(v - p.data[i]!)));
    expect(off).toBeLessThan(1e-6);
  });

  it('push nothing after one is set down far away', () => {
    const p = passing(6);
    p.set([walker(20, 20)]);
    p.update(eye, DT);
    expect(Math.hypot(...p.data.subarray(4, 7))).toBeLessThan(1e-3);
    expect(pushAt(p, [10, 0.5, 10], UP).press).toBe(0);
  });

  it('are the nearest eight, and come and go by degrees', () => {
    const p = new Passers();
    const crowd = Array.from({ length: 12 }, (_, k) => ({ ...walker(k + 1, 0), id: k }));
    p.set(crowd);
    p.update(eye, DT);
    expect(p.count).toBe(PASSERS.most);
    const strengths = () =>
      Array.from({ length: p.count }, (_, i) => p.data[i * PASSER_FLOATS + 7]!);
    expect(Math.min(...strengths())).toBe(1);
    // The first goes: it fades out, and the ninth fades in after it.
    p.set(crowd.slice(1));
    p.update(eye, DT);
    expect(strengths().filter((s) => s < 1)).toHaveLength(1);
    expect(Math.min(...strengths())).toBeGreaterThan(0.9);
    for (let k = 0; k < 60; k++) p.update(eye, DT);
    expect(strengths()).toEqual(Array(8).fill(1));
    // Beyond the range nobody passes.
    p.set([walker(PASSERS.range + 1, 0)]);
    for (let k = 0; k < 60; k++) p.update(eye, DT);
    expect(p.count).toBe(0);
  });
});
