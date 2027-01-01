/**
 * The first streets (P-065): the square or green where a place was founded, the roads that come
 * to it, the ways its people trod to the fields, the water and the high ground, and the quay.
 */
import { layHarbor } from './harbor';
import * as exact from '../../../core/exact';
import { pointInPoly, polyArea, segIntersect } from '../geom';
import type { Poly } from '../geom';
import { arcs, cut, nearestOn, onLine, relax, resample, reversed, sq } from './lines';
import { Land } from './net';
import type { Way, WayKind } from './net';
import type { PathRule } from './paths';
import { bedMiss, cartWay, leastWay, ROAD_SHIFT, wander, worn } from './paths';
import { farmsteads, plotRule, TOWNLY } from './town';
import type { Town } from './town';
import type { WebRule } from './stylePack';
import type { StreetRole } from './types';

/** Lays a street and opens places for lanes along its sides. */
export function layWay(
  t: Town,
  points: number[],
  role: StreetRole,
  kind: WayKind,
  o: {
    closed?: 0 | 1 | -1;
    joinTo?: { way: Way; a: number };
    endTo?: { way: Way; a: number };
    /** Half the paving of the laid road it is (m). */
    paved?: number;
  } = {},
): Way {
  const w = t.net.add({
    points,
    role,
    kind,
    halfWidth: Math.max(t.pack.layout.streets[role].halfWidth, o.paved ?? 0),
    era: t.era,
    regular: t.regular,
    closed: o.closed,
  });
  const own = web(t);
  if (own && w.weight < 1) w.weight = own.road;
  if (o.joinTo) t.net.join(o.joinTo.way.index, o.joinTo.a, w.index, 0);
  if (o.endTo) t.net.join(o.endTo.way.index, o.endTo.a, w.index, w.length);
  w.tip.open = !o.endTo && (kind === 'lane' || kind === 'back' || kind === 'track');
  openMouths(t, w);
  return w;
}

/** The pack's rule for a town's lanes, where it has its own. */
export const web = (t: Town): WebRule | null => (t.peak >= TOWNLY && t.pack.layout.web) || null;

/** How far from the market a town of close lanes is close built (m). */
export const closeBuilt = (t: Town): number => (web(t)?.crowd ?? 0) * Math.sqrt(t.homes);

/**
 * What living far out weighs in a town of close lanes, as walking distance (m): beyond the round
 * that its people fill, a front on a main road is no better than one up three more lanes.
 */
export function outlying(t: Town, x: number, y: number): number {
  const own = web(t);
  if (!own) return 0;
  const r = closeBuilt(t);
  let d = exact.hypot(x - t.site.x, y - t.site.y);
  // A harbor is a second heart.
  const quay = t.harbor?.line;
  if (quay) {
    const k = 2 * (quay.length >> 2);
    d = Math.min(d, exact.hypot(x - quay[k]!, y - quay[k + 1]!) + 0.4 * r);
  }
  return 4 * Math.max(0, d - r);
}

/** The distance (m) between lanes that leave a street, from the heart's to the edge's. */
export function spacingAt(t: Town, net: number): number {
  const [lo, hi] = t.pack.layout.spacing;
  const far = 90 + 2.2 * Math.sqrt(t.peak);
  return lo + (hi - lo) * Math.min(1, net / far);
}

/** Keeps places open along both sides where lanes may leave later, never opposite each other. */
export function openMouths(t: Town, w: Way): void {
  if (w.role === 'path' || w.role === 'alley' || w.kind === 'wall') return;
  const r = t.rng.lanes;
  const half = t.pack.layout.streets.lane.halfWidth + 0.5;
  const depth = plotRule(t, 'homes').depth;
  for (const s of w.sides) {
    if (s.closed) continue;
    const other = w.sides[s === w.sides[0] ? 1 : 0];
    let a = w.kind === 'ring' ? r.range(4, 30) : r.range(0.75, 1.15) * (depth[0] + 6);
    if (t.regular) a = depth[1];
    while (a < w.length - (w.kind === 'ring' ? 0 : 14)) {
      const gap = spacingAt(t, t.net.net(w, a));
      const clash = (m: { a: number }): boolean => Math.abs(m.a - a) < 15;
      if (s.mouths.some(clash) || (!t.regular && other.mouths.some(clash))) {
        a += 7;
        continue;
      }
      s.mouths.push({ a, half, taken: false, tries: 0 });
      a += t.regular ? gap : gap * r.range(0.75, 1.3);
    }
  }
}

