/**
 * The marks as the world view's sites (`Site` of `@nickelm/wanderglobe/world`, P-079): places it
 * lays, by the writer, when the eye comes near.
 */
import { Vec3d } from '@nickelm/wanderglobe/core';
import { markKey } from './oldRoads';
import { seatsOf } from './marks';
import type { Mark } from './marks';
import { SITE_TUNING } from './site';
import type { SiteLand } from './site';
import { writeMark } from './writer';
import type { Graveyard, Written } from './writer';

export interface MarkSite {
  key: string;
  at: [number, number, number];
  reach: number;
  lay(ground: SiteLand): Generator<void, Written | string>;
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

/** A graveyard, and the ruin whose dead lie there. */
export interface GraveyardAt extends Graveyard {
  ruin: number;
  name: string;
}

/**
 * The graveyard nearest to a place, null where none is within `range` m: for whoever wakes the dead
 * there. `want` lays a ruin and tells what became of it (`SiteLayer.want`). A town's record lies up to
 * a few kilometers from where its ruin came to stand, so the ones that could still be nearer are
 * laid as well.
 */
export async function graveyardNear(
  at: Readonly<Vec3d>,
  range: number,
  marks: readonly Mark[],
  radius: number,
  want: (key: string) => Promise<object | string | null>,
): Promise<GraveyardAt | null> {
  const seats = seatsOf(marks, radius);
  const from = marks.flatMap((mark, i) =>
    mark.edit.call === 'addRuin' && mark.edit.temple > 0
      ? [{ mark, far: seats[i].distanceTo(at) * radius }]
      : [],
  );
  from.sort((a, b) => a.far - b.far);
  let best: GraveyardAt | null = null;
  let least = range;
  for (const { mark, far } of from) {
    if (far - SITE_TUNING.reach - mark.edit.radius > least) break;
    const got = await want(markKey(mark.id));
    const yard = got && typeof got === 'object' ? (got as Partial<Written>).graveyard : undefined;
    if (!yard) continue;
    const away = new Vec3d(...yard.dir).distanceTo(at) * radius;
    if (away < least) [least, best] = [away, { ...yard, ruin: mark.id, name: mark.name }];
  }
  return best;
}
