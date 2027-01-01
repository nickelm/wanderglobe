/**
 * Measures a grown plan from its records alone (P-065), as its tests and its tool need them:
 * nothing here asks the generator what it meant.
 */
import { segDist, SpatialHash } from '../src/world/settlements/geom';
import { finishedGround } from '../src/world/settlements/grown';
import { patchWater } from '../src/world/settlements/grown/groundPatch';
import type { GroundPatch, GrownPlan } from '../src/world/settlements/grown/types';
import { houseCorners } from './grownDraw';

export interface PlanChecks {
  homes: number;
  /** Pairs of houses whose walls cross by more than 10 cm. */
  overlaps: number;
  onStreet: number;
  /** Houses in the water, a mill only where its front half is. */
  wet: number;
  /** Houses whose plot's street does not hang together with the first street. */
  unreached: number;
  /** Houses whose front does not look at their street. */
  turned: number;
  /** Steepest street that is not a flight of steps, as a share of its role's limit handled by the caller. */
  steepest: number;
  /** Finished ground's relief round the houses' walls (m). */
  relief: { mean: number; max: number };
  /** Highest exposed lower story (m). */
  lower: number;
  /** Farthest a street's bed lies from the ground there was (m). */
  cut: number;
  /** Longest straight run of a street (m). */
  straight: number;
}

/** Whether two convex rings cross by more than `slack` m. */
function crossing(a: readonly number[], b: readonly number[], slack: number): boolean {
  for (const [p, q] of [
    [a, b],
    [b, a],
  ] as const)
    for (let i = 0; i < p.length; i += 2) {
      const j = (i + 2) % p.length;
      const l = Math.hypot(p[j]! - p[i]!, p[j + 1]! - p[i + 1]!) || 1;
      const nx = (p[j + 1]! - p[i + 1]!) / l;
      const ny = -(p[j]! - p[i]!) / l;
      let least = Infinity;
      for (let k = 0; k < q.length; k += 2)
        least = Math.min(least, (q[k]! - p[i]!) * nx + (q[k + 1]! - p[i + 1]!) * ny);
      if (least > -slack) return false;
    }
  return true;
}

