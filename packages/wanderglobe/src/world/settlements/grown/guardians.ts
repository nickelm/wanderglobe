/**
 * The guardian of a settlement (P-090), at rest: one beside the way in that most people use, or in
 * a walled town one outside each of its main gates, up to four; none in a hamlet. What it does
 * when something comes is the game's, which finds its post in `GrownDetail.guardians`.
 */
import * as exact from '../../../core/exact';
import type { Rng } from '../../../core/rng';
import { Tier } from '../types';
import { waysOut } from './greens';
import type { Life } from './life';
import { between, Taken } from './room';
import type { GuardianRule } from './stylePack';
import type { Guardian } from './types';

/** How a guardian stands (m). */
const POST = {
  /** The most of them. */
  most: 4,
  /** Later trees keep this far off it with their crowns, so that one sees it from the way. */
  open: 11,
  /** And off the line from it to the way this far out: how far along it, and to each side. */
  sight: { to: 38, at: [13, 20, 27, 34], half: 6 },
  /**
   * Whoever comes sees it from the road beside it and from this far out along it: no house stands
   * within `half` of the lines between them. Only where no place is so is it hidden.
   */
  seen: { from: [0, 5, 10, 15], half: 0.8 },
  /** Where houses line the road outside a gate, it stands by the road this far out at most. */
  beyond: 110,
  /** Kept free of the crown to a house and to a wall; of its foot to a street and the rest. */
  house: 3,
  wall: 2.2,
  street: 0.5,
  near: 0.3,
  /** Where one is looked for: this far to the side of the way's edge, and along it outward. */
  aside: [2.3, 11],
  along: [0, 24],
  step: 0.8,
  /** Past a gate's middle. */
  gate: 7,
  /** The ground may fall this much under it: level first, a slope where there is none. */
  tilt: [0.6, 1.2, 2.2],
  /** How much of its front it turns from the road's far end to the road itself. */
  turn: 0.8,
};

/** Where a way leaves: a point on it, the unit vector outward, half its width, a gate's name. */
export interface Leaves {
  x: number;
  y: number;
  ox: number;
  oy: number;
  half: number;
  gate: string | null;
  /** The road from there outward. */
  road: Road;
}

/** A road followed outward: its points, each with how far along it lies, straight on past the end. */
type Road = { x: number; y: number; s: number }[];

/** Where a road is `s` m along, and the unit vector along it there. */
function along(road: Road, s: number): { x: number; y: number; ox: number; oy: number } {
  let i = 0;
  while (i + 2 < road.length && road[i + 1]!.s < s) i++;
  const [p, q] = [road[i]!, road[i + 1]!];
  const [ox, oy] = [(q.x - p.x) / (q.s - p.s), (q.y - p.y) / (q.s - p.s)];
  return { x: p.x + (s - p.s) * ox, y: p.y + (s - p.s) * oy, ox, oy };
}

/** The road along a street from the point nearest to (x, y), the way (ox, oy) points. */
function outward(line: ArrayLike<number>, x: number, y: number, ox: number, oy: number): Road {
  let [at, t, least] = [0, 0, Infinity];
  for (let i = 0; i + 3 < line.length; i += 2) {
    const [ax, ay] = [line[i]!, line[i + 1]!];
    const [dx, dy] = [line[i + 2]! - ax, line[i + 3]! - ay];
    const u = ((x - ax) * dx + (y - ay) * dy) / Math.max(1e-9, dx * dx + dy * dy);
    const v = Math.min(1, Math.max(0, u));
    const d = exact.hypot(ax + v * dx - x, ay + v * dy - y);
    if (d < least) [at, t, least] = [i, v, d];
  }
  const [dx, dy] = [line[at + 2]! - line[at]!, line[at + 3]! - line[at + 1]!];
  const ahead = dx * ox + dy * oy >= 0;
  const road: Road = [{ x: line[at]! + t * dx, y: line[at + 1]! + t * dy, s: 0 }];
  const add = (px: number, py: number): void => {
    const p = road[road.length - 1]!;
    const d = exact.hypot(px - p.x, py - p.y);
    if (d > 0.01) road.push({ x: px, y: py, s: p.s + d });
  };
  if (ahead) for (let i = at + 2; i < line.length; i += 2) add(line[i]!, line[i + 1]!);
  else for (let i = at; i >= 0; i -= 2) add(line[i]!, line[i + 1]!);
  if (road.length < 2) add(road[0]!.x + ox, road[0]!.y + oy);
  return road;
}

/** The ways in, the most used first. */
export function leaves(l: Life): Leaves[] {
  const { wall, streets, grown: g } = l.plan;
  if (!wall)
    return waysOut(l)
      .sort((a, b) => Number(b.main) - Number(a.main) || b.half - a.half || a.street - b.street)
      .map((w) => {
        const road: Road = [
          { x: w.x, y: w.y, s: 0 },
          { x: w.x + w.ox, y: w.y + w.oy, s: 1 },
        ];
        return { ...w, gate: null, road };
      });
  const out: (Leaves & { main: boolean })[] = wall.gates.map((w) => {
    let [ox, oy] = [exact.sin(w.angle), -exact.cos(w.angle)];
    if (ox * (w.x - g.founded.x) + oy * (w.y - g.founded.y) < 0) [ox, oy] = [-ox, -oy];
    // The street through it.
    let [half, least, line] = [3, Infinity, [w.x, w.y, w.x + ox, w.y + oy] as ArrayLike<number>];
    streets.forEach((s, k) => {
      for (let i = 0; i < s.points.length; i += 2) {
        const d = exact.hypot(s.points[i]! - w.x, s.points[i + 1]! - w.y);
        if (d < least) [least, half, line] = [d, g.streets[k]!.halfWidth, s.points];
      }
    });
    const [x, y] = [w.x + POST.gate * ox, w.y + POST.gate * oy];
    const road = outward(line, x, y, ox, oy);
    return { x, y, ox, oy, half, gate: w.name, main: w.road, road };
  });
  return out.sort((a, b) => Number(b.main) - Number(a.main) || b.half - a.half).slice(0, POST.most);
}

