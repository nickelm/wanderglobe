/**
 * What lights the ways of a settlement at night, by its people (P-098, WP-2.297): lamps close
 * together along the streets and a pair at each way in, or fires, one great one in the open middle
 * with logs to sit on and a basket of fire on a post at each way in. The pack's `night` says which.
 */
import * as exact from '../../../core/exact';
import type { Rng } from '../../../core/rng';
import { Tier } from '../types';
import { pointInPoly, polyArea, polyCentroid } from '../geom';
import { onLot, spiral } from './greens';
import { leaves } from './guardians';
import type { Life } from './life';
import { footprint } from './lines';
import { Taken } from './room';
import type { StylePack } from './stylePack';
import type { Prop, StreetRole } from './types';

/** How the fires and the lamps stand (m, and people for how many seats there are). */
const NIGHT = {
  /** The great fire: half its ring, the clear ground with the seats, and its room to any thatch. */
  ring: 1.6,
  clear: 3.9,
  /** Where people walk round it. */
  round: 2.25,
  /**
   * Its room to the houses and how much the ground falls under it: the first of these for which
   * there is a place, so near the houses or on a slope only where no other is.
   */
  terms: [
    [8, 0.3],
    [8, 0.55],
    [6.5, 0.55],
    [6.5, 0.8],
  ] as const,
  /** A tree's crown keeps off it by this much. */
  crown: 5.2,
  seats: { off: 2.95, few: 4, many: 5, town: 250 },
  /** How far it is looked for from the middle of a green, and of a place without room on one. */
  reach: [40, 110],
  /** A basket: its room to a house, the distances outward it may stand at, and the most of them. */
  basket: 4,
  out: [0, 3, 6, 9, 13, 18, 24, 30],
  aside: [0, 1.2, 2.6],
  ways: 4,
  /** A way in has fewer of the houses than this share ahead of whoever leaves by it. */
  ahead: 0.3,
};

/** Whether anyone is left to light it: more of its houses are lived in than not. */
const lived = (l: Life): boolean => {
  const { houses } = l.plan.grown;
  const dark = houses.filter(
    (h) => h.state === 'abandoned' || h.state === 'burnt' || h.state === 'ruined',
  );
  return dark.length * 2 < houses.length;
};

/** Meters between the lamps of a street of this role, or none of its own. */
export function lampStep(pack: StylePack, role: StreetRole): number {
  const lamps = pack.night?.lamps;
  if (!lamps) return Infinity;
  return role === 'main'
    ? lamps.main
    : role === 'street' || role === 'lane'
      ? lamps.other
      : Infinity;
}

/**
 * The great fire, set down before anything else takes the middle: on the green or the market, or on
 * open ground near the middle of a place without one. Returns its place, or null.
 */
export function greatFire(l: Life, r: Rng): [number, number] | null {
  const rule = l.o.pack.night?.fires;
  if (!rule || !l.has(rule.ring) || l.plan.tier > Tier.Village || !lived(l)) return null;
  const g = l.plan.grown;
  const people = g.eras.at(-1)?.people ?? 0;
  const greens = g.plots
    .filter((p) => p.use === 'green' || p.use === 'market')
    .sort(
      (a, b) =>
        Number(b.use === 'green') - Number(a.use === 'green') ||
        Math.abs(polyArea(b.polygon)) - Math.abs(polyArea(a.polygon)),
    );
  const lots = g.plots.filter((p) => p.use !== 'green' && p.use !== 'market' && p.use !== 'yard');
  const { ring, clear } = NIGHT;
  const [green, open] = NIGHT.reach.map((d) => spiral(d, 1.5)) as [
    [number, number][],
    [number, number][],
  ];
  for (const plots of [greens, [null]])
    for (const [thatch, tilt] of NIGHT.terms)
      for (const plot of plots) {
        const [cx, cy] = plot ? polyCentroid(plot.polygon) : [g.founded.x, g.founded.y];
        for (const [u, v] of plot ? green : open) {
          const [x, y] = [cx + u, cy + v];
          if (plot && !pointInPoly(x, y, plot.polygon)) continue;
          const ground = footprint(x, y, 0, clear, clear);
          if (!plot && onLot(lots, ground)) continue;
          if (l.o.ring && !pointInPoly(x, y, l.o.ring)) continue;
          if (!l.room.free(ground, 0)) continue;
          const f = footprint(x, y, 0, ring, ring);
          if (l.room.meets(f, thatch, Taken.House)) continue;
          // Its first axis runs uphill, so that it lies on a slope whole.
          const turn = uphill(l, x, y, ring) ?? r.fork('turn').range(0, 2 * Math.PI);
          const p = l.put(rule.ring, x, y, turn, r, { gap: 0, tilt });
          if (!p) continue;
          lay(l, p, ring);
          seats(l, rule.seat, x, y, people, turn, r);
          // One walks about it: no stall, no well and no crown.
          l.room.take(Taken.Path, ground);
          l.trees.push([x, y, NIGHT.crown]);
          l.floors.push([x - 0.4, y, x + 0.4, y, ring + 0.5]);
          // Feet have worn the grass off between the ring and the logs.
          l.worn.push(
            Array.from({ length: 13 }, (_, k) => (k * Math.PI) / 6).flatMap((a) => [
              x + NIGHT.round * exact.cos(a),
              y + NIGHT.round * exact.sin(a),
            ]),
          );
          return [x, y];
        }
      }
  return null;
}

