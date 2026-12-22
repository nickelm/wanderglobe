/**
 * The combat rules' line of sight through the engine's world queries (WP-2.122, D-838, D-891):
 * from 80% of the looker's height to 60% of the other's, over the drawn ground, the water and
 * what stands on them. A swimmer is seen by its head: an eye under the water is raised over it.
 * Where the ground between two is not loaded, they see each other, so a fight does not stop
 * while a tile loads.
 */
import { Vec3d } from '@nickelm/wanderglobe/core';
import type { WorldQuery } from '@nickelm/wanderglobe/query';
import type { Fighter } from './combat';

/** Shares of the bodies' heights the line runs between, and an eye's least height over water (m). */
export const SIGHT = { from: 0.8, to: 0.6, overWater: 0.2 };

export function querySight(query: WorldQuery): (from: Fighter, to: Fighter) => boolean {
  const a = new Vec3d();
  const b = new Vec3d();
  const eye = (f: Fighter, share: number, out: Vec3d) => {
    out.copy(f.feet).addScaled(f.up, f.spec.height * share);
    const w = query.water(f.up);
    if (w?.kind) {
      const least = query.radius + w.surface + SIGHT.overWater;
      const r = out.length();
      // A deep column over a tunnel, or a bridge over a river, leaves the eye where it is.
      if (r < least && least - r < f.spec.height) out.scale(least / r);
    }
    return out;
  };
  return (from, to) => query.sight(eye(from, SIGHT.from, a), eye(to, SIGHT.to, b)) ?? true;
}