/** A place to try: a point on the way and its direction, how far out, how far to the side. */
interface Spot {
  x: number;
  y: number;
  ox: number;
  oy: number;
  a: number;
  q: number;
  far: number;
  /** By the way's end itself, and not further out along the road. */
  near: boolean;
}

/** Sets the guardians at their posts. */
export function postGuardians(l: Life, rule: GuardianRule, r: Rng): Guardian[] {
  if (!l.has(rule.part) || l.plan.tier > Tier.Village) return [];
  const out: Guardian[] = [];
  for (const w of leaves(l)) {
    // A village has one, at the first of its ways in with a place for it.
    if (out.length && !l.plan.wall) break;
    const p = post(l, rule, w, r.fork(`post${out.length}`));
    if (p) out.push({ id: `${l.plan.key}/guardian/${out.length}`, ...p, gate: w.gate });
  }
  return out;
}

function post(
  l: Life,
  rule: GuardianRule,
  w: Leaves,
  r: Rng,
): Omit<Guardian, 'id' | 'gate'> | null {
  const first = r.nextFloat() < 0.5 ? 1 : -1;
  // The nearest to the way's end and its edge first, one side as likely as the other.
  const spots: Spot[] = [];
  const reach = { a: POST.along[0]!, b: w.gate ? POST.beyond : POST.along[1]! };
  for (let a = reach.a; a <= reach.b; a += POST.step) {
    // By a gate it stands square to the gate; further out, by the road as it runs.
    const near = a <= POST.along[1]!;
    const o = near
      ? { x: w.x + a * w.ox, y: w.y + a * w.oy, ox: w.ox, oy: w.oy }
      : along(w.road, a);
    for (let q = POST.aside[0]!; q <= POST.aside[1]!; q += POST.step)
      for (const side of [first, -first])
        spots.push({ ...o, a, q: side * (w.half + rule.foot + q), far: a + 1.5 * q, near });
  }
  spots.sort((a, b) => a.far - b.far);
  const hidden = (x: number, y: number, a: number): boolean =>
    POST.seen.from.some((d) => {
      const p = along(w.road, a + d);
      return l.room.meets(between(x, y, p.x, p.y, POST.seen.half), 0, Taken.House) !== 0;
    });
  const tries = [true, false].flatMap((seen) =>
    POST.tilt.filter((t) => t <= rule.tilt).map((tilt) => ({ seen, tilt })),
  );
  for (const { seen, tilt } of tries)
    for (const { a, q, near, ...o } of spots) {
      if (!seen && !near) continue;
      const [x, y] = [o.x - q * o.oy, o.y + q * o.ox];
      const f = { x, y, ux: o.ox, uy: o.oy, hu: rule.foot, hv: rule.foot };
      if (!l.room.free(f, POST.near)) continue;
      if (l.room.meets(f, POST.street, Taken.Street | Taken.Path)) continue;
      const over = rule.crown - rule.foot;
      if (l.room.meets(f, over + POST.house, Taken.House)) continue;
      if (l.room.meets(f, over + POST.wall, Taken.Wall)) continue;
      if (seen === hidden(x, y, a)) continue;
      if (l.trees.some((t) => exact.hypot(t[0] - x, t[1] - y) < t[2] + 0.8 * rule.crown)) continue;
      // Its front looks out along the way and to it: whoever comes sees the light.
      const s = Math.sign(q);
      const [fx, fy] = [o.ox + POST.turn * s * o.oy, o.oy - POST.turn * s * o.ox];
      const facing = exact.atan2(fy, fx) + r.range(-0.2, 0.2);
      const p = l.put(rule.part, x, y, facing + Math.PI / 2, r, {
        gap: POST.near,
        tilt,
        half: rule.foot,
      });
      if (!p) continue;
      l.trees.push([x, y, POST.open]);
      const [sx, sy] = [o.x + POST.sight.to * o.ox - x, o.y + POST.sight.to * o.oy - y];
      const sight = exact.hypot(sx, sy);
      for (const d of POST.sight.at)
        l.trees.push([x + (d * sx) / sight, y + (d * sy) / sight, POST.sight.half]);
      // Whoever comes to it finds the grass before it free.
      const [cx, cy] = [exact.cos(facing), exact.sin(facing)];
      const [near0, far0] = [rule.foot + 0.05, rule.foot + 1.65];
      l.room.take(
        Taken.Soft,
        between(x + near0 * cx, y + near0 * cy, x + far0 * cx, y + far0 * cy, 0.8),
      );
      return { part: p.part, x, y, z: p.z, facing };
    }
  return null;
}
