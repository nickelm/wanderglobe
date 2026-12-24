/**
 * The spline the tiles and the water plan read the global grid by (WP-2.167): no straight cut on
 * the lines through the cells' centers, where four other cells become the nearest, however great
 * the steps beside them; no swing past the cells; the cliffs as high and as steep as before.
 */
import { describe, expect, it } from 'vitest';
import { cubeFaceUvToDirection } from '../src/core/coords';
import type { CubeFace } from '../src/core/coords';
import { rng } from '../src/core/rng';
import { Vec3d } from '../src/core/vec3d';
import { catmullRom, gridSpline, splineMapSampler } from '../src/world/water/ground';
import { ESCARPMENT, escarpmentGrid } from './gpu/escarpment';

const N = ESCARPMENT.n;
const map = escarpmentGrid();
const read = splineMapSampler(map, N);
const d = new Vec3d();
/** The height at (x, y), in cells from a face's corner; whole numbers are the cells' centers. */
const at = (face: number, x: number, y: number) =>
  read(cubeFaceUvToDirection(face as CubeFace, (x + 0.5) / N, (y + 0.5) / N, d));
/** Meters of height per cell, no steeper than the steps of the grid allow. */
const STEEPEST = 2 * (ESCARPMENT.high + ESCARPMENT.rough - ESCARPMENT.low);
const r = rng('grid-spline', 'places');

describe('the spline over the global grid', () => {
  it('has no cut on the grid lines, beside the greatest steps', () => {
    const e = 1e-5;
    let most = 0;
    for (let k = 0; k < 40_000; k++) {
      const face = r.int(6);
      const line = 1 + r.int(N - 2);
      const along = 1 + (N - 3) * r.nextFloat();
      const jump = (x0: number, y0: number, x1: number, y1: number) =>
        Math.abs(at(face, x1, y1) - at(face, x0, y0));
      most = Math.max(
        most,
        jump(line - e, along, line + e, along),
        jump(along, line - e, along, line + e),
      );
    }
    // No more than the steepest slope climbs over the two hundred-thousandths of a cell.
    expect(most).toBeLessThan(2 * e * STEEPEST);
  });

  it('has no crease on them either: the slope goes on', () => {
    const e = 1e-3;
    let most = 0;
    for (let k = 0; k < 20_000; k++) {
      const face = r.int(6);
      const line = 1 + r.int(N - 2);
      const along = 1 + (N - 3) * r.nextFloat();
      const mid = at(face, line, along);
      most = Math.max(
        most,
        Math.abs(at(face, line - e, along) + at(face, line + e, along) - 2 * mid) / e,
      );
    }
    expect(most).toBeLessThan(0.02 * STEEPEST);
  });

  it('runs on over the edge of two faces', () => {
    let most = 0;
    const s = 1e-6;
    for (let k = 0; k < 4000; k++) {
      // Faces 0 (+X) and 4 (+Z) meet in the plane x = z.
      const y = -0.6 + (1.2 * k) / 4000;
      const h = [-s, s].map((a) =>
        read(d.set(Math.sin(Math.PI / 4 + a), y, Math.cos(Math.PI / 4 + a)).normalize()),
      );
      most = Math.max(most, Math.abs(h[1]! - h[0]!));
    }
    // The cells beyond an edge stand a little askew to the face's own rows.
    expect(most).toBeLessThan(0.01 * (ESCARPMENT.high - ESCARPMENT.low));
  });

  it('does not swing past the cells round it', () => {
    let past = 0;
    for (let k = 0; k < 40_000; k++) {
      const face = r.int(6);
      const [x, y] = [1 + (N - 3) * r.nextFloat(), 1 + (N - 3) * r.nextFloat()];
      const [i, j] = [Math.floor(x), Math.floor(y)];
      const four = [0, 1, N, N + 1].map((o) => map[(face * N + j) * N + i + o]!);
      const h = at(face, x, y);
      past = Math.max(past, h - Math.max(...four), Math.min(...four) - h);
    }
    expect(past).toBeLessThan(0.01 * (ESCARPMENT.high - ESCARPMENT.low));
  });

  it('passes through the cells and is Catmull–Rom’s on ground that climbs evenly', () => {
    for (let k = 0; k < 200; k++) {
      const [face, i, j] = [r.int(6), r.int(N), r.int(N)];
      expect(at(face, i, j)).toBeCloseTo(map[(face * N + j) * N + i]!, 6);
    }
    const ramp = (x: number, y: number) => 100 * x + 40 * y + 6 * x * y + 9 * x * x;
    const g = Array.from({ length: 16 }, (_, c) => ramp(c % 4, c >> 2));
    const rows = (x: number) =>
      [0, 4, 8, 12].map((o) => catmullRom(g[o]!, g[o + 1]!, g[o + 2]!, g[o + 3]!, x));
    for (let k = 0; k < 50; k++) {
      const [x, y] = [r.nextFloat(), r.nextFloat()];
      const [a, b, c, e] = rows(x);
      expect(gridSpline(g, x, y)).toBeCloseTo(catmullRom(a!, b!, c!, e!, y), 8);
    }
  });

  it('keeps a great cliff as high and as steep as Catmull–Rom does', () => {
    const cliff = Array.from({ length: 16 }, (_, c) => (c % 4 > 1 ? 1000 : 0));
    let [steepest, before] = [0, 0];
    for (let k = 0; k < 100; k++) {
      const [x0, x1] = [k / 100, (k + 1) / 100];
      steepest = Math.max(
        steepest,
        100 * (gridSpline(cliff, x1, 0.3) - gridSpline(cliff, x0, 0.3)),
      );
      before = Math.max(
        before,
        100 * (catmullRom(0, 0, 1000, 1000, x1) - catmullRom(0, 0, 1000, 1000, x0)),
      );
    }
    expect(gridSpline(cliff, 0, 0.3)).toBe(0);
    expect(gridSpline(cliff, 1, 0.3)).toBeCloseTo(1000, 9);
    expect(steepest).toBeGreaterThanOrEqual(before);
  });
});
