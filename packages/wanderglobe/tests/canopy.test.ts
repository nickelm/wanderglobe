/** The canopy height field: stands, lumps and cover on the CPU. */
import { describe, expect, it } from 'vitest';
import {
  CANOPY_THRESHOLD,
  canopyHeight,
  canopyLump,
  canopySeed,
  cellHash,
  edgeDraw,
  fieldAt,
  hedgeShare,
  CONIFER_T,
  coniferShare,
  EDGE_RISE,
  edgeRise,
  LUMP,
  pineShare,
  STAND_CELL,
  STAND_HEIGHTS,
  standAt,
  YOUNG_HEIGHT,
  BORDER_MIX,
  coniferFraction,
  forestCover,
  standPoint,
  STAND_WARP,
  STEEP,
  treeStandAt,
  CLEARING,
  clearingNoise,
  EDGE_ROUGH,
  SEED_EDGE,
  canopyLumpAt,
} from '../src/world/canopy';

const R = 1_000_000;
const seed = canopySeed(1983);

/** Points on the sea-level sphere along a line of latitude 45°, `step` m apart. */
function line(n: number, step: number): [number, number, number][] {
  const lat = Math.PI / 4;
  return Array.from({ length: n }, (_, k) => {
    const lon = (k * step) / (R * Math.cos(lat));
    return [
      R * Math.cos(lat) * Math.sin(lon),
      R * Math.sin(lat),
      R * Math.cos(lat) * Math.cos(lon),
    ];
  });
}

