/**
 * Walls and gates on a town's ring (WP-2.39, D-173).
 *
 * Every city and every town of at least WALL_TOWN_POPULATION people (D-186) is walled along
 * the ring of its organic core (`oldCore.ts`):
 *
 * - **The line.** The ring's ward edges are chained into runs, each directed with the town
 *   outside on its right, simplified, and offset outward so the wall's inner face stands a
 *   meter beyond the ring street's edge: the ring street runs inside the wall.
 * - **Water and steep ground** (D-187). The wall stops where its line meets water (a river,
 *   a lake, the sea) or ground steeper than CLIFF_SLOPE, with a tower at each end; runs
 *   shorter than MIN_RUN are left out. No water gates yet.
 * - **Gates.** Where a radial street or a road crosses the line, a gatehouse stands across
 *   the street, its passage along it; gates within GATE_MERGE m of each other are one.
 * - **Towers** at every corner that turns more than CORNER_TURN, at the ends of open runs,
 *   and at intervals so no curtain runs longer than the tier's spacing, standing proud of
 *   the curtain on the outside.
 * - **Sections**: the curtain between consecutive towers and gates, the unit a later ruin
 *   state (phase 3) can name.
 *
 * Buildings and standalone landmarks keep clear of the wall (`WallIndex.clear`); lanes that
 * cross it end at it (D-188). Pure in its inputs; the only randomness, the towers' shape,
 * comes from the stream it is given.
 */
import * as exact from '../../core/exact';
import type { Rng } from '../../core/rng';
import { boxCorners, segDist, segIntersect, simplify, SpatialHash } from './geom';
import type { OrganicCore } from './oldCore';
import { WardState } from './oldCore';
import { STREET_HALF_WIDTH, StreetKind, Style, Tier, TowerShape } from './types';
import type { TownWall, WallGate, WallSection, WallTower } from './types';

/** Towns from this many people are walled, as is every city (D-186). */
export const WALL_TOWN_POPULATION = 2_500;

/** Whether a settlement of this tier and population gets a wall (D-173, D-186). */
export function isWalled(tier: Tier, population: number): boolean {
  return tier === Tier.City || (tier === Tier.Town && population >= WALL_TOWN_POPULATION);
}

/** The wall by tier: curtain height and thickness, tower half size and greatest spacing (m). */
export const WALL_TIER: Record<
  number,
  { height: number; thickness: number; tower: number; spacing: number }
> = {
  [Tier.City]: { height: 9, thickness: 2.6, tower: 5.4, spacing: 80 },
  [Tier.Town]: { height: 7.5, thickness: 2.2, tower: 4.6, spacing: 70 },
};

/** The wall's inner face stands this far (m) beyond the ring street's paved edge. */
export const WALL_VERGE = 1;
/** Ground steeper than this (rise over run) stops a wall: the slope is its own defense (D-187). */
export const CLIFF_SLOPE = 0.7;
/** Runs of wall shorter than this (m) are left out. */
export const MIN_RUN = 30;
/** A corner turning more than this (rad) gets a tower. */
const CORNER_TURN = (20 * Math.PI) / 180;
/** Gates closer than this (m) along the wall are one. */
const GATE_MERGE = 24;
/** A gatehouse's half length along the wall and half depth along the street (m), before scaling. */
export const GATE_HALF = [7, 5] as const;
/** Buildings keep this far (m) from the wall's faces, towers and gatehouses. */
export const WALL_CLEARANCE = 2;
/** Towers stand this share of their half size out from the curtain's center line. */
const TOWER_PROUD = 0.35;
/** Step (m) at which the line is tested for water and steep ground. */
const STEP = 4;

/** Probability of round towers by style (the rest are square). */
const ROUND_SHARE: Record<number, number> = {
  [Style.Western]: 0.7,
  [Style.Mediterranean]: 0.3,
  [Style.Nordic]: 0.8,
  [Style.Arid]: 0.2,
  [Style.Tropical]: 0.4,
};

export interface WallInput {
  core: OrganicCore;
  tier: Tier;
  style: Style;
  /** Radial streets (road false) and the graph's roads (road true) the wall may cross. */
  ways: { points: number[]; road: boolean }[];
  /** Other streets (lanes, minor streets) the wall may cut, for the count. */
  lanes: number[][];
  /** Water (with the wall's own margin) and the ground's slope at local (x, y). */
  water: (x: number, y: number) => boolean;
  slope: (x: number, y: number) => number;
}

