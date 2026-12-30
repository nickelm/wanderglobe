/**
 * Where a port has its harbor (WP-2.201): the stretch of a sea's or a lake's shore its people can
 * reach, with water deep enough for boats at low tide, a level strip for a quay and shelter from
 * the swell. Read from the ground patch alone; nothing here lays anything.
 *
 * The quay's street runs parallel to the shore in straight pieces, and a wharf on piles fills what
 * lies between it and the water. All of it lies at one height, clear of high water.
 */
import * as exact from '../../../../core/exact';
import { simplify } from '../../geom';
import { arcs, cut, nearestOn, resample, reversed } from '../lines';
import { Land } from '../net';
import type { SiteGround } from '../site';
import type { Town } from '../town';

export const HARBOR = {
  /**
   * How far a port goes for its water, as a share of its built-up radius that way. Measured: the
   * ports of seeds 1983 and 4 lie within 1.35 radii of their shore, or beyond 1.5 and mostly 2.
   */
  reach: 1.35,
  /** Broad water (m² in the patch) and how far from every shore its middle lies (m). */
  area: 60_000,
  broad: 36,
  /** The ground of a lake's shore lies this near its level (m). */
  shore: 2.5,
  /** Ground this near a river's edge has the river's quay (m). */
  river: 45,
  /** A deck stands at least this far over high water, and at most (m). */
  over: 1.1,
  most: 2.1,
  /**
   * What a jetty goes out for (m under low water), what it is content with, and on a flat shore the
   * least under the water at rest: there the boats lie aground at low tide.
   */
  deep: 0.9,
  float: 0.34,
  dries: 0.28,
  /** The street's middle from the water (m), at the least and at the most. */
  off: 9.5,
  far: 24,
  /** What the street's bed may be raised or cut to lie level with the wharf (m). */
  shift: 1.9,
  /** The street's ground lies at least this far over high water (m). */
  dry: 0.04,
  /** How far the wharf stands out over the water's edge, and its deck in from the street's (m). */
  out: 2.2,
  lap: 0.5,
  /** The sharpest bend between two straight pieces (rad). */
  bend: 0.5,
} as const;

/** The water a harbor lies on: its level at rest, at the highest and at the lowest (m). */
export interface Water {
  level: number;
  high: number;
  low: number;
}

/** A straight piece of the quay. */
export interface QuayPiece {
  /** The street's middle line. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** The unit direction out to the water. */
  nx: number;
  ny: number;
  /** From the street's middle to the wharf's inner and outer edge (m). */
  inner: number;
  outer: number;
}

export interface HarborPlace {
  water: Water;
  /** The height of the street and the wharf (m). */
  top: number;
  /** The street's line, a point every few meters, and its straight pieces. */
  line: number[];
  pieces: QuayPiece[];
  length: number;
}

/** How long a quay a port of so many people wants (m): a landing's width in a hamlet. */
export const quayFor = (people: number): number =>
  Math.min(320, Math.max(12, 6 + 1.75 * Math.sqrt(people)));

/** How many jetties it wants. */
export const jettiesFor = (people: number): number =>
  people < 500 ? 1 : Math.min(8, 1 + Math.round(Math.sqrt(people) / 32));

/** The longest jetty it can afford (m). */
export const longestFor = (people: number): number => Math.min(84, 34 + 0.55 * Math.sqrt(people));

/** Distance to the shore (m): over 0 on land, under 0 in the water. */
function offshore(g: SiteGround, x: number, y: number): number {
  const p = g.patch;
  const u = Math.max(0, Math.min(p.nx - 1.001, (x - p.x0) / p.cell));
  const v = Math.max(0, Math.min(p.ny - 1.001, (y - p.y0) / p.cell));
  const i = Math.floor(u);
  const j = Math.floor(v);
  const at = (a: number, b: number): number => {
    const k = (j + b) * p.nx + i + a;
    return g.wet[k]! - g.afloat[k]!;
  };
  const [a, b] = [u - i, v - j];
  return (1 - b) * ((1 - a) * at(0, 0) + a * at(1, 0)) + b * ((1 - a) * at(0, 1) + a * at(1, 1));
}

/** The unit direction out to the water, null where the ground tells none. */
function seaward(g: SiteGround, x: number, y: number): [number, number] | null {
  const e = Math.max(8, 1.5 * g.cell);
  const dx = offshore(g, x - e, y) - offshore(g, x + e, y);
  const dy = offshore(g, x, y - e) - offshore(g, x, y + e);
  const l = exact.hypot(dx, dy);
  return l < 0.2 * e ? null : [dx / l, dy / l];
}

