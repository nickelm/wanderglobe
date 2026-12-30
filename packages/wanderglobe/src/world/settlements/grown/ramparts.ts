/**
 * The wall (P-065): a smooth line round what is built, drawn in from the houses strung out along
 * the roads and held back from the water, with a gate on every main road. An older wall that the
 * town has outgrown comes down, and its line lives on as a street round the old town.
 */
import * as exact from '../../../core/exact';
import { pointInPoly, polyArea, segDist, segIntersect } from '../geom';
import type { Poly } from '../geom';
import { TowerShape } from '../types';
import type { TownWall, WallGate, WallSection, WallTower } from '../types';
import type { Crossing } from './crossings';
import { atHarbor } from './harbor/site';
import { arcs, hull, nearestOn, onLine, relax, resample } from './lines';
import type { OnLine } from './lines';
import { Land } from './net';
import type { Way } from './net';
import { compass } from './site';
import { closeBuilt, layWay, web } from './streets';
import { removeWays, shorten } from './tidy';
import type { Lot, Town } from './town';
import type { WallMark } from './types';

const WALL = {
  bearings: 72,
  /** Ground kept between the outermost lots and the wall (m), and within for growth (share). */
  margin: 9,
  reserve: 1.07,
  /** Room kept clear on each side of the wall's face (m). */
  clear: 3.2,
  /** Most gates, roads' and lanes' together, unless more roads come in. */
  gates: 6,
  /** A wall farther than this (m) from every lot inside it and every gate guards nothing there. */
  idle: 30,
  /** As long a loop (m) that guards nothing over a stream is left out; a shorter end stays. */
  loop: 240,
};

/** The middle of the built ground, by its lots. */
function middle(t: Town, kept: (l: Lot) => boolean): [number, number] {
  let x = 0;
  let y = 0;
  let n = 0;
  const lots = t.lots.filter((l) => !l.gone && kept(l)).sort((a, b) => a.net - b.net);
  for (const l of lots.slice(0, Math.ceil(lots.length * 0.85))) {
    x += 0.5 * (l.frontage[0] + l.frontage[2]);
    y += 0.5 * (l.frontage[1] + l.frontage[3]);
    n++;
  }
  return n ? [x / n, y / n] : [t.site.x, t.site.y];
}

/** The point `d` m from the origin at a share of the full turn. */
const bearing = (share: number, d: number): [number, number] => [
  d * exact.cos(share * 2 * Math.PI),
  d * exact.sin(share * 2 * Math.PI),
];