/** A polyline's cumulative arc lengths. */
function arcs(p: number[]): number[] {
  const s = [0];
  for (let i = 0; i + 3 < p.length; i += 2)
    s.push(s[s.length - 1]! + exact.hypot(p[i + 2]! - p[i]!, p[i + 3]! - p[i + 1]!));
  return s;
}

/** The point and direction at arc length `t` along polyline `p` (with its arcs `s`). */
function pointAt(p: number[], s: number[], t: number): [number, number, number] {
  const n = s.length;
  if (n < 2) return [p[0]!, p[1]!, 0];
  let k = 0;
  while (k < n - 2 && s[k + 1]! < t) k++;
  const L = s[k + 1]! - s[k]!;
  const f = L > 0 ? Math.min(1, Math.max(0, (t - s[k]!) / L)) : 0;
  const ax = p[k * 2]!;
  const ay = p[k * 2 + 1]!;
  const bx = p[k * 2 + 2]!;
  const by = p[k * 2 + 3]!;
  return [ax + (bx - ax) * f, ay + (by - ay) * f, exact.atan2(by - ay, bx - ax)];
}

/** The piece of polyline `p` between arc lengths a < b. */
function cut(p: number[], s: number[], a: number, b: number): number[] {
  const [ax, ay] = pointAt(p, s, a);
  const [bx, by] = pointAt(p, s, b);
  const out = [ax, ay];
  for (let k = 1; k < s.length - 1; k++)
    if (s[k]! > a + 0.5 && s[k]! < b - 0.5) out.push(p[k * 2]!, p[k * 2 + 1]!);
  out.push(bx, by);
  return out;
}

