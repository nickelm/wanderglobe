/** A mill stands at its stream with its wheel in the water (services.ts, `berth`). */
import { describe, expect, it } from 'vitest';
import northJson from '../src/data/settlements/medieval-north.kit.json';
import { RockKind } from '../src/world/geology/rocks';
import { segDist } from '../src/world/settlements/geom';
import { growSettlement } from '../src/world/settlements/grown';
import { composeHouse } from '../src/world/settlements/grown/compose';
import type { KitManifest } from '../src/world/settlements/grown/kitManifest';
import { PACKS } from '../src/world/settlements/grown/packs';
import type { House } from '../src/world/settlements/grown/types';
import { made, place } from './grownSites';

const NORTH = PACKS['medieval-north']!;
const KIT = northJson as unknown as KitManifest;
/** A stream along x = 70, its water falling northward, in a bed 1.5 m under the ground. */
const LEVELS: [number, number] = [9.4, 8.6];
const LINE = [70, -500, 70, 500];

const village = (half: number, wet = true) => {
  const patch = made(560, (x) => (Math.abs(x - 70) < half + 1 ? 8.5 : 10), 9);
  const site = place('mill', 700, patch, {
    brooks: [{ points: LINE, halfWidth: half, ...(wet ? { levels: LEVELS } : {}) }],
  });
  return growSettlement(site.input, site.patch, 1983, NORTH);
};
const millsOf = (half: number, wet?: boolean): House[] =>
  village(half, wet).grown.houses.filter((h) => h.type === 'mill');

/** Distance (m) from the stream's middle to a point of a house, `v` toward its back. */
const off = (h: House, u: number, v: number): number => {
  const [c, s] = [Math.cos(h.angle), Math.sin(h.angle)];
  const [x, y] = [h.x + u * c - v * s, h.y + u * s + v * c];
  return segDist(x, y, LINE[0]!, LINE[1]!, LINE[2]!, LINE[3]!).d;
};

describe('a mill', () => {
  for (const half of [3, 8]) {
    it(`stands at a stream ${2 * half} m wide, its wheel in the water`, () => {
      const mills = millsOf(half);
      expect(mills.length).toBeGreaterThan(0);
      for (const h of mills) {
        // The wall with the wheel stands in the stream, the wheel's far side short of its middle.
        expect(off(h, 0, h.halfWidth)).toBeLessThan(half);
        expect(off(h, 0, h.halfWidth + 1.14)).toBeGreaterThan(0);
        // Most of the house, and its door, stands on the bank.
        for (const u of [-h.halfLength, 0, h.halfLength])
          expect(off(h, u, 0)).toBeGreaterThan(half);
        const level = LEVELS[0] + ((LEVELS[1] - LEVELS[0]) * (h.y + 500)) / 1000;
        expect(h.water).toBeCloseTo(level, 1);
        expect(h.floorZ).toBeGreaterThan(h.water! + 0.6);
        expect(h.lowZ).toBeLessThan(h.water! - 0.8);
        const b = composeHouse(h, NORTH, KIT, RockKind.Granite);
        const wheel = b.parts.find((p) => p.part === 'mill-wheel')!;
        // Half a meter of it under the water, on the side of the stream.
        const foot = h.floorZ + wheel.at[1] - 2.1;
        expect(h.water! - foot).toBeCloseTo(0.5, 2);
        expect(h.lowSide).toBe('back');
        // No window of a lower story at the water.
        for (const q of b.parts.filter((w) => w.part === 'window-small'))
          expect(h.floorZ + q.at[1]).toBeGreaterThan(h.water! + 1);
      }
    });
  }

  it('is not built at a dry wash, nor at a brook too small for a wheel', () => {
    expect(millsOf(3, false)).toHaveLength(0);
    expect(millsOf(1)).toHaveLength(0);
  });
});