/** Whether a point lies in the patch with `m` meters to spare. */
const held = (g: SiteGround, x: number, y: number, m: number): boolean => {
  const p = g.patch;
  const w = (p.nx - 1) * p.cell;
  const h = (p.ny - 1) * p.cell;
  return x > p.x0 + m && y > p.y0 + m && x < p.x0 + w - m && y < p.y0 + h - m;
};

/** Whether broad water lies out there, and no river's. */
function broad(g: SiteGround, x: number, y: number): boolean {
  if (!held(g, x, y, g.cell)) return false;
  if (g.afloat[g.node(x, y)]! < HARBOR.broad || g.waterArea(x, y) < HARBOR.area) return false;
  return true;
}

function byRiver(g: SiteGround, x: number, y: number): boolean {
  return g.input.rivers.some(
    (r) =>
      r.points.length >= 4 &&
      nearestOn(r.points, arcs(r.points), x, y).d < r.halfWidth + HARBOR.river,
  );
}

/** The water at a point of the shore: the sea and its tide, or a lake that has none. */
function waterAt(g: SiteGround, shore: number): Water | null {
  const { highWater: high, lakeLevel: lake } = g.patch;
  // A place that is no port has a harbor on a lake alone.
  if (!g.input.port || high === undefined)
    return lake !== undefined && Math.abs(shore - lake) < HARBOR.shore
      ? { level: lake, high: lake, low: lake }
      : null;
  // The ground at a lake's shore lies at the lake's own level.
  if (lake !== undefined && Math.abs(shore - lake) < Math.abs(shore - high))
    return { level: lake, high: lake, low: lake };
  return { level: 0, high, low: -high };
}

/** The beds (m) a jetty goes out for in a water, the best first. */
export const depthsOf = (w: Water): number[] => [
  w.low - HARBOR.deep,
  w.low - HARBOR.float,
  Math.max(w.low - HARBOR.float, w.level - HARBOR.dries),
];

interface Spot {
  x: number;
  y: number;
  nx: number;
  ny: number;
  water: Water;
  score: number;
}

/** The share of water within 90 to 180 m: a cove has more land about it than a straight shore. */
function shelter(g: SiteGround, x: number, y: number): number {
  let n = 0;
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * 2 * Math.PI;
    const r = k % 2 ? 180 : 90;
    if (g.water(x + r * exact.cos(a), y + r * exact.sin(a))) n++;
  }
  return 1 - Math.min(1, 1.7 * Math.abs(n / 24 - 0.4));
}

/** The land one walks to from the heart without a bridge. */
function ashore(t: Town): Uint8Array {
  const p = t.ground.patch;
  const seen = new Uint8Array(p.nx * p.ny);
  const start = t.ground.node(t.site.x, t.site.y);
  if (p.water[start]) return seen;
  const list = [start];
  seen[start] = 1;
  while (list.length) {
    const k = list.pop()!;
    const i = k % p.nx;
    for (const n of [i > 0 ? k - 1 : -1, i + 1 < p.nx ? k + 1 : -1, k - p.nx, k + p.nx]) {
      if (n < 0 || n >= seen.length || seen[n] || p.water[n]) continue;
      seen[n] = 1;
      list.push(n);
    }
  }
  return seen;
}

/** Points of the shore that could take a harbor, the best first. */
function spots(t: Town): Spot[] {
  const g = t.ground;
  const p = g.patch;
  const out: Spot[] = [];
  const longest = longestFor(t.peak);
  const land = ashore(t);
  const every = Math.max(1, Math.round(12 / p.cell));
  for (let j = 0; j < p.ny; j++)
    for (let i = (j * 2) % every; i < p.nx; i += every) {
      const k = j * p.nx + i;
      if (!land[k] || g.wet[k]! > 1.5 * p.cell) continue;
      const x = p.x0 + i * p.cell;
      const y = p.y0 + j * p.cell;
      if (!g.inside(x, y, HARBOR.reach) || !held(g, x, y, 30)) continue;
      const n = seaward(g, x, y);
      if (!n) continue;
      const [nx, ny] = n;
      if (![45, 60, 80].some((d) => broad(g, x + nx * d, y + ny * d))) continue;
      const water = waterAt(g, p.height[k]!);
      if (!water || byRiver(g, x, y)) continue;
      // The nearest water a boat floats in at low tide, and how deep it gets.
      let run = longest + 1;
      let bed = Infinity;
      for (let d = 4; d <= longest; d += 4) {
        const [px, py] = [x + nx * d, y + ny * d];
        if (!held(g, px, py, 2)) break;
        bed = Math.min(bed, g.height(px, py));
        if (run > longest && bed <= water.low - HARBOR.deep) run = d;
      }
      const depth = depthsOf(water).findIndex((q) => bed <= q);
      if (depth < 0) continue;
      const away = exact.hypot(x - t.site.x, y - t.site.y) / Math.max(60, g.radius);
      const room = g.room(x - nx * 45, y - ny * 45, 40);
      const rise = g.height(x - nx * 14, y - ny * 14) - water.high - HARBOR.most;
      const score =
        1.1 * Math.min(0.8, room) +
        0.7 * shelter(g, x, y) +
        0.7 * (1 - run / (longest + 1)) -
        0.35 * depth -
        1.5 * away -
        0.5 * Math.max(0, rise);
      out.push({ x, y, nx, ny, water, score });
    }
  return out.sort((a, b) => b.score - a.score || a.x - b.x || a.y - b.y);
}