/**
 * The square's edge about the founding point: a wedge, a lens or a crooked block, long along the
 * way that passes, never a drawn polygon; narrower on a slope and off the water.
 */
export function squareRing(
  t: Town,
  long: number,
  half: number,
  axis: number,
  least = 0.35,
): Poly | null {
  const g = t.ground;
  const r = t.rng.square;
  const regular = t.pack.layout.plan === 'grid';
  const forms: [number, number][][] = regular
    ? [
        [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ],
      ]
    : [
        // A wedge where a road forks.
        [
          [-1, -0.3],
          [0.1, -0.85],
          [1, -1],
          [0.95, 0.85],
          [0, 0.7],
          [-1, 0.25],
        ],
        // A lens: the road parts round a green and meets again.
        [
          [-1.15, 0],
          [-0.55, -0.85],
          [0.4, -1],
          [1.15, -0.1],
          [0.5, 0.95],
          [-0.45, 0.9],
        ],
        // A crooked block.
        [
          [-1, -0.8],
          [0.9, -1],
          [1.05, 0.7],
          [-0.85, 1],
        ],
      ];
  const form = forms[r.int(forms.length)]!;
  const flip = !regular && r.chance(0.5) ? -1 : 1;
  const c = exact.cos(axis);
  const s = exact.sin(axis);
  const jitter = regular ? 0 : 0.14;
  const local = form.map(([u, v]) => [
    (u + r.range(-jitter, jitter)) * long,
    (v + r.range(-jitter, jitter)) * half * flip,
  ]);
  for (let shrink = 1; shrink > least; shrink *= 0.86) {
    const p: number[] = [];
    for (const [u, v] of local) {
      const a = u! * shrink;
      const b = v! * Math.max(0.5, shrink);
      p.push(t.site.x + a * c - b * s, t.site.y + a * s + b * c);
    }
    if (polyArea(p) < 0) reversePoly(p);
    const q = regular ? p : rounded(p, 2);
    let ok = true;
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < q.length; i += 2) {
      if (g.shore(q[i]!, q[i + 1]!) < 9 || g.brook(q[i]!, q[i + 1]!) < 1) ok = false;
      const h = g.height(q[i]!, q[i + 1]!);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
    // A square tilts a little; one that falls more than about 1 in 14 is made smaller.
    if (ok && hi - lo > 0.6 + 0.07 * 2 * long * shrink && shrink > 0.5) ok = false;
    if (ok) return resample([...q, q[0]!, q[1]!], regular ? 8 : 5);
  }
  return null;
}

/** A square a little way off, where the founding point itself has no room for one. */
function inland(
  t: Town,
  size: { long: number; half: number },
  axis: number,
  least: number,
): Poly | null {
  const from = t.site;
  for (const d of [18, 32, 48, 66])
    for (let k = 0; k < 12; k++) {
      const a = axis + (k * Math.PI) / 6;
      const x = from.x + d * exact.cos(a);
      const y = from.y + d * exact.sin(a);
      if (!t.ground.buildable(x, y) || t.ground.shore(x, y) < size.half + 8) continue;
      t.site = { ...from, x, y };
      const ring = squareRing(t, size.long, size.half, axis, least);
      if (ring) return ring;
    }
  t.site = from;
  return null;
}

function reversePoly(p: Poly): void {
  const q = reversed(p);
  for (let i = 0; i < p.length; i++) p[i] = q[i]!;
}

/** Corners cut `times` over (Chaikin): a closed ring. */
export function rounded(p: Poly, times: number): Poly {
  let q = p.slice();
  for (let k = 0; k < times; k++) {
    const o: Poly = [];
    const n = q.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const [ax, ay, bx, by] = [q[i * 2]!, q[i * 2 + 1]!, q[j * 2]!, q[j * 2 + 1]!];
      o.push(ax * 0.78 + bx * 0.22, ay * 0.78 + by * 0.22);
      o.push(ax * 0.22 + bx * 0.78, ay * 0.22 + by * 0.78);
    }
    q = o;
  }
  return q;
}