/** A closed smooth line round the built ground, counterclockwise. */
export function fitWall(t: Town): Poly {
  const g = t.ground;
  const near = web(t) ? 1.35 * closeBuilt(t) : Infinity;
  // A harbor far from the market is a place of its own, and has no wall.
  const kept = (l: Lot): boolean =>
    exact.hypot(l.frontage[0] - t.site.x, l.frontage[1] - t.site.y) < near;
  const [cx, cy] = middle(t, kept);
  const N = WALL.bearings;
  const farOf = (l: Lot): number => {
    let d = 0;
    for (let i = 0; i < l.polygon.length; i += 2)
      d = Math.max(d, exact.hypot(l.polygon[i]! - cx, l.polygon[i + 1]! - cy));
    return d;
  };
  const lots = t.lots.filter((l) => !l.gone && kept(l)).map((l) => ({ l, d: farOf(l) }));
  lots.sort((a, b) => a.d - b.d || a.l.index - b.l.index);
  // How far out it pays to go: the least wall and ground for the houses kept within.
  let raw: number[] = [];
  let least = Infinity;
  const shares = [1, 0.94, 0.88, 0.82, 0.76, 0.7, 0.64, 0.58];
  // A town of close lanes grew near its heart, and all but its last ends come within.
  if (web(t)) shares.length = 3;
  for (const share of shares) {
    const n = Math.ceil(share * lots.length);
    const line = new Array<number>(N).fill(0);
    for (const { l } of lots.slice(0, n))
      for (let i = 0; i < l.polygon.length; i += 2) {
        const dx = l.polygon[i]! - cx;
        const dy = l.polygon[i + 1]! - cy;
        const b = (exact.atan2(dy, dx) / (2 * Math.PI)) * N;
        const k = ((Math.round(b) % N) + N) % N;
        line[k] = Math.max(line[k]!, exact.hypot(dx, dy));
      }
    const ground = hull(line.flatMap((d, k) => bearing(k / N, d)));
    const cost = polyArea(ground) / exact.pow(n, 1.18);
    if (cost < least) {
      least = cost;
      raw = line;
    }
  }
  const some = raw.filter((r) => r > 0).sort((a, b) => a - b);
  const mid = some[Math.floor(some.length * 0.5)] ?? 60;
  // Ribbons along the roads stay outside; gaps between them close.
  let r = raw.map((v) => Math.min(v, 1.38 * mid));
  const at = (q: number[], k: number): number => q[((k % N) + N) % N]!;
  r = r.map((_, k) => Math.max(at(r, k - 2), at(r, k - 1), at(r, k), at(r, k + 1), at(r, k + 2)));
  r = r.map((v) => Math.max(v, 0.62 * mid));
  // A wall costs by the meter: it cuts across the hollows between the streets, not into them.
  const out: number[] = [];
  r.forEach((v, k) => {
    const a = (k / N) * 2 * Math.PI;
    out.push(v * exact.cos(a), v * exact.sin(a));
  });
  const taut = hull(out);
  r = r.map((v, k) => 0.3 * v + 0.7 * rayOut(taut, (k / N) * 2 * Math.PI));
  for (let pass = 0; pass < 7; pass++)
    r = r.map((v, k) => 0.5 * v + 0.25 * (at(r, k - 1) + at(r, k + 1)));
  r = r.map((v) => v * (web(t) ? 1 : WALL.reserve) + WALL.margin);
  // Broad water bounds the town: the wall runs along its bank.
  r = r.map((v, k) => {
    const a = (k / N) * 2 * Math.PI;
    const c = exact.cos(a);
    const s = exact.sin(a);
    let wet = 0;
    for (let d = 20; d < v + 6; d += 4) {
      if (g.shore(cx + c * d, cy + s * d) < 4) wet += 4;
      else wet = 0;
      if (raw[k]! > d) continue;
      if (wet >= 16) return Math.max(24, d - wet - 9);
    }
    return v;
  });
  for (let pass = 0; pass < 3; pass++)
    r = r.map((v, k) => Math.min(v + 2, 0.5 * v + 0.25 * (at(r, k - 1) + at(r, k + 1))));
  const p: number[] = [];
  for (let k = 0; k <= N; k++) {
    const a = ((k % N) / N) * 2 * Math.PI;
    p.push(cx + at(r, k) * exact.cos(a), cy + at(r, k) * exact.sin(a));
  }
  return resample(p, 7).slice(0, -2);
}

/** How far a ray from the origin runs before it leaves a convex polygon round it (m). */
function rayOut(p: Poly, a: number): number {
  const c = exact.cos(a) * 1e4;
  const s = exact.sin(a) * 1e4;
  const n = p.length / 2;
  let d = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const h = segIntersect(0, 0, c, s, p[i * 2]!, p[i * 2 + 1]!, p[j * 2]!, p[j * 2 + 1]!);
    if (h) d = Math.max(d, h[0] * 1e4);
  }
  return d;
}

/** Whether the ground just taken for the wall cuts a lot. */
function underWall(t: Town, l: Lot): boolean {
  const p = l.polygon;
  const n = p.length;
  for (let i = 0; i < n; i += 2) {
    const [ax, ay, bx, by] = [p[i]!, p[i + 1]!, p[(i + 2) % n]!, p[(i + 3) % n]!];
    const m = Math.max(1, Math.ceil(exact.hypot(bx - ax, by - ay) / t.net.cell));
    for (let k = 0; k < m; k++)
      if (t.net.at(ax + ((bx - ax) * k) / m, ay + ((by - ay) * k) / m) === Land.Band) return true;
  }
  return false;
}