describe('canopy height field', () => {
  it('hashes lattice cells to 32-bit values, deterministically and per seed', () => {
    expect(cellHash(1, 2, 3, 7)).toBe(cellHash(1, 2, 3, 7));
    expect(cellHash(1, 2, 3, 7)).not.toBe(cellHash(1, 2, 3, 8));
    expect(cellHash(-5, 2, 3, 7)).not.toBe(cellHash(5, 2, 3, 7));
    const h = cellHash(-123456, 789, -4, 0xdeadbeef);
    expect(Number.isInteger(h) && h >= 0 && h < 2 ** 32).toBe(true);
    expect(canopySeed(1983)).toBe(canopySeed(1983));
    expect(canopySeed(1983)).not.toBe(canopySeed(1984));
  });

  it('cuts forests into stands a few hundred meters across', () => {
    // 20 km in 5 m steps: count stand changes.
    const pts = line(4000, 5);
    let changes = 0;
    let prev = '';
    for (const [x, y, z] of pts) {
      const s = standAt(x, y, z, 0.5, 0, seed);
      const key = s.cell.join(',');
      if (prev && key !== prev) changes++;
      prev = key;
    }
    const mean = 20_000 / (changes + 1);
    expect(mean).toBeGreaterThan(0.4 * STAND_CELL);
    expect(mean).toBeLessThan(2 * STAND_CELL);
  });

  it('draws kind, height and shade per stand within their bounds', () => {
    let conifers = 0;
    let young = 0;
    const pts = line(2000, 50);
    for (const [x, y, z] of pts) {
      const s = standAt(x, y, z, 0.3, 0, seed);
      conifers += s.conifer;
      const kind = s.conifer ? STAND_HEIGHTS.conifer : STAND_HEIGHTS.broadleaf;
      const lo = kind[0] * YOUNG_HEIGHT;
      const hi = kind[0] + kind[1];
      expect(s.height).toBeGreaterThanOrEqual(lo - 1e-9);
      expect(s.height).toBeLessThanOrEqual(hi + 1e-9);
      if (s.height < kind[0]) young++;
      expect(s.shade).toBeGreaterThanOrEqual(0.86);
      expect(s.shade).toBeLessThanOrEqual(1.14 + 1e-9);
    }
    // Shares follow the climate's conifer share (0.3) and the young share (0.15), per point.
    expect(conifers / pts.length).toBeGreaterThan(0.18);
    expect(conifers / pts.length).toBeLessThan(0.42);
    expect(young / pts.length).toBeGreaterThan(0.05);
    expect(young / pts.length).toBeLessThan(0.28);
    // All conifer in the cold, all broadleaf in the warmth; tropical stands are tall.
    const [x, y, z] = pts[0]!;
    expect(standAt(x, y, z, 1, 0, seed).conifer).toBe(1);
    expect(standAt(x, y, z, 0, 0, seed).conifer).toBe(0);
    expect(standAt(x, y, z, 0, 1, seed).height).toBeGreaterThanOrEqual(
      STAND_HEIGHTS.tropical[0] * YOUNG_HEIGHT - 1e-9,
    );
  });

  it('lumps the canopy smoothly within ±LUMP of its height', () => {
    const pts = line(2000, 2);
    let lo = Infinity;
    let hi = -Infinity;
    let prev: number | null = null;
    for (const [x, y, z] of pts) {
      const v = canopyLump(x, y, z, seed);
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
      if (prev !== null) expect(Math.abs(v - prev)).toBeLessThan(0.2);
      prev = v;
    }
    expect(lo).toBeGreaterThanOrEqual(-1);
    expect(hi).toBeLessThanOrEqual(1);
    expect(hi - lo).toBeGreaterThan(0.5);
  });

  it('is zero in the open, lower at the edge and the lumpy stand height inside', () => {
    // A point outside every glade (D-296) where the edge's roughness (D-299) lowers the density,
    // so a density under the threshold stays open.
    const [x, y, z] = line(400, 1).find(
      (p) =>
        clearingNoise(...p, seed) < CLEARING.sparse &&
        canopyLumpAt(...p, EDGE_ROUGH.cell, seed ^ SEED_EDGE) < 0,
    )!;
    expect(canopyHeight(x, y, z, CANOPY_THRESHOLD - 0.01, 10, seed)).toBe(0);
    // In full forest the edge's roughness is nil and the cover is the density.
    const s = standAt(x, y, z, 0, 0, seed);
    const inside = canopyHeight(x, y, z, 1, 10, seed);
    expect(inside).toBeGreaterThanOrEqual(s.height * (1 - LUMP) - 1e-9);
    expect(inside).toBeLessThanOrEqual(s.height * (1 + LUMP) + 1e-9);
    expect(canopyHeight(x, y, z, CANOPY_THRESHOLD + 0.02, 10, seed)).toBeLessThan(inside);
    expect(edgeRise(CANOPY_THRESHOLD)).toBe(0);
    expect(edgeRise(CANOPY_THRESHOLD + EDGE_RISE)).toBe(1);
  });

  it('makes the cold all conifer, all firs, and lets pines into warmer conifer forest', () => {
    expect(coniferShare(CONIFER_T[1])).toBe(1);
    expect(coniferShare(0)).toBe(1);
    expect(coniferShare(CONIFER_T[0])).toBe(0);
    expect(pineShare(2)).toBe(0);
    expect(pineShare(10)).toBeCloseTo(0.4, 9);
  });

  it('hedges temperate maritime farmland, not continental plains or the tropics', () => {
    // Normandy: half-range about 6 K, wet, mean 11 °C, rolling. The Midwest: 14.5 K.
    expect(hedgeShare(6, 0.7, 11, 0.04, 0.7)).toBeGreaterThan(0.8);
    expect(hedgeShare(14.5, 0.45, 10, 0.01, 0.7)).toBeLessThanOrEqual(0.12);
    expect(hedgeShare(14.5, 0.45, 10, 0.01, 0.7)).toBeGreaterThan(0);
    // The tropics have small seasonal ranges too, and no bocage.
    expect(hedgeShare(2, 0.8, 26, 0.04, 0.7)).toBe(0);
    // A region of the same climate with another tradition.
    expect(hedgeShare(6, 0.7, 11, 0.04, 0.2)).toBe(0);
  });

  it('finds field boundaries, the same seen from either field', () => {
    const pts = line(3000, 1);
    let near = 0;
    let prev: string | null = null;
    for (const [x, y, z] of pts) {
      const f = fieldAt(x, y, z, seed);
      expect(f.edge).toBeGreaterThanOrEqual(-1e-6);
      const key = f.cell.join(',');
      // Where the field changes, the point is on (within a step of) the boundary.
      if (prev !== null && key !== prev) expect(f.edge).toBeLessThan(1.5);
      if (f.edge < 1) near++;
      prev = key;
      expect(edgeDraw(f.cell, f.cell2, seed)).toBe(edgeDraw(f.cell2, f.cell, seed));
    }
    expect(near).toBeGreaterThan(0);
  });
});

