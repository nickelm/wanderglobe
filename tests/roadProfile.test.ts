/** The road profile's table and the cover mask it gives the ground cover (WP-2.30, P-022). */
import { describe, expect, it } from 'vitest';
import {
  coverClass,
  GAUGE,
  MEDIAN_LEAST,
  PROFILE_RANGE,
  PROFILE_REACH,
  PROFILE_TABLE,
  profileKeepsOff,
  ROAD_PROFILES,
  TUFT_EDGE,
} from '../src/render/world/infra/roadProfile';
import { ROAD_WIDTH, RoadSurface } from '../src/world/graph/graph';
import { ROAD_CLEARING } from '../src/render/world/infra/infraScene';

describe('the road profiles', () => {
  it("follow P-022's table", () => {
    const dirt = ROAD_PROFILES[RoadSurface.Dirt];
    const gravel = ROAD_PROFILES[RoadSurface.Gravel];
    const setts = ROAD_PROFILES[RoadSurface.Paved];
    // Dirt: one pair of ruts astride the center line at a cart's gauge, a grass median between.
    expect(dirt.track).toBe(0);
    expect(GAUGE).toBe(1.4);
    expect(dirt.median * 2).toBeCloseTo(0.5);
    expect(dirt.median).toBeLessThan(GAUGE / 2 - dirt.rutHalf);
    // Gravel (8 m): a pair per direction, ruts at ±1.3 and ±2.7 m, inside the road; no median.
    expect(gravel.track! - GAUGE / 2).toBeCloseTo(1.3);
    expect(gravel.track! + GAUGE / 2).toBeCloseTo(2.7);
    expect(gravel.track! + GAUGE / 2 + gravel.rutHalf).toBeLessThan(ROAD_WIDTH[0]! / 2);
    expect(gravel.median).toBe(0);
    // Setts: no ruts or potholes, a sett pattern of 0.15 × 0.25 m.
    expect(setts.track).toBeNull();
    expect(setts.potholes).toBe(0);
    expect(setts.setts).toEqual([0.15, 0.25]);
    // Potholes on dirt more than on gravel.
    expect(dirt.potholes).toBeGreaterThan(gravel.potholes);
    // The paths' rows (WP-2.6 part D): walked earth, no ruts, median or potholes.
    const foot = ROAD_PROFILES[RoadSurface.Footpath];
    const trail = ROAD_PROFILES[RoadSurface.Trail];
    for (const p of [foot, trail]) {
      expect(p.track).toBeNull();
      expect(p.median).toBe(0);
      expect(p.potholes).toBe(0);
      expect(p.setts).toBeNull();
    }
    expect(foot.packed).toBeGreaterThan(trail.packed);
    // The table is in surface-code order (the paths' profiles after the roads', WP-2.6),
    // and the shader looks far enough out for every verge.
    expect(PROFILE_TABLE.map((p) => p)).toEqual([setts, gravel, dirt, foot, trail]);
    for (const p of PROFILE_TABLE) expect(p.verge + p.grassVerge).toBeLessThan(PROFILE_REACH);
    // Nothing changes beyond 3 km.
    expect(PROFILE_RANGE[1]).toBeLessThanOrEqual(3000);
  });
});

describe('the cover mask', () => {
  const dirtHalf = ROAD_WIDTH[1]! / 2;
  const clearing = dirtHalf + ROAD_CLEARING;
  const keeps = (
    kind: Parameters<typeof coverClass>[0],
    u: number,
    surface: RoadSurface = RoadSurface.Dirt,
  ) => profileKeepsOff(coverClass(kind), u, dirtHalf, surface, clearing);

  it('classes the kinds: tufts are grass, flowers and pebbles low, the rest tall', () => {
    expect(coverClass('cover-tuft')).toBe('grass');
    expect(coverClass('cover-tuft-dry')).toBe('grass');
    expect(coverClass('cover-flowers-yellow')).toBe('low');
    expect(coverClass('cover-pebbles')).toBe('low');
    expect(coverClass('cover-tussock')).toBe('tall');
    expect(coverClass('cover-bush')).toBe('tall');
    expect(coverClass('cover-boulder-large')).toBe('tall');
  });

  it("lets tufts grow on a dirt road's median and from the verge out, not on the track", () => {
    const median = ROAD_PROFILES[RoadSurface.Dirt].median * MEDIAN_LEAST;
    expect(keeps('cover-tuft', 0)).toBe(false);
    expect(keeps('cover-tuft', median * 0.9)).toBe(false);
    // The ruts and the packed track.
    expect(keeps('cover-tuft', GAUGE / 2)).toBe(true);
    expect(keeps('cover-tuft', dirtHalf - 0.1)).toBe(true);
    expect(keeps('cover-tuft', dirtHalf + TUFT_EDGE + 0.05)).toBe(false);
    // No median on gravel or setts.
    expect(keeps('cover-tuft', 0, RoadSurface.Gravel)).toBe(true);
    expect(keeps('cover-tuft', 0, RoadSurface.Paved)).toBe(true);
  });

  it('keeps flowers and pebbles off the worn verge, and tall cover off the whole clearing', () => {
    const verge = ROAD_PROFILES[RoadSurface.Dirt].verge;
    expect(keeps('cover-flowers-cream', 0)).toBe(true);
    expect(keeps('cover-flowers-cream', dirtHalf + verge - 0.1)).toBe(true);
    expect(keeps('cover-flowers-cream', dirtHalf + verge + 0.1)).toBe(false);
    expect(keeps('cover-bush', dirtHalf + verge + 2)).toBe(true);
    expect(keeps('cover-bush', clearing - 0.1)).toBe(true);
    expect(keeps('cover-bush', clearing + 0.1)).toBe(false);
  });
});
