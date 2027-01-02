/**
 * What a dry-land settlement keeps out of doors (WP-2.210): mud walls that close a row between two
 * houses, water and grain on the odd bits of ground the lanes leave, and few trees, in the courts
 * and by the water. Asked for by the pack (`layout.solid`, `plants.dry`), it draws from a stream of
 * its own.
 */
import * as exact from '../../../core/exact';
import type { Rng } from '../../../core/rng';
import { pointInPoly, polyArea, polyCentroid, segDist } from '../geom';
import type { HouseBuild } from './composeTypes';
import type { Life } from './life';
import { Taken } from './room';
import type { House, Plot } from './types';

/** Lengths and shares, for look alone (m). */
const CLOSE = {
  /** A row's wall stands this far behind a house's front, and is felt out in such steps. */
  back: 0.4,
  step: 0.15,
  /** The least gap worth a wall, and a gap that is left to walk through. */
  least: 0.3,
  stump: 0.9,
  /** A house farther than this from its plot's edge stands free. */
  far: 9,
  /** Between two places that give water. */
  water: 95,
  /** Water this near makes a well, not a cistern. */
  near: 260,
  /** Shares of the courts that have a tree. */
  court: 0.1,
  courtVillage: 0.2,
};

/** Where a wall beside a house ends short of its neighbor's plot. */
interface Loose {
  plot: number;
  x: number;
  y: number;
}

/**
 * Closes the row a house stands in: a wall from each side of its front to the plot's edge or to
 * whatever stands there, and a short one across where two neighbors stand at different depths. A
 * way to a door behind keeps its gate.
 */
export function closeRows(l: Life, homes: readonly (number | undefined)[], r: Rng): void {
  if (!l.has('yard-wall')) return;
  const g = l.plan.grown;
  const loose: Loose[] = [];
  g.plots.forEach((plot, k) => {
    if (plot.use !== 'house' || homes[k] === undefined) return;
    const h = g.houses[homes[k]]!;
    // A temple stands free behind a court of its own.
    if (h.type === 'temple') return;
    if (h.state === 'ruined' || h.state === 'burnt') return;
    const own = r.fork(`${k}`);
    // Along the house's front (u), a hand's breadth behind it.
    const [ux, uy] = [exact.cos(h.angle), exact.sin(h.angle)];
    const v = -h.halfWidth + CLOSE.back;
    const [ox, oy] = [h.x - uy * v, h.y + ux * v];
    const shut = (a: number): boolean =>
      l.room.meets(
        { x: ox + ux * a, y: oy + uy * a, ux, uy, hu: CLOSE.step / 2, hv: 0.12 },
        0,
        Taken.All & ~(Taken.Path | Taken.Soft | Taken.Terrace),
      ) !== 0;
    for (const side of [1, -1]) {
      const from = h.halfLength + 0.05;
      let to = from;
      let met = false;
      while (to < from + CLOSE.far) {
        const a = side * (to + CLOSE.step);
        if (!pointInPoly(ox + ux * a, oy + uy * a, plot.polygon)) break;
        if (shut(a)) {
          met = true;
          break;
        }
        to += CLOSE.step;
      }
      const long = to - from;
      if (long > CLOSE.far - 0.2) continue;
      const [x0, y0] = [ox + ux * side * from, oy + uy * side * from];
      const [x1, y1] = [ox + ux * side * to, oy + uy * side * to];
      // A stump beside a house would close nothing.
      if (!met && long < CLOSE.stump) {
        loose.push({ plot: k, x: x0, y: y0 });
        continue;
      }
      if (long > CLOSE.least && !l.run('yard-wall', x0, y0, x1, y1, own, true, true)) continue;
      if (!met) loose.push({ plot: k, x: x1, y: y1 });
    }
  });
  const own = r.fork('jogs');
  loose.forEach((p, i) => {
    let best: Loose | null = null;
    let least = 5;
    for (let j = i + 1; j < loose.length; j++) {
      const q = loose[j]!;
      const d = exact.hypot(q.x - p.x, q.y - p.y);
      if (q.plot !== p.plot && d < least) [least, best] = [d, q];
    }
    if (best && least > 0.5) l.run('yard-wall', p.x, p.y, best.x, best.y, own, true, true);
  });
}

/** A ring's middle and how wide it is, roughly (m). */
const sizeOf = (p: Plot): number => Math.sqrt(Math.abs(polyArea(p.polygon)));

/** Whether there is open water within `d` m. */
function waterNear(l: Life, x: number, y: number, d: number): boolean {
  for (let q = 10; q <= d; q += 10)
    for (let k = 0; k < 16; k++) {
      const a = (k * Math.PI) / 8;
      if (l.o.wet(x + q * exact.cos(a), y + q * exact.sin(a))) return true;
    }
  return false;
}

/** What gives water at a place: a well where the ground holds it, else a cistern. */
export const waterPart = (l: Life, x: number, y: number): string =>
  !l.has('cistern-mud') || waterNear(l, x, y, CLOSE.near) ? 'well-roofed' : 'cistern-mud';