/** Where a line that starts inside a ring leaves it for good: arc length on it and on the ring. */
function leaves(p: readonly number[], ring: readonly number[]): { a: number; b: number } | null {
  const s = arcs(p);
  const q = arcs(ring);
  let out: { a: number; b: number } | null = null;
  for (let i = 0; i + 3 < p.length; i += 2)
    for (let k = 0; k + 3 < ring.length; k += 2) {
      const hit = segIntersect(
        p[i]!,
        p[i + 1]!,
        p[i + 2]!,
        p[i + 3]!,
        ring[k]!,
        ring[k + 1]!,
        ring[k + 2]!,
        ring[k + 3]!,
      );
      if (!hit) continue;
      const a = s[i / 2]! + (s[i / 2 + 1]! - s[i / 2]!) * hit[0];
      if (!out || a > out.a) out = { a, b: q[k / 2]! + (q[k / 2 + 1]! - q[k / 2]!) * hit[1] };
    }
  return out;
}

export const pathRule = (t: Town): PathRule => ({
  climb: t.pack.layout.climb,
  maxGrade: t.pack.layout.streets.main.maxGrade,
  wander: t.pack.layout.plan === 'grid' ? 0 : 0.8,
});

/** How far a road is followed from the middle (m): past the last houses. */
const farOut = (t: Town): number => t.ground.radius + 60;

/** The direction a line leaves its start by (rad), over its first `d` m. */
export function heading(p: readonly number[], d = 30): number {
  const s = arcs(p);
  const o = onLine(p, s, Math.min(d, s[s.length - 1]!));
  return exact.atan2(o.y - p[1]!, o.x - p[0]!);
}

/** A road of the land in the town's plane, with half its paving (m) where it is laid. */
interface Road {
  points: number[];
  roadClass: number;
  paved?: number;
}

/** A road as it leaves the founding point or passes it. */
interface Arm {
  points: number[];
  main: boolean;
  passes: boolean;
  paved?: number;
}

/** The input's roads, each on the line it is laid on where that is known (WP-2.230). */
function landRoads(t: Town): Road[] {
  const { arterials, laid } = t.input;
  if (laid?.length !== arterials.length) return arterials;
  return arterials.map((r, k) => ({ ...r, points: laid[k]!.points, paved: laid[k]!.half }));
}

/**
 * A road's parts on dry land with their bridges. The input leads roads to the settlement's middle
 * even where that lies in a river or a bay: what runs out over the water and does not cross it to
 * another bank is left out.
 */
function dryRoads(t: Town, road: Road): Road[] {
  if (road.points.length < 4) return [];
  const p = resample(road.points, 8);
  const n = p.length / 2;
  const wet = (k: number): boolean => t.ground.shore(p[k * 2]!, p[k * 2 + 1]!) < 5;
  const out: Road[] = [];
  let part: number[] = [];
  const close = (): void => {
    if (part.length >= 8) out.push({ ...road, points: part });
    part = [];
  };
  for (let k = 0; k < n; k++) {
    if (!wet(k)) {
      part.push(p[k * 2]!, p[k * 2 + 1]!);
      continue;
    }
    let e = k;
    while (e < n && wet(e)) e++;
    const run = 8 * (e - k + 1);
    const crosses =
      k > 0 &&
      e < n &&
      exact.hypot(p[e * 2]! - p[k * 2 - 2]!, p[e * 2 + 1]! - p[k * 2 - 1]!) > 0.75 * run;
    if (crosses) for (let q = k; q < e; q++) part.push(p[q * 2]!, p[q * 2 + 1]!);
    else close();
    k = e - 1;
  }
  close();
  return out;
}

/** Drops the end of a line that runs out over water. */
function dryTail(t: Town, p: number[]): number[] {
  let n = p.length;
  while (n > 4 && t.ground.shore(p[n - 2]!, p[n - 1]!) < 3) n -= 2;
  return p.slice(0, n);
}

