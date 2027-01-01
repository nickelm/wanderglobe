/**
 * The vertical profile (WP-2.93, P-042's _Plan, profile, structures_, D-494): the design
 * elevation along a planned link, in place of the moving averages it had before.
 *
 * - **The optimization** (`optimizeProfile`). Over the points `i` of a link the design `z`
 *   minimizes
 *
 *   ```
 *   Σ aᵢ c(zᵢ − hᵢ)  +  Σ mᵢ λ κᵢ²  +  Σ Δsⱼ PROFILE.prefer · max(0, |gⱼ| − pⱼ)²
 *   ```
 *
 *   where `h` is the ground, `c` the class's convex cost of cutting and filling (`cut` and
 *   `fill` × e^1.5, a steep quadratic beyond the class's deepest cut and fill), `κ` the
 *   profile's curvature, `λ` the class's terrain-following weight (`follow`), `g` the grade
 *   and `p` the class's preferred grade, subject to the grade bound |g| ≤ G and the
 *   vertical curve |κ| ≤ 1/K (D-503's figures, `ROAD_KINDS`). The bounds are penalties stiff
 *   enough to hold them within a millionth; the result is projected onto the bounded
 *   curves (`bounded`), which keeps the grade exactly. The problem is convex: a damped
 *   Newton's method on the pentadiagonal Hessian converges in a few steps, each linear in
 *   the points (about a millisecond per thousand points). Where a point has a floor (beside a
 *   river, WP-2.296), lying under it is a stiff penalty too, and the curves ease the road onto it.
 * - **Tunnels and gorges** (`linkProfile`). Designed first with each point's class grade;
 *   where the cut passes the class's tunnel threshold the points become a bore, whose cut
 *   costs nothing and whose grade may rise to TUNNEL_GRADE (D-104), and the profile is
 *   designed again; points no longer cut that deep return to their class until none leaves
 *   (as `steepTunnelProfile` did). A bore covered by less than `TUNNEL_COVER.margin` m of
 *   rock over its crown for under `TUNNEL_COVER.minLength` m opens as a gorge (D-497,
 *   D-504): its points never tunnel again and keep their class's grade, and the profile is
 *   designed once more, so no road on the ground is steeper than its class. After the first
 *   design each redesign covers only `PROFILE.window` m round the points whose bore changed,
 *   the rest held, unless the held ends cannot be joined within the bound (D-550): a long
 *   link's passes then cost a window's Newton steps, not the whole link's.
 *
 * Pure and deterministic.
 */
import * as exact from '../../core/exact';
import { GRADE_HOLD, TUNNEL_COVER, TUNNEL_GRADE, joinTunnels, STRUCTURE } from './alignment';
import type { Structure } from './alignment';
import type { RoadKindFigures } from './router';

/** The profile's figures for every class (D-550; tuning values). */
export const PROFILE = {
  /** Cost per meter of road per (m/m)² its grade passes the class's preferred grade. */
  prefer: 400,
  /** Cost per meter per m² that a cut or fill passes the class's deepest before a structure. */
  limit: 0.5,
  /** The cut and fill cost's smoothing near zero (m): e^1.5 is rounded within this. */
  soft: 0.5,
  /** The stiffness of the grade bound and of the vertical curve. */
  stiffGrade: 1e9,
  /** The stiffness of a point's floor: under the grade's, which wins where they part. */
  stiffFloor: 1e3,
  stiffCurve: 1e11,
  /** Newton's method stops when no point moves more than this (m), or after `iterations`. */
  tolerance: 1e-3,
  iterations: 60,
  /** Passes of the tunnels' shrinking, and rounds of opening the short ones as gorges. */
  passes: 6,
  rounds: 4,
  /**
   * After a link's first design, a change of its bores designs again only this far (m) on
   * either side of the points that changed, the rest held: the problem is convex and a
   * change's effect dies out within a few hundred meters, so the long links do not take
   * the whole of a link's Newton steps for every pass (0: the whole link every time).
   */
  window: 3000,
  /**
   * The window grows over the stretch the last design held (D-670, WP-2.112b): past its
   * `window` m it reaches on while the design runs at its grade bound or stands more than this
   * (m) off the ground, so a bore's change reaches the whole climb whose fill or cut it moves,
   * not the 3 km round it.
   */
  held: 10,
};

