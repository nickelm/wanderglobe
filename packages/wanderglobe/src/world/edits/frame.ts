/**
 * Local frames on the sphere: the east and north unit vectors at a unit
 * direction, and points offset along a heading. Shared by the terrain edits,
 * the settlement planner, the cameras and the renderer.
 */
import * as exact from '../../core/exact';
import { Vec3d } from '../../core/vec3d';

/** Local east and north unit vectors at a unit direction. */
export function localFrame(p: Readonly<Vec3d>): { east: Vec3d; north: Vec3d } {
  const east = new Vec3d(0, 1, 0).cross(p);
  if (east.length() < 1e-9) east.set(1, 0, 0);
  east.normalize();
  const north = p.clone().cross(east);
  return { east, north };
}

/** The unit direction `along` m forward on `heading` and `across` m to its right from p. */
export function offsetPoint(
  p: Readonly<Vec3d>,
  heading: number,
  along: number,
  across: number,
  radius: number,
): Vec3d {
  const { east, north } = localFrame(p);
  const fx = exact.sin(heading);
  const fy = exact.cos(heading);
  // Right of heading: rotate (fx, fy) clockwise by 90°.
  const e = (fx * along + fy * across) / radius;
  const n = (fy * along - fx * across) / radius;
  return p.clone().addScaled(east, e).addScaled(north, n).normalize();
}