/** The roads of the input as arms that leave the founding point, nearest first. */
export function roadArms(t: Town): Arm[] {
  const out: Arm[] = [];
  const far = farOut(t);
  const main0 = t.input.arterials.length < 3;
  for (const road of landRoads(t).flatMap((r) => dryRoads(t, r))) {
    const { points: p, paved } = road;
    const s = arcs(p);
    const n = nearestOn(p, s, t.site.x, t.site.y);
    const L = s[s.length - 1]!;
    const main = road.roadClass === 0 || main0;
    const within = (a: number): boolean => {
      const o = onLine(p, s, a);
      return exact.hypot(o.x, o.y) <= far;
    };
    // The part that runs within reach, from its nearest point outward each way.
    const upTo = (from: number, way: 1 | -1): number => {
      let a = from;
      // The first step is taken from the road's very end too: most begin at the middle.
      do {
        a += 8 * way;
      } while (a > 0 && a < L && within(a));
      return Math.max(0, Math.min(L, a));
    };
    if (exact.hypot(n.x, n.y) > far) continue;
    const passes = n.d > 36;
    if (passes) {
      const a0 = upTo(n.a, -1);
      const a1 = upTo(n.a, 1);
      if (a1 - a0 > 40) out.push({ points: cut(p, s, a0, a1), main, passes, paved });
      continue;
    }
    const a1 = upTo(n.a, 1);
    const a0 = upTo(n.a, -1);
    if (a1 - n.a > 30) out.push({ points: cut(p, s, n.a, a1), main, passes, paved });
    if (n.a - a0 > 30) out.push({ points: reversed(cut(p, s, a0, n.a)), main, passes, paved });
  }
  for (const arm of out) {
    arm.points = dryTail(t, arm.points);
    if (arm.passes) arm.points = reversed(dryTail(t, reversed(arm.points)));
  }
  return out.filter((arm) => arm.points.length > 8);
}

/** The nearest place on the net to a point, as a joint; ends of a street count as its ends. */
export function footOn(
  t: Town,
  x: number,
  y: number,
  reach: number,
  skip?: (w: Way) => boolean,
): { way: Way; a: number; x: number; y: number; d: number } | null {
  const n = t.net.nearest(x, y, reach, skip);
  if (!n) return null;
  let a = n.on.a;
  if (n.way.kind !== 'ring') {
    if (a < 4) a = 0;
    if (a > n.way.length - 4) a = n.way.length;
  }
  const o = onLine(n.way.points, n.way.arc, a);
  return { way: n.way, a, x: o.x, y: o.y, d: n.d };
}

/** The part of a new line that runs apart from the streets already there, joined where it parts. */
export function apart(
  t: Town,
  p: readonly number[],
): { points: number[]; from: { way: Way; a: number } } | null {
  const s = arcs(p);
  const L = s[s.length - 1]!;
  let last = 0;
  let foot = footOn(t, p[0]!, p[1]!, 60);
  for (let a = 0; a <= L; a += 4) {
    const o = onLine(p, s, a);
    const f = footOn(t, o.x, o.y, 9);
    if (f && f.d < f.way.halfWidth + 3) {
      last = a;
      foot = f;
    }
  }
  if (!foot || L - last < 24) return null;
  const rest = cut(p, s, last, L);
  // The first meters swing from the old street into the new way.
  const out = relax([foot.x, foot.y, ...rest.slice(2)], 3);
  return { points: out, from: { way: foot.way, a: foot.a } };
}

