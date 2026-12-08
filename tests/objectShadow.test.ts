import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { DEG } from '../src/core/units';
import {
  AHEAD,
  ObjectShadow,
  SHADOW_REACH,
  SHADOW_SIZE,
  setObjectShadows,
  shadowFrame,
} from '../src/render/world/lighting/objectShadow';

const R = 500_000;
const texel = (2 * SHADOW_REACH) / SHADOW_SIZE;

/** A view at a place, its sun `elevation` up toward `azimuth` (rad from north, clockwise). */
function view(lat: number, lon: number, elevation: number, azimuth: number, h = 1.7) {
  const up = new Vec3d(Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon));
  const east = new Vec3d(0, 1, 0).cross(up).normalize();
  const north = up.clone().cross(east);
  const sun = new Vec3d()
    .addScaled(up, Math.sin(elevation))
    .addScaled(north, Math.cos(elevation) * Math.cos(azimuth))
    .addScaled(east, Math.cos(elevation) * Math.sin(azimuth))
    .normalize();
  return {
    eye: up.clone().scale(R + 120 + h),
    sun,
    forward: north.clone(),
    groundAt: () => 120,
    radius: R,
  };
}

describe('the objects shadow map', () => {
  it('snaps its center to the texels along the light axes, so the grid stays on the ground', () => {
    const v = view(40 * DEG, 10 * DEG, 30 * DEG, 200 * DEG);
    const a = shadowFrame(v);
    for (const step of [0.003, 0.05, 0.37, 1.9, 23.4]) {
      const eye = v.eye.clone().addScaled(v.forward, step);
      const b = shadowFrame({ ...v, eye });
      // The axes do not move with the eye; the center moves by whole texels along them.
      expect(b.right.distanceTo(a.right)).toBeLessThan(1e-12);
      const d = b.focus.clone().sub(a.focus);
      for (const axis of [b.right, b.up]) {
        const k = d.dot(axis) / texel;
        expect(Math.abs(k - Math.round(k))).toBeLessThan(1e-4);
      }
    }
    // Without the snap a small move shifts the grid by a fraction of a texel.
    const free = shadowFrame(
      { ...v, eye: v.eye.clone().addScaled(v.forward, 0.05) },
      undefined,
      undefined,
      undefined,
      false,
    );
    const k =
      free.focus
        .clone()
        .sub(shadowFrame(v, undefined, undefined, undefined, false).focus)
        .dot(free.up) / texel;
    expect(Math.abs(k - Math.round(k))).toBeGreaterThan(0.01);
  });

  it('centers the map on the ground under the eye, with a right-handed light frame', () => {
    const v = view(-12 * DEG, 140 * DEG, 8 * DEG, 90 * DEG);
    const f = shadowFrame(v);
    const ground = v.eye
      .clone()
      .normalize()
      .scale(R + 120);
    const along = f.focus.clone().sub(ground);
    expect(Math.abs(f.focus.length() - (R + 120))).toBeLessThan(0.5);
    // AHEAD of the reach ahead along the view (none: under the eye, within a texel's snap).
    expect(along.dot(v.forward)).toBeGreaterThan(AHEAD * SHADOW_REACH - 2 * texel);
    expect(along.length()).toBeLessThan(AHEAD * SHADOW_REACH + 2 * texel);
    const back = f.right.clone().cross(f.up);
    expect(back.distanceTo(v.sun)).toBeLessThan(1e-9);
    expect(Math.abs(f.right.dot(v.sun))).toBeLessThan(1e-12);
  });

  it('takes its switch as the URL and the render preview give it', () => {
    const s = new ObjectShadow(true, 64, 10);
    setObjectShadows(s, 'off');
    expect(s.enabled).toBe(false);
    setObjectShadows(s, 'trees,walker');
    expect(s.enabled).toBe(true);
    expect(s.casters).toEqual({
      trees: true,
      buildings: false,
      props: false,
      cover: false,
      walker: true,
    });
    setObjectShadows(s, 'on');
    expect(Object.values(s.casters).every(Boolean)).toBe(true);
    expect(() => setObjectShadows(s, 'trees,clouds')).toThrow(/clouds/);
  });
});