/** The ring's edges chained into runs, each directed with the outside on its right. */
function ringRuns(core: OrganicCore): { points: number[]; closed: boolean }[] {
  const inner = (s: WardState) => s === WardState.Core || s === WardState.Square;
  const key = (x: number, y: number) => `${Math.round(x * 2)},${Math.round(y * 2)}`;
  const segs: [number, number, number, number][] = [];
  for (const ei of core.ring) {
    const e = core.edges[ei]!;
    const wa = core.wards[e.a]!;
    const inside = inner(wa.state) || e.b < 0 ? wa : core.wards[e.b]!;
    let [ax, ay, bx, by] = e.points;
    // Right of a→b is (dy, −dx): it must point away from the inner ward's seed.
    const dx = bx - ax;
    const dy = by - ay;
    const mx = (ax + bx) / 2 - inside.x;
    const my = (ay + by) / 2 - inside.y;
    if (dy * mx - dx * my < 0) [ax, ay, bx, by] = [bx, by, ax, ay];
    segs.push([ax, ay, bx, by]);
  }
  const from = new Map<string, number[]>();
  const into = new Map<string, number>();
  segs.forEach((g, i) => {
    const k = key(g[0], g[1]);
    from.set(k, [...(from.get(k) ?? []), i]);
    const e = key(g[2], g[3]);
    into.set(e, (into.get(e) ?? 0) + 1);
  });
  const used = new Uint8Array(segs.length);
  const runs: { points: number[]; closed: boolean }[] = [];
  const follow = (i0: number) => {
    const pts = [segs[i0]![0], segs[i0]![1]];
    let i = i0;
    for (;;) {
      used[i] = 1;
      const g = segs[i]!;
      pts.push(g[2], g[3]);
      const next = (from.get(key(g[2], g[3])) ?? []).filter((j) => !used[j]);
      if (!next.length) break;
      // At a pinch (two lobes of the core touching), keep turning right: round the outside.
      let best = next[0]!;
      let turn = Infinity;
      const a0 = exact.atan2(g[3] - g[1], g[2] - g[0]);
      for (const j of next) {
        const h = segs[j]!;
        let d = exact.atan2(h[3] - h[1], h[2] - h[0]) - a0;
        d = ((((d + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
        if (d < turn) {
          turn = d;
          best = j;
        }
      }
      i = best;
    }
    const n = pts.length;
    const closed = n >= 8 && exact.hypot(pts[n - 2]! - pts[0]!, pts[n - 1]! - pts[1]!) < 0.6;
    if (closed) pts.length = n - 2;
    runs.push({ points: pts, closed });
  };
  // Open runs first, from the ends nothing leads into; then the loops.
  segs.forEach((g, i) => {
    if (!used[i] && !into.get(key(g[0], g[1]))) follow(i);
  });
  segs.forEach((_, i) => {
    if (!used[i]) follow(i);
  });
  return runs;
}

/** Simplifies a run, a loop through its first point again. */
function simplifyRun(points: number[], closed: boolean, tol: number): number[] {
  if (!closed) return simplify(points, tol);
  const loop = simplify([...points, points[0]!, points[1]!], tol);
  loop.length -= 2;
  return loop;
}

/** A run offset `d` m to its right (outward), with mitered corners. */
function offsetRun(p: number[], closed: boolean, d: number): number[] {
  const n = p.length / 2;
  const normal = (i: number): [number, number] => {
    const j = (i + 1) % n;
    const dx = p[j * 2]! - p[i * 2]!;
    const dy = p[j * 2 + 1]! - p[i * 2 + 1]!;
    const l = exact.hypot(dx, dy) || 1;
    return [dy / l, -dx / l];
  };
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const prev = closed ? normal((i - 1 + n) % n) : i > 0 ? normal(i - 1) : normal(i);
    const next = closed ? normal(i) : i < n - 1 ? normal(i) : normal(i - 1);
    let mx = prev[0] + next[0];
    let my = prev[1] + next[1];
    const ml = exact.hypot(mx, my);
    if (ml < 1e-6) {
      mx = next[0];
      my = next[1];
    } else {
      mx /= ml;
      my /= ml;
    }
    const k = d / Math.max(0.45, mx * next[0] + my * next[1]);
    out.push(p[i * 2]! + mx * k, p[i * 2 + 1]! + my * k);
  }
  return out;
}

/** The wall of a walled settlement's ring, or null where nothing of it stands. */
export function planWall(o: WallInput, r: Rng): TownWall | null {
  const t = WALL_TIER[o.tier] ?? WALL_TIER[Tier.Town]!;
  const offset = STREET_HALF_WIDTH[StreetKind.Major]! + WALL_VERGE + t.thickness / 2;
  const shape =
    r.nextFloat() < (ROUND_SHARE[o.style] ?? 0.5) ? TowerShape.Round : TowerShape.Square;
  const sections: WallSection[] = [];
  const towers: WallTower[] = [];
  const gates: WallGate[] = [];
  let length = 0;
  let open = 0;
  let cutLanes = 0;
  for (const run of ringRuns(o.core)) {
    if (run.points.length < 4) continue;
    const base = simplifyRun(run.points, run.closed, 3);
    if (base.length < 4) continue;
    const line = offsetRun(base, run.closed, offset);
    const total = run.closed ? arcs([...line, line[0]!, line[1]!]).pop()! : arcs(line).pop()!;
    let kept = 0;
    for (const piece of pieces(line, run.closed)) {
      const ps = arcs(piece.p);
      const L = ps[ps.length - 1]!;
      if (L < MIN_RUN) continue;
      kept += L;
      addPiece(piece.p, ps, piece.closed);
    }
    open += Math.max(0, total - kept);
  }

  /**
   * The stretches of a line off the water and the cliffs. A loop that stays dry stays a loop
   * (its last point its first again); one cut somewhere opens at a cut.
   */
  function pieces(line: number[], closed: boolean): { p: number[]; closed: boolean }[] {
    const p = closed ? [...line, line[0]!, line[1]!] : line;
    const s = arcs(p);
    const total = s[s.length - 1]!;
    const n = Math.max(2, Math.ceil(total / STEP) + 1);
    const at = (k: number) => (k / (n - 1)) * total;
    const ok: boolean[] = [];
    for (let k = 0; k < n; k++) {
      const [x, y] = pointAt(p, s, at(k));
      ok.push(!o.water(x, y) && o.slope(x, y) < CLIFF_SLOPE);
    }
    const bad = ok.indexOf(false);
    if (bad < 0) return [{ p, closed }];
    if (closed) {
      // Open the loop at its first cut and take it as a line from there round to there.
      const t0 = at(bad);
      return pieces([...cut(p, s, t0, total), ...cut(p, s, 0, t0).slice(2)], false);
    }
    const out: { p: number[]; closed: boolean }[] = [];
    let k0 = -1;
    for (let k = 0; k <= n; k++) {
      const good = k < n && ok[k]!;
      if (good && k0 < 0) k0 = k;
      if (!good && k0 >= 0) {
        if (k - 1 > k0) out.push({ p: cut(p, s, at(k0), at(k - 1)), closed: false });
        k0 = -1;
      }
    }
    return out;
  }

  /** Gates, towers and sections along one piece of wall (closed: its last point is its first). */
  function addPiece(p: number[], s: number[], closed: boolean): void {
    const L = s[s.length - 1]!;
    // Gates where a radial street or a road crosses.
    const hits: { t: number; x: number; y: number; along: number; road: boolean }[] = [];
    for (const way of o.ways) {
      const w = way.points;
      for (let i = 0; i + 3 < p.length; i += 2)
        for (let j = 0; j + 3 < w.length; j += 2) {
          const h = segIntersect(
            p[i]!,
            p[i + 1]!,
            p[i + 2]!,
            p[i + 3]!,
            w[j]!,
            w[j + 1]!,
            w[j + 2]!,
            w[j + 3]!,
          );
          if (!h) continue;
          const x = p[i]! + (p[i + 2]! - p[i]!) * h[0];
          const y = p[i + 1]! + (p[i + 3]! - p[i + 1]!) * h[0];
          hits.push({
            t: s[i / 2]! + (s[i / 2 + 1]! - s[i / 2]!) * h[0],
            x,
            y,
            along: exact.atan2(w[j + 3]! - w[j + 1]!, w[j + 2]! - w[j]!),
            road: way.road,
          });
        }
    }
    hits.sort((a, b) => a.t - b.t || Number(b.road) - Number(a.road));
    const merged: typeof hits = [];
    for (const h of hits) {
      const last = merged[merged.length - 1];
      const near = (a: number, b: number) =>
        Math.abs(a - b) < GATE_MERGE || (closed && L - Math.abs(a - b) < GATE_MERGE);
      if (last && near(h.t, last.t)) {
        if (h.road && !last.road) merged[merged.length - 1] = h;
        continue;
      }
      if (closed && merged.length && near(h.t, merged[0]!.t)) continue;
      merged.push(h);
    }
    // Each gate cuts the curtain over its front, longer where the street crosses aslant.
    const cuts: [number, number][] = [];
    for (const h of merged) {
      const [, , tangent] = pointAt(p, s, h.t);
      const scale = h.road ? 1.15 : 1;
      // The front across the street, turned to run with the wall so its right is outward.
      let across = h.along + Math.PI / 2;
      if (exact.cos(across - tangent) < 0) across += Math.PI;
      const sin = Math.abs(exact.sin(h.along - tangent));
      const half = Math.min(2 * GATE_HALF[0], (GATE_HALF[0] * scale) / Math.max(0.5, sin));
      gates.push({
        x: h.x,
        y: h.y,
        angle: across,
        halfLength: GATE_HALF[0] * scale,
        halfDepth: GATE_HALF[1] * scale,
        road: h.road,
        name: '',
      });
      cuts.push([h.t - half, h.t + half]);
    }
    const inCut = (t: number, margin: number) =>
      cuts.some(([a, b]) =>
        (closed ? [-L, 0, L] : [0]).some((sh) => t + sh > a - margin && t + sh < b + margin),
      );
    // Towers: the ends of an open piece, the corners, then at intervals.
    const stops: { t: number; end: boolean }[] = [];
    if (!closed) stops.push({ t: 0, end: true }, { t: L, end: true });
    const nv = s.length;
    for (let i = closed ? 0 : 1; i < nv - 1; i++) {
      const prev = i === 0 ? nv - 2 : i - 1;
      const next = i + 1;
      const a0 = exact.atan2(p[i * 2 + 1]! - p[prev * 2 + 1]!, p[i * 2]! - p[prev * 2]!);
      const a1 = exact.atan2(p[next * 2 + 1]! - p[i * 2 + 1]!, p[next * 2]! - p[i * 2]!);
      let d = Math.abs(a1 - a0) % (2 * Math.PI);
      if (d > Math.PI) d = 2 * Math.PI - d;
      if (d > CORNER_TURN) stops.push({ t: s[i]!, end: false });
    }
    const towerClear = t.tower + 6;
    let kept = stops.filter((q) => q.end || !inCut(q.t, towerClear));
    kept.sort((a, b) => a.t - b.t);
    // No two towers within four tower widths: an end stays, else the first.
    const least = 8 * t.tower;
    const thin: typeof kept = [];
    for (const q of kept) {
      const last = thin[thin.length - 1];
      if (last && q.t - last.t < least) {
        if (q.end) thin[thin.length - 1] = q;
        continue;
      }
      thin.push(q);
    }
    if (closed && thin.length > 1 && thin[0]!.t + L - thin[thin.length - 1]!.t < least) thin.pop();
    kept = thin;
    // Break points along the piece: towers and the gates' cuts, in order.
    type Mark = { a: number; b: number; tower: boolean; end: boolean };
    const marks: Mark[] = [
      ...kept.map((q) => ({ a: q.t, b: q.t, tower: true, end: q.end })),
      ...cuts.map(([a, b]) => ({ a, b, tower: false, end: false })),
    ].sort((x, y) => x.a - y.a);
    // Intervals: fill long curtains with towers.
    const filled: Mark[] = [];
    const span = (from: number, to: number) => {
      const D = to - from;
      const m = Math.ceil(D / t.spacing) - 1;
      for (let k = 1; k <= m; k++) {
        const q = from + (D * k) / (m + 1);
        filled.push({ a: q, b: q, tower: true, end: false });
      }
    };
    if (closed && marks.length === 0) {
      // A whole loop without a gate or a corner: towers at even intervals round it.
      const m = Math.max(3, Math.ceil(L / t.spacing));
      for (let k = 0; k < m; k++)
        filled.push({ a: (L * k) / m, b: (L * k) / m, tower: true, end: false });
    } else {
      for (let k = 0; k < marks.length; k++) {
        filled.push(marks[k]!);
        const nextA = k + 1 < marks.length ? marks[k + 1]!.a : closed ? marks[0]!.a + L : L;
        span(marks[k]!.b, nextA);
      }
      if (!closed && marks.length && marks[0]!.a > 0) span(0, marks[0]!.a);
    }
    filled.sort((x, y) => x.a - y.a);
    for (const m of filled) {
      if (!m.tower) continue;
      const tt = ((m.a % L) + L) % L;
      const [x, y, angle] = pointAt(p, s, closed ? tt : Math.min(L, Math.max(0, m.a)));
      // Standing proud of the curtain on the outside, as flanking towers do.
      const out = TOWER_PROUD * t.tower;
      towers.push({
        x: x + exact.sin(angle) * out,
        y: y - exact.cos(angle) * out,
        angle,
        size: t.tower,
        end: m.end,
      });
    }
    // Sections between consecutive marks.
    const sec = (a: number, b: number) => {
      if (b - a < 0.5) return;
      if (!closed) {
        const aa = Math.max(0, a);
        const bb = Math.min(L, b);
        if (bb - aa < 0.5) return;
        sections.push({ points: cut(p, s, aa, bb) });
        length += bb - aa;
        return;
      }
      // On a loop, a stretch across its start wraps.
      const aa = ((a % L) + L) % L;
      const bb = aa + (b - a);
      if (bb <= L + 1e-6) sections.push({ points: cut(p, s, aa, Math.min(L, bb)) });
      else sections.push({ points: [...cut(p, s, aa, L), ...cut(p, s, 0, bb - L).slice(2)] });
      length += b - a;
    };
    if (filled.length === 0) {
      sec(0, L);
      return;
    }
    if (!closed) sec(0, filled[0]!.a);
    for (let k = 0; k < filled.length; k++) {
      const m = filled[k]!;
      const next = k + 1 < filled.length ? filled[k + 1]!.a : closed ? filled[0]!.a + L : L;
      sec(m.b, next);
    }
  }

  // Lanes and minor streets the wall cuts.
  for (const lane of o.lanes)
    if (
      sections.some((sc) => {
        const p = sc.points;
        for (let i = 0; i + 3 < p.length; i += 2)
          for (let j = 0; j + 3 < lane.length; j += 2)
            if (
              segIntersect(
                p[i]!,
                p[i + 1]!,
                p[i + 2]!,
                p[i + 3]!,
                lane[j]!,
                lane[j + 1]!,
                lane[j + 2]!,
                lane[j + 3]!,
              )
            )
              return true;
        return false;
      })
    )
      cutLanes++;
  if (sections.length === 0 && gates.length === 0) return null;
  nameGates(gates);
  return {
    sections,
    towers,
    gates,
    height: t.height,
    thickness: t.thickness,
    shape,
    length,
    open,
    cutLanes,
  };
}

const COMPASS = [
  'East',
  'Northeast',
  'North',
  'Northwest',
  'West',
  'Southwest',
  'South',
  'Southeast',
] as const;
const NUMERALS = ['', ' II', ' III', ' IV', ' V', ' VI'];

/** Names each gate by its direction from the center, numbering those that share one. */
export function nameGates(gates: WallGate[]): void {
  const seen = new Map<string, number>();
  for (const g of gates) {
    const k = ((Math.round((exact.atan2(g.y, g.x) / (2 * Math.PI)) * 8) % 8) + 8) % 8;
    const dir = COMPASS[k]!;
    const n = seen.get(dir) ?? 0;
    seen.set(dir, n + 1);
    g.name = `${dir} Gate${NUMERALS[n] ?? ` ${n + 1}`}`;
  }
}

/** Distance (m) between segment a–b and the convex polygon `poly` (0 where they meet). */
function segPolyDist(ax: number, ay: number, bx: number, by: number, poly: number[]): number {
  const n = poly.length / 2;
  let inside = true;
  let d = Infinity;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const px = poly[i * 2]!;
    const py = poly[i * 2 + 1]!;
    const qx = poly[j * 2]!;
    const qy = poly[j * 2 + 1]!;
    if (segIntersect(ax, ay, bx, by, px, py, qx, qy)) return 0;
    // Point a inside a counterclockwise polygon: left of every edge.
    if ((qx - px) * (ay - py) - (qy - py) * (ax - px) < 0) inside = false;
    d = Math.min(d, segDist(px, py, ax, ay, bx, by).d, segDist(ax, ay, px, py, qx, qy).d);
  }
  return inside ? 0 : d;
}

/** The wall's pieces for clearance tests: buildings and landmarks keep off it. */
export class WallIndex {
  private readonly hash = new SpatialHash<number>(60);
  /** ax, ay, bx, by, half width per piece (curtains as segments, towers and gates as points). */
  private readonly pieces: number[] = [];
  private readonly boxes: number[][] = [];

  constructor(readonly wall: TownWall) {
    const half = wall.thickness / 2;
    for (const sc of wall.sections) {
      const p = sc.points;
      for (let i = 0; i + 3 < p.length; i += 2)
        this.add(p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!, half);
    }
    for (const t of wall.towers) this.add(t.x, t.y, t.x, t.y, t.size * 1.15);
    for (const g of wall.gates) {
      const box = boxCorners(g.x, g.y, g.angle, g.halfLength, g.halfDepth);
      this.boxes.push(box);
      this.add(g.x, g.y, g.x, g.y, exact.hypot(g.halfLength, g.halfDepth), this.boxes.length - 1);
    }
  }

  private add(ax: number, ay: number, bx: number, by: number, half: number, box = -1): void {
    const k = this.pieces.length / 6;
    this.pieces.push(ax, ay, bx, by, half, box);
    this.hash.addBox(
      Math.min(ax, bx) - half,
      Math.min(ay, by) - half,
      Math.max(ax, bx) + half,
      Math.max(ay, by) + half,
      k,
    );
  }

  /** Clearance (m) of local (x, y) from the wall's faces, up to `reach`. */
  clearance(x: number, y: number, reach = 60): number {
    let best = reach;
    const q = this.pieces;
    this.hash.near(x, y, reach, (k) => {
      const o = k * 6;
      const box = q[o + 5]!;
      const d =
        box >= 0
          ? segPolyDist(x, y, x, y, this.boxes[box]!)
          : segDist(x, y, q[o]!, q[o + 1]!, q[o + 2]!, q[o + 3]!).d - q[o + 4]!;
      if (d < best) best = d;
    });
    return best;
  }

  /** Whether an oriented box (a building's footprint) keeps WALL_CLEARANCE m off the wall. */
  clear(x: number, y: number, angle: number, hl: number, hw: number): boolean {
    const poly = boxCorners(x, y, angle, hl, hw);
    const reach = exact.hypot(hl, hw) + 40;
    const q = this.pieces;
    return !this.hash.near(x, y, reach, (k) => {
      const o = k * 6;
      const box = q[o + 5]!;
      if (box >= 0) {
        const b = this.boxes[box]!;
        for (let i = 0; i < 8; i += 2) {
          const j = (i + 2) % 8;
          if (segPolyDist(b[i]!, b[i + 1]!, b[j]!, b[j + 1]!, poly) < WALL_CLEARANCE) return true;
        }
        return false;
      }
      return segPolyDist(q[o]!, q[o + 1]!, q[o + 2]!, q[o + 3]!, poly) < q[o + 4]! + WALL_CLEARANCE;
    });
  }
}
