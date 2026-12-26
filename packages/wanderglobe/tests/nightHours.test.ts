/** The hour's share of a settlement's lit windows, and which panes keep theirs. */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { paneThreshold } from '../src/render/common/kit/cellMesh';
import {
  NIGHT_HOURS,
  nightShare,
  solarHour,
  windowsAwake,
} from '../src/render/world/city/nightHours';

const at = (lonDeg: number, y = 0) => {
  const a = (lonDeg * Math.PI) / 180;
  return new Vec3d(Math.sin(a), y, Math.cos(a));
};

describe("a settlement's night", () => {
  it('reads the solar hour: noon under the sun, evening in the east', () => {
    const sun = at(170);
    expect(solarHour(at(170), sun)).toBeCloseTo(12);
    expect(solarHour(at(-100), sun)).toBeCloseTo(18);
    expect(solarHour(at(80), sun)).toBeCloseTo(6);
    expect(solarHour(at(-10.001), sun) % 24).toBeCloseTo(24, 2);
    expect(solarHour(at(-9.999), sun)).toBeCloseTo(0, 2);
  });

  it('goes to bed through the evening and rises before the day, with no jump', () => {
    expect(windowsAwake(19)).toBe(1);
    expect(windowsAwake(2.5)).toBeCloseTo(NIGHT_HOURS.least);
    expect(windowsAwake(8)).toBe(1);
    for (let h = 21; h < 24; h++) expect(windowsAwake(h + 1)).toBeLessThan(windowsAwake(h));
    for (let h = 0; h < 24; h += 0.05)
      expect(Math.abs(windowsAwake((h + 0.05) % 24) - windowsAwake(h))).toBeLessThan(0.03);
  });

  it('keeps the inn lit while the homes are dark', () => {
    const share = (lit: number, late: number, level: number) => {
      let n = 0;
      for (let i = 0; i < 256; i++) if (paneThreshold((i + 0.5) / 256, lit, late) < level) n++;
      return n / 256;
    };
    expect(share(0.35, 1, 0.999)).toBeCloseTo(0.35, 1);
    expect(share(0.35, 1, NIGHT_HOURS.least)).toBeLessThan(0.05);
    expect(share(0.8, 0.2, 0.999)).toBeCloseTo(0.8, 1);
    expect(share(0.8, 0.2, NIGHT_HOURS.least)).toBeGreaterThan(0.25);
    // A pane that never lights stays dark in a late house too.
    expect(paneThreshold(0.9, 0.8, 0.2)).toBe(1);
  });

  it('is dark on the far side only', () => {
    const sun = at(0);
    expect(nightShare(at(0), sun)).toBe(0);
    expect(nightShare(at(180), sun)).toBe(1);
  });
});
