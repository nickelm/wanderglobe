/**
 * The orientation HUD's readouts (WP-2.100): the heading and the pitch from the camera's
 * eye and look direction against `core/coords`' known directions, the readouts' formats,
 * the copy block's fields and `?hud=`'s modes. The DOM overlay itself is seen in the
 * browser (the compass strip, the moving map inset).
 */
import { describe, expect, it } from 'vitest';
import {
  headingDegrees,
  headingOf,
  formatLatLon,
  hudCopyBlock,
  hudModes,
  pitchOf,
} from '../src/app/hud';
import type { HudSnapshot } from '../src/app/hud';
import { latLonToDirection } from 'wanderglobe/internal/core/coords';
import { Vec3d } from 'wanderglobe/internal/core/vec3d';
import { DEG, PLANET_RADIUS } from 'wanderglobe/internal/core/units';

/** A camera eye at a latitude and longitude, at the planet's radius. */
const eyeAt = (latDeg: number, lonDeg: number): Vec3d =>
  latLonToDirection(latDeg * DEG, lonDeg * DEG).scale(PLANET_RADIUS);

describe('the orientation HUD (WP-2.100)', () => {
  it('bears clockwise from north at the known places', () => {
    const eye = eyeAt(0, 0);
    expect(headingOf(eye, new Vec3d(0, 1, 1))).toBeCloseTo(0, 6);
    expect(headingOf(eye, new Vec3d(1, 1, 0))).toBeCloseTo(45 * DEG, 6);
    expect(headingOf(eye, new Vec3d(1, 0, 0))).toBeCloseTo(90 * DEG, 6);
    expect(headingOf(eye, new Vec3d(0, -1, 1))).toBeCloseTo(180 * DEG, 6);
    // atan2 returns −π..π; the wrap into 0..360 is `headingDegrees`' work, as here.
    expect(headingDegrees(headingOf(eye, new Vec3d(-1, 0, 0)))).toBeCloseTo(270, 6);
    // At 90° E the horizon's east is −Z, and north is still toward the pole.
    const east = eyeAt(0, 90);
    expect(headingOf(east, new Vec3d(0, 0, -1))).toBeCloseTo(90 * DEG, 6);
    expect(headingOf(east, new Vec3d(0, 1, 0))).toBeCloseTo(0, 6);
    // In the southern hemisphere the pole's meridian still reads as north.
    const south = eyeAt(-57.3, 14.2);
    const up = south.clone().normalize();
    expect(headingOf(south, up.clone().add(new Vec3d(0, 1, 0)))).toBeCloseTo(0, 6);
  });

  it("falls to the eye's own longitude at the pole, where every way is south", () => {
    const pole = new Vec3d(0, PLANET_RADIUS, 0);
    expect(Number.isFinite(headingOf(pole, new Vec3d(1, 0, 0)))).toBe(true);
    expect(headingOf(pole, new Vec3d(0, 0, 1))).toBeCloseTo(0, 6);
  });

  it('pitches up and down from the horizon', () => {
    const eye = eyeAt(0, 0);
    expect(pitchOf(eye, new Vec3d(0, 1, 1))).toBeCloseTo(45 * DEG, 6);
    expect(pitchOf(eye, new Vec3d(1, 0, 0))).toBeCloseTo(0, 6);
    expect(pitchOf(eye, new Vec3d(0, 0, 1))).toBeCloseTo(90 * DEG, 6);
    expect(pitchOf(eye, new Vec3d(0, 0, -1))).toBeCloseTo(-90 * DEG, 6);
  });

  it('wraps the heading into 0 to 360 degrees', () => {
    expect(headingDegrees(0)).toBe(0);
    expect(headingDegrees(-10 * DEG)).toBeCloseTo(350, 6);
    expect(headingDegrees(370 * DEG)).toBeCloseTo(10, 6);
    expect(headingDegrees(359.9 * DEG)).toBeCloseTo(359.9, 6);
  });

  it('spells the hemispheres in the readouts', () => {
    expect(formatLatLon(-57.3 * DEG, 14.2 * DEG)).toBe('57.3000° S, 14.2000° E');
    expect(formatLatLon(0, -105 * DEG)).toBe('0.0000° N, 105.0000° W');
  });

  it('carries every number a report needs in the copy block', () => {
    const eye = eyeAt(-57.3, 14.2);
    const snap: HudSnapshot = {
      mode: 'walk',
      lat: -57.3 * DEG,
      lon: 14.2 * DEG,
      altitude: 1234,
      groundHeight: 1201,
      eye,
      // Due east along the horizon: heading 90°, pitch 0.
      forward: new Vec3d(Math.cos(14.2 * DEG), 0, -Math.sin(14.2 * DEG)),
      seed: '1983',
      url: 'seed=1983&mode=fly&lat=-57.3&lon=14.2&cam=-57.3,14.2,1234,90,0,50',
    };
    const block = hudCopyBlock(snap);
    const lines = block.split('\n');
    expect(lines[0]).toBe('Wanderglobe — seed 1983 — walk');
    expect(lines[1]).toContain('57.3000° S, 14.2000° E');
    expect(lines[1]).toContain('1234 m');
    expect(lines[1]).toContain('ground 1201 m');
    expect(lines[2]).toContain('heading 90.0°');
    expect(lines[2]).toContain('pitch 0.0°');
    expect(lines[3]).toContain('m (planet-centered, xyz)');
    for (const v of [eye.x, eye.y, eye.z]) expect(lines[3]).toContain(v.toFixed(0));
    expect(lines[4]).toBe(`?${snap.url}`);
    // Without ground under the eye, the ground line is simply shorter.
    snap.groundHeight = null;
    expect(hudCopyBlock(snap)).not.toContain('ground');
  });

  it('reads the parts ?hud= asks for, off under the benchmark', () => {
    expect(hudModes(null, false)).toEqual({ data: true, map: true });
    expect(hudModes(null, true)).toEqual({ data: false, map: false });
    expect(hudModes('data', true)).toEqual({ data: true, map: false });
    expect(hudModes('map', true)).toEqual({ data: true, map: true });
    expect(hudModes('off', false)).toEqual({ data: false, map: false });
  });
});