/** From a street's line, the first place with water of the highest tide out along (nx, ny) (m). */
function toWater(g: SiteGround, w: Water, x: number, y: number, nx: number, ny: number): number {
  for (let d = 0; d <= HARBOR.far + 8; d += 0.5)
    if (g.height(x + nx * d, y + ny * d) <= w.high + 0.02) return d;
  return Infinity;
}

/** The harbor a shore's spot gives: its street, straight piece by piece, and the wharf's depth. */
function quayAt(t: Town, s: Spot, want: number): HarborPlace | null {
  const g = t.ground;
  const half = t.pack.layout.streets.street.halfWidth;
  const { water } = s;
  // Back from the water to ground that can be shaped, and no farther than need be.
  const dry = water.high + HARBOR.dry;
  let off = HARBOR.off;
  while (off <= HARBOR.far && g.height(s.x - s.nx * off, s.y - s.ny * off) < dry) off += 0.5;
  if (off > HARBOR.far) return null;
  const at: [number, number] = [s.x - s.nx * off, s.y - s.ny * off];
  const base = g.height(...at);
  const top = Math.max(water.high + HARBOR.over, Math.min(water.high + HARBOR.most, base + 0.15));
  const fits = (x: number, y: number): boolean => {
    const h = g.height(x, y);
    if (h < dry || Math.abs(h - top) > HARBOR.shift || !held(g, x, y, 24)) return false;
    if (byRiver(g, x, y)) return false;
    // Clear of the streets there are, and of what no street runs on.
    for (let a = 0; a < 8; a++) {
      const r = a % 2 ? half + 3 : half + 7;
      const b = (a / 8) * 2 * Math.PI;
      if (t.net.at(x + r * exact.cos(b), y + r * exact.sin(b)) === Land.Street) return false;
    }
    const l = t.net.at(x, y);
    return l === Land.Free || l === Land.Out;
  };
  if (!fits(...at)) return null;
  const arm = (way: 1 | -1): number[] => {
    const p: number[] = [];
    let [x, y] = at;
    let h: number | null = null;
    for (let d = 0; d < want; d += 4) {
      const n = seaward(g, x, y);
      if (!n) break;
      const err = Math.max(-0.6, Math.min(0.6, (offshore(g, x, y) - off) / 14));
      const to = exact.atan2(n[0] * way + n[1] * err, -n[1] * way + n[0] * err);
      if (h === null) h = to;
      else {
        const q = to - h - 2 * Math.PI * Math.round((to - h) / (2 * Math.PI));
        h += Math.max(-0.1, Math.min(0.1, q));
      }
      x += 4 * exact.cos(h);
      y += 4 * exact.sin(h);
      if (!fits(x, y)) break;
      p.push(x, y);
    }
    return p;
  };
  // With the water on its right: (tx, ty) turned a quarter to the right looks out.
  const [left, right] = [arm(1), arm(-1)];
  let line = [...reversed(left), ...at, ...right];
  if (line.length < 6) return null;
  const s0 = arcs(line);
  const L = s0[s0.length - 1]!;
  if (L > want) {
    const mid = s0[left.length / 2]!;
    const a = Math.max(0, Math.min(L - want, mid - want / 2));
    line = cut(line, s0, a, a + want);
  }
  const corners = longSides(simplify(line.slice(), 1.6), 9);
  const pieces: QuayPiece[] = [];
  const kept: HarborPlace[] = [];
  const close = (): void => {
    if (pieces.length) {
      const p = pieces.splice(0);
      const pts = [p[0]!.x0, p[0]!.y0, ...p.flatMap((q) => [q.x1, q.y1])];
      const length = arcs(pts)[pts.length / 2 - 1]!;
      const fine = p.flatMap((q, i) => resample([q.x0, q.y0, q.x1, q.y1], 6).slice(i ? 2 : 0));
      kept.push({ water, top, line: fine, pieces: p, length });
    }
  };
  for (let i = 0; i + 3 < corners.length; i += 2) {
    const [x0, y0, x1, y1] = corners.slice(i, i + 4) as [number, number, number, number];
    const l = exact.hypot(x1 - x0, y1 - y0);
    if (l < 7) {
      close();
      continue;
    }
    const [tx, ty] = [(x1 - x0) / l, (y1 - y0) / l];
    const [nx, ny] = [-ty, tx].map((v) => v * (tx * s.ny - ty * s.nx > 0 ? 1 : -1)) as [
      number,
      number,
    ];
    let outer = 0;
    let bad = 0;
    const n = Math.max(2, Math.ceil(l / 3));
    for (let k = 0; k <= n; k++) {
      const x = x0 + ((x1 - x0) * k) / n;
      const y = y0 + ((y1 - y0) * k) / n;
      const w = toWater(g, water, x, y, nx, ny);
      if (w > HARBOR.far) bad++;
      else outer = Math.max(outer, w);
      // The bank under the wharf: nothing may come up through its deck.
      for (let d = half + 1; d < Math.min(w, HARBOR.far); d += 1.5)
        if (g.height(x + nx * d, y + ny * d) > top + (d < half + 4 ? 0.5 : -0.15)) {
          bad++;
          break;
        }
    }
    const last = pieces[pieces.length - 1];
    if (last && last.nx * nx + last.ny * ny < exact.cos(HARBOR.bend)) close();
    if (bad > 0) {
      close();
      continue;
    }
    pieces.push({ x0, y0, x1, y1, nx, ny, inner: half + HARBOR.lap, outer: outer + HARBOR.out });
  }
  close();
  kept.sort((a, b) => b.length - a.length);
  return kept[0] ?? null;
}

