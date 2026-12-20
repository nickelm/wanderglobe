/**
 * The retaining walls over the tunnel mouths (WP-2.134, D-742), from the edit stack's records
 * (`RetainingWall`, src/world/edits/retaining.ts): the tunnel kit's dressed stone, one sheared
 * block per stretch of the wall's line (`tunnel-retaining`), its flagged top a hand's breadth
 * over the upper road's edge, its face on the cut `RETAIN.thickness` m out, its base under the
 * cut's level by the footing, and a coping of lighter stone along the face
 * (`tunnel-retaining-coping`). The edit stack holds the ground under the wall at the road's
 * level and the cut's, the step between them in the middle of the body (`wallOperators`), so
 * every facet across the step lies under the stone. Merged per wall like a bridge, and drawn
 * by the bridges' layer with their material. Pure: no three.js.
 */
import { Vec3d } from '../../../core/vec3d';
import { RETAIN } from '../../../world/edits/retaining';
import type { RetainingWall } from '../../../world/edits/retaining';
import { mergeParts } from './bridgeKit';
import type { BridgeGeometry, Placement } from './bridgeKit';

/** The wall's proportions as drawn (m). */
export const RETAINING_KIT = {
  /** The flagged top over the road's edge: clear of the ground the stack holds at the road's level. */
  lift: 0.12,
  /** Each block overlaps the next by this much along the line, so the joints on a bend stay shut. */
  overlap: 0.05,
};

const point = (a: Float64Array, i: number): Vec3d =>
  new Vec3d(a[i * 3]!, a[i * 3 + 1]!, a[i * 3 + 2]!);

/** A wall's kit parts in the planet frame. */
export function placeRetainingWall(w: RetainingWall, R: number): Placement[] {
  const parts: Placement[] = [];
  const n = w.top.length;
  const back = RETAIN.back;
  const deep = RETAIN.thickness + back;
  for (let i = 0; i + 1 < n; i++) {
    const pa = point(w.points, i);
    const pb = point(w.points, i + 1);
    const out = point(w.out, i).add(point(w.out, i + 1));
    const mid = pa.clone().add(pb).normalize();
    // The way out, level at the segment's middle.
    out.addScaled(mid, -out.dot(mid)).normalize();
    const topA = w.top[i]! + RETAINING_KIT.lift;
    const topB = w.top[i + 1]! + RETAINING_KIT.lift;
    const A = pa.clone().scale(R + topA);
    const B = pb.clone().scale(R + topB);
    const x = B.clone().sub(A);
    const len = x.length();
    if (!(len > 1e-3)) continue;
    x.scale((len + 2 * RETAINING_KIT.overlap) / len);
    const depth =
      Math.max(w.top[i]! - w.base[i]!, w.top[i + 1]! - w.base[i + 1]!) + RETAINING_KIT.lift;
    const at = A.clone().add(B).scale(0.5);
    // The body: from `back` m over the road to the face, its top on the line.
    parts.push({
      model: 'tunnel-retaining',
      at: at.clone().addScaled(out, -back),
      x,
      y: mid.clone().scale(depth),
      z: out.clone().scale(deep),
    });
    // The coping along the face (a wall across a road's end has its face where the road ends).
    parts.push({
      model: 'tunnel-retaining-coping',
      at: at.clone().addScaled(out, RETAIN.thickness),
      x,
      y: mid.clone(),
      z: out.clone(),
    });
  }
  return parts;
}

/** A wall merged into one geometry about its first point on the sphere. */
export function assembleRetainingWall(w: RetainingWall, R: number): BridgeGeometry {
  return mergeParts(placeRetainingWall(w, R), point(w.points, 0).scale(R));
}

/** A wall's middle (unit direction) and length (m), for the layer's range test. */
export function retainingWallExtent(
  w: RetainingWall,
  R: number,
): { center: Vec3d; length: number } {
  const n = w.top.length;
  const center = new Vec3d();
  let length = 0;
  for (let i = 0; i < n; i++) {
    center.add(point(w.points, i));
    if (i > 0) length += point(w.points, i).distanceTo(point(w.points, i - 1)) * R;
  }
  return { center: center.normalize(), length: length + 2 * RETAIN.thickness };
}
