/**
 * Organic earthworks (WP-2.94a, P-042's _Organic forms_, D-492, D-572, D-573): a road's banks
 * rounded at the toe and the crest, their runs varying along the station, the outline warped and
 * the formation's edge widened, never narrowed; the road holds its design within its half-width;
 * the ground stays continuous; a road's age is drawn per class from the seed.
 */
import { describe, expect, it } from 'vitest';
import {
  AGE,
  CORRIDOR_BANKS,
  organicNoise,
  roadOrganic,
  shoulderShape,
  TerrainEdits,
  wave,
} from '../src/world/edits';
import type { CorridorEdit } from '../src/world/edits';
import { corridorOperator } from '../src/world/edits/operators';
import { EditStack } from '../src/world/edits/stack';
import { frame, R } from './helpers/tunnelSample';

/** A hillside rising 0.3 m/m to +y, the road along x across it. */
const hill = (_x: number, y: number) => 200 + 0.3 * y;

function road(z: number, over: Partial<CorridorEdit> = {}): CorridorEdit {
  const pts: number[] = [];
  const el: number[] = [];
  for (let x = -600; x <= 600; x += 20) {
    const q = frame.toSphere(x, 0);
    pts.push(q.x, q.y, q.z);
    el.push(z);
  }
  return {
    points: Float64Array.from(pts),
    elevation: Float64Array.from(el),
    halfWidth: 4,
    ...CORRIDOR_BANKS,
    reach: 4 + 25 * 1.5 + CORRIDOR_BANKS.fade + 2,
    priority: 2,
    ...over,
  };
}

const at = (edits: TerrainEdits, x: number, y: number) =>
  edits.apply(frame.toSphere(x, y), hill(x, y));

describe('the organic wave', () => {
  it('is periodic, within ±1 and smooth', () => {
    let lo = Infinity;
    let hi = -Infinity;
    let jump = 0;
    for (let x = -3; x <= 3; x += 1e-3) {
      const w = wave(x);
      lo = Math.min(lo, w);
      hi = Math.max(hi, w);
      expect(Math.abs(w - wave(x + 1))).toBeLessThan(1e-9);
      // C¹: the slope over 1e-3 changes by little anywhere, the kinks of the triangle included.
      const d1 = (wave(x + 1e-4) - w) / 1e-4;
      const d0 = (w - wave(x - 1e-4)) / 1e-4;
      jump = Math.max(jump, Math.abs(d1 - d0));
    }
    expect(lo).toBeCloseTo(-1, 3);
    expect(hi).toBeCloseTo(1, 3);
    expect(jump).toBeLessThan(0.01);
    for (let s = 0; s < 500; s += 7)
      expect(Math.abs(organicNoise(s, 50, 0.3))).toBeLessThanOrEqual(1);
  });
});

