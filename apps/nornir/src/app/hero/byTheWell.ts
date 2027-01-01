/**
 * Where a hero that fell wakes (WP-3.38, P-097): by the well of the village it is of, or in the middle of
 * one that has none, or whose streets are not laid out yet.
 */
import type { Vec3d } from '@nickelm/wanderglobe/core';
import { offsetPoint } from '@nickelm/wanderglobe/edits';
import type { Waking } from '../challenge/play';

/** What of a settlement's plan this needs: its marks, in meters east (`x`) and north (`y`) of its middle. */
export interface WellTown {
  readonly center: Readonly<Vec3d>;
  readonly plan: {
    readonly landmarks: readonly { name: string; x: number; y: number; size: number }[];
  } | null;
}

/** What the settlement generator calls it. */
const WELL = 'the Well';
/** So far from the well one stands (m), on the side of the village's middle. */
const BESIDE = 2.5;

export function byTheWell(
  village: { name: string; dir: Readonly<Vec3d> },
  towns: readonly WellTown[],
  radius: number,
): Waking {
  const away = (t: WellTown) => t.center.distanceTo(village.dir);
  const town = [...towns].sort((a, b) => away(a) - away(b))[0];
  const well = town?.plan?.landmarks.find((l) => l.name === WELL);
  if (!town || !well) return { spot: village.dir, heading: 0, where: `in ${village.name}` };
  const far = Math.hypot(well.x, well.y);
  // Toward the middle; south of a well that stands in it.
  const [e, n] = far > 1 ? [-well.x / far, -well.y / far] : [0, -1];
  const off = BESIDE + well.size;
  return {
    spot: offsetPoint(town.center, 0, well.y + n * off, well.x + e * off, radius),
    heading: Math.atan2(-e, -n),
    where: `by the well of ${village.name}`,
  };
}
