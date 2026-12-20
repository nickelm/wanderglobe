import { describe, expect, it } from 'vitest';
import { DEG } from '../src/core/units';
import { LAPSE_RATE } from '../src/world/climate';
import {
  SNOW_LINE,
  TREE_LINE,
  snowLineExposure,
  snowLineNoise,
  snowLineShift,
  treeLineShape,
  treeLineShelter,
  treeLineShift,
} from '../src/world/snowLine';

type V = [number, number, number];

/** The radial up, east and north at a latitude and longitude. */
function frame(lat: number, lon: number): { up: V; east: V; north: V } {
  const up: V = [Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)];
  const e = [up[2], 0, -up[0]];
  const el = Math.hypot(e[0]!, e[2]!);
  const east: V = [e[0]! / el, 0, e[2]! / el];
  const north: V = [
    up[1] * east[2] - up[2] * east[1],
    up[2] * east[0] - up[0] * east[2],
    up[0] * east[1] - up[1] * east[0],
  ];
  return { up, east, north };
}
const scale = (v: V, k: number): V => [v[0] * k, v[1] * k, v[2] * k];

describe('the snow line and tree line shape (WP-2.80)', () => {
  it('warms slopes facing the equator and cools slopes facing the pole, in both hemispheres', () => {
    for (const lat of [46 * DEG, -46 * DEG]) {
      const { up, north } = frame(lat, 20 * DEG);
      // A gradient rising toward the north: the slope faces south (downhill is south).
      const facesSouth = snowLineExposure(up, scale(north, 0.8));
      const facesNorth = snowLineExposure(up, scale(north, -0.8));
      if (lat > 0) {
        expect(facesSouth).toBeCloseTo(1, 6);
        expect(facesNorth).toBeCloseTo(-1, 6);
      } else {
        expect(facesSouth).toBeCloseTo(-1, 6);
        expect(facesNorth).toBeCloseTo(1, 6);
      }
    }
  });

  it('leaves level ground alone, grows with steepness, and turns to the east in the tropics', () => {
    const { up, east, north } = frame(40 * DEG, -70 * DEG);
    expect(snowLineExposure(up, [0, 0, 0])).toBe(0);
    expect(Math.abs(snowLineExposure(up, scale(east, 0.8)))).toBeLessThan(1e-9);
    const gentle = snowLineExposure(up, scale(north, 0.15));
    expect(gentle).toBeGreaterThan(0);
    expect(gentle).toBeLessThan(snowLineExposure(up, scale(north, 0.4)));
    // Near the equator a slope facing east (rising to the west) is the sunny one.
    const eq = frame(0.5 * DEG, 10 * DEG);
    expect(Math.abs(snowLineExposure(eq.up, scale(eq.north, 0.8)))).toBeLessThan(1e-3);
    expect(snowLineExposure(eq.up, scale(eq.east, -0.8))).toBeCloseTo(1, 6);
    expect(snowLineExposure(eq.up, scale(eq.east, 0.8))).toBeCloseTo(-1, 6);
  });

  it('moves the line by a few hundred meters over kilometers, smoothly, the same for the same seed', () => {
    const { up, east } = frame(45 * DEG, 5 * DEG);
    const R = 500_000;
    let lo = Infinity;
    let hi = -Infinity;
    let step = 0;
    let prev: number | null = null;
    for (let k = 0; k < 400; k++) {
      const p: V = [
        up[0] * R + east[0] * k * 100,
        up[1] * R + east[1] * k * 100,
        up[2] * R + east[2] * k * 100,
      ];
      const n = snowLineNoise(p[0], p[1], p[2], 1234);
      expect(n).toBe(snowLineNoise(p[0], p[1], p[2], 1234));
      lo = Math.min(lo, n);
      hi = Math.max(hi, n);
      if (prev !== null) step = Math.max(step, Math.abs(n - prev));
      prev = n;
    }
    // Over 40 km it spans a good part of its range (hundreds of meters of altitude) ...
    expect(((hi - lo) * SNOW_LINE.noiseC) / LAPSE_RATE).toBeGreaterThan(250);
    expect(hi).toBeLessThanOrEqual(1);
    expect(lo).toBeGreaterThanOrEqual(-1);
    // ... and changes little over 100 m (no speckle: it is the line's low frequency).
    expect((step * SNOW_LINE.noiseC) / LAPSE_RATE).toBeLessThan(80);
  });

  it('gives the tree line its share of the snow line shift, ragged within its rag', () => {
    const { up, north } = frame(52 * DEG, 30 * DEG);
    const R = 500_000;
    const p = scale(up, R);
    const g = scale(north, 0.6);
    const snow = snowLineShift(p, up, g, 99);
    const tree = treeLineShift(p, up, g, 0, 0, 99);
    expect(Math.abs(tree - (TREE_LINE.share * snow) / LAPSE_RATE)).toBeLessThanOrEqual(
      TREE_LINE.rag.meters,
    );
  });

  it('shelters the lee flank and bares the windward one (WP-2.108, D-559)', () => {
    const f = frame(46 * DEG, 20 * DEG);
    const risingEast = scale(f.east, 0.6);
    const risingWest = scale(f.east, -0.6);
    // A strong westerly, 0.8 of the prevailing-wind field's relative scale blowing
    // toward the east, past the ramp's second speed.
    const lee = treeLineShelter(f.up, risingWest, 0.8, 0);
    const windward = treeLineShelter(f.up, risingEast, 0.8, 0);
    // The wind crosses the crest and descends the flank that rises away from it, so
    // the line stands higher there than on the flank whose face it blows up.
    expect(lee).toBeGreaterThan(150);
    expect(windward).toBe(-lee);
    // A wind across the slope's crest line moves the line not at all (to rounding
    // dust: the projection of the gradient on the ground plane leaves a residue
    // of the frame's basis, as the sun exposure's cross-slope case).
    expect(Math.abs(treeLineShelter(f.up, risingEast, 0, 0.8))).toBeLessThan(1e-9);
    // A calm leaves the line where the sun alone puts it; a gentle wind part of it.
    expect(treeLineShelter(f.up, risingWest, 0.05, 0)).toBe(0);
    const gentle = treeLineShelter(f.up, risingWest, 0.3, 0);
    expect(gentle).toBeGreaterThan(0);
    expect(gentle).toBeLessThan(lee);
    // Level ground keeps its line.
    expect(treeLineShelter(f.up, [0, 0, 0], 8, 0)).toBe(0);
  });

  it('shapes the tree line on a mountain flank only, not on gentle or low ground', () => {
    // A cold climate's line in rolling lowland (the walk's and saga's ground) keeps its contour.
    expect(treeLineShape(0.08, 2000)).toBe(0);
    expect(treeLineShape(0.6, 400)).toBe(0);
    expect(treeLineShape(0.04, 190)).toBe(0);
    // A range's flank (the snow line views' range: slope 0.45, uplift 1500 m) takes it all.
    expect(treeLineShape(0.45, 1500)).toBe(1);
    expect(treeLineShape(0.18, 800)).toBeGreaterThan(0);
    expect(treeLineShape(0.18, 800)).toBeLessThan(1);
  });
});