describe('organic shoulders', () => {
  const draw = { ...roadOrganic(1983, 7, 2), age: 0.5 };
  // A cutting into the hill on one side and a fill down it on the other: the road at the
  // ground's height on its centerline.
  const plain = new TerrainEdits({ radius: R, corridors: [road(200)] });
  const organic = new TerrainEdits({ radius: R, corridors: [road(200, { organic: draw })] });

  it('holds the design within the half-width', () => {
    for (let x = -500; x <= 500; x += 13)
      for (const y of [-4, -2, 0, 2, 3.99]) expect(at(organic, x, y)).toBeCloseTo(200, 5);
  });

  it('is continuous across the edge, the banks, the toe and the crest', () => {
    let worst = 0;
    for (let x = -400; x <= 400; x += 37)
      for (let y = -60; y < 60; y += 0.01)
        worst = Math.max(worst, Math.abs(at(organic, x, y + 0.01) - at(organic, x, y)));
    // A 1 : 1 bank climbs 1 cm in 1 cm; never a step.
    expect(worst).toBeLessThan(0.02);
    worst = 0;
    for (const y of [-30, -12, 8, 15, 25])
      for (let x = -400; x < 400; x += 0.05)
        worst = Math.max(worst, Math.abs(at(organic, x + 0.05, y) - at(organic, x, y)));
    expect(worst).toBeLessThan(0.1);
  }, 120_000);

  it('rounds the toe and the crest: no corner as sharp as the plain banks', () => {
    const sharpest = (edits: TerrainEdits, x: number) => {
      let s = 0;
      for (let y = -60; y < 60; y += 0.25) {
        // Away from the formation's own corners, where the old corner stays sharp for plain banks.
        if (Math.abs(y) < 6) continue;
        const b = at(edits, x, y - 0.25) - 2 * at(edits, x, y) + at(edits, x, y + 0.25);
        s = Math.max(s, Math.abs(b) / 0.25);
      }
      return s;
    };
    for (const x of [-300, -100, 50, 250]) {
      const p = sharpest(plain, x);
      const o = sharpest(organic, x);
      expect(p).toBeGreaterThan(0.2);
      expect(o).toBeLessThan(0.5 * p);
    }
  });

  it('varies the banks along the station and leaves the plain road alone without a draw', () => {
    // Where the cut bank meets the hill: the catch line's offset along the road.
    const catchAt = (edits: TerrainEdits, x: number) => {
      for (let y = 4; y < 80; y += 0.1) if (Math.abs(at(edits, x, y) - hill(x, y)) < 0.02) return y;
      return NaN;
    };
    const plainCatch: number[] = [];
    const organicCatch: number[] = [];
    for (let x = -400; x <= 400; x += 10) {
      plainCatch.push(catchAt(plain, x));
      organicCatch.push(catchAt(organic, x));
    }
    const spread = (xs: number[]) => Math.max(...xs) - Math.min(...xs);
    expect(spread(plainCatch)).toBeLessThan(0.2);
    expect(spread(organicCatch)).toBeGreaterThan(2);
    // The old road's runs are longer: its catch line lies farther out on the mean.
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(mean(organicCatch)).toBeGreaterThan(mean(plainCatch));
  });

  it('meets the ground before its weight fades', () => {
    const op = corridorOperator(road(200, { organic: draw }), 0);
    // Where the falloff begins, both banks have met the hill: the reach carries the organic banks.
    const y = 4 + op.falloff.inner;
    for (let x = -400; x <= 400; x += 50)
      for (const side of [-1, 1])
        expect(at(organic, x, side * y)).toBeCloseTo(hill(x, side * y), 6);
  });

  it('fades to the plain bank before a mouth (D-572 (f))', () => {
    // A cone at each end: plain to station 300 (x = −300) and from station 900 (x = 300).
    const faded = new TerrainEdits({
      radius: R,
      corridors: [road(200, { organic: draw, plain: [300, 900] })],
    });
    let plainOff = 0;
    let middleOff = 0;
    let step = 0;
    for (const y of [-40, -25, -12, -6, 6, 12, 25, 40]) {
      for (let x = -590; x <= 590; x += 5) {
        const d = Math.abs(at(faded, x, y) - at(plain, x, y));
        if (Math.abs(x) >= 302) plainOff = Math.max(plainOff, d);
        if (Math.abs(x) <= 268)
          middleOff = Math.max(middleOff, Math.abs(at(faded, x, y) - at(organic, x, y)));
      }
      for (let x = -340; x < -230; x += 0.05)
        step = Math.max(step, Math.abs(at(faded, x + 0.05, y) - at(faded, x, y)));
    }
    // The plain bank exactly over the cones, the organic one past the fade, no step between.
    expect(plainOff).toBeLessThan(1e-6);
    expect(middleOff).toBeLessThan(1e-6);
    expect(step).toBeLessThan(0.1);
  });

  it('rejects a malformed shape', () => {
    const op = corridorOperator(road(200, { organic: draw }), 0);
    const bad = {
      ...op,
      shoulder: { ...op.shoulder!, organic: { ...shoulderShape(draw), runWave: 0 } },
    };
    expect(() => new EditStack(R, [bad], null)).toThrow();
  });
});

describe("a road's age (D-508, D-573)", () => {
  it('is drawn per class from the seed, and the same twice', () => {
    for (const [p, range] of Object.entries(AGE.byPriority)) {
      for (let link = 0; link < 50; link++) {
        const a = roadOrganic(4, link, Number(p));
        expect(a.age).toBeGreaterThanOrEqual(range[0]);
        expect(a.age).toBeLessThanOrEqual(range[1]);
        expect(roadOrganic(4, link, Number(p))).toEqual(a);
      }
    }
    expect(roadOrganic(4, 3, 0)).not.toEqual(roadOrganic(5, 3, 0));
    const old = shoulderShape({ ...roadOrganic(4, 3, 4), age: 1 });
    const young = shoulderShape({ ...roadOrganic(4, 3, 4), age: 0 });
    expect(old.toe).toBeCloseTo(young.toe * (1 + AGE.radius), 9);
  });
});
