/**
 * What the people of a wet land keep that the north does not (WP-2.229): a shed where they pound
 * their rice, in place of a mill; steps down to the river with boats and nets beside them; and
 * trees behind the houses and between them, never before them or by the way in, so that the roofs
 * show from the road. It draws from streams of its own.
 */
import * as exact from '../../../core/exact';
import type { Rng } from '../../../core/rng';
import { pointInPoly, polyArea, polyCentroid, segDist } from '../geom';
import type { Life } from './life';
import { arcs, footprint, onLine } from './lines';
import { between, Taken } from './room';

/** Tuning (m, and shares). */
const WET = {
  /** People to a pounding shed, and the least that build one of their own. */
  shed: 380,
  least: 12,
  /** The landing's deck: how far it reaches back from the shore, and its height over the bank. */
  deck: 2.5,
  over: 0.14,
  /** How far the bed lies under the bank within 4 m, at the least. */
  bank: 0.45,
  /** How far from a street the water may lie. */
  near: 32,
  /** Trees keep so far from a street's and a lane's middle, and from a road outside the settlement. */
  street: 11,
  lane: 6.5,
  road: 34,
  /** A trunk stands this share of its crown off a roof, and at least so far (m). */
  clear: 0.8,
  apart: 2.6,
  /** Trees to a house in a hamlet and in a city; those at the edge and by the water, to a house. */
  behind: [2.1, 1.1],
  wild: 0.7,
  most: 130,
  rim: 40,
} as const;

/** Sheds on the green or the yard, by its edge, and behind farmhouses and in gardens. */
export function poundingSheds(l: Life, homes: readonly (number | undefined)[], r: Rng): void {
  const g = l.plan.grown;
  const people = g.past.population[g.past.population.length - 1]?.people ?? 0;
  if (!l.has('pounding-shed') || people < WET.least) return;
  const all = Math.min(6, 1 + Math.floor(people / WET.shed));
  let left = all;
  // On the green or the yard first, by its edge.
  for (const p of g.plots) {
    if (p.use !== 'green' && p.use !== 'yard') continue;
    if (Math.abs(polyArea(p.polygon)) < 260) continue;
    const own = r.fork('green');
    const [cx, cy] = polyCentroid(p.polygon);
    for (let k = 0; k < 24 && left > 0; k++) {
      const i = 2 * own.int(p.polygon.length / 2);
      const t = own.range(0.45, 0.8);
      const x = cx + (p.polygon[i]! - cx) * t;
      const y = cy + (p.polygon[i + 1]! - cy) * t;
      const a = exact.atan2(p.polygon[i + 1]! - cy, p.polygon[i]! - cx) + Math.PI / 2;
      if (!l.put('pounding-shed', x, y, a, own, { gap: 0.7, tilt: 0.6 })) continue;
      left--;
      break;
    }
    break;
  }
  // The others behind farmhouses and in gardens, spread over the place; where that finds none, as
  // on a steep hillside, behind any house with room for one.
  const spots: [number, number][] = [];
  for (const any of [false, true]) {
    if (any && left < all) break;
    g.plots.forEach((p, k) => {
      if (left <= 0 || (any && left < all)) return;
      const h = homes[k] === undefined ? null : g.houses[homes[k]]!;
      const fit = p.use === 'garden' || p.use === 'yard' || h?.type === 'farmhouse';
      if (any ? p.use !== 'house' : !fit) return;
      const own = r.fork(any ? `any/${k}` : `${k}`);
      const [cx, cy] = polyCentroid(p.polygon);
      if (spots.some((q) => exact.hypot(q[0] - cx, q[1] - cy) < 90)) return;
      if (!any && own.nextFloat() < 0.4) return;
      const tilt = any ? 0.9 : undefined;
      if (!l.scatter('pounding-shed', p.polygon, own, { gap: any ? 0.4 : 0.8, tilt })) return;
      spots.push([cx, cy]);
      left--;
    });
  }
}

/**
 * Steps down a river's bank at the end of a line from (x0, y0) toward the water along (nx, ny),
 * which it meets after `shore` m; boats drawn up beside them, nets and fish drying.
 */
