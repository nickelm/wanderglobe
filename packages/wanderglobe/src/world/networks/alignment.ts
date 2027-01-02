/**
 * From a routed path to an engineered alignment (docs/world-design.md,
 * "World Generation Pipeline", step 10): a plan of straights and arcs, a design profile that
 * respects the class's grade, and the earthworks that follow from it.
 *
 * - **Plan** (`fitPlan`). Each corner of the router's lattice path is rounded
 *   with a circular arc of the class's minimum radius, or a tighter one where
 *   the straights either side are too short for it (reported as violations);
 *   the result is resampled every `step` m.
 * - **Profile** (`profile.ts`, WP-2.93). The design elevation minimizes the cost of cut and
 *   fill and the profile's curvature under the class's grade and vertical curve (P-042's
 *   profile optimization); inside a tunnel it may climb at TUNNEL_GRADE whatever the class
 *   (D-104), and a bore under its minimum covered length opens as a gorge (D-497, D-504).
 *   A forced piece's cut threshold eases where the ground's climb ahead passes its class's
 *   grade (`easedTunnelCut`, D-472), so the bore takes the steep climb and the road on the
 *   ground keeps its class.
 * - **Earthworks** (`earthworks`). Design minus ground (D-102): fill beyond
 *   `archFill` stands on a stone bridge of arches over the valley, cut beyond
 *   `tunnelCut` goes into a carved tunnel, and the rest is a corridor of cut
 *   and fill (`STRUCTURE`); `structures.ts` names each point's earthwork by its class's
 *   thresholds (D-503): a cutting or a gorge, an embankment or a causeway.
 *
 * Plane coordinates in meters, as the router's. Pure and deterministic.
 */

import * as exact from '../../core/exact';
import { RoadClass, ROAD_WIDTH } from '../graph/graph';

/**
 * What carries the line at a point: the ground (a corridor of cut and fill), a
 * stone bridge of arches over a dry valley, a carved tunnel, or a bridge over a river. Or nothing:
 * under the sea no road is laid (`underSea`).
 */
export const STRUCTURE = { Corridor: 0, Arches: 1, Tunnel: 2, Bridge: 3, Sea: 4 } as const;
export type Structure = (typeof STRUCTURE)[keyof typeof STRUCTURE];

/** A road over ground under the sea is laid only this far (m) clear of the mean sea. */
export const SEA_CLEAR = 0.3;

/**
 * Takes the road off the points of a line where its ground lies under the mean sea and its design
 * not `SEA_CLEAR` over it, in place: it stops at the last dry point and goes on where the land does
 * (WP-2.202).
 * The coarse world has land in shallows the drawn ground leaves to the sea, and a road over them
 * lay on the bottom.
 */
export function underSea(
  structure: Structure[],
  ground: ArrayLike<number>,
  design: ArrayLike<number>,
): void {
  for (let i = 0; i < structure.length; i++)
    if (structure[i] === STRUCTURE.Corridor && ground[i]! < 0 && design[i]! < SEA_CLEAR)
      structure[i] = STRUCTURE.Sea;
}

/** Thresholds of the structure options per class. */
export interface EarthworkLimits {
  /** Cut (m) above which the line goes into a tunnel; Infinity for none. */
  tunnelCut: number;
  /** Fill (m) above which it goes on arches; Infinity for none. */
  archFill: number;
}

/** Fill (m) above which an arched stone bridge carries a road over a valley (D-102). */
export const ARCH_FILL = 25;
/** Cut (m) above which a road goes into a tunnel: the old limit of forced pieces. */
export const TUNNEL_CUT = 30;
/** Fill (m) from which a corridor's embankment is a stone-faced causeway (up to ARCH_FILL). */
export const CAUSEWAY_FILL = 6;
/**
 * Steepest grade (m/m) of a forced piece, which no class could route within its own:
 * where the ground climbs steeper, it goes into a tunnel (or onto arches) at this grade.
 */
export const TUNNEL_GRADE = 0.25;

/**
 * The share of its bound the profile holds a road to (WP-2.93): a stored point's chord to the
 * next across a bend is up to half a percent shorter than the plan's arc between them, which
 * would put a road at its bound over it (D-552). A class's maximum on the ground, and since
 * WP-2.133 `TUNNEL_GRADE` in a bore too (D-731).
 */