/** Wells, granaries and ovens on the odd bits of ground, and granaries in the yards. */
export function commons(l: Life, homes: readonly (number | undefined)[], r: Rng): void {
  const g = l.plan.grown;
  const wells = g.plots
    .filter((p) => p.use === 'market' || p.use === 'green')
    .map((p) => polyCentroid(p.polygon));
  g.plots.forEach((plot, k) => {
    if (plot.use !== 'garden' && plot.use !== 'orchard' && plot.use !== 'yard') return;
    const own = r.fork(`${k}`);
    const [cx, cy] = polyCentroid(plot.polygon);
    const angle = own.range(0, 2 * Math.PI);
    if (sizeOf(plot) > 7 && wells.every((w) => exact.hypot(w[0] - cx, w[1] - cy) > CLOSE.water)) {
      if (l.put(waterPart(l, cx, cy), cx, cy, angle, own, { gap: 0.6 })) {
        wells.push([cx, cy]);
        l.put('trough', cx + 3.4 * exact.cos(angle), cy + 3.4 * exact.sin(angle), angle, own);
        return;
      }
    }
    const u = own.nextFloat();
    if (u < 0.3)
      for (let i = own.int(2); i < 3; i++)
        l.scatter('granary-mud', plot.polygon, own, { gap: 0.7, scale: own.range(0.8, 1.1) });
    else if (u < 0.45) {
      l.scatter('oven-mud', plot.polygon, own, { gap: 0.6 });
      l.scatter('fuel-stack', plot.polygon, own, { gap: 0.4 });
    } else if (u < 0.6) l.scatter('drying-line', plot.polygon, own, { gap: 0.4 });
  });
  g.houses.forEach((h, k) => {
    if (homes[h.plot] !== k || h.state === 'ruined' || h.state === 'burnt') return;
    const own = r.fork(`house${k}`);
    const plot = g.plots[h.plot]!;
    const chance = h.type === 'storehouse' ? 0.9 : h.type === 'farmhouse' ? 0.6 : 0.3;
    if (own.nextFloat() < chance * (1 - 0.6 * l.town))
      l.scatter('granary-mud', plot.polygon, own, { gap: 0.5, scale: own.range(0.8, 1.1) });
  });
}

/** A place in a court for a trunk, clear of its doors, its stair and what stands in it. */
function inCourt(h: House, b: HouseBuild, r: Rng): [number, number] | null {
  const q = b.court;
  if (!q) return null;
  const feet = [b.stair, ...(b.ladders ?? [])].flatMap((s) => (s ? [s.foot, s.landing] : []));
  const doors = b.doors.map((d): [number, number] => [
    d.at[0] + 0.8 * d.out[0],
    d.at[2] + 0.8 * d.out[2],
  ]);
  for (let k = 0; k < 14; k++) {
    const x = r.range(q.x0 + 1, q.x1 - 1);
    const z = r.range(q.z0 + 1, q.z1 - 1.2);
    if (b.footprint.some((p) => near(x, z, p, 0.75))) continue;
    if (
      b.outside.some((s) => Math.abs(s.x - x) < s.halfX + 0.5 && Math.abs(s.z - z) < s.halfZ + 0.5)
    )
      continue;
    if (feet.some((f) => exact.hypot(f[0] - x, f[2] - z) < 1.3)) continue;
    // The ways from door to door and to the gate.
    if (
      doors.some((c, i) =>
        doors.some((d, j) => j >= i && segDist(x, z, c[0], c[1], d[0], d[1]).d < 0.95),
      )
    )
      continue;
    const [c, s] = [exact.cos(h.angle), exact.sin(h.angle)];
    return [h.x + c * x + s * z, h.y + s * x - c * z];
  }
  return null;
}

/** Whether a point (build frame) lies within `d` m of a wall's outline (x, z by the record's v). */
function near(x: number, z: number, p: readonly number[], d: number): boolean {
  const [x0, x1] = [Math.min(p[0]!, p[4]!), Math.max(p[0]!, p[4]!)];
  const [v0, v1] = [Math.min(p[1]!, p[5]!), Math.max(p[1]!, p[5]!)];
  return x > x0 - d && x < x1 + d && -z > v0 - d && -z < v1 + d;
}

/** Few trees: in some of the courts, and in small stands where the water is near. */
export function dryTrees(l: Life, r: Rng): void {
  const { court, water } = l.o.pack.plants?.dry ?? { court: [], water: [] };
  const g = l.plan.grown;
  if (court.length)
    g.houses.forEach((h, k) => {
      const own = r.fork(`court${k}`);
      const share = l.town > 0.5 ? CLOSE.court : CLOSE.courtVillage;
      const b = l.o.builds[k]!;
      if (own.nextFloat() >= share * (h.type === 'inn' || h.type === 'hall' ? 4 : 1)) return;
      const at = inCourt(h, b, own);
      if (!at || l.trees.some((t) => exact.hypot(t[0] - at[0], t[1] - at[1]) < 7)) return;
      l.stand(own.pick(court), at[0], at[1], h.floorZ + b.court!.floor, own.range(0.36, 0.5), own);
    });
  if (!water.length || !g.houses.length) return;
  const own = r.fork('water');
  let reach = 0;
  for (const h of g.houses) reach = Math.max(reach, exact.hypot(h.x, h.y));
  reach = Math.min(reach + 25, 620);
  const most = Math.round(4 + 1.5 * Math.sqrt(g.houses.length));
  for (let k = 0, n = 0; k < 40 * most && n < most; k++) {
    const a = own.range(0, 2 * Math.PI);
    const d = reach * Math.sqrt(own.nextFloat());
    const [x, y] = [d * exact.cos(a), d * exact.sin(a)];
    if (l.o.wet(x, y) || !waterNear(l, x, y, 10) || inPlots(g.plots, x, y)) continue;
    // A stand of two to four.
    const m = 2 + own.int(3);
    for (let i = 0; i < m; i++) {
      const [u, v] = [x + own.range(-5, 5), y + own.range(-5, 5)];
      if (!l.o.wet(u, v)) l.plant(own.pick(water), u, v, own, own.range(0.75, 1.1), 2.6);
    }
    n++;
  }
}

const inPlots = (plots: readonly Plot[], x: number, y: number): boolean =>
  plots.some(
    (p) =>
      Math.abs(p.frontage[0] - x) < 60 &&
      Math.abs(p.frontage[1] - y) < 60 &&
      pointInPoly(x, y, p.polygon),
  );
