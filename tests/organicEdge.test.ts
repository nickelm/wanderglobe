/**
 * Organic cover edges (WP-2.44, D-245): the warp of a vertex's material sample is bounded, smooth,
 * the same for a vertex at every level, nothing at a face's edge, and moves the edges of the
 * samples' squares (tests/gpu/detailKernel.test.ts checks the kernel against the CPU to the bit).
 */
import { describe, expect, it } from 'vitest';
import {
  FACE_FADE,
  organicSample,
  organicWarp,
  WARP_LEVEL,
  WARP_MAX,
} from '../src/render/common/terrain/organicEdge';

const N = 256 << WARP_LEVEL;

describe('organic cover edges', () => {
  it('stays within its bound and the tile border', () => {
    let worst = 0;
    for (let k = 0; k < 20000; k++) {
      const gx = FACE_FADE + ((k * 7919) % (N - 2 * FACE_FADE));
      const gy = FACE_FADE + ((k * 104729) % (N - 2 * FACE_FADE));
      for (const c of [0, 1]) worst = Math.max(worst, Math.abs(organicWarp(3, gx, gy, c)) / 256);
    }
    expect(worst).toBeLessThanOrEqual(WARP_MAX);
    expect(WARP_MAX).toBeLessThan(1.5);
    // It is used: the warp reaches most of its range.
    expect(worst).toBeGreaterThan(0.6 * WARP_MAX);
  });

  it('varies smoothly: neighbors at level 12 differ by a few hundredths of a sample', () => {
    let worst = 0;
    const gx0 = 123456;
    const gy0 = 654321;
    for (let i = 0; i < 2000; i++)
      for (const c of [0, 1])
        worst = Math.max(
          worst,
          Math.abs(organicWarp(2, gx0 + i, gy0, c) - organicWarp(2, gx0 + i + 1, gy0, c)),
        );
    // The finest octave swings 2 × 90/256 of a sample over 32 samples, its steepest 1.5 times
    // that: at most 0.033 of a sample, 1.6 m, between vertices 0.75 m apart.
    expect(worst / 256).toBeLessThan(0.04);
  });

  it('gives a vertex the same sample at every level that has it', () => {
    for (let k = 0; k < 500; k++) {
      // A vertex of level 7 (every fourth sample of its tile), in data coordinates of level 6.
      const g7 = 4 * ((k * 977) % (256 << 7));
      const h7 = 4 * ((k * 1453) % (256 << 7));
      const fx = (g7 % (256 << 1)) / 2;
      const fy = (h7 % (256 << 1)) / 2;
      const a = organicSample(1, 7, g7, h7, fx, fy);
      for (let level = 8; level <= 12; level++) {
        const s = level - 7;
        expect(organicSample(1, level, g7 << s, h7 << s, fx, fy)).toEqual(a);
      }
    }
  });

  it('is nothing on a face edge and does not warp the finest bake', () => {
    for (const [gx, gy] of [
      [0, 5000],
      [N, 70000],
      [12345, 0],
      [99999, N],
    ] as const)
      expect([organicWarp(0, gx, gy, 0), organicWarp(0, gx, gy, 1)]).toEqual([0, 0]);
    expect(organicSample(0, 6, 1000, 2000, 10.4, 20.6)).toEqual([10, 21]);
  });

  it('moves the edges of the squares: a straight row of samples takes a wandering edge', () => {
    // Along a line of level-12 vertices 0.6 of a sample left of a column of sample centers,
    // the unwarped pick is the same column everywhere; the warped one changes along it.
    const picks = new Set<number>();
    for (let i = 0; i < 4096; i += 16) {
      const gy = 300000 + i;
      const [x] = organicSample(4, 12, 200000, gy, 100.4, (gy % 16384) / 64);
      picks.add(x);
    }
    expect(picks.size).toBeGreaterThan(1);
  });
});