describe('the forest pattern (WP-2.50)', () => {
  it('warps the stands lattice by noise, within its amplitude (D-294)', () => {
    let moved = 0;
    for (const [x, y, z] of line(500, 37)) {
      const [wx, wy, wz] = standPoint(x, y, z, seed);
      const d = Math.hypot(wx - x, wy - y, wz - z);
      expect(d).toBeLessThanOrEqual(STAND_WARP.amp * Math.sqrt(3) + 1e-6);
      moved = Math.max(moved, d);
    }
    expect(moved).toBeGreaterThan(STAND_WARP.amp * 0.3);
  });

  it('mixes stands in the transition, keeps the cold and the warmth pure (D-295)', () => {
    const us = Array.from({ length: 1001 }, (_, k) => k / 1000);
    for (const u of us) {
      expect(coniferFraction(1, u)).toBe(1);
      expect(coniferFraction(0, u)).toBe(0);
    }
    for (const share of [0.2, 0.5, 0.8]) {
      const fr = us.map((u) => coniferFraction(share, u));
      const mean = fr.reduce((a, b) => a + b, 0) / fr.length;
      expect(mean).toBeCloseTo(share, 2);
    }
    const mid = us.map((u) => coniferFraction(0.5, u));
    expect(mid.filter((f) => f < 0.1).length).toBeGreaterThan(50);
    expect(mid.filter((f) => f > 0.9).length).toBeGreaterThan(50);
    expect(mid.filter((f) => f > 0.3 && f < 0.7).length).toBeGreaterThan(150);
  });

  it('lets trees near a border belong to the stand across it, none far inside (D-294)', () => {
    let swapped = 0;
    let far = 0;
    for (const [x, y, z] of line(4000, 3)) {
      const own = standAt(x, y, z, 0.5, 0, seed);
      const near = treeStandAt(x, y, z, 0.5, 0, seed, 0);
      if (near.cell.join() !== own.cell.join()) swapped++;
      // A draw of 0.5 or more always keeps the tree in its own stand.
      expect(treeStandAt(x, y, z, 0.5, 0, seed, 0.5).cell).toEqual(own.cell);
      if (near.cell.join() === own.cell.join()) far++;
    }
    // Along 12 km of stands about 220 m across, most points lie within BORDER_MIX m of a
    // border; the share of trees that cross (a draw against 0.5 down to 0) is about a sixth.
    expect(swapped / 4000).toBeGreaterThan(0.1);
    expect(swapped / 4000).toBeLessThan(0.95);
    let crossed = 0;
    line(4000, 3).forEach(([x, y, z], k) => {
      const pick = ((k * 0.618034) % 1) as number;
      if (
        treeStandAt(x, y, z, 0.5, 0, seed, pick).cell.join() !==
        standAt(x, y, z, 0.5, 0, seed).cell.join()
      )
        crossed++;
    });
    expect(crossed / 4000).toBeGreaterThan(0.05);
    expect(crossed / 4000).toBeLessThan(0.3);
    expect(far).toBeGreaterThan(0);
    expect(BORDER_MIX).toBeLessThan(STAND_CELL / 2);
  });

  it('roughens a straight edge by tens of meters (D-299)', () => {
    // The density rises from 0 to 1 over 48 m along x, as the map's does between two samples;
    // find where each of 60 lines across it, 37 m apart, first reaches the canopy threshold.
    const R = 6.371e6;
    const at: number[] = [];
    for (let k = 0; k < 60; k++) {
      let x = 0;
      while (x < 400 && forestCover(x, k * 37, R, Math.min(1, x / 48), 0, seed) < CANOPY_THRESHOLD)
        x += 1;
      at.push(x);
    }
    const mean = at.reduce((a, b) => a + b, 0) / at.length;
    const sd = Math.sqrt(at.reduce((a, b) => a + (b - mean) ** 2, 0) / at.length);
    expect(sd).toBeGreaterThan(8);
    expect(Math.max(...at) - Math.min(...at)).toBeLessThan(300);
  });

  it('opens clearings in moderate forest, rarely in dense forest, and thins steep ground (D-296, D-297)', () => {
    const pts = line(3000, 7);
    const closed = (f: number, slope: number) =>
      pts.filter(([x, y, z]) => forestCover(x, y, z, f, slope, seed) >= CANOPY_THRESHOLD).length /
      pts.length;
    for (const [x, y, z] of pts.slice(0, 200))
      for (const f of [0, 0.3, 0.6, 1])
        expect(forestCover(x, y, z, f, 0, seed)).toBeLessThanOrEqual(
          f + EDGE_ROUGH.amp * 4 * f * (1 - f) + 1e-9,
        );
    // Full forest keeps glades (a few percent to a sixth of it); density 0.6 is about half open.
    expect(closed(1, 0)).toBeGreaterThan(0.84);
    expect(closed(1, 0)).toBeLessThan(0.98);
    expect(closed(0.6, 0)).toBeGreaterThan(0.2);
    expect(closed(0.6, 0)).toBeLessThan(0.65);
    // Steep ground: spotty on a steep slope, bare on a cliff.
    const steep = closed(1, (STEEP.from + STEEP.to) / 2);
    expect(steep).toBeGreaterThan(0.1);
    expect(steep).toBeLessThan(0.9);
    expect(closed(1, STEEP.to + 0.6)).toBe(0);
    expect(canopyHeight(...pts[0]!, 1, 10, seed, STEEP.to + 0.6)).toBe(0);
  });
});