/** Raises a wall round the town as it stands, and takes down the one before it. */
export function wallTown(t: Town, stone: boolean): void {
  const old = t.walls[t.walls.length - 1];
  const ring = fitWall(t);
  const half = t.pack.defenses.thickness / 2 + WALL.clear;
  if (old) {
    old.standing = false;
    ringStreet(t, old.ring);
  }
  const closed = [...ring, ring[0]!, ring[1]!];
  closeLanes(t, closed, half);
  // A town is open to its harbor: the wall ends on both sides of it.
  if (!t.harbor) t.net.paintLine(closed, half, Land.Band, -1);
  else
    for (let i = 0; i + 3 < closed.length; i += 2) {
      const piece = closed.slice(i, i + 4);
      if (!atHarbor(t.harbor, 0.5 * (piece[0]! + piece[2]!), 0.5 * (piece[1]! + piece[3]!)))
        t.net.paintLine(piece, half, Land.Band, -1);
    }
  // Whoever lived where the wall runs moved within.
  for (const l of t.lots) if (!l.gone && underWall(t, l)) l.gone = true;
  t.walls.push({ ring, era: t.era, year: t.year, stone, standing: true });
}

/** Ends what was laid since the wall rose before it, but for the lanes that have a gate. */
export function keepWithin(t: Town): void {
  const wall = t.walls.find((w) => w.standing);
  if (!wall) return;
  const closed = [...wall.ring, wall.ring[0]!, wall.ring[1]!];
  closeLanes(t, closed, t.pack.defenses.thickness / 2 + WALL.clear);
}

/**
 * Every gate must be manned: beside the roads only a few lanes keep one, those with the most
 * beyond them; the rest end at the wall, and who lived along them outside moves.
 */
function closeLanes(t: Town, line: readonly number[], half: number): void {
  const s = arcs(line);
  const net = t.net;
  const crossed = net.ways
    .map((w) => ({ w, at: crossingsOf(w, line, s) }))
    .filter((c) => c.at.length > 0);
  const roads = crossed.filter((c) => c.w.kind === 'road').reduce((n, c) => n + c.at.length, 0);
  const beyond = (w: Way, b: number): number =>
    t.lots.filter((l) => !l.gone && l.way === w.index && l.a0 > b).length +
    3 * net.joints.filter((j) => j.i === w.index && j.a > b).length;
  const lanes = crossed
    .filter((c) => c.w.kind !== 'road' && c.w.level === undefined)
    .filter((c) => c.at.length === 1 || web(t))
    .filter((c) => !atHarbor(t.harbor, ...pointOn(c.w, c.at[0]!.b)))
    .filter((c) => pointInPoly(c.w.points[0]!, c.w.points[1]!, line))
    .map((c) => {
      const first = c.at.reduce((p, q) => (q.b < p.b ? q : p));
      return { w: c.w, a: first.a, b: first.b, n: beyond(c.w, first.b), once: c.at.length === 1 };
    })
    .sort((p, q) => q.n - p.n || p.w.index - q.w.index);
  const keep = Math.max(0, Math.min(2, WALL.gates - roads));
  let shut = lanes.slice(keep);
  if (web(t)) {
    // A gate apart from every other, on a lane that leaves for good; no blind lane slips by one.
    const L = s[s.length - 1]!;
    const taken = crossed.filter((c) => c.w.kind === 'road').flatMap((c) => c.at.map((x) => x.a));
    let kept = 0;
    shut = lanes.filter((c) => {
      const blind = c.w.role === 'alley' || c.w.role === 'path';
      if (blind || !c.once || kept >= keep || taken.some((a) => gapOn(a, c.a, L) < 40)) return true;
      taken.push(c.a);
      kept++;
      return false;
    });
  }
  const whole = new Set<number>();
  if (web(t)) {
    for (const { w } of crossed)
      // One that comes in from outside and is no road goes whole.
      if (w.kind !== 'road' && w.level === undefined)
        if (!pointInPoly(w.points[0]!, w.points[1]!, line)) whole.add(w.index);
    // One that ends at the wall's very foot ends before it.
    for (const w of net.ways) {
      if (w.kind === 'road' || w.level !== undefined || whole.has(w.index)) continue;
      if (crossed.some((c) => c.w === w)) continue;
      const tip = pointOn(w, w.length);
      if (nearestOn(line, s, tip[0], tip[1]).d > 30) continue;
      let b = -1;
      for (let a = Math.max(0, w.length - 30); a <= w.length && b < 0; a += 1) {
        const [x, y] = pointOn(w, a);
        if (nearestOn(line, s, x, y).d < half + w.halfWidth) b = a;
      }
      if (b > 0 && !atHarbor(t.harbor, ...pointOn(w, b)))
        shut.push({ w, a: 0, b: b + half + 1, n: 0, once: true });
    }
  }
  for (const { w, b } of shut) {
    const to = b - half - 3;
    for (const l of t.lots) if (l.way === w.index && l.a1 > to) l.gone = true;
    for (let k = net.joints.length - 1; k >= 0; k--) {
      const j = net.joints[k]!;
      if ((j.i === w.index && j.a > to) || (j.j === w.index && j.b > to)) net.joints.splice(k, 1);
    }
    if (to < 12) continue;
    shorten(t, w, to);
    w.meets[1] = false;
    w.tip.open = false;
  }
  // What hung on them alone is given up.
  if (whole.size) removeWays(t, whole);
  const seen = new Set<number>([t.square?.way ?? 0]);
  const queue = [...seen];
  while (queue.length) {
    const k = queue.pop()!;
    for (const j of net.joints)
      for (const [a, b] of [
        [j.i, j.j],
        [j.j, j.i],
      ] as const)
        if (a === k && !seen.has(b)) {
          seen.add(b);
          queue.push(b);
        }
  }
  const lost = new Set(net.ways.filter((w) => !seen.has(w.index)).map((w) => w.index));
  if (lost.size) removeWays(t, lost);
}

