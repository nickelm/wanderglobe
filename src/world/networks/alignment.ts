/**
 * From a routed path to an engineered alignment (docs/world-design.md,
 * "World Generation Pipeline", step 10): a plan of straights and arcs, a design profile that
 * respects the class's grade, and the earthworks that follow from it.
 *
 * - **Plan** (`fitPlan`). Each corner of the router's lattice path is rounded
 *   with a circular arc of the class's minimum radius, or a tighter one where
 *   the straights either side are too short for it (reported as violations);
 *   the result is resampled every `step` m.
 * - **Profile** (`designProfile`). The ground along the plan, smoothed, is
 *   projected onto the curves whose grade never exceeds the maximum: the mean
 *   of the largest such curve below it and the smallest above it, which keeps
 *   the bound exactly and splits the difference between cut and fill. A moving
 *   average over `verticalCurve` m then rounds crests and sags, and is projected
 *   onto the bounded curves once more, since an average keeps the bound only where
 *   it is uniform and the samples even. The ends are pinned to their anchors'
 *   elevations.
 * - **Steep tunnels** (`steepTunnelProfile`, D-104). Inside a tunnel the profile may climb at
 *   TUNNEL_GRADE whatever the class; on the ground it keeps the class's grade. A forced
 *   piece's cut threshold eases where the ground's climb ahead passes its class's grade
 *   (`easedTunnelCut`, D-472), so the bore takes the steep climb and the road on the
 *   ground keeps its class.
 * - **Earthworks** (`earthworks`). Design minus ground (D-102): fill beyond
 *   `archFill` stands on a stone bridge of arches over the valley, cut beyond
 *   `tunnelCut` goes into a carved tunnel, and the rest is a corridor of cut
 *   and fill, whose fills beyond CAUSEWAY_FILL are stone-faced causeways
 *   (`STRUCTURE`). No terrain edit cuts or fills deeper than these.
 *
 * Plane coordinates in meters, as the router's. Pure and deterministic.
 */

/**
 * What carries the line at a point: the ground (a corridor of cut and fill), a
 * stone bridge of arches over a dry valley, a carved tunnel, or a bridge over a river.
 */
export const STRUCTURE = { Corridor: 0, Arches: 1, Tunnel: 2, Bridge: 3 } as const;
export type Structure = (typeof STRUCTURE)[keyof typeof STRUCTURE];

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

/** Every class takes the same structures since D-102: no edit deeper than these. */
export const EARTHWORK_LIMITS = {
  main: { tunnelCut: TUNNEL_CUT, archFill: ARCH_FILL },
  local: { tunnelCut: TUNNEL_CUT, archFill: ARCH_FILL },
  mountainRoad: { tunnelCut: TUNNEL_CUT, archFill: ARCH_FILL },
  track: { tunnelCut: TUNNEL_CUT, archFill: ARCH_FILL },
} satisfies Record<string, EarthworkLimits>;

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
      s0[i - 1]! + Math.hypot(dense[i]![0] - dense[i - 1]![0], dense[i]![1] - dense[i - 1]![1]),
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
  const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const l2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
  if (l1 <= 0 || l2 <= 0) return null;
  const u1: [number, number] = [(b[0] - a[0]) / l1, (b[1] - a[1]) / l1];
  const u2: [number, number] = [(c[0] - b[0]) / l2, (c[1] - b[1]) / l2];
  const turn = Math.acos(Math.max(-1, Math.min(1, u1[0] * u2[0] + u1[1] * u2[1])));
  if (turn < 1e-9) return null;
  // Tangent length for the minimum radius; at most what the straights leave.
  const room = Math.min(l1 - used, l2 / 2);
  let radius = minRadius;
  let tangent = radius * Math.tan(turn / 2);
  let violation: number | null = null;
  if (tangent > room) {
    tangent = Math.max(0, room);
    radius = tangent / Math.tan(turn / 2);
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
  const a0 = Math.atan2(t1[1] - cy, t1[0] - cx);
  for (let k = 1; k <= steps; k++) {
    const ang = a0 + side * turn * (k / steps);
    points.push([cx + radius * Math.cos(ang), cy + radius * Math.sin(ang)]);
  }
  return { points, tangent, violation };
}

/** Douglas–Peucker simplification to within `tol` m, keeping both ends; collinear points go at 0. */
export function simplify(
  path: readonly (readonly [number, number])[],
  tol: number,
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
    const L = Math.hypot(dx, dy);
    let worst = -1;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = path[i]!;
      const d =
        L > 0 ? Math.abs((px - ax) * dy - (py - ay) * dx) / L : Math.hypot(px - ax, py - ay);
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (at >= 0 && worst > Math.max(tol, 1e-6)) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push([path[i]![0], path[i]![1]]);
  return out;
}

/**
 * The design elevation along arc lengths `s` over `ground` (see the module
 * comment): grade at most `maxGrade` (one bound, or one per point, where a link
 * changes class), ends at `startZ` and `endZ` when given.
 */
