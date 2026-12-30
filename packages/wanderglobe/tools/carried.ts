/**
 * The carried light (`render/world/lighting/carriedLight.ts`) in the previews, where no character
 * carries it: `CARRIED=ahead,right,up` (m from the eye, along the ground's level; 4,0.5,0.4) says
 * where it hangs.
 */
import type { Vec3d } from '../src/core/vec3d';
import type { CarriedLight } from '../src/render/world/lighting/carriedLight';

export function carryBefore(
  light: CarriedLight,
  eye: Readonly<Vec3d>,
  forward: Readonly<Vec3d>,
  /** In place of `CARRIED`. */
  given?: readonly number[],
): void {
  const [ahead = 4, right = 0.5, over = 0.4] =
    given ?? (process.env.CARRIED ?? '').split(',').filter(Boolean).map(Number);
  const up = light.at.copy(eye).normalize().clone();
  const level = up.clone().scale(-up.dot(forward)).add(forward).normalize();
  const side = level.clone().cross(up);
  light.at.copy(eye).addScaled(level, ahead).addScaled(side, right).addScaled(up, over);
  light.level = 1;
}
