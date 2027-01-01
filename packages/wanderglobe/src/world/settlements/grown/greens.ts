/**
 * The green of a village whose pack has `greens` (WP-2.266, P-087): a great tree with lamps in its
 * crown or a ring of plain stones in the middle, an open meeting hall and small pavilions about
 * it, a slender tower, and a carved post on each side of the ways in. Who teaches a class stands
 * in a small pavilion, so each is a practice yard to the game.
 */
import * as exact from '../../../core/exact';
import type { Rng } from '../../../core/rng';
import { pointInPoly, polyCentroid } from '../geom';
import type { Life } from './life';
import { arcs, footprint, footprintCorners, onLine } from './lines';
import type { Footprint } from './lines';
import type { Yard } from './practiceYards';
import { between, Taken } from './room';
import type { GreensRule } from './stylePack';
import type { Plot, Prop } from './types';

/** How the things of a green stand (m, and people for how many there are). */
const GREEN = {
  /** The great tree's size, its room to houses, and where its lamps hang. */
  tree: [1.05, 1.2],
  clear: 4.5,
  /** A quarter of a street tree's crown (m). */
  crown: 1.4,
  hung: { from: 1.9, to: 3.4, high: 8.2, scale: 1.5 },
  /** A ring's stones, its radius, and the gap one walks in by, as a share of the ring. */
  stones: [7, 11],
  ring: [4.4, 6.2],
  gap: 0.13,
  /** The ground may fall this much under a floor: level ground first, a slope where there is none. */
  tilt: [0.32, 0.7],
  reach: 130,
  /** No farther from a street than this, so that a way leads to it. */
  street: 9,
  step: 2,
  /** People from whom on there is a first, a second, a third. */
  long: [90],
  round: [45, 180, 900],
  tower: [70, 1000, 2500],
  /** Between two towers, so that they stand over a town and not in a row, and to a wall's own (m). */
  apart: 70,
  wall: 16,
  /** How far past the last house of a way in its posts stand. */
  out: 5,
  /** The most ways in that have them. */
  ways: 4,
};

/** Where a thing's front (+z of the part) points: the angle of its +x. */
const facing = (nx: number, ny: number): number => exact.atan2(nx, -ny);
const count = (people: number, from: readonly number[]): number =>
  from.filter((n) => people >= n).length;

/** The middle of a green: its tree or its ring of stones. False where neither has room. */
export function heartOfGreen(l: Life, rule: GreensRule, plot: Plot, kind: string, r: Rng): boolean {
  const ring = plot.polygon;
  const [cx, cy] = polyCentroid(ring);
  const stones = r.nextFloat() < rule.ring;
  const spots = spiral(14, 1.5).map(([u, v]) => [cx + u, cy + v] as const);
  const within = (x: number, y: number, m: number): boolean => {
    for (let k = 0; k < 8; k++) {
      const b = (k * Math.PI) / 4;
      if (!pointInPoly(x + m * exact.cos(b), y + m * exact.sin(b), ring)) return false;
    }
    return true;
  };
  if (stones)
    for (const radius of [GREEN.ring[1]!, 5.3, GREEN.ring[0]!])
      for (const [x, y] of spots)
        if (within(x, y, radius + 0.9) && stoneRing(l, rule, x, y, radius, r.fork('ring')))
          return true;
  for (const [x, y] of spots) {
    const scale = r.range(GREEN.tree[0]!, GREEN.tree[1]!);
    if (!within(x, y, 2.5) || !l.plant(kind, x, y, r, scale, GREEN.clear)) continue;
    const n = 4 + r.int(3);
    const turn = r.range(0, 2 * Math.PI);
    const z = l.props[l.props.length - 1]!.z;
    for (let i = 0; i < n; i++) {
      const a = turn + ((i + r.range(-0.2, 0.2)) * 2 * Math.PI) / n;
      const d = r.range(GREEN.hung.from, GREEN.hung.to) * scale;
      const [u, v] = [x + d * exact.cos(a), y + d * exact.sin(a)];
      l.hang(rule.hung, u, v, z + GREEN.hung.high * scale, a, r, GREEN.hung.scale);
    }
    // Benches round it, looking out.
    for (const i of [0, 1, 2]) {
      const a = turn + (i * 2 * Math.PI) / 3;
      const [ox, oy] = [exact.cos(a), exact.sin(a)];
      l.put('bench', x + 1.9 * scale * ox, y + 1.9 * scale * oy, facing(ox, oy), r);
    }
    return true;
  }
  return false;
}