export const GRADE_HOLD = 0.99;

/**
 * The great and cart roads take D-102's structures; tracks, footpaths and trails never tunnel
 * (D-503), and a trail stands on no structure at all.
 */
export const EARTHWORK_LIMITS = {
  main: { tunnelCut: TUNNEL_CUT, archFill: ARCH_FILL },
  local: { tunnelCut: TUNNEL_CUT, archFill: ARCH_FILL },
  mountainRoad: { tunnelCut: TUNNEL_CUT, archFill: ARCH_FILL },
  track: { tunnelCut: Infinity, archFill: ARCH_FILL },
  footpath: { tunnelCut: Infinity, archFill: ARCH_FILL },
  trail: { tunnelCut: Infinity, archFill: Infinity },
} satisfies Record<string, EarthworkLimits>;

/** The carved tunnels' bores are this much wider than their roads (m): 11 m on main roads, 8 m on others. */
export const TUNNEL_MARGIN = 3;
/** A bore's walls rise this far (m) from the floor to the arch's springing (`TUNNEL.spring`). */
export const BORE_SPRING = 3.2;
/** The arch rises at most this far (m) over the springing (`OPENING.rise`). */
export const BORE_RISE = 2.8;

/** Half the width (m) of a carved tunnel's bore at its floor, on a main road or another. */
export function boreHalfWidth(main: boolean): number {
  return (ROAD_WIDTH[main ? RoadClass.Main : RoadClass.Local]! + TUNNEL_MARGIN) / 2;
}

/** The crown's height over the floor (m) of a bore `halfWidth` m wide at the floor. */
export function crownHeight(halfWidth: number): number {
  return BORE_SPRING + Math.min(BORE_RISE, halfWidth);
}

/**
 * No short tunnels (D-497, D-504): a bore's covered length is the length along it with at
 * least `margin` m of rock over its crown (the bores' hold, `BORE_HOLD.margin`); a run
 * covered for less than `minLength` m opens as a gorge.
 */
export const TUNNEL_COVER = { margin: 8, minLength: 60 };

/** The structure carrying a point whose design is `design` over `ground`. */
export function structureAt(design: number, ground: number, limits: EarthworkLimits): Structure {
  const d = design - ground;
  if (d > limits.archFill) return STRUCTURE.Arches;
  if (-d > limits.tunnelCut) return STRUCTURE.Tunnel;
  return STRUCTURE.Corridor;
}

export interface Plan {
  /** Points every `step` m (and at both ends). */
  points: [number, number][];
  /** Arc length at each point (m). */
  s: number[];
  /** Corners rounded tighter than the minimum radius: their radius (m). */
  violations: number[];
}

/**
 * Rounds the corners of `path` with arcs of at least `minRadius` where they fit,
 * after simplifying it to within `tolerance` m (Douglas–Peucker), so the lattice's
 * small wiggles merge into the bends they make.
 */
export function fitPlan(
  path: readonly (readonly [number, number])[],
  minRadius: number,
  step: number,
  tolerance = 0,
): Plan {
  const pts = simplify(path, tolerance);
  // The dense line: straights and arcs.
  const dense: [number, number][] = [pts[0]!];
  const violations: number[] = [];
  // How much of each straight is already used by the previous corner's tangent.
  let used = 0;
  for (let i = 1; i + 1 < pts.length; i++) {
    const c = roundCorner(pts[i - 1]!, pts[i]!, pts[i + 1]!, minRadius, used, step);
    if (!c) continue;
    dense.push(...c.points);
    if (c.violation !== null) violations.push(c.violation);
    used = c.tangent;
  }
  dense.push(pts[pts.length - 1]!);
  // Resample every `step` m.
  const s0 = [0];
  for (let i = 1; i < dense.length; i++)
    s0.push(
      s0[i - 1]! + exact.hypot(dense[i]![0] - dense[i - 1]![0], dense[i]![1] - dense[i - 1]![1]),
    );
  const total = s0[s0.length - 1]!;
  const n = Math.max(1, Math.ceil(total / step));
  const points: [number, number][] = [];
  const s: number[] = [];
  let j = 0;
  for (let k = 0; k <= n; k++) {
    const sk = (k / n) * total;
    while (j < dense.length - 2 && s0[j + 1]! < sk) j++;
    const span = s0[j + 1]! - s0[j]!;
    const f = span > 0 ? Math.min(1, Math.max(0, (sk - s0[j]!) / span)) : 0;
    points.push([
      dense[j]![0] + (dense[j + 1]![0] - dense[j]![0]) * f,
      dense[j]![1] + (dense[j + 1]![1] - dense[j]![1]) * f,
    ]);
    s.push(sk);
  }
  return { points, s, violations };
}