/** Lays the square, the roads and the first trodden ways. */
export function firstStreets(t: Town, boats = false): void {
  const g = t.ground;
  const grid = t.pack.layout.plan === 'grid';
  const arms = roadArms(t);
  const people = t.peak;
  const slope = g.slope(t.site.x, t.site.y);
  const k = g.node(t.site.x, t.site.y);
  const contour = exact.atan2(g.gx[k]!, -g.gy[k]!);
  // Long along the road that passes, or along the contour where the ground falls.
  const near = arms.filter((a) => !a.passes);
  let axis = near.length ? heading(near[0]!.points, 50) : t.rng.square.range(0, Math.PI);
  if (slope > 0.07) axis = contour;
  t.axis = axis;
  const size = squareSize(t, people, slope);
  if (size) {
    const ring =
      squareRing(t, size.long, size.half, axis, 0.7) ??
      inland(t, size, axis, 0.7) ??
      squareRing(t, size.long, size.half, axis) ??
      inland(t, size, axis, 0.35);
    if (ring) {
      const role = people >= TOWNLY ? 'street' : 'lane';
      const w = layWay(t, ring, role, 'ring', { closed: 1 });
      t.square = { ring: ring.slice(0, -2), use: size.use, way: w.index };
      t.net.paintPoly(t.square.ring, Land.Open, -1, true);
      t.net.source(w);
    }
  }
  const angles: number[] = [];
  for (const arm of near) {
    // Within the town a road that carts have worn bends from house to house; a laid one keeps its line.
    const bends = grid || arm.paved ? 0 : (web(t)?.wander ?? 3.4);
    arm.points = wander(g, arm.points, bends);
    if (addArm(t, arm.points, arm.main ? 'main' : 'street', 'road', arm.paved))
      angles.push(heading(arm.points));
  }
  // Roads that pass by, and a way from the heart to each.
  for (const arm of arms.filter((a) => a.passes)) {
    const joined = layRoadPast(t, arm.points, arm.main ? 'main' : 'street', arm.paved);
    if (!joined) continue;
    const from: [number, number] = [t.site.x, t.site.y];
    const p = leastWay(
      g,
      null,
      from,
      (x, y) => nearestOn(joined.points, joined.arc, x, y).d < g.cell,
      pathRule(t),
    );
    if (p) link(t, worn(p, g.cell), joined, 'street');
  }
  // Whatever else of a laid road is paved here is crossed as a brook is: nothing stands on it.
  for (const r of t.input.laid ?? [])
    t.net.paintLine(r.points, r.half + 0.5 + 0.35 * t.net.cell, Land.Brook, -1, true);
  const ways = (t.input.ways ?? []).slice();
  if (!ways.length && !t.net.ways.some((w) => w.kind === 'road')) ways.push(...gentleWays(t, axis));
  for (const b of ways) {
    if (angles.some((a) => turn(a, b) < 0.4)) continue;
    const far = Math.min(farOut(t), 0.5 * (g.nx - 3) * g.cell);
    const p = cartWay(
      g,
      t.net,
      [t.site.x, t.site.y],
      (x, y) => x * x + y * y > sq(far - 20) && turn(exact.atan2(y, x), b) < 0.16,
      pathRule(t),
      ROAD_SHIFT,
    );
    if (!p) continue;
    // Feet wander on open ground, not on a road cut into a slope.
    const free = wander(g, p, grid ? 0 : 5);
    const most = pathRule(t).maxGrade;
    const line = bedMiss(g, free, most, ROAD_SHIFT) > bedMiss(g, p, most, ROAD_SHIFT) ? p : free;
    const role = people >= TOWNLY ? 'main' : 'street';
    // A track the graph leads over a bay ends at its shore, as the roads do.
    const dry = dryTail(t, line);
    if (dry.length > 8 && addArm(t, dry, role, 'road')) angles.push(b);
  }
  // A port's harbor takes the place of a way to the same water; a river keeps its own.
  const harbor = boats && layHarbor(t);
  if (harbor && !otherWater(t)) return;
  waterways(t);
}

/** Whether the water nearest to the heart is not the harbor's: a river that boats come up too. */
function otherWater(t: Town): boolean {
  const { x, y, kind } = t.site;
  if (kind === 'harbor' || kind === 'cove') return false;
  const line = t.harbor!.line;
  return nearestOn(line, arcs(line), x, y).d > t.ground.shore(x, y) + 200;
}

/** The angle (rad) between two directions. */
export function turn(a: number, b: number): number {
  const d = Math.abs(a - b) % (2 * Math.PI);
  return d > Math.PI ? 2 * Math.PI - d : d;
}