export function checkPlan(plan: GrownPlan, patch: GroundPatch): PlanChecks {
  const { houses, plots, streets } = plan.grown;
  const boxes = houses.map(houseCorners);
  let overlaps = 0;
  const near = new SpatialHash<number>(20);
  houses.forEach((h, i) => {
    near.near(h.x, h.y, 34, (k) => {
      if (boxes[i]!.some((a) => boxes[k]!.some((b) => crossing(a, b, 0.1)))) overlaps++;
    });
    near.add(h.x, h.y, i);
  });
  let onStreet = 0;
  let wet = 0;
  for (const [n, list] of boxes.entries()) {
    const h = houses[n]!;
    /** Toward the water behind a mill (m from its middle). */
    const back = (x: number, y: number) =>
      -(x - h.x) * Math.sin(h.angle) + (y - h.y) * Math.cos(h.angle);
    let hit = false;
    let drowned = false;
    for (const c of list)
      for (let i = 0; i < c.length; i += 2) {
        const j = (i + 2) % c.length;
        for (const f of [0, 0.25, 0.5, 0.75]) {
          const x = c[i]! + (c[j]! - c[i]!) * f;
          const y = c[i + 1]! + (c[j + 1]! - c[i + 1]!) * f;
          if (patchWater(patch, x, y) && (h.water === undefined || back(x, y) < 0)) drowned = true;
          plan.streets.forEach((s, q) => {
            for (let k = 0; k + 3 < s.points.length; k += 2) {
              const p = s.points;
              if (Math.abs(p[k]! - x) > 30 || Math.abs(p[k + 1]! - y) > 30) continue;
              const d = segDist(x, y, p[k]!, p[k + 1]!, p[k + 2]!, p[k + 3]!).d;
              if (d < streets[q]!.halfWidth - 0.1) hit = true;
            }
          });
        }
      }
    if (hit) onStreet++;
    if (drowned) wet++;
  }
  const reached = connected(plan);
  let unreached = 0;
  let turned = 0;
  for (const h of houses) {
    const plot = plots[h.plot]!;
    if (!reached[plot.street]) unreached++;
    if (h.type === 'barn' || h.type === 'shed') continue;
    const [ax, ay, bx, by] = plot.frontage;
    const l = Math.hypot(bx - ax, by - ay) || 1;
    // The front's outward normal is −v; the street lies on the right of a → b.
    if ((Math.sin(h.angle) * (by - ay) + Math.cos(h.angle) * (bx - ax)) / l < 0.9) turned++;
  }
  let steepest = 0;
  let cut = 0;
  let straight = 0;
  plan.streets.forEach((s, i) => {
    const q = streets[i]!;
    const p = s.points;
    let run = 0;
    let from = 0;
    for (let k = 0; k + 1 < q.z.length; k++) {
      const d = Math.hypot(p[k * 2 + 2]! - p[k * 2]!, p[k * 2 + 3]! - p[k * 2 + 1]!);
      if (q.role !== 'steps' && d > 0.3)
        steepest = Math.max(steepest, Math.abs(q.z[k + 1]! - q.z[k]!) / d);
      const a = Math.atan2(p[k * 2 + 3]! - p[k * 2 + 1]!, p[k * 2 + 2]! - p[k * 2]!);
      if (k === 0) from = a;
      const turn = Math.abs(((a - from + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
      if (turn > 0.035) {
        run = 0;
        from = a;
      }
      run += d;
      straight = Math.max(straight, run);
      if (!patchWater(patch, p[k * 2]!, p[k * 2 + 1]!))
        cut = Math.max(cut, Math.abs(q.z[k]! - bare(patch, p[k * 2]!, p[k * 2 + 1]!)));
    }
  });
  const ground = finishedGround(plan, patch);
  let sum = 0;
  let max = 0;
  let lower = 0;
  boxes.forEach((list, i) => {
    let lo = Infinity;
    let hi = -Infinity;
    const c = list[0]!;
    for (let k = 0; k < c.length; k += 2) {
      const z = ground(c[k]!, c[k + 1]!);
      lo = Math.min(lo, z);
      hi = Math.max(hi, z);
    }
    sum += hi - lo;
    max = Math.max(max, hi - lo);
    lower = Math.max(lower, houses[i]!.floorZ - houses[i]!.lowZ);
  });
  return {
    homes: houses.filter((h) => h.type !== 'barn' && h.type !== 'shed').length,
    overlaps,
    onStreet,
    wet,
    unreached,
    turned,
    steepest,
    relief: { mean: sum / Math.max(1, houses.length), max },
    lower,
    cut,
    straight,
  };
}

const bare = (p: GroundPatch, x: number, y: number): number => {
  const u = (x - p.x0) / p.cell;
  const v = (y - p.y0) / p.cell;
  const i = Math.max(0, Math.min(p.nx - 2, Math.floor(u)));
  const j = Math.max(0, Math.min(p.ny - 2, Math.floor(v)));
  const [f, g] = [u - i, v - j];
  const h = (a: number, b: number): number => p.height[b * p.nx + a]!;
  return (
    (h(i, j) * (1 - f) + h(i + 1, j) * f) * (1 - g) +
    (h(i, j + 1) * (1 - f) + h(i + 1, j + 1) * f) * g
  );
};

/** For each street whether shared points link it to the first one. */
export function connected(plan: GrownPlan): boolean[] {
  const at = new Map<string, number[]>();
  const key = (x: number, y: number): string => `${Math.round(x * 20)},${Math.round(y * 20)}`;
  plan.streets.forEach((s, i) => {
    for (let k = 0; k < s.points.length; k += 2) {
      const q = key(s.points[k]!, s.points[k + 1]!);
      const list = at.get(q);
      if (list) list.push(i);
      else at.set(q, [i]);
    }
  });
  const next: Set<number>[] = plan.streets.map(() => new Set());
  for (const list of at.values()) for (const a of list) for (const b of list) next[a]!.add(b);
  const seen = plan.streets.map(() => false);
  const queue = seen.length ? [0] : [];
  if (seen.length) seen[0] = true;
  while (queue.length)
    for (const k of next[queue.pop()!]!) {
      if (seen[k]) continue;
      queue.push(k);
      seen[k] = true;
    }
  return seen;
}