/** Plain stones of uneven height round a middle left open, none of them cut, with a way in. */
function stoneRing(
  l: Life,
  rule: GreensRule,
  x: number,
  y: number,
  radius: number,
  r: Rng,
): boolean {
  if (!l.room.free(footprint(x, y, 0, radius + 0.7, radius + 0.7), 0)) return false;
  const n = GREEN.stones[0]! + r.int(GREEN.stones[1]! - GREEN.stones[0]! + 1);
  const turn = r.range(0, 2 * Math.PI);
  const share = (1 - GREEN.gap) * 2 * Math.PI;
  let stood = 0;
  for (let i = 0; i < n; i++) {
    const a = turn + ((i + r.range(-0.22, 0.22)) / (n - 1)) * share;
    const d = radius + r.range(-0.35, 0.35);
    // The greatest stands across from the way in; the others come as they come.
    const id = i === n >> 1 ? rule.stones[0]! : r.pick(rule.stones);
    const [ox, oy] = [exact.cos(a), exact.sin(a)];
    const angle = facing(ox, oy) + r.range(-0.25, 0.25);
    const scale = i === n >> 1 ? 1.12 : r.range(0.72, 1.02);
    if (l.put(id, x + d * ox, y + d * oy, angle, r, { gap: 0, scale, tilt: 0.9 })) stood++;
  }
  // Its middle stays open grass.
  l.room.take(Taken.Soft, footprint(x, y, 0, radius - 0.9, radius - 0.9));
  return stood > 4;
}

/** What stands about the green: the meeting hall, the pavilions, the towers, the posts. */
export function aboutGreen(l: Life, rule: GreensRule, r: Rng): Yard[] {
  const g = l.plan.grown;
  const people = g.eras.at(-1)?.people ?? 0;
  const middle = g.plots.find((p) => p.use === 'green' || p.use === 'market');
  const [cx, cy] = middle ? polyCentroid(middle.polygon) : [g.founded.x, g.founded.y];
  const yards: Yard[] = [];
  const lots = g.plots.filter((p) => p !== middle && p.use !== 'yard');
  const besideTower = (x: number, y: number): boolean =>
    l.props.some((p) => p.part === rule.tower && exact.hypot(p.x - x, p.y - y) < GREEN.apart) ||
    !!l.plan.wall?.towers.some((w) => exact.hypot(w.x - x, w.y - y) < GREEN.wall);
  const seek = (
    id: string,
    from: number,
    gap: number,
    own: Rng,
    street = Infinity,
  ): Prop | null => {
    if (!l.has(id)) return null;
    for (const tilt of GREEN.tilt)
      for (const [u, v] of spiral(GREEN.reach, GREEN.step)) {
        const d = exact.hypot(u, v);
        if (d < from) continue;
        const [x, y] = [cx + u, cy + v];
        // Its front to the green.
        const angle = facing(-u / d, -v / d);
        const f = l.footOf(id, x, y, angle, 1);
        if (!l.room.free(f, gap)) continue;
        if (street < Infinity && !l.room.meets(f, street, Taken.Street)) continue;
        if (onLot(lots, f)) continue;
        // Within the wall, where there is one.
        const c = footprintCorners(f);
        if (l.o.ring && c.some((q, i) => i % 2 === 0 && !pointInPoly(q, c[i + 1]!, l.o.ring!)))
          continue;
        if (id === rule.tower && besideTower(x, y)) continue;
        if (l.trees.some((t) => exact.hypot(t[0] - x, t[1] - y) < t[2] + f.hv)) continue;
        const p = l.put(id, x, y, angle, own, { gap, tilt, floor: -0.1 });
        if (!p) continue;
        // Trees planted later keep their crowns off it too (`plant` lets two crowns touch by a fifth).
        l.trees.push([x, y, 1.25 * f.hv + GREEN.crown]);
        const [nx, ny] = [-u / d, -v / d];
        l.room.take(Taken.Path, between(x, y, x + nx * (f.hv + 2.2), y + ny * (f.hv + 2.2), 1.1));
        if (street < Infinity) floorOf(l, p, f);
        return p;
      }
    return null;
  };
  if (count(people, GREEN.long)) seek(rule.long, 0, 0.8, r.fork('long'), GREEN.street);
  for (let i = 0; i < count(people, GREEN.tower); i++) seek(rule.tower, 17, 1, r.fork(`tower${i}`));
  for (let i = 0; i < count(people, GREEN.round); i++) {
    const p = seek(rule.round, 0, 0.8, r.fork(`round${i}`), GREEN.street);
    if (!p) break;
    const [nx, ny] = [exact.sin(p.angle), -exact.cos(p.angle)];
    yards.push({
      master: [p.x - 0.4 * nx, p.y - 0.4 * ny],
      pupil: [p.x + 4.3 * nx, p.y + 4.3 * ny],
      others: [3.8, 5, 6].flatMap((d) =>
        [0, 0.7, -0.7].map((q): [number, number] => [
          p.x + d * nx - q * d * ny,
          p.y + d * ny + q * d * nx,
        ]),
      ),
      facing: exact.atan2(ny, nx),
      house: null,
      floor: p.z + FLOOR,
    });
  }
  waysIn(l, rule, r.fork('posts'));
  return yards;
}

/** A pavilion's floor over its origin (m), as the kit draws it. */
const FLOOR = 0.2;