/** What the profile asks of a point: its class's figures and its grade bound. */
export interface ProfileProblem {
  ground: ArrayLike<number>;
  s: ArrayLike<number>;
  /** Grade bound per point (m/m); a segment keeps the stricter of its ends'. */
  grade: ArrayLike<number>;
  /** The figures of each point's class. */
  figures: readonly RoadKindFigures[];
  /** Points in a bore: their cut costs nothing (1), and their preferred grade is the bound. */
  free?: ArrayLike<number>;
  /** The least the design stands at (m), −Infinity where anything goes; none in a bore. */
  floor?: ArrayLike<number>;
  startZ?: number;
  endZ?: number;
  /** A starting design; the bounded ground by default. */
  init?: ArrayLike<number>;
}

export interface ProfileResult {
  z: number[];
  /** Newton steps taken. */
  iterations: number;
}

/**
 * The mean of the largest grade-bounded curve below `v` and the smallest above it, with
 * segment bounds `G` (m/m): keeps the bound exactly, and leaves a curve that keeps it as it is.
 */
export function bounded(
  v: ArrayLike<number>,
  s: ArrayLike<number>,
  G: ArrayLike<number>,
): number[] {
  const n = v.length;
  const below = Array.from(v);
  const above = Array.from(v);
  for (let i = 1; i < n; i++) {
    const d = G[i - 1]! * (s[i]! - s[i - 1]!);
    below[i] = Math.min(below[i]!, below[i - 1]! + d);
    above[i] = Math.max(above[i]!, above[i - 1]! - d);
  }
  for (let i = n - 2; i >= 0; i--) {
    const d = G[i]! * (s[i + 1]! - s[i]!);
    below[i] = Math.min(below[i]!, below[i + 1]! + d);
    above[i] = Math.max(above[i]!, above[i + 1]! - d);
  }
  return below.map((b, i) => 0.5 * (b + above[i]!));
}

/** Pins point `i` at `value`, easing the change back under the segment bounds `G` toward `dir`. */
function pin(
  z: number[],
  s: ArrayLike<number>,
  G: ArrayLike<number>,
  i: number,
  value: number,
  dir: 1 | -1,
): void {
  const n = z.length;
  z[i] = value;
  for (let k = i + dir; k >= 0 && k < n; k += dir) {
    const d = G[Math.min(k, k - dir)]! * Math.abs(s[k]! - s[k - dir]!);
    const lo = z[k - dir]! - d;
    const hi = z[k - dir]! + d;
    if (z[k]! >= lo && z[k]! <= hi) break;
    z[k] = Math.min(hi, Math.max(lo, z[k]!));
  }
}

