/**
 * The ground beside a road (WP-2.103, D-719): at each point of a corridor, how the drawn ground
 * rises across the road on its left and on its right, measured where the profile reads the
 * ground (the alignment's workers, on the data tiles with the render detail). The berms' bake
 * (`berms.ts`) takes each side of a cross-section as a half-plane through the centerline's
 * ground with that slope — the road engineer's side-hill section — to measure the strict
 * formation's cut and fill per station and to find the downhill bank.
 *
 * Pure: no GPU, no three.js.
 */
import { Vec3d } from '../../core/vec3d';
import { STRUCTURE } from './alignment';
import { NETWORK, UNROUTED } from './link';
import type { AlignedLink } from './link';

/** Where the ground is read across a road (m from the centerline, each side; tuning values). */
export const SIDE = {
  offsets: [8, 20] as readonly number[],
  /** A slope steeper than this (m/m) is clamped: the half-plane is a section's summary. */
  max: 3,
} as const;

/**
 * Per point of `link`, the ground's rise (m per m outward) on its left and its right (two values
 * per point, left first; left is the side of `up × along`), by least squares through the point's
 * own ground at `SIDE.offsets`; 0 off the corridors (structures, paths, unrouted pieces) and
 * where a side's samples fall off the tiles (`height` returning null).
 */
export function linkSides(
  link: Pick<AlignedLink, 'points' | 'ground' | 'structure' | 'cls' | 'network'>,
  height: (d: Readonly<Vec3d>) => number | null,
  radius: number,
): Float32Array {
  const n = link.ground.length;
  const out = new Float32Array(n * 2);
  if (link.network === NETWORK.Path || n < 2) return out;
  const p = new Vec3d();
  const a = new Vec3d();
  const b = new Vec3d();
  const left = new Vec3d();
  const q = new Vec3d();
  const P = link.points;
  for (let i = 0; i < n; i++) {
    if (link.structure[i] !== STRUCTURE.Corridor || link.cls[i] === UNROUTED) continue;
    p.set(P[i * 3]!, P[i * 3 + 1]!, P[i * 3 + 2]!);
    const i0 = Math.max(0, i - 1);
    const i1 = Math.min(n - 1, i + 1);
    a.set(P[i0 * 3]!, P[i0 * 3 + 1]!, P[i0 * 3 + 2]!);
    b.set(P[i1 * 3]!, P[i1 * 3 + 1]!, P[i1 * 3 + 2]!);
    // The along direction, tangent at p; left = up × along.
    b.sub(a);
    b.addScaled(p, -b.dot(p));
    if (b.length() < 1e-12) continue;
    b.normalize();
    left.copy(p).cross(b).normalize();
    const g0 = link.ground[i]!;
    for (let side = 0; side < 2; side++) {
      const sign = side === 0 ? 1 : -1;
      let num = 0;
      let den = 0;
      for (const u of SIDE.offsets) {
        q.copy(p)
          .addScaled(left, (sign * u) / radius)
          .normalize();
        const g = height(q);
        if (g === null) continue;
        num += u * (g - g0);
        den += u * u;
      }
      if (den > 0) out[i * 2 + side] = Math.max(-SIDE.max, Math.min(SIDE.max, num / den));
    }
  }
  return out;
}

/** A ground sampler that reads null where a sample falls off its tiles (its `missing` count grows). */
export function softHeight(s: {
  height: (d: Readonly<Vec3d>) => number;
  missing: () => number;
}): (d: Readonly<Vec3d>) => number | null {
  return (d) => {
    const m = s.missing();
    const h = s.height(d);
    return s.missing() > m ? null : h;
  };
}
