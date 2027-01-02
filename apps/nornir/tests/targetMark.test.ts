/** The target's mark (WP-2.307, D-1667): level with the ground, whatever its figure does. */
import { Vec3d } from '@nickelm/wanderglobe/core';
import { Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { TargetMark } from '../src/app/proving/targetMark';

const feet = new Vec3d(300_000, 400_000, 0);
const up = feet.clone().normalize();
const eye = feet.clone().addScaled(up, 5);
const body = { feet, radius: 0.4, tall: 1.8, fallen: false };
const upOf = (o: TargetMark['ring']) => new Vector3(0, 1, 0).applyQuaternion(o.quaternion);

describe('the mark of the target', () => {
  it('lies as the ground does, and its arrow stands upright over the head', () => {
    const mark = new TargetMark();
    const normal = new Vec3d(up.x, up.y, 0.5).normalize();
    mark.place({ ...body, normal }, eye, 2);
    expect(upOf(mark.ring).distanceTo(new Vector3(normal.x, normal.y, normal.z))).toBeLessThan(
      1e-6,
    );
    const straight = new Vector3(up.x, up.y, up.z);
    expect(upOf(mark.arrow).distanceTo(straight)).toBeLessThan(1e-6);
    expect(mark.arrow.position.dot(straight)).toBeGreaterThan(body.tall + 0.4);
    expect(mark.group.position.length()).toBeCloseTo(5, 6);
    mark.place({ ...body, normal: null }, eye, 2);
    expect(upOf(mark.ring).distanceTo(straight)).toBeLessThan(1e-6);
  });

  it('has no arrow over the fallen, and nothing without a target', () => {
    const mark = new TargetMark();
    mark.place({ ...body, normal: null, fallen: true }, eye, 0);
    expect([mark.group.visible, mark.arrow.visible]).toEqual([true, false]);
    mark.place(null, eye, 0);
    expect(mark.group.visible).toBe(false);
  });
});