export function landing(
  l: Life,
  x0: number,
  y0: number,
  nx: number,
  ny: number,
  shore: number,
  r: Rng,
): boolean {
  if (!l.has('landing-steps')) return false;
  const { ground, wet } = l.o;
  const at = (a: number, b = 0): [number, number] => [x0 + nx * a - ny * b, y0 + ny * a + nx * b];
  // The part's own +z runs down to the water.
  const angle = exact.atan2(nx, -ny);
  const edge = shore - 0.3;
  const deck = footprint(...at(edge - WET.deck / 2), angle, 1.35, WET.deck / 2 + 0.15);
  if (l.room.meets(deck, 0.1, Taken.All & ~Taken.Path)) return false;
  let high = -Infinity;
  for (const a of [edge - WET.deck, edge - 1.2, edge])
    for (const b of [-1.2, 1.2]) {
      const p = at(a, b);
      if (wet(...p) && a < edge - 1) return false;
      high = Math.max(high, ground(...p));
    }
  // Steps want a bank: on a flat beach boats are drawn up and no more.
  const bed = Math.min(ground(...at(edge + 2)), ground(...at(edge + 4)));
  const beach = high - bed < WET.bank;
  // No steps down from a cliff, and none where the ground behind lies far under the deck.
  const back = ground(...at(edge - WET.deck - 0.4));
  if (high + WET.over - back > 0.55 || back - high > 0.8) return false;
  const [x, y] = at(edge);
  if (!beach)
    l.props.push({
      part: 'landing-steps',
      x,
      y,
      z: high + WET.over,
      angle,
      stretch: 1,
      scale: 1,
      grade: 0,
      seed: r.nextUint32(),
      solid: true,
    });
  if (!beach) l.room.take(Taken.Prop, deck, l.props.length - 1);
  l.room.take(Taken.Path, footprint(...at(edge - WET.deck - 1), angle, 0.8, 1.2));
  for (const b of [-3.2, 3.4, -5.4]) {
    if (r.nextFloat() < 0.35) continue;
    // Drawn up on the bank, bow to the water.
    for (const a of [shore - 2.4, shore - 3.2, shore - 4.2]) {
      const [u, v] = at(a, b + r.range(-0.3, 0.3));
      if (l.put('rowboat', u, v, angle + r.range(-0.25, 0.25), r, { tilt: 1.2 })) break;
    }
  }
  for (const [part, b] of [
    ['fish-rack', 7.4],
    ['net-line', -8],
  ] as const) {
    if (r.nextFloat() < 0.3) continue;
    const [u, v] = at(shore - r.range(2.6, 4), b);
    l.put(part, u, v, angle + r.range(-0.3, 0.3), r, { gap: 0.4 });
  }
  return true;
}

/** Landings where a street runs near the water with nothing between, and no shore lane does. */
export function waterside(l: Life, r: Rng): void {
  if (!l.has('landing-steps')) return;
  const g = l.plan.grown;
  const { wet } = l.o;
  const done: [number, number][] = l.props
    .filter((p) => p.part === 'landing-steps' || p.part === 'pier-bay')
    .map((p) => [p.x, p.y]);
  let left = 2 + Math.min(8, Math.floor(g.houses.length / 14));
  l.plan.streets.forEach((s, k) => {
    const { role, bridge } = g.streets[k]!;
    if (bridge || role === 'steps' || role === 'path') return;
    const own = r.fork(`${k}`);
    const arc = arcs(s.points);
    const length = arc[arc.length - 1]!;
    for (let a = own.range(3, 10); a < length && left > 0; a += 7) {
      const o = onLine(s.points, arc, a);
      if (done.some((q) => exact.hypot(q[0] - o.x, q[1] - o.y) < 40)) continue;
      for (const side of [1, -1]) {
        const [nx, ny] = [-o.ty * side, o.tx * side];
        let shore = 0;
        while (shore <= WET.near && !wet(o.x + nx * shore, o.y + ny * shore)) shore += 0.5;
        const from = g.streets[k]!.halfWidth + 0.3;
        if (shore > WET.near || shore < from + WET.deck + 0.6) continue;
        // The water goes on: no puddle and no brook.
        if (!wet(o.x + nx * (shore + 7), o.y + ny * (shore + 7))) continue;
        const end = shore - WET.deck - 0.6;
        const way = [o.x + nx * from, o.y + ny * from, o.x + nx * end, o.y + ny * end] as const;
        if (end > from + 0.5 && l.room.meets(between(...way, 0.8), 0, Taken.All & ~Taken.Path))
          continue;
        if (!landing(l, o.x, o.y, nx, ny, shore, own)) continue;
        if (end > from + 0.5) l.room.take(Taken.Path, between(...way, 0.8));
        done.push([o.x, o.y]);
        left--;
        break;
      }
    }
  });
}