/**
 * The arc rounding corner `b` between straights from `a` and to `c`: radius
 * `minRadius` where it fits, else as large as the straights allow (the first
 * less the `used` m the previous corner took, half the second), with its
 * radius as a violation. Points: the tangent point on the first straight, then
 * the arc every `step` m; null for no turn.
 */
export function roundCorner(
  a: readonly [number, number],
  b: readonly [number, number],
  c: readonly [number, number],
  minRadius: number,
  used: number,
  step: number,
): { points: [number, number][]; tangent: number; violation: number | null } | null {
  const l1 = exact.hypot(b[0] - a[0], b[1] - a[1]);
  const l2 = exact.hypot(c[0] - b[0], c[1] - b[1]);
  if (l1 <= 0 || l2 <= 0) return null;
  const u1: [number, number] = [(b[0] - a[0]) / l1, (b[1] - a[1]) / l1];
  const u2: [number, number] = [(c[0] - b[0]) / l2, (c[1] - b[1]) / l2];
  const turn = exact.acos(Math.max(-1, Math.min(1, u1[0] * u2[0] + u1[1] * u2[1])));
  if (turn < 1e-9) return null;
  // Tangent length for the minimum radius; at most what the straights leave.
  const room = Math.min(l1 - used, l2 / 2);
  let radius = minRadius;
  let tangent = radius * exact.tan(turn / 2);
  let violation: number | null = null;
  if (tangent > room) {
    tangent = Math.max(0, room);
    radius = tangent / exact.tan(turn / 2);
    violation = radius;
  }
  const t1: [number, number] = [b[0] - u1[0] * tangent, b[1] - u1[1] * tangent];
  const points: [number, number][] = [t1];
  // The arc from t1 to t2 about its center, on the inside of the turn.
  const side = u1[0] * u2[1] - u1[1] * u2[0] > 0 ? 1 : -1;
  const n1: [number, number] = [-u1[1] * side, u1[0] * side];
  const cx = t1[0] + n1[0] * radius;
  const cy = t1[1] + n1[1] * radius;
  const steps = Math.max(1, Math.ceil((radius * turn) / step));
  const a0 = exact.atan2(t1[1] - cy, t1[0] - cx);
  for (let k = 1; k <= steps; k++) {
    const ang = a0 + side * turn * (k / steps);
    points.push([cx + radius * exact.cos(ang), cy + radius * exact.sin(ang)]);
  }
  return { points, tangent, violation };
}

/**
 * Douglas–Peucker simplification to within `tol` m, keeping both ends; collinear points go at 0.
 * A chord from point `a` to point `b` that `clear` refuses is split as if it strayed too far.
 */
export function simplify(
  path: readonly (readonly [number, number])[],
  tol: number,
  clear?: (a: number, b: number) => boolean,
): [number, number][] {
  const n = path.length;
  if (n <= 2) return path.map((p) => [p[0], p[1]]);
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = path[a]!;
    const [bx, by] = path[b]!;
    const dx = bx - ax;
    const dy = by - ay;
    const L = exact.hypot(dx, dy);
    let worst = -1;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = path[i]!;
      const d =
        L > 0 ? Math.abs((px - ax) * dy - (py - ay) * dx) / L : exact.hypot(px - ax, py - ay);
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (at >= 0 && worst > 1e-6 && (worst > tol || (clear && !clear(a, b)))) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push([path[i]![0], path[i]![1]]);
  return out;
}

/** Tunnels closer than this along the line (m) over ground cut deeper than TUNNEL_JOIN_CUT join. */
export const TUNNEL_JOIN = 40;
export const TUNNEL_JOIN_CUT = 15;