/** The way the ground rises most about a point (rad), or null where it is level. */
function uphill(l: Life, x: number, y: number, d: number): number | null {
  const at = l.o.ground;
  const [u, v] = [at(x + d, y) - at(x - d, y), at(x, y + d) - at(x, y - d)];
  return exact.hypot(u, v) > 0.03 * 2 * d ? exact.atan2(v, u) : null;
}

/** Lays a thing on the ground's slope along its first axis, `d` m to each side. */
function lay(l: Life, p: Prop, d: number): void {
  const [u, v] = [d * exact.cos(p.angle), d * exact.sin(p.angle)];
  const [low, high] = [l.o.ground(p.x - u, p.y - v), l.o.ground(p.x + u, p.y + v)];
  p.grade = (high - low) / (2 * d);
  p.z = Math.min(l.o.ground(p.x, p.y), 0.5 * (low + high));
}

/** Logs round the fire, with a way in to it left open. */
function seats(
  l: Life,
  seat: string,
  x: number,
  y: number,
  people: number,
  turn: number,
  r: Rng,
): void {
  const { off, few, many, town } = NIGHT.seats;
  const n = people < town ? few : many;
  for (let i = 0; i < n; i++) {
    const a = turn + ((i + 0.5 + r.range(-0.1, 0.1)) * 2 * Math.PI) / (n + 0.6);
    const d = off + r.range(-0.05, 0.25);
    const [px, py] = [x + d * exact.cos(a), y + d * exact.sin(a)];
    const p = l.put(seat, px, py, a + Math.PI / 2 + r.range(-0.12, 0.12), r, { gap: 0, tilt: 0.8 });
    if (p) lay(l, p, 1);
  }
}

/** What burns at the ways in: a basket of fire beside each, or a lamp on both sides. */
export function lightWays(l: Life, r: Rng): void {
  const { night } = l.o.pack;
  if (!night || l.plan.tier > Tier.Village || !lived(l)) return;
  // A town's gate has its lamps on its own walls.
  const lamps = !!night.lamps && !l.plan.wall;
  if (!night.fires && !lamps) return;
  const { houses } = l.plan.grown;
  for (const w of leaves(l).slice(0, NIGHT.ways)) {
    // A street that ends in the middle of the place leads nobody in.
    const ahead = houses.filter((h) => (h.x - w.x) * w.ox + (h.y - w.y) * w.oy > 0);
    if (!w.gate && ahead.length > NIGHT.ahead * houses.length) continue;
    let side = r.nextFloat() < 0.5 ? 1 : -1;
    const at = (d: number, q: number): [number, number] => [
      w.x + w.ox * d - w.oy * q,
      w.y + w.oy * d + w.ox * q,
    ];
    const stand = (part: string, least: number, house: number): boolean => {
      for (const d of NIGHT.out)
        for (const s of night.fires ? [side, -side] : [side])
          for (const aside of NIGHT.aside) {
            const q = s * (aside + l.beside(least, 0.7, (o) => at(d, s * o)));
            const [x, y] = at(d, q);
            if (house && l.room.meets(footprint(x, y, 0, 0.3, 0.3), house, Taken.House)) continue;
            if (l.put(part, x, y, exact.atan2(w.oy, w.ox), r, { gap: 0.15, tilt: 0.6 }))
              return true;
          }
      return false;
    };
    if (night.fires) stand(night.fires.basket, w.half + 0.9, NIGHT.basket);
    else for (let k = 0; k < 2; k++, side = -side) stand('lantern-post', w.half + 0.45, 0);
  }
}
