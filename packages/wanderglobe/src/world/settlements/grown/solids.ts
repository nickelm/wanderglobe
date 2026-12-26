/**
 * What a body meets of a composed house (P-065, stage 4), in the terms of
 * `world/obstacles/solid.ts`: one block to the eaves for each mass of an ordinary house, on the
 * ground floor's wall line whatever its lean and its jetties draw; porches and steps to walk on;
 * and for a house one can enter its walls with a gap at the door, its floors, stair and furniture.
 */
import { cos, sin } from '../../../core/exact';
import { SKIRT, skirtOf, type HouseBuild, type HouseSolid } from './composeTypes';
import type { House } from './types';

/** A solid in the settlement's plan frame: `box()`'s numbers, heights over the sphere (m). */
export interface PlanSolid {
  what: string;
  cls: HouseSolid['cls'];
  /** Its middle (m, the settlement's frame) and the direction of its length (rad from east). */
  x: number;
  y: number;
  angle: number;
  halfLength: number;
  halfWidth: number;
  base: number;
  top: number;
}

/** Every collision box of a house, in the build frame, its foot `skirt` m under the ground. */
export function buildSolids(b: HouseBuild, skirt = SKIRT): HouseSolid[] {
  const out: HouseSolid[] = [...b.outside];
  b.masses.forEach((m, i) => {
    // The main mass of an enterable house is its walls and what they hold.
    if (i === 0 && b.interior) out.push(...b.interior.solids);
    else {
      const f = b.footprint[i]!;
      const x0 = f[0]!;
      const x1 = f[2]!;
      const z1 = -f[1]!;
      const z0 = -f[5]!;
      out.push({
        what: 'building',
        cls: 'block',
        x: (x0 + x1) / 2,
        z: (z0 + z1) / 2,
        halfX: (x1 - x0) / 2,
        halfZ: (z1 - z0) / 2,
        base: m.y0 - skirt,
        top: m.y1,
      });
    }
  });
  return out;
}

/** The same in the settlement's plan, for `world/obstacles`. */
export function houseSolids(house: House, b: HouseBuild): PlanSolid[] {
  const c = cos(house.angle);
  const s = sin(house.angle);
  return buildSolids(b, skirtOf(house)).map((q) => ({
    what: q.what,
    cls: q.cls,
    x: house.x + c * q.x + s * q.z,
    y: house.y + s * q.x - c * q.z,
    angle: house.angle,
    halfLength: q.halfX,
    halfWidth: q.halfZ,
    base: house.floorZ + q.base,
    top: house.floorZ + q.top,
  }));
}
