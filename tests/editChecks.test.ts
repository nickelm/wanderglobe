import { describe, expect, it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { Vec3d } from '../src/core/vec3d';
import {
  continuitySteps,
  EDIT_CHECKS,
  RasterWindow,
  scanWindow,
  spikeHits,
  steepMissed,
} from '../src/world/edits/checks';
import type { EditSurfaces } from '../src/world/edits/checks';
import { localFrame } from '../src/world/edits/frame';

const R = 500_000;
const C = latLonToDirection(0.3, 0.2);
const { east } = localFrame(C);
/** Meters east of the center. */
const x = (d: Readonly<Vec3d>) => d.clone().sub(C).dot(east) * R;

/** A level base at 100 m with `final` as the edit over it. */
function surfaces(final: (x: number) => number): EditSurfaces {
  return { base: () => 100, final: (d) => final(x(d)) };
}

describe("the edits' raster checks (WP-2.91)", () => {
  const window = () => new RasterWindow(C, 30, EDIT_CHECKS.raster, R);

  it('passes a cutting whose banks rise 1 : 1 and finds a pit a meter wide', () => {
    const cut = surfaces((e) => 100 - Math.max(0, 6 - Math.max(0, Math.abs(e) - 4)));
    expect(spikeHits(scanWindow(window(), cut), EDIT_CHECKS.creaseFloor)).toHaveLength(0);
    const pit = surfaces((e) => (Math.abs(e - 0.2) < 0.6 ? 90 : 100));
    const hits = spikeHits(scanWindow(window(), pit), EDIT_CHECKS.creaseFloor);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]!.lift).toBeLessThan(-5);
  });

  it('tells a steep bank from a step', () => {
    const bank = surfaces((e) => 100 + Math.max(0, Math.min(10, 3 * e)));
    const scanB = scanWindow(window(), bank);
    expect(continuitySteps(scanB, bank, 0.25, 5).steps).toHaveLength(0);
    const step = surfaces((e) => (e > 0.1 ? 102 : 100));
    const s = continuitySteps(scanWindow(window(), step), step, 0.25, 5);
    expect(s.steps.length).toBeGreaterThan(0);
    expect(s.worst).toBeCloseTo(2, 5);
  });

  it('leaves the holes the terrain does not draw out', () => {
    const pit = surfaces((e) => (Math.abs(e - 0.2) < 0.6 ? 90 : 100));
    const scan = scanWindow(window(), pit, EDIT_CHECKS.margin, (d) => Math.abs(x(d)) < 3);
    expect(spikeHits(scan, EDIT_CHECKS.creaseFloor)).toHaveLength(0);
  });

  it('counts a steep face a coarse level draws as gentle', () => {
    // A 6 m wide wall rising 1 : 1, then level: at 24 m between vertices it reads as ~0.25.
    const wall = surfaces((e) => 100 + Math.max(0, Math.min(6, e)));
    const scan = scanWindow(window(), wall);
    const fine = steepMissed(scan, wall, 3);
    const coarse = steepMissed(scan, wall, 24);
    expect(coarse.steep).toBeGreaterThan(0);
    expect(coarse.missed).toBeGreaterThan(fine.missed);
  });
});