/**
 * The floor to which a forced piece's cut threshold eases (m) as the ground's climb
 * passes its class's grade (D-472): at the class bound the normal `TUNNEL_CUT` holds,
 * at `TUNNEL_GRADE` a cutting this deep — the road enters the hill at its class's grade
 * over a ramp this deep, and the climb goes under it.
 *
 * The floor keeps the bore enclosed: a crown stands `TUNNEL.spring + TUNNEL.rise` = 6.0 m
 * over the floor and the openings' volume grows 0.3 m past it, so a threshold under about
 * 6.3 m admits bores whose crown pokes through the hillside — the openings would cut the
 * thin stretch open to the sky. The bore's own profile then re-smooths the design a few
 * meters higher at the run's thin end, so the floor carries working cover too: 12 m leaves
 * about 3 m of rock over the roof on the sampled line, enough that the ground's dips
 * between the samples and the render detail's own wobble stay covered.
 */
export const TUNNEL_SOON_FLOOR = 12;
/** How far ahead of a point the ground's climb is read for the easing (m), so a bore is
 * born before the climb it takes, its portal at the foot with a graded approach (D-472). */
export const TUNNEL_SOON_WINDOW = 150;

/**
 * The eased cut threshold of a forced piece (D-472): where the ground's climb ahead
 * passes the class's grade, the threshold eases from `TUNNEL_CUT` at the class bound to
 * `TUNNEL_SOON_FLOOR` at `TUNNEL_GRADE`, so the bore is born where the road would leave
 * its class and takes the steep climb under the hill — D-104's dwarven rule inside-out.
 * At or under the class bound the normal `TUNNEL_CUT`; past `TUNNEL_GRADE`, the floor.
 */
export function easedTunnelCut(slope: number, classGrade: number): number {
  if (slope <= classGrade) return TUNNEL_CUT;
  const t = Math.min(1, (slope - classGrade) / (TUNNEL_GRADE - classGrade));
  return TUNNEL_CUT - t * (TUNNEL_CUT - TUNNEL_SOON_FLOOR);
}

/**
 * The steepest climb of the ground (m/m, positive) between adjacent samples that a traveler
 * meets within `window` m of arc length ahead of each point, going either way along the line
 * (D-472's look-ahead, both directions since WP-2.91, D-511): the climb ahead in the line's
 * own direction, and the fall behind, which is a climb for one coming the other way. A link's
 * direction is the order its ends were listed in, so a road that descends its steep ground is
 * eased as the same road climbing it would be, its bore born at the foot either way.
 */
export function steepestAhead(
  ground: readonly number[],
  s: readonly number[],
  window: number,
): Float64Array {
  const n = ground.length;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let steepest = 0;
    for (let k = i + 1; k < n && s[k]! - s[i]! <= window; k++) {
      const g = (ground[k]! - ground[k - 1]!) / (s[k]! - s[k - 1]!);
      if (g > steepest) steepest = g;
    }
    for (let k = i - 1; k >= 0 && s[i]! - s[k]! <= window; k--) {
      const g = (ground[k]! - ground[k + 1]!) / (s[k + 1]! - s[k]!);
      if (g > steepest) steepest = g;
    }
    out[i] = steepest;
  }
  return out;
}

/**
 * Joins tunnels that a short, deep cutting would part (WP-2.2e): the points of a gap of at
 * most TUNNEL_JOIN m between two tunnel runs, every one of them on the ground and cut more
 * than TUNNEL_JOIN_CUT m, become tunnel, so a mountain road passes under a spur once
 * instead of through two portals facing each other across a cleft. In place.
 */
export function joinTunnels(
  structure: Structure[],
  s: ArrayLike<number>,
  design: ArrayLike<number>,
  ground: ArrayLike<number>,
): void {
  let last = -1;
  for (let i = 0; i < structure.length; i++) {
    if (structure[i] !== STRUCTURE.Tunnel) continue;
    if (last >= 0 && i > last + 1 && s[i]! - s[last]! <= TUNNEL_JOIN) {
      let deep = true;
      for (let k = last + 1; k < i && deep; k++)
        deep = structure[k] === STRUCTURE.Corridor && ground[k]! - design[k]! > TUNNEL_JOIN_CUT;
      if (deep) for (let k = last + 1; k < i; k++) structure[k] = STRUCTURE.Tunnel;
    }
    last = i;
  }
}

/** The structure carrying the line at each point: arches, tunnel or corridor. */
export function earthworks(
  design: readonly number[],
  ground: readonly number[],
  limits: EarthworkLimits,
): Structure[] {
  return design.map((z, i) => structureAt(z, ground[i]!, limits));
}
