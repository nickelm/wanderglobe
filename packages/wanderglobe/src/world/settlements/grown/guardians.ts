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
interface Leaves {
  x: number;
  y: number;
  ox: number;
  oy: number;
  half: number;
  gate: string | null;
}

/** The ways in, the most used first. */
function leaves(l: Life): Leaves[] {
  const { wall, streets, grown: g } = l.plan;
  if (!wall)
    return waysOut(l)
      .sort((a, b) => Number(b.main) - Number(a.main) || b.half - a.half || a.street - b.street)
      .map((w) => ({ ...w, gate: null }));
  const out: (Leaves & { road: boolean })[] = wall.gates.map((w) => {
    let [ox, oy] = [exact.sin(w.angle), -exact.cos(w.angle)];
    if (ox * (w.x - g.founded.x) + oy * (w.y - g.founded.y) < 0) [ox, oy] = [-ox, -oy];
    // The street through it.
    let [half, least] = [3, Infinity];
    streets.forEach((s, k) => {
      for (let i = 0; i < s.points.length; i += 2) {
        const d = exact.hypot(s.points[i]! - w.x, s.points[i + 1]! - w.y);
        if (d < least) [least, half] = [d, g.streets[k]!.halfWidth];
      }
    });
    const [x, y] = [w.x + POST.gate * ox, w.y + POST.gate * oy];
    return { x, y, ox, oy, half, gate: w.name, road: w.road };
  });
  return out.sort((a, b) => Number(b.road) - Number(a.road) || b.half - a.half).slice(0, POST.most);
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
  const spots: [number, number, number][] = [];
  for (let a = POST.along[0]!; a <= POST.along[1]!; a += POST.step)
    for (let q = POST.aside[0]!; q <= POST.aside[1]!; q += POST.step)
      for (const side of [first, -first])
        spots.push([a, side * (w.half + rule.foot + q), a + 1.5 * q]);
  spots.sort((a, b) => a[2] - b[2]);
  for (const tilt of POST.tilt.filter((t) => t <= rule.tilt))
    for (const [a, q] of spots) {
      const [x, y] = [w.x + a * w.ox - q * w.oy, w.y + a * w.oy + q * w.ox];
      const f = { x, y, ux: w.ox, uy: w.oy, hu: rule.foot, hv: rule.foot };
      if (!l.room.free(f, POST.near)) continue;
      if (l.room.meets(f, POST.street, Taken.Street | Taken.Path)) continue;
      const over = rule.crown - rule.foot;
      if (l.room.meets(f, over + POST.house, Taken.House)) continue;
      if (l.room.meets(f, over + POST.wall, Taken.Wall)) continue;
      if (l.trees.some((t) => exact.hypot(t[0] - x, t[1] - y) < t[2] + 0.8 * rule.crown)) continue;
      // Its front looks out along the way and to it: whoever comes sees the light.
      const s = Math.sign(q);
      const [fx, fy] = [w.ox + POST.turn * s * w.oy, w.oy - POST.turn * s * w.ox];
      const facing = exact.atan2(fy, fx) + r.range(-0.2, 0.2);
      const p = l.put(rule.part, x, y, facing + Math.PI / 2, r, {
        gap: POST.near,
        tilt,
        half: rule.foot,
      });
      if (!p) continue;
      l.trees.push([x, y, POST.open]);
      const [sx, sy] = [w.x + (a + POST.sight.to) * w.ox - x, w.y + (a + POST.sight.to) * w.oy - y];
      const sight = exact.hypot(sx, sy);
      for (const d of POST.sight.at)
        l.trees.push([x + (d * sx) / sight, y + (d * sy) / sight, POST.sight.half]);
      // Whoever comes to it finds the grass before it free.
      const [cx, cy] = [exact.cos(facing), exact.sin(facing)];
      const [near, far] = [rule.foot + 0.05, rule.foot + 1.65];
      l.room.take(
        Taken.Soft,
        between(x + near * cx, y + near * cy, x + far * cx, y + far * cy, 0.8),
      );
      return { part: p.part, x, y, z: p.z, facing };
    }
  return null;
}