/** Trees behind the houses, on what lies between the plots, at the edge and by the water. */
export function wetTrees(l: Life, homes: readonly (number | undefined)[], r: Rng): void {
  const kinds = l.o.pack.plants?.wet ?? [];
  const g = l.plan.grown;
  if (!kinds.length || !g.houses.length) return;
  let reach = 0;
  for (const h of g.houses) reach = Math.max(reach, exact.hypot(h.x, h.y));
  /** The streets one comes in by, and those between the houses. */
  const ways = l.plan.streets.map((s, k): { p: number[]; keep: number; leads: boolean } => {
    const role = g.streets[k]!.role;
    const p = s.points;
    if (role !== 'main' && role !== 'street') return { p, keep: WET.lane, leads: false };
    const end = Math.max(
      exact.hypot(p[0]!, p[1]!),
      exact.hypot(p[p.length - 2]!, p[p.length - 1]!),
    );
    return { p, keep: WET.street, leads: end > 0.8 * reach };
  });
  const roads = l.o.laid ?? [];
  const offRoad = (x: number, y: number): boolean => {
    const out = exact.hypot(x, y) > 0.72 * reach;
    const near = (p: readonly number[], d: number): boolean => {
      for (let i = 0; i + 3 < p.length; i += 2)
        if (segDist(x, y, p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!).d < d) return true;
      return false;
    };
    return (
      !ways.some((w) => near(w.p, w.leads && out ? WET.road : w.keep)) &&
      !roads.some((q) => near(q.points, out ? WET.road : WET.street))
    );
  };
  const one = (x: number, y: number, own: Rng, small: boolean): boolean => {
    const kind = own.pick(kinds);
    const scale = small ? own.range(0.42, 0.68) : own.range(0.6, 1);
    if (!offRoad(x, y)) return false;
    return l.plant(kind, x, y, own, scale, Math.max(WET.apart, 5 * scale * WET.clear));
  };
  g.plots.forEach((plot, k) => {
    if (plot.use !== 'house' && plot.use !== 'garden' && plot.use !== 'orchard') return;
    const own = r.fork(`${k}`);
    const [ax, ay, bx, by] = plot.frontage;
    const front = exact.hypot(bx - ax, by - ay) || 1;
    const [ux, uy] = [(bx - ax) / front, (by - ay) / front];
    const h = homes[k] === undefined ? null : g.houses[homes[k]]!;
    // Behind the back of the house, as seen from its street.
    const from = h
      ? -(h.x - ax) * uy + (h.y - ay) * ux + Math.min(h.halfWidth, h.halfLength)
      : WET.street / 2;
    const n = own.range(0, 2 * (WET.behind[0] + (WET.behind[1] - WET.behind[0]) * l.town));
    for (let i = 0; i < Math.round(n); i++)
      for (let q = 0; q < 6; q++) {
        const u = own.range(-1, front + 1);
        const v = from + own.range(2, 22);
        const [x, y] = [ax + ux * u - uy * v, ay + uy * u + ux * v];
        if (pointInPoly(x, y, plot.polygon) && one(x, y, own, true)) break;
      }
  });
  const own = r.fork('wild');
  const most = Math.min(WET.most, Math.round(8 + WET.wild * g.houses.length));
  for (let k = 0, n = 0; k < 14 * most && n < most; k++) {
    const a = own.range(0, 2 * Math.PI);
    const d = (reach + WET.rim) * Math.sqrt(own.nextFloat());
    const [x, y] = [d * exact.cos(a), d * exact.sin(a)];
    if (g.plots.some((p) => p.use !== 'garden' && within(p.polygon, x, y))) continue;
    // Two or three together.
    for (let i = own.int(3); i >= 0; i--)
      if (one(x + own.range(-5, 5), y + own.range(-5, 5), own, false)) n++;
  }
}

const within = (p: readonly number[], x: number, y: number): boolean =>
  Math.abs(p[0]! - x) < 90 && Math.abs(p[1]! - y) < 90 && pointInPoly(x, y, p as number[]);