/** Keeps the grass off a pavilion's floor, and wears a way from its front to the nearest street. */
function floorOf(l: Life, p: Prop, f: Footprint): void {
  const long = Math.max(0, f.hu - f.hv);
  const [ux, uy] = [exact.cos(p.angle), exact.sin(p.angle)];
  l.floors.push([p.x - long * ux, p.y - long * uy, p.x + long * ux, p.y + long * uy, f.hv - 0.7]);
  const [sx, sy] = [p.x + uy * (f.hv - 0.5), p.y - ux * (f.hv - 0.5)];
  let [least, tx, ty] = [GREEN.street + 2 * f.hv + 3, sx, sy];
  l.plan.streets.forEach((s, k) => {
    if (l.plan.grown.streets[k]!.bridge) return;
    const q = s.points;
    for (let i = 0; i + 3 < q.length; i += 2) {
      const [dx, dy] = [q[i + 2]! - q[i]!, q[i + 3]! - q[i + 1]!];
      const t = ((sx - q[i]!) * dx + (sy - q[i + 1]!) * dy) / Math.max(dx * dx + dy * dy, 1e-9);
      const c = Math.max(0, Math.min(1, t));
      const [x, y] = [q[i]! + c * dx, q[i + 1]! + c * dy];
      const d = exact.hypot(x - sx, y - sy);
      if (d < least) [least, tx, ty] = [d, x, y];
    }
  });
  if (tx === sx && ty === sy) return;
  // Around its posts where the street lies behind it: only a way that leaves by the front is drawn.
  const way = between(sx, sy, tx, ty, 0.6);
  if (l.room.meets(way, 0, Taken.House) || (tx - sx) * uy - (ty - sy) * ux < 0) return;
  l.room.take(Taken.Path, way);
  l.worn.push([sx, sy, tx, ty]);
}

/** A street's end that leads out: a point past the last house on it, the unit vector outward. */
export interface WayOut {
  x: number;
  y: number;
  ox: number;
  oy: number;
  half: number;
  street: number;
  main: boolean;
}

/** The ways out of a settlement without a wall. */
export function waysOut(l: Life): WayOut[] {
  const g = l.plan.grown;
  const { x: fx, y: fy } = g.founded;
  const ends = l.plan.streets.map((s) => {
    const p = s.points;
    return [p[0]!, p[1]!, p[p.length - 2]!, p[p.length - 1]!];
  });
  const found: WayOut[] = [];
  l.plan.streets.forEach((st, k) => {
    const s = g.streets[k]!;
    if (s.bridge || (s.role !== 'main' && s.role !== 'street')) return;
    const [x0, y0, x1, y1] = ends[k] as [number, number, number, number];
    const out = exact.hypot(x1 - fx, y1 - fy) > exact.hypot(x0 - fx, y0 - fy);
    const [ex, ey] = out ? [x1, y1] : [x0, y0];
    // It leads out where no other street takes it up.
    const on = ends.some(
      (e, q) => q !== k && [0, 2].some((i) => exact.hypot(e[i]! - ex, e[i + 1]! - ey) < 2),
    );
    if (on || exact.hypot(ex - fx, ey - fy) < 25) return;
    const arc = arcs(st.points);
    const length = arc[arc.length - 1]!;
    const from = (d: number) => onLine(st.points, arc, out ? length - d : d);
    let d = 1;
    for (; d < length; d += 3) {
      const o = from(d);
      if (g.houses.some((h) => exact.hypot(h.x - o.x, h.y - o.y) < h.halfLength + 14)) break;
    }
    const o = from(Math.max(1, Math.min(length - 1, d - GREEN.out)));
    const way = out ? 1 : -1;
    const [ox, oy] = [way * o.tx, way * o.ty];
    found.push({ x: o.x, y: o.y, ox, oy, half: s.halfWidth, street: k, main: s.role === 'main' });
  });
  return found;
}

/** A carved post on each side of the ways in, past the last house on each. */
function waysIn(l: Life, rule: GreensRule, r: Rng): void {
  // A bank has gates for that.
  if (l.plan.wall) return;
  for (const o of waysOut(l).slice(0, GREEN.ways))
    for (const side of [-1, 1]) {
      const at = (q: number): [number, number] => [o.x - o.oy * side * q, o.y + o.ox * side * q];
      const [x, y] = at(l.beside(o.half + 0.7, 0.7, at));
      l.put(rule.post, x, y, facing(o.ox, o.oy), r, { gap: 0, tilt: 0.7 });
    }
}

/** Whether a rectangle lies on somebody's plot. */
export function onLot(lots: readonly Plot[], f: Footprint): boolean {
  const c = [...footprintCorners(f), f.x, f.y];
  for (let i = 0; i < c.length; i += 2)
    if (lots.some((p) => pointInPoly(c[i]!, c[i + 1]!, p.polygon))) return true;
  return false;
}

/** The points of a square lattice within a reach, the nearest first. */
export function spiral(reach: number, step: number): [number, number][] {
  const n = Math.floor(reach / step);
  const out: [number, number, number][] = [];
  for (let j = -n; j <= n; j++)
    for (let i = -n; i <= n; i++) {
      const d = step * exact.hypot(i, j);
      if (d <= reach) out.push([d, i * step, j * step]);
    }
  out.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  return out.map(([, u, v]) => [u, v]);
}
