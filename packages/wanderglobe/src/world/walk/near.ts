/**
 * The way round what holds a body (WP-2.123, for WP-2.127's wolves): a small search on the ground
 * and the obstacles as they are at this moment, within some tens of meters, with no field and no
 * worker. A wolf that a rock step, a wall or a pond holds asks it once and follows the points.
 *
 * The grid is 1.5 m, its middle the body. A place is open where the body can stand and nothing it
 * stands in pushes it out; a move is open where the rise along it is a step or no steeper than the
 * climb. The search ends at the goal, or at the open place nearest it once `most` places are read.
 */
import * as exact from '../../core/exact';
import { MinHeap } from '../../core/heap';
import { Vec3d } from '../../core/vec3d';
import type { BodyObstacles, BodyShape } from '../body/obstacles';
import { localFrame } from '../edits/frame';
import { MOVES } from '../networks/router';
import type { WalkLimits } from './field';
import { slopeAround } from './fill';
import type { WalkGround } from './fill';
import { gradeTime } from './way';

export const NEAR_WAY = {
  /** The grid (m), how far it reaches from the body (m) and the places it reads at most. */
  spacing: 1.5,
  reach: 40,
  most: 600,
  /** Near enough to the goal (m). */
  close: 1.5,
} as const;

export interface NearWay {
  /** The places to walk to in order (unit directions), the body's own left out. */
  points: Vec3d[];
  /** Whether it ends at the goal; else at the place nearest it that can be reached. */
  arrives: boolean;
  /** Its length (m), and the places read. */
  length: number;
  reads: number;
}

export function nearWay(o: {
  ground: WalkGround;
  radius: number;
  from: Readonly<Vec3d>;
  to: Readonly<Vec3d>;
  /** The body's limits: `step` the rise it steps up (m). */
  limits: WalkLimits & { step: number };
  body: Omit<BodyShape, 'step'>;
  obstacles?: Pick<BodyObstacles, 'push'> | null;
  spacing?: number;
  reach?: number;
  most?: number;
}): NearWay {
  const R = o.radius;
  const { limits, ground } = o;
  const step = o.spacing ?? NEAR_WAY.spacing;
  const most = o.most ?? NEAR_WAY.most;
  const n = Math.ceil((o.reach ?? NEAR_WAY.reach) / step);
  const W = 2 * n + 1;
  const from = new Vec3d().copy(o.from).normalize();
  const { east, north } = localFrame(from);
  // The goal in steps from the body.
  const gx = (o.to.dot(east) * R) / step / Math.max(1e-6, o.to.dot(from));
  const gy = (o.to.dot(north) * R) / step / Math.max(1e-6, o.to.dot(from));
  const place = (x: number, y: number, out: Vec3d): Vec3d =>
    out
      .copy(from)
      .addScaled(east, (x * step) / R)
      .addScaled(north, (y * step) / R)
      .normalize();
  const height = new Float32Array(W * W).fill(NaN);
  const state = new Uint8Array(W * W);
  const g = new Float32Array(W * W).fill(Infinity);
  const back = new Int32Array(W * W).fill(-1);
  const done = new Uint8Array(W * W);
  const shape: BodyShape = { ...o.body, step: limits.step };
  const d = new Vec3d();
  const push = new Vec3d();
  let reads = 0;
  const start = n * W + n;
  const read = (c: number, x: number, y: number): boolean => {
    if (state[c] !== 0) return state[c] === 1;
    reads++;
    const z = ground.height(place(x, y, d));
    height[c] = z ?? NaN;
    const water = z === null ? null : (ground.waterLevel?.(d) ?? null);
    const open =
      z !== null &&
      (water === null || water - z <= limits.wade) &&
      (o.obstacles?.push(d, z, shape, push) ?? 0) === 0;
    // Where the body already is, it may leave.
    state[c] = c === start ? (z === null ? 2 : 1) : open ? 1 : 2;
    return state[c] === 1;
  };
  const away = (x: number, y: number) => exact.hypot(x - gx, y - gy) * step;
  const heap = new MinHeap(256);
  let best = start;
  let bestAt = Infinity;
  if (read(start, 0, 0)) {
    g[start] = 0;
    heap.push(away(0, 0), start);
  }
  let arrives = false;
  while (heap.size > 0) {
    const c = heap.pop();
    if (done[c]) continue;
    done[c] = 1;
    const x = (c % W) - n;
    const y = Math.floor(c / W) - n;
    // The slope takes four reads more: asked only of the places the search comes to.
    if (c !== start && !(slopeAround(ground, place(x, y, d), R, limits.footprint) <= limits.stand))
      continue;
    const at = away(x, y);
    if (at < bestAt) {
      bestAt = at;
      best = c;
    }
    if (at <= Math.max(NEAR_WAY.close, 0.75 * step)) {
      arrives = true;
      break;
    }
    if (reads >= most) break;
    const z = height[c]!;
    for (const [mx, my] of MOVES) {
      const nx = x + mx;
      const ny = y + my;
      if (Math.abs(nx) > n || Math.abs(ny) > n) continue;
      const q = (ny + n) * W + nx + n;
      if (done[q] || !read(q, nx, ny)) continue;
      const run = exact.hypot(mx, my) * step;
      const rise = height[q]! - z;
      if (rise > limits.step && rise / run > limits.climb) continue;
      if (Math.abs(mx) + Math.abs(my) > 1) {
        const long = Math.abs(mx) + Math.abs(my) > 2;
        const ux = x + (long ? Math.trunc(mx / 2) : mx);
        const uy = y + (long ? Math.trunc(my / 2) : 0);
        const vx = x + (long ? mx - Math.trunc(mx / 2) : 0);
        const vy = y + (long ? my - Math.trunc(my / 2) : my);
        if (!read((uy + n) * W + ux + n, ux, uy) || !read((vy + n) * W + vx + n, vx, vy)) continue;
      }
      const ng = g[c]! + run * gradeTime(rise / run);
      if (ng >= g[q]!) continue;
      g[q] = ng;
      back[q] = c;
      heap.push(ng + away(nx, ny), q);
    }
  }
  // Back from the end, the places on a straight run left out.
  const nodes: number[] = [];
  for (let c = best; c >= 0 && c !== start; c = back[c]!) nodes.push(c);
  nodes.reverse();
  const points: Vec3d[] = [];
  let length = 0;
  let px = 0;
  let py = 0;
  let dir = '';
  for (const c of nodes) {
    const x = (c % W) - n;
    const y = Math.floor(c / W) - n;
    const move = `${x - px},${y - py}`;
    length += exact.hypot(x - px, y - py) * step;
    if (move === dir) points.pop();
    points.push(place(x, y, new Vec3d()));
    dir = move;
    px = x;
    py = y;
  }
  return { points, arrives, length, reads };
}
