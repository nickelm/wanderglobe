/**
 * Tracks (WP-2.3, D-067, D-140): the local roads that link the smaller villages
 * and the hamlets to each other and to the road network, as topology only. They
 * are not aligned with the world: the zone tier aligns local roads per zone when
 * it comes (D-069, WP-2.5); until then the map draws them and the world view does
 * not.
 *
 * A spanning forest grown outward from the network (Prim's algorithm with many
 * roots): the roots are the settlements on the road network and every point of
 * it; each settlement off it joins whichever already-joined settlement or root
 * is cheapest to reach within TRACK_TUNING.reach, so tracks to remote hamlets run
 * through nearer ones and branch like a tree. A link costs its length × the mean
 * movement cost (movement.ts) of the coarse cells at its ends; it may not cross the
 * sea, a lake or another landmass, which the coarse cells under it decide when the
 * link is taken. Rivers do not stop it: the coarse grid does not know on which bank
 * a hamlet stands, and the zone tier will ford or bridge them. A group of
 * settlements out of reach of the network grows its own tree from its largest
 * member; a settlement with nothing in reach keeps no track.
 *
 * Each track is one polyline of two points, from the settlement to what it joins: a
 * local road with a dirt surface and no traffic, in the order of the settlements.
 * Deterministic: no random numbers; ties break by the order links were found.
 */
import * as exact from '../../core/exact';
import { MinHeap } from '../../core/heap';
import { Vec3d } from '../../core/vec3d';
import { RoadClass, RoadSurface } from './graph';
import type { RoadNetwork, SettlementList } from './graph';
import type { GraphContext } from './input';
import { PointIndex } from './pointIndex';

export const TRACK_TUNING = {
  /** Longest track from a settlement to what it joins (m). */
  reach: 10e3,
  /** Spacing (m) of the samples that check a link for water. */
  sample: 1.5e3,
};

/**
 * Tracks from each settlement from `start` on (all smaller than those before it) to the
 * network of `roads`, the settlements before `start` and each other.
 */
export function buildTracks(
  ctx: GraphContext,
  s: SettlementList,
  start: number,
  roads: RoadNetwork,
  cost: Float32Array,
): RoadNetwork {
  const { grid, radius } = ctx;
  const label = ctx.labels.label;
  const n = s.population.length - start;
  const reach = TRACK_TUNING.reach / radius;
  // Roots: the settlements on the network and its points; then those off it.
  const roots = new PointIndex(Math.max(1e-3, reach));
  const rootCell: number[] = [];
  for (let i = 0; i < start; i++) {
    roots.add(s.points[i * 3]!, s.points[i * 3 + 1]!, s.points[i * 3 + 2]!);
    rootCell.push(s.cells[i]!);
  }
  const roadPoints = roads.points.length / 3;
  for (let p = 0; p < roadPoints; p++) {
    roots.add(roads.points[p * 3]!, roads.points[p * 3 + 1]!, roads.points[p * 3 + 2]!);
    rootCell.push(roads.cells[p]!);
  }
  const off = new PointIndex(Math.max(1e-3, reach));
  for (let h = 0; h < n; h++) {
    const i = start + h;
    off.add(s.points[i * 3]!, s.points[i * 3 + 1]!, s.points[i * 3 + 2]!);
  }
  const H = off.xyz;
  const R = roots.xyz;
  const cellOf = (h: number) => s.cells[start + h]!;
  /** Estimated cost: length × the mean movement cost of the two end cells. */
  const estimate = (chord2: number, a: number, b: number) =>
    Math.sqrt(chord2) * radius * 0.5 * (cost[a]! + cost[b]!);

  const v = new Vec3d();
  /** False where the straight link crosses the sea, a lake or onto another landmass. */
  const dry = (a: ArrayLike<number>, ao: number, b: ArrayLike<number>, bo: number) => {
    const ax = a[ao]!;
    const ay = a[ao + 1]!;
    const az = a[ao + 2]!;
    const dx = b[bo]! - ax;
    const dy = b[bo + 1]! - ay;
    const dz = b[bo + 2]! - az;
    const len = exact.hypot(dx, dy, dz) * radius;
    const steps = Math.max(1, Math.ceil(len / TRACK_TUNING.sample));
    let own = -2;
    let last = -1;
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const c = grid.cellOfDirection(v.set(ax + dx * t, ay + dy * t, az + dz * t));
      if (c === last) continue;
      last = c;
      if (!Number.isFinite(cost[c]!)) return false;
      const l = label[c]!;
      if (own === -2) own = l;
      else if (l !== own) return false;
    }
    return true;
  };

  // Candidate links: (settlement h, target), target ≥ 0 a root id, < 0 the settlement −1 − target.
  const heap = new MinHeap(4096);
  const from: number[] = [];
  const to: number[] = [];
  const push = (c: number, h: number, target: number) => {
    if (!Number.isFinite(c)) return;
    heap.push(c, from.length);
    from.push(h);
    to.push(target);
  };
  for (let h = 0; h < n; h++) {
    roots.near(H[h * 3]!, H[h * 3 + 1]!, H[h * 3 + 2]!, reach, (id, d2) =>
      push(estimate(d2, cellOf(h), rootCell[id]!), h, id),
    );
  }
  const joined = new Uint8Array(n);
  const links: { h: number; to: number }[] = [];
  const expand = (h: number) =>
    off.near(H[h * 3]!, H[h * 3 + 1]!, H[h * 3 + 2]!, reach, (j, d2) => {
      if (!joined[j]) push(estimate(d2, cellOf(j), cellOf(h)), j, -1 - h);
    });
  // Groups out of reach of the network grow from their largest settlement, a root of their own.
  for (let next = 0; ;) {
    while (heap.size > 0) {
      const e = heap.pop();
      const h = from[e]!;
      if (joined[h]) continue;
      const t = to[e]!;
      const ok = t >= 0 ? dry(H, h * 3, R, t * 3) : dry(H, h * 3, H, (-1 - t) * 3);
      if (!ok) continue;
      joined[h] = 1;
      links.push({ h, to: t });
      expand(h);
    }
    while (next < n && joined[next]) next++;
    if (next >= n) break;
    joined[next] = 1;
    expand(next);
  }
  links.sort((a, b) => a.h - b.h);

  const count = links.length;
  const net: RoadNetwork = {
    count,
    offsets: new Uint32Array(count + 1),
    cells: new Int32Array(count * 2),
    points: new Float64Array(count * 6),
    roadClass: new Uint8Array(count).fill(RoadClass.Local),
    surface: new Uint8Array(count).fill(RoadSurface.Dirt),
    traffic: new Float32Array(count),
    route: new Int32Array(count).fill(-1),
  };
  links.forEach((l, k) => {
    net.offsets[k] = 2 * k;
    const j = -1 - l.to;
    for (let a = 0; a < 3; a++) {
      net.points[6 * k + a] = H[l.h * 3 + a]!;
      net.points[6 * k + 3 + a] = l.to >= 0 ? R[l.to * 3 + a]! : H[j * 3 + a]!;
    }
    net.cells[2 * k] = cellOf(l.h);
    net.cells[2 * k + 1] = l.to >= 0 ? rootCell[l.to]! : cellOf(j);
  });
  net.offsets[count] = 2 * count;
  return net;
}