/** The design profile of `p` (see the module comment). */
export function optimizeProfile(p: ProfileProblem): ProfileResult {
  const n = p.ground.length;
  const { s, ground } = p;
  const segments = Math.max(0, n - 1);
  // Segment lengths, bounds and preferred grades: the stricter of the ends'.
  const d = new Float64Array(segments);
  const G = new Float64Array(segments);
  const P = new Float64Array(segments);
  for (let j = 0; j < segments; j++) {
    d[j] = Math.max(1e-3, s[j + 1]! - s[j]!);
    G[j] = Math.min(p.grade[j]!, p.grade[j + 1]!);
    const pref = (i: number) => (p.free?.[i] ? p.grade[i]! : p.figures[i]!.preferredGrade);
    P[j] = Math.min(G[j]!, Math.max(pref(j), pref(j + 1)));
  }
  const ends = (z: number[]) => {
    if (p.startZ !== undefined) pin(z, s, G, 0, p.startZ, 1);
    if (p.endZ !== undefined) pin(z, s, G, n - 1, p.endZ, -1);
    return z;
  };
  let z = p.init ? Array.from(p.init) : ends(bounded(ground, s, G));
  if (n < 3) return { z: ends(z), iterations: 0 };
  const x = Float64Array.from(z);
  // Per point: its node weight (the half segments either side), its costs and bounds.
  const a = new Float64Array(n);
  for (let j = 0; j < segments; j++) {
    a[j]! += d[j]! / 2;
    a[j + 1]! += d[j]! / 2;
  }
  const wc = new Float64Array(n);
  const wf = new Float64Array(n);
  const C = new Float64Array(n);
  const F = new Float64Array(n);
  const lam = new Float64Array(n);
  const invK = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const f = p.figures[i]!;
    const free = p.free?.[i] === 1;
    wc[i] = free ? 0 : f.cut;
    wf[i] = f.fill;
    C[i] = free ? Infinity : f.deepestCut;
    F[i] = f.deepestFill;
    lam[i] = f.follow;
    invK[i] = 1 / f.verticalCurve;
  }
  const fixed0 = p.startZ !== undefined;
  const fixedN = p.endZ !== undefined;
  if (fixed0) x[0] = p.startZ!;
  if (fixedN) x[n - 1] = p.endZ!;
  const eps2 = PROFILE.soft * PROFILE.soft;
  const eps15 = exact.pow(PROFILE.soft, 1.5);
  const { prefer, limit, stiffGrade, stiffCurve } = PROFILE;
  const grad = new Float64Array(n);
  const H0 = new Float64Array(n);
  const H1 = new Float64Array(n);
  const H2 = new Float64Array(n);

  /** The objective at `x`; with `hess`, its gradient and Hessian too. */
  const evaluate = (x: Float64Array, hess: boolean): number => {
    let E = 0;
    if (hess) {
      grad.fill(0);
      H0.fill(0);
      H1.fill(0);
      H2.fill(0);
    }
    // Cut and fill.
    for (let i = 0; i < n; i++) {
      const e = x[i]! - ground[i]!;
      const fill = e >= 0;
      const u = fill ? e : -e;
      const w = fill ? wf[i]! : wc[i]!;
      const lim = fill ? F[i]! : C[i]!;
      const r2 = u * u + eps2;
      const q = Math.sqrt(Math.sqrt(r2));
      const over = Math.max(0, u - lim);
      E += a[i]! * (w * (q * q * q - eps15) + limit * over * over);
      if (!hess) continue;
      const d1 = (w * 1.5 * u) / q + 2 * limit * over;
      const d2 = (w * 1.5 * (0.5 * u * u + eps2)) / (r2 * q) + (over > 0 ? 2 * limit : 0);
      grad[i]! += a[i]! * (fill ? d1 : -d1);
      H0[i]! += a[i]! * d2;
    }
    if (p.floor)
      for (let i = 0; i < n; i++) {
        const under = p.free?.[i] ? 0 : p.floor[i]! - x[i]!;
        if (!(under > 0)) continue;
        E += a[i]! * PROFILE.stiffFloor * under * under;
        if (!hess) continue;
        grad[i]! -= a[i]! * 2 * PROFILE.stiffFloor * under;
        H0[i]! += a[i]! * 2 * PROFILE.stiffFloor;
      }
    // Grades: the bound and the preferred grade.
    for (let j = 0; j < segments; j++) {
      const g = (x[j + 1]! - x[j]!) / d[j]!;
      const ag = Math.abs(g);
      const oG = Math.max(0, ag - G[j]!);
      const oP = Math.max(0, ag - P[j]!);
      E += d[j]! * (stiffGrade * oG * oG + prefer * oP * oP);
      if (!hess) continue;
      const f1 = Math.sign(g) * (2 * stiffGrade * oG + 2 * prefer * oP);
      const f2 = ((oG > 0 ? 2 * stiffGrade : 0) + (oP > 0 ? 2 * prefer : 0)) / d[j]!;
      grad[j + 1]! += f1;
      grad[j]! -= f1;
      H0[j]! += f2;
      H0[j + 1]! += f2;
      H1[j]! -= f2;
    }
    // Curvature: terrain following and the vertical curve.
    for (let i = 1; i + 1 < n; i++) {
      const m = a[i]!;
      const cm = 1 / (d[i - 1]! * m);
      const cp = 1 / (d[i]! * m);
      const c0 = -(cm + cp);
      const k = cm * x[i - 1]! + c0 * x[i]! + cp * x[i + 1]!;
      const ok = Math.max(0, Math.abs(k) - invK[i]!);
      E += m * (lam[i]! * k * k + stiffCurve * ok * ok);
      if (!hess) continue;
      const q1 = m * (2 * lam[i]! * k + Math.sign(k) * 2 * stiffCurve * ok);
      const q2 = m * (2 * lam[i]! + (ok > 0 ? 2 * stiffCurve : 0));
      grad[i - 1]! += q1 * cm;
      grad[i]! += q1 * c0;
      grad[i + 1]! += q1 * cp;
      H0[i - 1]! += q2 * cm * cm;
      H0[i]! += q2 * c0 * c0;
      H0[i + 1]! += q2 * cp * cp;
      H1[i - 1]! += q2 * cm * c0;
      H1[i]! += q2 * c0 * cp;
      H2[i - 1]! += q2 * cm * cp;
    }
    return E;
  };

  // Damped Newton: solve H Δ = −∇ by a banded LDLᵀ, then backtrack along Δ.
  const D = new Float64Array(n);
  const L1 = new Float64Array(n);
  const L2 = new Float64Array(n);
  const step = new Float64Array(n);
  const trial = new Float64Array(n);
  let iterations = 0;
  let E = evaluate(x, true);
  for (; iterations < PROFILE.iterations;) {
    iterations++;
    // Pinned ends take no step.
    const pinRow = (i: number) => {
      grad[i] = 0;
      H0[i] = 1;
      H1[i] = 0;
      H2[i] = 0;
      if (i >= 1) H1[i - 1] = 0;
      if (i >= 2) H2[i - 2] = 0;
    };
    if (fixed0) pinRow(0);
    if (fixedN) pinRow(n - 1);
    // A ridge keeps the factorization positive where nothing else holds a point.
    for (let i = 0; i < n; i++) H0[i]! += 1e-9 * (1 + H0[i]!);
    for (let i = 0; i < n; i++) {
      const l1 = i >= 1 ? L1[i - 1]! : 0;
      const l2 = i >= 2 ? L2[i - 2]! : 0;
      const Di = H0[i]! - (i >= 1 ? l1 * l1 * D[i - 1]! : 0) - (i >= 2 ? l2 * l2 * D[i - 2]! : 0);
      D[i] = Di;
      L1[i] = i + 1 < n ? (H1[i]! - (i >= 1 ? L2[i - 1]! * L1[i - 1]! * D[i - 1]! : 0)) / Di : 0;
      L2[i] = i + 2 < n ? H2[i]! / Di : 0;
    }
    for (let i = 0; i < n; i++)
      step[i] =
        -grad[i]! -
        (i >= 1 ? L1[i - 1]! * step[i - 1]! : 0) -
        (i >= 2 ? L2[i - 2]! * step[i - 2]! : 0);
    for (let i = n - 1; i >= 0; i--)
      step[i] =
        step[i]! / D[i]! -
        (i + 1 < n ? L1[i]! * step[i + 1]! : 0) -
        (i + 2 < n ? L2[i]! * step[i + 2]! : 0);
    let slope = 0;
    let largest = 0;
    for (let i = 0; i < n; i++) {
      slope += grad[i]! * step[i]!;
      largest = Math.max(largest, Math.abs(step[i]!));
    }
    if (largest < PROFILE.tolerance || slope >= 0) break;
    let t = 1;
    let Et = Infinity;
    for (; t > 1e-6; t *= 0.5) {
      for (let i = 0; i < n; i++) trial[i] = x[i]! + t * step[i]!;
      Et = evaluate(trial, false);
      if (Et <= E + 1e-4 * t * slope) break;
    }
    if (!(Et < E)) break;
    x.set(trial);
    E = evaluate(x, true);
    if (t * largest < PROFILE.tolerance) break;
  }
  // The bounds exactly: project onto the bounded curves, and pin the ends.
  z = ends(bounded(x, s, G));
  return { z, iterations };
}