function pointOn(w: Way, a: number): [number, number] {
  const o = onLine(w.points, w.arc, a);
  return [o.x, o.y];
}

/** The street that keeps an old wall's line, where nothing else took the ground. */
function ringStreet(t: Town, ring: Poly): void {
  const line = [...ring, ring[0]!, ring[1]!];
  const s = arcs(line);
  const L = s[s.length - 1]!;
  const net = t.net;
  const hw = t.pack.layout.streets.lane.halfWidth;
  // Set the band free, then run the street along it from one crossing street to the next.
  const crossings: { a: number; way: Way; b: number }[] = [];
  for (const w of net.ways) {
    if (w.role === 'path') continue;
    for (let i = 0; i + 3 < w.points.length; i += 2)
      for (let k = 0; k + 3 < line.length; k += 2) {
        const h = segIntersect(
          w.points[i]!,
          w.points[i + 1]!,
          w.points[i + 2]!,
          w.points[i + 3]!,
          line[k]!,
          line[k + 1]!,
          line[k + 2]!,
          line[k + 3]!,
        );
        if (!h) continue;
        crossings.push({
          a: s[k / 2]! + (s[k / 2 + 1]! - s[k / 2]!) * h[1],
          way: w,
          b: w.arc[i / 2]! + (w.arc[i / 2 + 1]! - w.arc[i / 2]!) * h[0],
        });
      }
  }
  crossings.sort((p, q) => p.a - q.a);
  for (let k = 0; k < net.land.length; k++) if (net.land[k] === Land.Band) net.land[k] = Land.Free;
  if (!crossings.length) return;
  const around = [...line, ...line.slice(2)];
  const sa = arcs(around);
  for (let c = 0; c < crossings.length; c++) {
    const from = crossings[c]!;
    const to = crossings[(c + 1) % crossings.length]!;
    let a1 = to.a;
    if (c === crossings.length - 1) a1 += L;
    if (a1 - from.a < 24) continue;
    const p: number[] = [];
    let clear = true;
    for (let a = from.a; ; a += 6) {
      const o = onLine(around, sa, Math.min(a, a1));
      p.push(o.x, o.y);
      if (a > from.a + 8 && a < a1 - 8) {
        const l = net.at(o.x, o.y);
        if (l === Land.Water || l === Land.Street || l === Land.Open) clear = false;
      }
      if (a >= a1) break;
    }
    if (!clear || p.length < 8) continue;
    const w = layWay(t, relax(p, 2), hw > 1.5 ? 'street' : 'lane', 'lane', {
      joinTo: { way: from.way, a: from.b },
      endTo: { way: to.way, a: to.b },
    });
    w.sides[0].closed = false;
  }
}