/** A line without the corners that leave a side shorter than `least` m. */
function longSides(p: readonly number[], least: number): number[] {
  const out = [p[0]!, p[1]!];
  for (let i = 2; i < p.length; i += 2) {
    const n = out.length;
    if (exact.hypot(p[i]! - out[n - 2]!, p[i + 1]! - out[n - 1]!) >= least)
      out.push(p[i]!, p[i + 1]!);
    else if (i + 2 === p.length && n > 2) out.splice(n - 2, 2, p[i]!, p[i + 1]!);
  }
  return out;
}

/** The harbor of a port or of a place on a lake (WP-2.237), or null where no shore within its reach can take one that `works`. */
export function harborPlace(t: Town, works: (h: HarborPlace) => boolean): HarborPlace | null {
  const { highWater, lakeLevel } = t.ground.patch;
  if ((t.input.port ? highWater : lakeLevel) === undefined) return null;
  const want = quayFor(t.peak);
  let best: HarborPlace | null = null;
  let most = -Infinity;
  const tried: Spot[] = [];
  for (const s of spots(t)) {
    // One try to a stretch of shore, and the best few stretches.
    if (tried.some((q) => exact.hypot(q.x - s.x, q.y - s.y) < 40)) continue;
    if (tried.length && s.score < tried[0]!.score - 2) break;
    tried.push(s);
    if (tried.length > 60) break;
    const q = quayAt(t, s, want);
    if (!q || q.length < Math.min(10, 0.6 * want)) continue;
    const v = s.score + 2 * Math.min(1, q.length / want) - 0.08 * q.pieces.length;
    if (v > most && works(q)) {
      most = v;
      best = q;
    }
  }
  return best;
}

/** The point and the frame of the quay at an arc length of its pieces. */
export function onQuay(
  h: HarborPlace,
  a: number,
): { piece: QuayPiece; x: number; y: number; along: number; left: number } {
  let at = 0;
  for (const [i, p] of h.pieces.entries()) {
    const l = exact.hypot(p.x1 - p.x0, p.y1 - p.y0);
    if (a <= at + l || i === h.pieces.length - 1) {
      const u = Math.max(0, Math.min(l, a - at));
      return {
        piece: p,
        x: p.x0 + ((p.x1 - p.x0) * u) / l,
        y: p.y0 + ((p.y1 - p.y0) * u) / l,
        along: u,
        left: l - u,
      };
    }
    at += l;
  }
  throw new Error('a quay without pieces');
}

/** Whether a point lies in the harbor's own ground: no wall runs there. */
export function atHarbor(h: HarborPlace | null, x: number, y: number, r = 30): boolean {
  return h !== null && nearestOn(h.line, arcs(h.line), x, y).d < r;
}
