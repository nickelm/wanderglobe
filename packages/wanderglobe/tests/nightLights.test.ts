import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { localFrame } from '../src/render/world/infra/infraScene';
import { angleForHeading, instanceAxes } from '../src/render/world/infra/structureLayer';

describe('instance frame', () => {
  it('turns a model +x onto its compass heading, right-handed', () => {
    const up = new Vec3d(0.3, 0.8, 0.52).normalize();
    const { east, north } = localFrame(up);
    const ax = new Vec3d();
    const az = new Vec3d();
    for (const h of [0, 0.7, Math.PI / 2, 2.5]) {
      instanceAxes(up, angleForHeading(h), ax, az);
      const fwd = east.clone().scale(Math.sin(h)).addScaled(north, Math.cos(h));
      expect(ax.dot(fwd)).toBeCloseTo(1, 6);
      // Model frame: +x forward, +y up, +z right, and x × y = z.
      expect(ax.clone().cross(up).dot(az)).toBeCloseTo(1, 6);
    }
  });
});
