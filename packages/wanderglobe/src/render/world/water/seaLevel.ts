/**
 * The painted sea under the tide. Its level is 0 unless it is told otherwise. The water's surface, a
 * layer of its own over the paint, moves with the tide, and where it sinks under the sea's level the
 * terrain has to give way: its water vertices go down to their bed, or by `drop`, whichever is
 * less, and the bed they lay bare is shaded as wet ground. Where that layer is not drawn (phones and
 * tablets) `paintTide` moves the paint itself: down to the tide's level the same way, and up by
 * `rise` at high tide. All are 0 unless set, and the terrain then draws what it always drew.
 *
 * This is the picture alone. What the world answers with is the queries' (`world/query/tide.ts`).
 */
import type { Node } from 'three/webgpu';
import { clamp, float, max, min, smoothstep, uniform } from 'three/tsl';
import { Vec3d } from '../../../core/vec3d';
import { localFrame } from '../../../world/edits/frame';

type F = Node<'float'>;

export const LOW_SEA = {
  /** The sea sinks in full out to the first distance from the eye (m), not at all from the second. */
  range: [4200, 6650] as const,
  /** How far the painted sea keeps under the lowest water near the eye: a share of it, and m. */
  under: 0.05,
  deeper: 0.1,
};

/** The share of the low tide that is drawn at a distance (m) from the eye. */
export const lowShare = (distance: F): F =>
  float(1).sub(smoothstep(LOW_SEA.range[0], LOW_SEA.range[1], distance)) as F;

export class LowSea {
  /** How far the painted sea sinks (m); less than 0 where the paint is the sea, at high tide. */
  readonly drop = uniform(0);
  /** Water from this height (m over the mean sea) up does not move; under it, by its share. */
  readonly high = uniform(1);

  /** How far painted water standing at `level` (m) sinks at a distance from the eye (m). */
  lower(level: F, distance: F): F {
    return this.drop
      .mul(lowShare(distance))
      .mul(clamp(float(1).sub(level.div(this.high)), 0, 1)) as F;
  }

  /**
   * How far a vertex sinks (m): from its drawn height toward its raw one, never under it. At high
   * tide less than 0: a vertex under water rises, by no more than its depth, so the sea climbs from
   * its shore and does not stand over it as behind a dam. Nothing but bounds round the drop, so at
   * mean tide not a bit of the picture changes.
   */
  sink(shown: F, raw: F, distance: F): F {
    const deep = max(shown.sub(raw), 0);
    return max(min(deep, this.lower(shown, distance)), deep.negate()) as F;
  }

  /** How deep the ebb has laid the sea's floor bare at a distance from the eye (m), 0 or more. */
  ebb(distance: F): F {
    return max(this.lower(float(0) as F, distance), 0) as F;
  }

  /** How far the sea has sunk under its mean level (m), 0 or more. */
  get sunk(): number {
    return Math.max(0, this.drop.value);
  }

  /** Sets all for a tide (`seaDrop`, `paintedSea`), or for none. */
  set(low: { drop: number; high: number; rise?: number } | null): void {
    this.drop.value = low ? low.drop - (low.rise ?? 0) : 0;
    this.high.value = low?.high ?? 1;
  }
}

const probe = new Vec3d();

/**
 * How far the painted sea sinks (m) round an eye over unit direction `d` at a tide given as a share
 * of half its range (−1 to 1), and the height from which water keeps its level. The range differs
 * along a coast, so the widest near the eye counts: the paint then lies under the water's surface
 * everywhere. Null at mean tide and over it. A continuous function of the place and the tide.
 */
export function seaDrop(
  coast: { tidalRange(d: Readonly<Vec3d>): number } | undefined,
  d: Readonly<Vec3d>,
  radius: number,
  tide: number,
): { drop: number; high: number } | null {
  if (!coast || !(tide < 0)) return null;
  let range = coast.tidalRange(d);
  const { east, north } = localFrame(d);
  for (const r of LOW_SEA.range)
    for (let k = 0; k < 8; k++) {
      const a = (Math.PI / 4) * k;
      probe
        .copy(d)
        .addScaled(east, (r / radius) * Math.cos(a))
        .addScaled(north, (r / radius) * Math.sin(a))
        .normalize();
      range = Math.max(range, coast.tidalRange(probe));
    }
  const high = 0.5 * range * (1 + LOW_SEA.under) + LOW_SEA.deeper;
  return { drop: -tide * high, high };
}

/**
 * The painted sea's own tide, where no layer of water is drawn over it: at the level a body floats
 * at under `d` (m, `drop` under the mean or `rise` over it), and the height from which water keeps
 * its level. Null at mean tide.
 */
export function paintedSea(
  coast: { tidalRange(d: Readonly<Vec3d>): number } | null,
  d: Readonly<Vec3d>,
  tide: number,
): { drop: number; rise: number; high: number } | null {
  if (!coast || !tide) return null;
  const high = Math.max(0.05, 0.5 * coast.tidalRange(d));
  return { drop: Math.max(0, -tide * high), rise: Math.max(0, tide * high), high };
}
