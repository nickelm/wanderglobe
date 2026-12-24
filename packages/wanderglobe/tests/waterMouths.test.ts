import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import type { Coast } from '../src/world/water/coast';
import { LP, LP_FIELDS } from '../src/world/water/lines';
import { deltaForm, MOUTH_TUNING, shapeMouth } from '../src/world/water/mouths';
import type { Mouth } from '../src/world/water/mouths';
import { ChannelType } from '../src/world/water/types';
import { column, highestRise, LINE_RADIUS, waterLine } from './helpers/waterLine';

/** A straight coast at longitude 0: land to the west, a sea floor that falls away to the east. */
const seaAt = (wave: number, tide: number): Coast =>
  ({
    heightAt: (d: Readonly<Vec3d>) => -0.0015 * Math.atan2(d.x, d.z) * LINE_RADIUS,
    waveHeight: () => wave,
    tidalRange: () => tide,
  }) as unknown as Coast;

/** A river that reaches the sea at longitude 0 and runs 600 m on into it. */
const river = (flood = 900) =>
  waterLine({
    length: 30_000,
    end: 600 / LINE_RADIUS,
    step: 100,
    width: 120,
    flood,
    depth: 4,
    level: (s) => Math.max(0, 0.0004 * (29_400 - s)),
  });

const mouthOf = (load: number, wave: number, tide: number, flood?: number, salt = 3): Mouth =>
  shapeMouth(river(flood), {
    radius: LINE_RADIUS,
    salt,
    coast: seaAt(wave, tide),
    load,
    river: 11,
  });

const endOf = (L: Float64Array) => {
  const o = L.length - LP_FIELDS;
  return new Vec3d(L[o]!, L[o + 1]!, L[o + 2]!);
};

describe('the form of a mouth', () => {
  it("follows the river's load against the waves and the tide", () => {
    // Much sediment into a quiet sea, less of it, waves, tide, and too little to fill the valley.
    expect(deltaForm(4, 0.3, 0.3)).toBe("bird's-foot");
    expect(deltaForm(0.3, 0.3, 0.3)).toBe('lobed');
    expect(deltaForm(1, 2.5, 0.5)).toBe('cuspate');
    expect(deltaForm(4, 0.3, 6)).toBe('tidal');
    expect(deltaForm(0.01, 0.3, 0.3)).toBeNull();
    expect(deltaForm(0.3, 0.3, 6)).toBeNull();
  });

  it('goes from an estuary to a delta, and never back, as the load grows', () => {
    for (const wave of [0.2, 1, 2])
      for (const tide of [0.2, 2, 5]) {
        let built = false;
        for (let load = 0.005; load < 60; load *= 1.3) {
          const form = deltaForm(load, wave, tide);
          if (built) expect(form).not.toBeNull();
          built ||= form !== null;
        }
        expect(built).toBe(true);
        // The sea shapes a small delta at least as much as a great one.
        expect(['lobed', "bird's-foot"]).toContain(deltaForm(1000, wave, tide));
      }
  });
});

describe('deltas', () => {
  it('carry their arms to the sea, never uphill, and share the river between them', () => {
    let arms = 0;
    for (const [load, wave, tide, form] of [
      [4, 0.3, 0.3, "bird's-foot"],
      [0.4, 0.3, 0.3, 'lobed'],
      [2, 2.5, 0.5, 'cuspate'],
      [4, 0.3, 6, 'tidal'],
    ] as const)
      for (let salt = 1; salt < 6; salt++) {
        const mouth = mouthOf(load, wave, tide, 900, salt);
        const { feature, line } = mouth;
        expect(feature).toMatchObject({ kind: 'delta', form, river: 11 });
        expect(feature!.size).toBeLessThanOrEqual(MOUTH_TUNING.radiusMax);
        if (form === 'cuspate') expect(mouth.arms).toHaveLength(0);
        arms += mouth.arms.length;
        for (const L of [line, ...mouth.arms]) {
          expect(L.every(Number.isFinite)).toBe(true);
          const surf = column(L, 'surf');
          expect(highestRise(surf)).toBeLessThanOrEqual(0);
          expect(highestRise(column(L, 'station').map((s) => -s))).toBeLessThan(0);
          // Its last water is the sea's, off the old coast.
          expect(surf[surf.length - 1]).toBe(0);
          expect(seaAt(0, 0).heightAt(endOf(L))).toBeLessThan(0);
        }
        // Each arm leaves the main one or another where that one runs, at its level and with
        // less water than the river has.
        for (const a of mouth.arms) {
          expect(a[LP.type]! & 15).toBe(ChannelType.Distributary);
          expect(a[LP.qbf]!).toBeLessThan(900);
          let near = Infinity;
          let level = NaN;
          for (const L of [line, ...mouth.arms.filter((o) => o !== a)])
            for (let o = 0; o < L.length; o += LP_FIELDS) {
              const x =
                Math.hypot(L[o]! - a[0]!, L[o + 1]! - a[1]!, L[o + 2]! - a[2]!) * LINE_RADIUS;
              if (x < near) [near, level] = [x, L[o + LP.surf]!];
            }
          expect(near).toBeLessThan(1);
          expect(Math.abs(level - a[LP.surf]!)).toBeLessThan(0.02);
        }
        // Land for the arms to run between, over the sea.
        expect(mouth.forms.length).toBeGreaterThan(0);
        for (const f of mouth.forms)
          if (f.kind === 'strip') expect(Math.min(f.levelA, f.levelB)).toBeGreaterThan(0.3);
      }
    expect(arms).toBeGreaterThan(10);
  });

  it('leave a small river as it is', () => {
    const small = mouthOf(1, 0.3, 0.3, 20);
    expect(small.feature).toBeNull();
    expect(small.arms).toHaveLength(0);
    expect(small.line).toEqual(river(20));
  });
});

describe('estuaries', () => {
  it('widen toward the sea, more with the tide, and keep the level of the water', () => {
    const widest: number[] = [];
    for (const tide of [0.8, 2.5, 5]) {
      const { line, feature, arms } = mouthOf(0.02, 0.8, tide);
      expect(arms).toHaveLength(0);
      expect(feature).toMatchObject({
        kind: 'estuary',
        form: tide > 2.2 ? 'tidal' : 'drowned valley',
      });
      const old = river();
      const width = column(line, 'width');
      expect(column(line, 'surf')).toEqual(column(old, 'surf'));
      expect(highestRise(width.map((w) => -w))).toBeLessThanOrEqual(0);
      expect(width[0]).toBe(120);
      expect(width[width.length - 1]!).toBeGreaterThan(1.5 * 120);
      expect(width[width.length - 1]!).toBeLessThanOrEqual(2 * MOUTH_TUNING.estuaryHalf);
      expect(feature!.width).toBe(Math.max(...width));
      widest.push(feature!.width);
    }
    expect(widest[1]!).toBeGreaterThan(widest[0]!);
    expect(widest[2]!).toBeGreaterThan(widest[1]!);
  });
});