/** The standing wall as the settlement kit draws it: curtains, towers, gates (`TownWall`). */
export function townWall(
  t: Town,
  marks: readonly WallMark[] = [],
  crossings: readonly Crossing[] = [],
): TownWall | null {
  const wall = t.walls.find((w) => w.standing);
  if (!wall) return null;
  const rule = t.pack.defenses;
  const height = wall.stone ? rule.height : 0.52 * rule.height;
  const thickness = wall.stone ? rule.thickness : 0.27 * rule.thickness;
  const line = [...wall.ring, wall.ring[0]!, wall.ring[1]!];
  const s = arcs(line);
  const L = s[s.length - 1]!;
  const size = wall.stone ? 2.8 : 0.4;
  const gates: (WallGate & { a: number; half: number; way: Way })[] = [];
  const named = new Map<string, number>();
  for (const w of t.net.ways) {
    if (w.role === 'alley' || w.role === 'path') continue;
    for (const x of crossingsOf(w, line, s)) {
      if (gates.some((g) => gapOn(g.a, x.a, L) < (web(t) ? 10.5 : 18))) continue;
      const o = onLine(w.points, w.arc, x.b);
      if (atHarbor(t.harbor, o.x, o.y)) continue;
      // Where the wall comes to a bridge it leaves the water and its deck open.
      if (crossings.some((c) => c.way === w.index && x.b > c.a0 - 1.6 && x.b < c.a1 + 1.6))
        continue;
      const big = w.kind === 'road';
      const half = wall.stone ? (big ? 5.1 : 4.3) : big ? 3.1 : 2.5;
      const bearing = compass(exact.atan2(o.y - t.site.y, o.x - t.site.x));
      const base = `${bearing[0]!.toUpperCase()}${bearing.slice(1)} Gate`;
      const n = (named.get(base) ?? 0) + 1;
      named.set(base, n);
      gates.push({
        a: x.a,
        half,
        way: w,
        x: o.x,
        y: o.y,
        angle: exact.atan2(o.ty, o.tx) - Math.PI / 2,
        halfLength: half,
        halfDepth: wall.stone ? 3.4 : 1.6,
        road: big,
        name: n > 1 ? `${base} ${'I'.repeat(n)}` : base,
      });
    }
  }
  gates.sort((p, q) => p.a - q.a);
  /** Whether a bridge's deck runs by a place. */
  const bridged = (x: number, y: number): boolean =>
    crossings.some((c) => {
      const w = t.net.ways[c.way]!;
      const [p, q] = [onLine(w.points, w.arc, c.a0), onLine(w.points, w.arc, c.a1)];
      return segDist(x, y, p.x, p.y, q.x, q.y).d < w.halfWidth + 3;
    });
  // Dry, not too steep stretches between the gates, in pieces of a few meters.
  const step = 3;
  const n = Math.max(12, Math.round(L / step));
  const open: boolean[] = [];
  for (let k = 0; k < n; k++) {
    const o = onLine(line, s, (k * L) / n);
    open.push(
      t.ground.shore(o.x, o.y) < 2 ||
        t.ground.slope(o.x, o.y) > 0.7 ||
        atHarbor(t.harbor, o.x, o.y) ||
        bridged(o.x, o.y),
    );
  }
  // A scrap of bank between two waters is not worth a wall.
  const scrap = Math.ceil((web(t) ? 150 : 90) / (L / n));
  const dropScraps = (): void => {
    for (let k = 0; k < n; k++) {
      if (open[k] || !open[(k + n - 1) % n]) continue;
      let m = 0;
      while (m < n && !open[(k + m) % n]) m++;
      const a0 = (k * L) / n;
      const a1 = a0 + (m * L) / n;
      const gated = gates.some((g) => (g.a >= a0 && g.a <= a1) || g.a + L <= a1);
      if (m < scrap && !gated) for (let q = 0; q < m; q++) open[(k + q) % n] = true;
    }
  };
  dropScraps();
  // Nor is a long loop round the empty far bank of a stream: a harbor draws the line out to its
  // shore, and may draw it over one (WP-2.202).
  if (t.harbor) {
    const lots = t.lots.filter(
      (l) =>
        !l.gone &&
        l.polygon.some((x, i) => i % 2 === 0 && pointInPoly(x, l.polygon[i + 1]!, wall.ring)),
    );
    /** Whether water parts the wall at `k` from a place. */
    const parted = (k: number, x: number, y: number): boolean => {
      const o = onLine(line, s, (k * L) / n);
      const d = exact.hypot(x - o.x, y - o.y);
      for (let q = 4; q < d; q += 4)
        if (t.ground.shore(o.x + ((x - o.x) * q) / d, o.y + ((y - o.y) * q) / d) < 2) return true;
      return false;
    };
    const guards = (k: number): boolean => {
      const a = (k * L) / n;
      const o = onLine(line, s, a);
      const near = (x: number, y: number): boolean =>
        exact.hypot(x - o.x, y - o.y) < WALL.idle && !parted(k, x, y);
      return (
        gates.some((g) => gapOn(g.a, a, L) < WALL.idle) ||
        lots.some((l) => l.polygon.some((x, i) => i % 2 === 0 && near(x, l.polygon[i + 1]!)))
      );
    };
    const water = open.slice();
    for (const way of [1, n - 1])
      for (let k = 0; k < n; k++) {
        if (water[k] || !water[(k + n - way) % n]) continue;
        // The town's own bank may lie within reach of its first meters.
        let m = 0;
        let across = 0;
        while (m < n && !water[(k + m * way) % n] && (m < 7 || !guards((k + m * way) % n))) {
          if (parted((k + m * way) % n, t.site.x, t.site.y)) across++;
          m++;
        }
        if (m * (L / n) < WALL.loop || across < 0.5 * m) continue;
        for (let q = 0; q < m; q++) open[(k + q * way) % n] = true;
      }
    dropScraps();
  }
  const towers: WallTower[] = [];
  const sections: WallSection[] = [];
  const cuts: { a: number; kind: 'gate' | 'end' | 'tower' | 'breach'; half: number }[] = gates.map(
    (g) => ({
      a: g.a,
      kind: 'gate',
      half: g.half - 0.3,
    }),
  );
  for (let k = 0; k < n; k++) {
    const before = open[(k + n - 1) % n]!;
    if (open[k] !== before) cuts.push({ a: (k * L) / n, kind: 'end', half: 0 });
  }
  cuts.sort((p, q) => p.a - q.a);
  // Towers where the line bends most, and never farther apart than the pack's spacing.
  const rings = cuts.length ? cuts : [{ a: 0, kind: 'tower' as const, half: 0 }];
  const all = rings.slice();
  for (let c = 0; c < rings.length; c++) {
    const a0 = rings[c]!.a;
    const a1 = c + 1 < rings.length ? rings[c + 1]!.a : rings[0]!.a + L;
    if (open[Math.floor((((0.5 * (a0 + a1)) % L) / L) * n) % n]) continue;
    // A palisade has none.
    const m = wall.stone ? Math.floor((a1 - a0) / (rule.towerSpacing * 0.86)) : 0;
    for (let q = 1; q <= m; q++) {
      const want = a0 + ((a1 - a0) * q) / (m + 1);
      let best = want;
      let bend = -1;
      for (let d = -15; d <= 15; d += 3) {
        const b = bendAt(line, s, (want + d + L) % L);
        if (b > bend + 0.02) {
          bend = b;
          best = want + d;
        }
      }
      all.push({ a: best % L, kind: 'tower', half: 0 });
    }
  }
  all.sort((p, q) => p.a - q.a);
  for (const c of all) {
    if (c.kind === 'gate') continue;
    const o = onLine(line, s, c.a);
    towers.push({
      x: o.x,
      y: o.y,
      angle: exact.atan2(o.ty, o.tx),
      size,
      end: c.kind === 'end',
    });
  }
  // A breach parts the curtain it is in.
  for (const m of marks) {
    if (m.kind !== 'breached') continue;
    const a = nearestOn(line, s, m.x, m.y).a;
    all.push({ a, kind: 'breach', half: m.length / 2 });
  }
  all.sort((p, q) => p.a - q.a);
  let length = 0;
  let gone = 0;
  const twice = [...line, ...line.slice(2)];
  const st = arcs(twice);
  for (let c = 0; c < all.length; c++) {
    const from = all[c]!;
    const to = all[(c + 1) % all.length]!;
    const a0 = from.a + from.half;
    const a1 = (c === all.length - 1 ? to.a + L : to.a) - to.half;
    if (a1 - a0 < 1) continue;
    const m = Math.floor((((0.5 * (a0 + a1)) % L) / L) * n) % n;
    if (open[m]) {
      gone += a1 - a0;
      continue;
    }
    const pts: number[] = [];
    const k = Math.max(1, Math.round((a1 - a0) / 9));
    for (let q = 0; q <= k; q++) {
      const o: OnLine = onLine(twice, st, a0 + ((a1 - a0) * q) / k);
      pts.push(o.x, o.y);
    }
    if (web(t)) {
      if (from.kind === 'gate')
        squareUp(
          pts,
          gates.find((g) => g.a === from.a)!,
        );
      if (to.kind === 'gate') {
        const back = turned(pts);
        squareUp(
          back,
          gates.find((g) => g.a === to.a)!,
        );
        pts.splice(0, pts.length, ...turned(back));
      }
    }
    sections.push({ points: pts });
    length += a1 - a0;
  }
  return {
    sections,
    towers,
    gates: gates.map(({ x, y, angle, halfLength, halfDepth, road, name }) => ({
      x,
      y,
      angle,
      halfLength,
      halfDepth,
      road,
      name,
    })),
    height,
    thickness,
    shape: TowerShape.Square,
    length,
    open: gone,
    cutLanes: 0,
  };
}