/** Two opposite bearings for a place no road is known of: along the gentlest ground. */
function gentleWays(t: Town, axis: number): number[] {
  const g = t.ground;
  let best = axis;
  let low = Infinity;
  for (let k = 0; k < 8; k++) {
    const a = axis + (k * Math.PI) / 8;
    let climb = 0;
    for (const s of [1, -1])
      for (let d = 20; d < g.radius; d += 20) {
        const x = t.site.x + s * d * exact.cos(a);
        const y = t.site.y + s * d * exact.sin(a);
        climb += g.slope(x, y) + (g.water(x, y) ? 1 : 0);
      }
    if (climb < low - 0.05) {
      low = climb;
      best = a;
    }
  }
  return [best, best + Math.PI];
}

/** The square's half sizes (m) by how many people there ever were, and what it is. */
function squareSize(
  t: Town,
  people: number,
  slope: number,
): { long: number; half: number; use: 'market' | 'green' | 'yard' } | null {
  const r = t.rng.square;
  const steep = Math.max(0.55, 1 - 2.4 * slope);
  if (people >= TOWNLY) {
    const s = Math.min(1.5, 0.72 + Math.sqrt(people) / 150);
    return {
      long: 30 * s * r.range(0.9, 1.15),
      half: 16 * s * r.range(0.85, 1.15) * steep,
      use: 'market',
    };
  }
  if (people >= 100) {
    // A road through the middle makes a street village as often as a green one.
    const s = 0.8 + Math.sqrt(people) / 60;
    return {
      long: 25 * s * r.range(0.8, 1.35),
      half: 12.5 * s * r.range(0.75, 1.2) * steep,
      use: 'green',
    };
  }
  // A few houses round a yard, or strung along their lane.
  if (people < 30 && r.chance(0.35)) return null;
  return { long: 15 * r.range(0.85, 1.25), half: 10.5 * r.range(0.85, 1.2) * steep, use: 'yard' };
}

/** Adds an arm that starts inside the square (or at the heart) and runs out. */
function addArm(
  t: Town,
  points: number[],
  role: StreetRole,
  kind: WayKind,
  paved?: number,
): Way | null {
  const ring = t.square ? t.net.ways[t.square.way]! : null;
  let p = points;
  if (ring && pointInPoly(p[0]!, p[1]!, t.square!.ring)) {
    const x = leaves(p, ring.points);
    if (!x) return null;
    const s = arcs(p);
    const rest = cut(p, s, x.a, s[s.length - 1]!);
    const others = apart(t, rest);
    if (others && others.from.way.index !== ring.index && !nearStart(others.points, rest)) {
      p = others.points;
      return layWay(t, resample(p, 6), role, kind, { joinTo: others.from, paved });
    }
    if (arcs(rest)[arcs(rest).length - 1]! < 20) return null;
    return layWay(t, resample(rest, 6), role, kind, { joinTo: { way: ring, a: x.b }, paved });
  }
  if (!t.net.ways.length) {
    const w = layWay(t, resample(p, 6), role, kind, { paved });
    t.net.source(w);
    return w;
  }
  const o = apart(t, p);
  return o ? layWay(t, resample(o.points, 6), role, kind, { joinTo: o.from, paved }) : null;
}

const nearStart = (a: readonly number[], b: readonly number[]): boolean =>
  exact.hypot(a[0]! - b[0]!, a[1]! - b[1]!) < 12;

/** A road that passes the place by: laid whole, its part near other streets left out. */
function layRoadPast(t: Town, points: number[], role: StreetRole, paved?: number): Way | null {
  const s = arcs(points);
  const L = s[s.length - 1]!;
  // Where it runs along a street that is there already it is that street.
  let a0 = 0;
  while (a0 < L) {
    const o = onLine(points, s, a0);
    if (!footOn(t, o.x, o.y, 10)) break;
    a0 += 6;
  }
  if (L - a0 < 40) return null;
  return layWay(t, resample(cut(points, s, a0, L), 6), role, 'road', { paved });
}

