/** Finds the ground on which a group of the land can stand: near where the director wants it, dry and off the road (WP-3.22). */
import { MAX_TILE_LEVEL, Vec3d } from '@nickelm/wanderglobe/core';
import { offsetPoint } from '@nickelm/wanderglobe/edits';
import type { WorldQuery } from '@nickelm/wanderglobe/query';
import { HAUNTS } from './numbers';
import type { Haunt, Haunts } from './haunts';
import type { Unmade } from './wake';

export type CampGround = Pick<WorldQuery, 'walkable' | 'surface' | 'slope' | 'request'>;

const CAMP = {
  /** Where it is looked for: rings this far (m) round the wanted place, in eight directions. */
  rings: [0, 20, 45, 80],
  /** And for one that lives at something that stands there, on ground that slopes more, over less of it. */
  close: { rings: [0, 4, 8, 13], slope: 0.6, footprint: 5 },
  /** The mean slope (rise over run) over this footprint (m) a resting group wants. */
  slope: 0.35,
  footprint: 12,
  body: { height: 2.4, radius: 0.8, stand: 0.5, wade: 0.05 },
  /** Ground read on a coarser tile than this is not known well enough. */
  level: MAX_TILE_LEVEL - 3,
};

/** The place nearest to where `haunt` is wanted that will do, or why there is none. */
export function campOn(
  ground: CampGround,
  haunts: Pick<Haunts, 'outside'>,
  haunt: Pick<Haunt, 'dir' | 'close'>,
  radius: number,
): Vec3d | Unmade {
  const middle = new Vec3d(...haunt.dir);
  const { rings, slope: most, footprint } = haunt.close ? CAMP.close : CAMP;
  for (const ring of rings)
    for (let k = 0; k < (ring ? 8 : 1); k++) {
      const d = ring ? offsetPoint(middle, (k * Math.PI) / 4, ring, 0, radius) : middle;
      const on = ground.surface(d);
      if (!on || on.level < CAMP.level) {
        ground.request(d);
        return 'wait';
      }
      if (on.water || on.road) continue;
      if (haunts.outside(d.x, d.y, d.z) < HAUNTS.clear) continue;
      const slope = ground.slope(d, { footprint });
      if (!slope || slope.slope > most) continue;
      if (ground.walkable(d, CAMP.body)?.ok) return d;
    }
  return 'never';
}