const turned = (p: readonly number[]): number[] => {
  const out: number[] = [];
  for (let i = p.length - 2; i >= 0; i -= 2) out.push(p[i]!, p[i + 1]!);
  return out;
};

/**
 * Where a road leaves through a gate aslant, the curtain that begins at the gate would stand in it:
 * its first meters are given up until it is clear of the road, and it sets out from the gate's own
 * side instead.
 */
function squareUp(pts: number[], g: WallGate & { way: Way }): void {
  const { points: p, halfWidth } = g.way;
  const room = halfWidth + 2.2;
  const near = (x: number, y: number): boolean => {
    for (let i = 0; i + 3 < p.length; i += 2)
      if (segDist(x, y, p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!).d < room) return true;
    return false;
  };
  const arc = arcs(pts);
  const most = Math.min(45, arc[arc.length - 1]! - 4);
  let a = 0;
  while (a < most) {
    const o = onLine(pts, arc, a);
    if (!near(o.x, o.y)) break;
    a += 1;
  }
  if (a < 2) return;
  const o = onLine(pts, arc, a);
  const [c, s] = [exact.cos(g.angle), exact.sin(g.angle)];
  const side = Math.sign((o.x - g.x) * c + (o.y - g.y) * s) || 1;
  const rest: number[] = [];
  for (let i = 0; i < pts.length; i += 2) if (arc[i / 2]! > a + 2) rest.push(pts[i]!, pts[i + 1]!);
  const e = side * (g.halfLength - 0.3);
  pts.splice(0, pts.length, g.x + c * e, g.y + s * e, o.x, o.y, ...rest);
}