/** Joins the heart to a street already laid by a worn way between them. */
function link(t: Town, line: number[], to: Way, role: StreetRole): Way | null {
  const e = nearestOn(to.points, to.arc, line[line.length - 2]!, line[line.length - 1]!);
  const p = line.slice();
  p[p.length - 2] = e.x;
  p[p.length - 1] = e.y;
  const ring = t.square ? t.net.ways[t.square.way]! : null;
  if (ring) {
    const x = leaves(p, ring.points);
    if (!x) return null;
    const s = arcs(p);
    const rest = resample(cut(p, s, x.a, s[s.length - 1]!), 6);
    return layWay(t, rest, role, 'road', {
      joinTo: { way: ring, a: x.b },
      endTo: { way: to, a: e.a },
    });
  }
  const w = layWay(t, resample(p, 6), role, 'road', { endTo: { way: to, a: e.a } });
  t.net.source(w);
  return w;
}

/** The way to the water, and along the shore where boats come in. */
function waterways(t: Town): void {
  const g = t.ground;
  const { x, y, kind } = t.site;
  const shore = g.shore(x, y);
  const boats = kind === 'harbor' || kind === 'cove';
  if (shore >= 400 || (t.peak < 60 && !farmsteads(t))) return;
  const reach = boats ? 260 : Math.min(200, 0.8 * g.radius);
  if (shore > reach) return;
  const stop = boats ? 15 : 11;
  const p = leastWay(g, t.net, [x, y], (px, py) => g.shore(px, py) < stop, {
    ...pathRule(t),
    wander: 0.4,
  });
  if (!p) return;
  const o = apart(t, worn(p, g.cell));
  let way: Way | null = null;
  if (o)
    way = layWay(t, resample(o.points, 6), boats ? 'street' : 'lane', 'track', { joinTo: o.from });
  if (way) way.tip.open = false;
  const along = t.pack.layout.shore;
  if (!boats && t.peak < 2500 && !along) return;
  const end = way
    ? { way, a: way.length, x: p[p.length - 2]!, y: p[p.length - 1]! }
    : footOn(t, p[p.length - 2]!, p[p.length - 1]!, 40);
  if (end) quay(t, end.way, end.a, along);
}

/** A street along the shore through a place on a street, as long as the town can use. */
function quay(t: Town, from: Way, a: number, along?: number): void {
  const g = t.ground;
  const o = onLine(from.points, from.arc, a);
  const half = t.pack.layout.streets.street.halfWidth;
  const off = half + 7;
  const long = Math.min(230, 26 + (along ?? 2.3) * Math.sqrt(t.peak));
  const arm = (way: 1 | -1): number[] => {
    const p: number[] = [];
    let { x, y } = o;
    let h: number | null = null;
    for (let d = 0; d < long; d += 5) {
      // Away from the water is up the distance field.
      const e = g.cell * 1.5;
      const wx = g.shore(x + e, y) - g.shore(x - e, y);
      const wy = g.shore(x, y + e) - g.shore(x, y - e);
      const l = exact.hypot(wx, wy);
      if (l < 1e-6) break;
      const err = Math.max(-1, Math.min(1, (off - g.shore(x, y)) / 8));
      const dx = (-wy / l) * way + (wx / l) * err;
      const dy = (wx / l) * way + (wy / l) * err;
      const want = exact.atan2(dy, dx);
      if (h === null) h = want;
      else {
        const q = want - h - 2 * Math.PI * Math.round((want - h) / (2 * Math.PI));
        h += Math.max(-0.3, Math.min(0.3, q));
      }
      x += 5 * exact.cos(h);
      y += 5 * exact.sin(h);
      const land = t.net.at(x, y);
      if (g.shore(x, y) < half + 2 || land === Land.Out || land === Land.Steep) break;
      if (land === Land.Street && d > 15 && t.net.whoAt(x, y) !== from.index) break;
      // A road that runs by the water already serves for a shore lane.
      if (along && d > 34 && t.net.nearest(x, y, 24)) break;
      p.push(x, y);
    }
    return p;
  };
  const left = arm(1);
  const right = arm(-1);
  const p = relax([...reversed(left), o.x, o.y, ...right], 6);
  if (p.length < 14) return;
  const s = arcs(p);
  const n = nearestOn(p, s, o.x, o.y);
  const w = layWay(t, p, 'street', 'quay');
  w.tip.open = false;
  // The street down to the shore ends on the quay's middle line.
  t.net.join(w.index, n.a, from.index, a);
}
