/**
 * The marks as the world view's sites (`Site` of `@nickelm/wanderglobe/world`, P-079): places it
 * lays, by the writer, when the eye comes near.
 */
import type { Vec3d } from '@nickelm/wanderglobe/core';
import { markKey } from './oldRoads';
import { seatsOf } from './marks';
import type { Mark } from './marks';
import { SITE_TUNING } from './site';
import type { Ground } from './site';
import { writeMark } from './writer';
import type { Written } from './writer';

export interface MarkSite {
  key: string;
  at: [number, number, number];
  reach: number;
  lay(ground: Required<Ground>): Generator<void, Written | string>;
}

/**
 * A mark takes only ground nearer to its own seat than to any other's, so none depends on which
 * was laid first. `seed` is the record's.
 */
export function sitesOf(marks: readonly Mark[], seed: string, radius: number): MarkSite[] {
  const seats = seatsOf(marks, radius);
  return marks.map((mark, i) => {
    const seat = seats[i];
    // A ring round a footprint is read as far out as this (`findSite`).
    const reach = SITE_TUNING.reach + 1.4 * mark.edit.radius + 200;
    const beside = seats.filter((s, j) => j !== i && s.distanceTo(seat) * radius < 2 * reach);
    // Its whole footprint on its own side of the line halfway to the next one.
    const others = (d: Readonly<Vec3d>, size: number): boolean =>
      beside.some((s) => (s.distanceTo(d) - seat.distanceTo(d)) * radius < 2 * size);
    return {
      key: markKey(mark.id),
      at: [seat.x, seat.y, seat.z],
      reach,
      lay: (ground) =>
        writeMark(
          seed,
          mark,
          { ...ground, taken: (d, size) => ground.taken(d, size) || others(d, size) },
          seat,
        ),
    };
  });
}