const gapOn = (a: number, b: number, L: number): number => {
  const d = Math.abs(a - b) % L;
  return Math.min(d, L - d);
};

/** How sharply a closed line bends at `a`: the turn (rad) between 12 m before and after. */
function bendAt(p: readonly number[], s: readonly number[], a: number): number {
  const L = s[s.length - 1]!;
  const o = onLine(p, s, (a + L - 12) % L);
  const q = onLine(p, s, (a + 12) % L);
  return 1 - (o.tx * q.tx + o.ty * q.ty);
}

export function crossingsOf(
  w: Way,
  line: readonly number[],
  s: readonly number[],
): { a: number; b: number }[] {
  const out: { a: number; b: number }[] = [];
  for (let i = 0; i + 3 < w.points.length; i += 2)
    for (let k = 0; k + 3 < line.length; k += 2) {
      const h = segIntersect(
        w.points[i]!,
        w.points[i + 1]!,
        w.points[i + 2]!,
        w.points[i + 3]!,
        line[k]!,
        line[k + 1]!,
        line[k + 2]!,
        line[k + 3]!,
      );
      if (h)
        out.push({
          a: s[k / 2]! + (s[k / 2 + 1]! - s[k / 2]!) * h[1],
          b: w.arc[i / 2]! + (w.arc[i / 2 + 1]! - w.arc[i / 2]!) * h[0],
        });
    }
  return out;
}