export function designProfile(
  ground: readonly number[],
  s: readonly number[],
  maxGrade: number | ArrayLike<number>,
  opts: { smooth?: number; verticalCurve?: number; startZ?: number; endZ?: number } = {},
): number[] {
  const n = ground.length;
  // The grade bound between points i − 1 and i: per point, the stricter of the two.
  const G =
    typeof maxGrade === 'number'
      ? () => maxGrade
      : (i: number) => Math.min(maxGrade[i]!, maxGrade[i - 1]!);
  // The ground smoothed over `smooth` m: the line follows the terrain's trend, not its texture.
  const target = movingAverage(ground, s, opts.smooth ?? 200);
  if (opts.startZ !== undefined) target[0] = opts.startZ;
  if (opts.endZ !== undefined) target[n - 1] = opts.endZ;
  // The mean of the largest grade-bounded curve below `v` and the smallest above it.
  const bounded = (v: readonly number[]) => {
    const below = v.slice();
    const above = v.slice();
    for (let i = 1; i < n; i++) {
      const d = G(i) * (s[i]! - s[i - 1]!);
      below[i] = Math.min(below[i]!, below[i - 1]! + d);
      above[i] = Math.max(above[i]!, above[i - 1]! - d);
    }
    for (let i = n - 2; i >= 0; i--) {
      const d = G(i + 1) * (s[i + 1]! - s[i]!);
      below[i] = Math.min(below[i]!, below[i + 1]! + d);
      above[i] = Math.max(above[i]!, above[i + 1]! - d);
    }
    return below.map((b, i) => 0.5 * (b + above[i]!));
  };
  // Vertical curves: a moving average keeps a uniform grade bound, but not exactly where
  // the bound changes along the line or its window gains or loses a sample unevenly
  // (unevenly spaced samples, steep forced stretches), so the curve is projected back
  // onto the bounded curves the same way.
  const z = bounded(movingAverage(bounded(target), s, opts.verticalCurve ?? 150));
  // Pin the ends, easing the change back under the grade.
  const pin = (i: number, value: number, dir: 1 | -1) => {
    z[i] = value;
    for (let k = i + dir; k >= 0 && k < n; k += dir) {
      const d = G(Math.max(k, k - dir)) * Math.abs(s[k]! - s[k - dir]!);
      const lo = z[k - dir]! - d;
      const hi = z[k - dir]! + d;
      if (z[k]! >= lo && z[k]! <= hi) break;
      z[k] = Math.min(hi, Math.max(lo, z[k]!));
    }
  };
  if (opts.startZ !== undefined) pin(0, opts.startZ, 1);
  if (opts.endZ !== undefined) pin(n - 1, opts.endZ, -1);
  return z;
}

/** A centered moving average over `window` m of arc length. */
function movingAverage(v: readonly number[], s: readonly number[], window: number): number[] {
  const n = v.length;
  if (window <= 0 || n < 3) return v.slice();
  const out = new Array<number>(n);
  let lo = 0;
  let hi = 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    while (hi < n && s[hi]! <= s[i]! + window / 2) sum += v[hi++]!;
    while (s[lo]! < s[i]! - window / 2) sum -= v[lo++]!;
    out[i] = sum / (hi - lo);
  }
  return out;
}

/** Most passes of the steep-tunnel profile (D-104); it settles in two or three. */
export const TUNNEL_PASSES = 6;

/**
 * The design profile with steep tunnels (D-104): designed with each point's class grade
 * `classGrade`, then the points it tunnels (by their `limits`; null for none, an unrouted
 * point) take a bound of TUNNEL_GRADE and the profile is designed again; points no longer
 * tunneled go back to their class's grade and it is designed once more, until no point
 * leaves (the set only shrinks; at most TUNNEL_PASSES passes). Inside a tunnel the road may
 * climb at TUNNEL_GRADE, as the dwarven roads do; on the ground it keeps its class's grade.
 * Returns the profile and the grade bound it kept per point.
 */
export function steepTunnelProfile(
  ground: readonly number[],
  s: readonly number[],
  classGrade: readonly number[],
  limits: (i: number) => EarthworkLimits | null,
  opts: { startZ?: number; endZ?: number } = {},
): { design: number[]; grade: number[] } {
  const tunnelAt = (z: readonly number[], i: number) => {
    const l = limits(i);
    return l !== null && structureAt(z[i]!, ground[i]!, l) === STRUCTURE.Tunnel;
  };
  let grade = classGrade.slice();
  let design = designProfile(ground, s, grade, opts);
  let steep = design.map((_, i) => tunnelAt(design, i));
  for (let pass = 0; pass < TUNNEL_PASSES && steep.some(Boolean); pass++) {
    grade = classGrade.map((g, i) => (steep[i] ? Math.max(g, TUNNEL_GRADE) : g));
    design = designProfile(ground, s, grade, opts);
    const still = steep.map((on, i) => on && tunnelAt(design, i));
    if (still.every((on, i) => on === steep[i])) break;
    steep = still;
  }
  return { design, grade };
}

/** Tunnels closer than this along the line (m) over ground cut deeper than TUNNEL_JOIN_CUT join. */
export const TUNNEL_JOIN = 40;
export const TUNNEL_JOIN_CUT = 15;

/** A bore shorter than this (m) opens as a cutting instead (WP-2.83a, D-457). */
export const TUNNEL_MIN_RUN = 25;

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
  s: readonly number[],
  design: readonly number[],
  ground: readonly number[],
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

/**
 * Opens bores shorter than `TUNNEL_MIN_RUN` as cuttings (WP-2.83a, D-457): a bore is born
 * wherever the profile would cut more than `tunnelCut` (30 m) into the ground, however
 * briefly, and a bore of a few meters is two portals and their linings round a vestigial
 * arch (seed 1983's shortest is 7.5 m). The points keep the profile they were designed
 * with, so the cut the road then holds open may run deeper than `tunnelCut` — a blasted
 * pass — and `joinTunnels` runs after this, so a short bore against a longer one across a
 * deep cleft joins it rather than opening twice. In place.
 */
export function openShortBores(structure: Structure[], s: readonly number[]): void {
  let i = 0;
  while (i < structure.length) {
    if (structure[i] !== STRUCTURE.Tunnel) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < structure.length && structure[j + 1] === STRUCTURE.Tunnel) j++;
    if (s[j]! - s[i]! < TUNNEL_MIN_RUN)
      for (let k = i; k <= j; k++) structure[k] = STRUCTURE.Corridor;
    i = j + 1;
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
