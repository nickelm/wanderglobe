/**
 * The grass carpet by water (WP-2.54b, D-357): none in a river's channel, thin on its bank.
 */
import { describe, expect, it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { DEG } from '../src/core/units';
import { riverGap } from '../src/render/world/forest/forestLayer';
import type { RiverStretch } from '../src/render/world/forest/forestLayer';
import { CARPET_RIVER, carpetRiverMask } from '../src/render/world/ground/grassLayer';

const R = 6_371_000;

describe('the grass carpet by a river', () => {
  // A river 20 m wide running north along longitude 10°.
  const stretch: RiverStretch = {
    a: latLonToDirection(40 * DEG, 10 * DEG),
    b: latLonToDirection(40.01 * DEG, 10 * DEG),
    width: 20,
    id: 0,
  };
  // A node `m` meters east of the river's line, halfway along it.
  const at = (m: number) =>
    latLonToDirection(40.005 * DEG, 10 * DEG + m / (R * Math.cos(40 * DEG)));

  it('measures the gap to the water', () => {
    expect(riverGap([], at(0), R)).toBe(Infinity);
    expect(riverGap([stretch], at(0), R)).toBeCloseTo(-10, 0);
    expect(riverGap([stretch], at(25), R)).toBeCloseTo(15, 0);
  });

  it('grows nothing in the channel and all of it off the bank', () => {
    for (const m of [0, 5, 9.9, 10 + CARPET_RIVER.water])
      expect(carpetRiverMask(riverGap([stretch], at(m), R)), `${m} m`).toBe(0);
    const edge = carpetRiverMask(riverGap([stretch], at(11.2), R));
    expect(edge).toBeGreaterThan(0);
    expect(edge).toBeLessThan(1);
    expect(carpetRiverMask(riverGap([stretch], at(10.1 + CARPET_RIVER.bank), R))).toBe(1);
    expect(carpetRiverMask(Infinity)).toBe(1);
  });

  it('counts low ground under the surface beside the channel as water', () => {
    const wet: RiverStretch = { ...stretch, widthA: 20, widthB: 20, surfaceA: 12, surfaceB: 11 };
    // 15 m out, 5 m from the water's edge: on a bank above the surface, dry; below it, water.
    expect(riverGap([wet], at(15), R, 14)).toBeCloseTo(5, 0);
    expect(riverGap([wet], at(15), R, 11)).toBeLessThan(0);
    expect(carpetRiverMask(riverGap([wet], at(15), R, 11))).toBe(0);
    // Far beyond the flood band, low ground is dry.
    expect(riverGap([wet], at(60), R, 0)).toBeGreaterThan(40);
  });
});
