/**
 * The links of a walkability field (WP-2.123): the world's tunnels, bridges and fords, from its
 * alignment record. Each run of a road's or a path's points that the ground does not carry is one
 * link between the cells at its ends, whatever its structures: a bridge that ends in a tunnel is one.
 */
import * as exact from '../../core/exact';
import { Vec3d } from '../../core/vec3d';
import { STRUCTURE } from '../networks/alignment';
import { alignedPoint } from '../networks/alignments';
import type { Alignments } from '../networks/alignments';
import { fordRecords } from '../structures/bridgeRecords';
import { SLOPE_CLASS, WalkField, WATER_CLASS } from './field';
import type { WalkFieldData, WalkLink } from './field';

/** How far from a link's end its cell may be (cells): the cell of the end may be the river's. */
const SNAP = 2;

/** The dry, stood-on cell nearest a direction; its own where none is; −1 off the region. */
function endCell(f: WalkField, d: Readonly<Vec3d>): number {
  const c = f.cellAt(d);
  if (c < 0) return -1;
  const { w, h } = f.data;
  let best = c;
  let bestAt = Infinity;
  for (let dj = -SNAP; dj <= SNAP; dj++)
    for (let di = -SNAP; di <= SNAP; di++) {
      const i = (c % w) + di;
      const j = Math.floor(c / w) + dj;
      if (i < 0 || j < 0 || i >= w || j >= h) continue;
      const n = j * w + i;
      if (f.slope(n) > SLOPE_CLASS.slant || f.water(n) >= WATER_CLASS.deep) continue;
      const at = exact.hypot(di, dj);
      if (at < bestAt) {
        bestAt = at;
        best = n;
      }
    }
  return best;
}

function linkOf(
  f: WalkField,
  kind: WalkLink['kind'],
  points: readonly Vec3d[],
  heights: readonly number[],
): WalkLink | null {
  const a = endCell(f, points[0]!);
  const b = endCell(f, points[points.length - 1]!);
  if (a < 0 || b < 0 || a === b) return null;
  let length = 0;
  let up = 0;
  let down = 0;
  for (let i = 1; i < points.length; i++) {
    length += points[i]!.distanceTo(points[i - 1]!) * f.data.radius;
    const rise = heights[i]! - heights[i - 1]!;
    if (rise > 0) up += rise;
    else down -= rise;
  }
  return {
    kind,
    a,
    b,
    points: Float64Array.from(points.flatMap((p) => [p.x, p.y, p.z])),
    heights: Float32Array.from(heights),
    length,
    up,
    down,
  };
}

/** The links of `al` with both ends in the field, once its cells are filled. */
export function walkLinks(data: WalkFieldData, al: Alignments): WalkLink[] {
  const f = new WalkField(data);
  const out: WalkLink[] = [];
  const add = (l: WalkLink | null) => l && out.push(l);
  const p = new Vec3d();
  for (let k = 0; k < al.count; k++) {
    const from = al.offsets[k]!;
    const end = al.offsets[k + 1]!;
    for (let i = from; i < end; i++) {
      if (al.structure[i] === STRUCTURE.Corridor) continue;
      let j = i;
      let tunnel = false;
      let sea = false;
      for (; j < end && al.structure[j] !== STRUCTURE.Corridor; j++) {
        tunnel ||= al.structure[j] === STRUCTURE.Tunnel;
        sea ||= al.structure[j] === STRUCTURE.Sea;
      }
      const i0 = Math.max(from, i - 1);
      const i1 = Math.min(end - 1, j);
      i = j;
      // Nothing carries a walker over the sea.
      if (sea) continue;
      if (f.cellAt(alignedPoint(al, k, i0, p)) < 0 || f.cellAt(alignedPoint(al, k, i1, p)) < 0)
        continue;
      const points: Vec3d[] = [];
      const heights: number[] = [];
      for (let q = i0; q <= i1; q++) {
        points.push(alignedPoint(al, k, q));
        heights.push(al.design[q]!);
      }
      add(linkOf(f, tunnel ? 'tunnel' : 'bridge', points, heights));
    }
  }
  for (const r of fordRecords(al))
    if (f.cellAt(r.center) >= 0) add(linkOf(f, 'ford', r.line.points, r.line.deck));
  return out;
}