/** What `linkProfile` needs per point beyond the ground and the arc length. */
export interface LinkProfileProblem {
  ground: ArrayLike<number>;
  s: ArrayLike<number>;
  /** Each point's class grade (m/m) and figures. */
  grade: ArrayLike<number>;
  figures: readonly RoadKindFigures[];
  /** Cut (m) past which a point goes into a bore; Infinity where it never tunnels. */
  tunnelCut: ArrayLike<number>;
  /** The crown's height over the floor (m) of a bore there. */
  crown: ArrayLike<number>;
  /** The least the design stands at (`ProfileProblem.floor`). */
  floor?: ArrayLike<number>;
  startZ?: number;
  endZ?: number;
}

export interface LinkProfile {
  design: number[];
  /** The grade bound each point kept (m/m): its class's, or TUNNEL_GRADE held by GRADE_HOLD in a bore. */
  grade: number[];
  /** Points in a bore (1). */
  tunnel: Uint8Array;
  /** Points of a bore opened as a gorge for want of cover (1). */
  gorge: Uint8Array;
  /** Profiles designed, and Newton steps over all of them. */
  solves: number;
  iterations: number;
  /** Whether the bores settled within PROFILE.passes (else the last pass stands). */
  settled: boolean;
}

/** The runs of 1s in `mask`: [first, last]. */
export function runsOf(mask: ArrayLike<number>): [number, number][] {
  const out: [number, number][] = [];
  let i = 0;
  while (i < mask.length) {
    if (!mask[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < mask.length && mask[j + 1]) j++;
    out.push([i, j]);
    i = j + 1;
  }
  return out;
}

/**
 * The covered length of the bore over points `i0..i1` (m): the length with at least
 * `TUNNEL_COVER.margin` m of ground over the crown (D-497), linear between the points.
 */
export function coveredLength(
  ground: ArrayLike<number>,
  design: ArrayLike<number>,
  s: ArrayLike<number>,
  crown: ArrayLike<number>,
  i0: number,
  i1: number,
): number {
  // The rock over the crown less the margin, linear between the points: the share of a
  // segment where it is not negative counts, so a thinned record measures as its plan does.
  const over = (i: number) => ground[i]! - design[i]! - crown[i]! - TUNNEL_COVER.margin;
  let L = 0;
  for (let i = i0; i < i1; i++) {
    const a = over(i);
    const b = over(i + 1);
    const ds = s[i + 1]! - s[i]!;
    if (a >= 0 && b >= 0) L += ds;
    else if (a >= 0 || b >= 0) L += (ds * Math.max(a, b)) / Math.abs(a - b);
  }
  return L;
}

/** The profile of a whole link with its bores and gorges (see the module comment). */
export function linkProfile(p: LinkProfileProblem): LinkProfile {
  const n = p.ground.length;
  const { ground, s } = p;
  const gorge = new Uint8Array(n);
  let mask = new Uint8Array(n);
  let solves = 0;
  let iterations = 0;
  let settled = true;
  let design: number[] = [];
  let grade: number[] = [];
  let solved: Uint8Array | null = null;
  const solve = (m: Uint8Array) => {
    const bound = grade;
    // A bore's bound held under TUNNEL_GRADE as the classes' are under theirs (D-731).
    grade = Array.from(p.grade, (g, i) => (m[i] ? Math.max(g, TUNNEL_GRADE * GRADE_HOLD) : g));
    // The stretches to design: the whole link the first time, then the windows round the
    // points whose bore changed since the last design (PROFILE.window).
    const spans: [number, number][] = [];
    // The last design holds segment j (j to j + 1) where it runs at the segment's bound, or
    // either end stands off the ground (PROFILE.held): the bound in force at that design.
    const held = (j: number) =>
      Math.abs(design[j + 1]! - design[j]!) >=
        (1 - 1e-3) * Math.min(bound[j]!, bound[j + 1]!) * (s[j + 1]! - s[j]!) ||
      Math.abs(design[j]! - ground[j]!) > PROFILE.held ||
      Math.abs(design[j + 1]! - ground[j + 1]!) > PROFILE.held;
    if (!solved || !PROFILE.window) spans.push([0, n - 1]);
    else
      for (let i = 0; i < n; i++) {
        if (m[i] === solved[i]) continue;
        let a = i;
        let b = i;
        while (a > 0 && (s[i]! - s[a]! < PROFILE.window || held(a - 1))) a--;
        while (b < n - 1 && (s[b]! - s[i]! < PROFILE.window || held(b))) b++;
        const last = spans[spans.length - 1];
        if (last && a <= last[1]) {
          last[0] = Math.min(last[0], a);
          last[1] = Math.max(last[1], b);
        } else spans.push([a, b]);
      }
    // A window whose held ends the bound cannot join (a bore opened on a long climb) would
    // break it: the whole link then.
    const joinable = ([a, b]: [number, number]) => {
      let reach = 0;
      for (let j = a; j < b; j++) reach += Math.min(grade[j]!, grade[j + 1]!) * (s[j + 1]! - s[j]!);
      return Math.abs(design[b]! - design[a]!) <= reach * (1 - 1e-9);
    };
    if (!spans.every(([a, b]) => (a === 0 && b === n - 1) || joinable([a, b])))
      spans.splice(0, spans.length, [0, n - 1]);
    solved = m.slice();
    for (const [a, b] of spans) {
      const r = optimizeProfile({
        ground: Array.prototype.slice.call(ground, a, b + 1) as number[],
        s: Array.prototype.slice.call(s, a, b + 1) as number[],
        grade: grade.slice(a, b + 1),
        figures: p.figures.slice(a, b + 1),
        free: m.subarray(a, b + 1),
        floor: p.floor && (Array.prototype.slice.call(p.floor, a, b + 1) as number[]),
        // A window's ends hold the last design; the link's own ends as asked.
        startZ: a === 0 ? p.startZ : design[a],
        endZ: b === n - 1 ? p.endZ : design[b],
        init: design.length ? design.slice(a, b + 1) : undefined,
      });
      solves++;
      iterations += r.iterations;
      if (a === 0 && b === n - 1) design = r.z;
      else for (let i = a; i <= b; i++) design[i] = r.z[i - a]!;
    }
  };
  const deep = (i: number) => ground[i]! - design[i]! > p.tunnelCut[i]! && !gorge[i];
  /**
   * The bores as the structures name them: the mask and any point cut past its threshold, then
   * the joins across short, deep clefts (`joinTunnels`). A run that holds any point but a
   * gorge's is a bore, the gorges in it included: a fragment the shrinking opened earlier does
   * not cut a deep notch with two mouths into a long bore. A run of gorge points alone stays a
   * gorge.
   */
  const bores = () => {
    const st: Structure[] = design.map((_, i) =>
      mask[i] || ground[i]! - design[i]! > p.tunnelCut[i]! ? STRUCTURE.Tunnel : STRUCTURE.Corridor,
    );
    joinTunnels(st, s, design, ground);
    const t = Uint8Array.from(st, (v) => (v === STRUCTURE.Tunnel ? 1 : 0));
    for (const [i0, i1] of runsOf(t)) {
      let bore = false;
      for (let i = i0; i <= i1 && !bore; i++) bore = !gorge[i];
      for (let i = i0; i <= i1; i++) {
        if (bore) gorge[i] = 0;
        else t[i] = 0;
      }
    }
    return t;
  };
  solve(mask);
  for (let round = 0; round < PROFILE.rounds; round++) {
    // The bores: where the class's profile cuts past the threshold, then shrinking until
    // every point of a bore still cuts that deep with the bore's own profile.
    mask = Uint8Array.from(design, (_, i) => (deep(i) ? 1 : 0));
    if (!mask.some((v) => v)) break;
    let pass = 0;
    for (; pass < PROFILE.passes; pass++) {
      solve(mask);
      const still = Uint8Array.from(mask, (v, i) => (v && deep(i) ? 1 : 0));
      if (still.every((v, i) => v === mask[i])) break;
      mask = still;
    }
    if (pass === PROFILE.passes) {
      // The last pass's bores did not settle: design once more without the points that left.
      settled = false;
      solve(mask);
    }
    // No short tunnels: a bore covered for less than the minimum opens as a gorge.
    let opened = false;
    const tunnel = bores();
    for (const [i0, i1] of runsOf(tunnel)) {
      if (coveredLength(ground, design, s, p.crown, i0, i1) >= TUNNEL_COVER.minLength) continue;
      for (let i = i0; i <= i1; i++) gorge[i] = 1;
      opened = true;
    }
    if (!opened) return { design, grade, tunnel, gorge, solves, iterations, settled };
    mask = Uint8Array.from(mask, (v, i) => (v && !gorge[i] ? 1 : 0));
    solve(mask);
  }
  // The rounds ran out while still opening gorges: open what is still short, designing
  // again while a bore that opens held the tunnel's grade (so no road on the ground keeps it).
  for (let k = 0; ; k++) {
    const tunnel = bores();
    let steep = false;
    let opened = false;
    for (const [i0, i1] of runsOf(tunnel)) {
      if (coveredLength(ground, design, s, p.crown, i0, i1) >= TUNNEL_COVER.minLength) continue;
      for (let i = i0; i <= i1; i++) {
        tunnel[i] = 0;
        gorge[i] = 1;
        if (mask[i]) steep = true;
      }
      opened = true;
    }
    if (!opened) return { design, grade, tunnel, gorge, solves, iterations, settled };
    if (!steep || k >= PROFILE.rounds) {
      // A last design with the opened points at their class's grade, the bores as they are.
      mask = Uint8Array.from(mask, (v, i) => (v && !gorge[i] ? 1 : 0));
      if (steep) solve(mask);
      // The last design's bores, any still covered for less than the minimum open as they are.
      const last = bores();
      for (const [i0, i1] of runsOf(last))
        if (coveredLength(ground, design, s, p.crown, i0, i1) < TUNNEL_COVER.minLength)
          for (let i = i0; i <= i1; i++) {
            last[i] = 0;
            gorge[i] = 1;
          }
      return { design, grade, tunnel: last, gorge, solves, iterations, settled: false };
    }
    mask = Uint8Array.from(mask, (v, i) => (v && !gorge[i] ? 1 : 0));
    solve(mask);
  }
}
