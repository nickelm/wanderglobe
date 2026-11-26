import { describe, expect, it } from 'vitest';
import { CVD_MATRICES, DEFICIENCIES, simulateCvd } from '../tools/cvd';

describe('color-vision deficiency simulation', () => {
  it('keeps grays gray', () => {
    for (const kind of DEFICIENCIES) {
      for (const row of CVD_MATRICES[kind]) expect(row[0] + row[1] + row[2]).toBeCloseTo(1, 2);
      const out = simulateCvd(Uint8Array.from([0, 0, 0, 128, 128, 128, 255, 255, 255]), kind);
      for (let i = 0; i < 9; i += 3) {
        expect(Math.abs(out[i]! - out[i + 1]!)).toBeLessThanOrEqual(2);
        expect(Math.abs(out[i + 1]! - out[i + 2]!)).toBeLessThanOrEqual(2);
      }
    }
  });

  it('brings red and green together for deuteranopia, but keeps the marks of the map apart', () => {
    const dist = (a: Uint8Array) => Math.hypot(a[0]! - a[3]!, a[1]! - a[4]!, a[2]! - a[5]!);
    const redGreen = Uint8Array.from([200, 60, 50, 60, 160, 60]);
    expect(dist(simulateCvd(redGreen, 'deuteranopia'))).toBeLessThan(dist(redGreen) / 2);
    // Part II: the pick marker's amber #FFB347 against the river blue #5D8FB0.
    const marks = Uint8Array.from([0xff, 0xb3, 0x47, 0x5d, 0x8f, 0xb0]);
    for (const kind of DEFICIENCIES) expect(dist(simulateCvd(marks, kind))).toBeGreaterThan(80);
  });
});
