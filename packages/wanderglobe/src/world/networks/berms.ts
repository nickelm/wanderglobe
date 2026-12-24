/**
 * The roads' berms (P-043's _Mass-conserving push_, D-534, D-547; WP-2.103a, D-719 to D-721):
 * where a road's strict formation cuts the hillside, the spoil it leaves is cast beside the road
 * as a berm, so the earth moved stays in the world.
 *
 * **The section** (the bake's measure, P-043's _residual cut per station_). At each point of a
 * road's corridor the cross-section is taken as the road engineer's side-hill section: on each
 * side a half-plane of the drawn ground through the centerline's ground, rising at that side's
 * slope (`linkSides`, measured in the alignment's workers), against the formation (level at the
 * design over the half-width) and its bank — the cut bank rising at the carving's run (the
 * cover's over the rockhead, the rock's below), the fill bank falling at the fill's, each
 * lengthened by the road's age as the corridor's are — out to where the bank meets the ground.
 * Its cut `C` and fill `F` (m² per m of road) are closed-form triangles and trapezoids.
 *
 * **The spoil** per meter of road is the cut bulked by the rock it passes (`BULKING`, D-547:
 * 1.3 to 1.6 for hard rock, 1.1 to 1.25 for cover, by the share of the cut in each) less what
 * the fill takes (cut and fill first, as roads are built), `max(0, b·C − F)`; none where the fill
 * takes it all.
 *
 * **Where it goes** (D-547). On a side slope over `sideSlope` the spoil goes to the downhill bank
 * (cut and cast); on gentler ground half to each side. It lies beyond the bank's toe (or the cut's
 * catch line) with `gap` m between, smoothed along the road, as a mound (stack.ts's `mound`
 * target, layer 1): its height from the section and the rock's repose — the critical slope
 * `0.6 × talus` capped at 35° (`reposeCap`) — its flanks at the repose less the ground's own fall,
 * so its downhill face never stands steeper than the repose; at most `hMax` m high, widening into
 * a flat-topped tip beyond that. Its section's area is the spoil exactly (`moundArea`, on the
 * berm's own centerline, so the volume per meter of road is kept round bends).
 *
 * **Kept clear**: tunnel mouths (`portalClear` m from every apex, so no seam moves), the inside of
 * bends tighter than the berm's reach, and the ends of each corridor's run (`taper`). Rivers and
 * lakes clip it (protection and the lakes' level), other roads' formations paint over it.
 *
 * Pure: no GPU, no three.js.
 */
import * as exact from '../../core/exact';
import { Vec3d } from '../../core/vec3d';
import { Carver, CARVE_WORDS, rockRiseInverse } from '../edits/carving';
import type { CorridorEdit } from '../edits/corridor';
import { AGE } from '../edits/organic';
import { BERM_SHAPE, MOUND_FLANKS, moundArea } from '../edits/stack';
import { RockKind, ROCK_KIND_COUNT, ROCK_PROFILES } from '../geology/rocks';
import type { GeologyRecord } from '../geology/record';
import { alignedPoint, tunnelMouths } from './alignments';
import type { Alignments } from './alignments';
import { TerrainEdits } from '../edits/terrainEdits';
import { gnomonic } from './pieces';

/** The berms' figures (tuning values; D-547, D-720). */
export const BERM = {
  /** A side slope over this (m/m) casts all of the spoil to the downhill bank (D-547). */
  sideSlope: 0.1,
  /** The highest berm (m); more spoil widens its top. */
  hMax: 6,
  /** The widest top's half-width (m): spoil beyond a berm this wide is hauled to the fills
   * (counted as kept by the road, not drawn). */
  topMax: 12,
  /** The steepest repose of spoil (tan 35°, D-547). */
  reposeCap: exact.tan((35 * Math.PI) / 180),
  /** The gentlest flank relative to the ground (m/m): spoil on a slope steeper than its repose
   * spreads thin rather than standing. */
  tanMin: 0.12,
  /** Between the bank's toe or catch and the berm's foot (m). */
  gap: 1.5,
  /** Spoil (m² per m of road) below which no berm is made. */
  minArea: 1.5,
  /** The lowest berm (m): a lower one is left with the road. */
  minHeight: 0.3,
  /** The shortest berm (m along the road). */
  minRun: 40,
  /** The spoil, the toe and the repose are averaged over ± this along the road (m). */
  smooth: 40,
  /** A berm rises from nothing over this at a run's ends (m). */
  taper: 25,
  /** No berm's footprint within this of a tunnel's apex (m): beyond every portal's seam
   * (18.4 m at most, alignments.ts's `MOUTH_PIN`), with room. */
  portalClear: 45,
  /** A bank that never meets the ground in the half-plane section is cut short here (m past the
   * formation's edge). */
  maxBank: 60,
  /** The berm keeps off the inside of a bend whose radius is under its outer edge × this. */
  bend: 1.6,
  /** The sharpest turn of a berm's centerline between two of its points (rad): a berm is cut
   * where it would turn more or double back. */
  turn: (30 * Math.PI) / 180,
  /** How fast a berm's footprint may widen or narrow along it (m of half-width per m): its ends
   * and its changes of width at most this steep, so a point's round end never reaches past a
   * narrower neighbour. */
  spread: 0.5,
} as const;

/**
 * Whether a world draws its roads' berms by default (D-721): off, since they make an edited
 * tile's synthesis about 30% dearer against P-043's 3% (D-534); `?berms=1` in the app and
 * `BERMS=1` in the tools turn them on, `0` off.
 */
export const BERMS_BY_DEFAULT = false;

/** The berms' switch read from a URL or env value (`'1'` on, `'0'` off, else the default). */
export function bermsWanted(flag: string | null | undefined): boolean {
  return flag === '1' ? true : flag === '0' ? false : BERMS_BY_DEFAULT;
}

/**
 * Bulking (D-547): how much more room broken rock takes than rock in place, by `RockKind`. Hard
 * crystalline rock 1.5 to 1.6, the clean bedded rocks 1.45 to 1.5, the crumbling and soft ones
 * 1.3 to 1.4; the covers 1.1 (dune sand) to 1.25 (till).
 */
export const BULKING: readonly number[] = (() => {
  const t = new Array<number>(ROCK_KIND_COUNT).fill(1.3);
  t[RockKind.Granite] = 1.6;
  t[RockKind.Gneiss] = 1.55;
  t[RockKind.Quartzite] = 1.6;
  t[RockKind.Basalt] = 1.55;
  t[RockKind.Limestone] = 1.5;
  t[RockKind.Dolomite] = 1.5;
  t[RockKind.Marble] = 1.5;
  t[RockKind.Sandstone] = 1.45;
  t[RockKind.Conglomerate] = 1.4;
  t[RockKind.Slate] = 1.4;
  t[RockKind.Tuff] = 1.35;
  t[RockKind.Schist] = 1.35;
  t[RockKind.Serpentine] = 1.35;
  t[RockKind.Shale] = 1.3;
  t[RockKind.Evaporite] = 1.3;
  t[RockKind.Alluvium] = 1.15;
  t[RockKind.Loess] = 1.2;
  t[RockKind.Till] = 1.25;
  t[RockKind.AshFall] = 1.15;
  t[RockKind.DuneSand] = 1.1;
  return t;
})();

/** The repose of a rock's spoil (m/m): its critical slope, 0.6 × talus, at most 35° (D-547). */
export function reposeOf(kind: number): number {
  const talus = ROCK_PROFILES[kind]?.talus ?? 1;
  return Math.min(BERM.reposeCap, 0.6 * talus);
}

/** One side of a section: its cut and fill (m² per m) and where its bank meets the ground (m). */
export interface HalfSection {
  cut: number;
  fill: number;
  /** From the centerline to the toe of the fill or the catch of the cut (m). */
  toe: number;
}

/**
 * One side of the side-hill section: the ground `delta + slope · u` (m over the design at `u` m
 * out from the centerline), the formation level to `half` m, then a cut bank rising 1 m per
 * `cutRun` m (where the ground stands over the formation's edge) or a fill bank falling 1 m per
 * `fillRun` m, to where it meets the ground (at most `BERM.maxBank` m on).
 */
export function halfSection(
  delta: number,
  slope: number,
  half: number,
  cutRun: number,
  fillRun: number,
): HalfSection {
  // The formation: ∫0^half of (delta + slope u)⁺ and its negative part.
  const pos = (a: number, b: number): number => {
    // ∫ over [0, half] of the positive part of the line from a (at 0) to b (at half).
    if (a >= 0 && b >= 0) return ((a + b) / 2) * half;
    if (a <= 0 && b <= 0) return 0;
    const top = Math.max(a, b);
    return ((top * top) / (2 * Math.abs(b - a))) * half;
  };
  const edge = delta + slope * half;
  let cut = pos(delta, edge);
  let fill = pos(-delta, -edge);
  let toe = half;
  if (edge > 0) {
    // The cut bank rises at 1/cutRun; the ground at `slope`: they meet `edge / (1/cutRun − slope)` on.
    const closing = 1 / cutRun - slope;
    const run = closing > 0 ? Math.min(BERM.maxBank, edge / closing) : BERM.maxBank;
    // The triangle between the ground and the bank (capped: a trapezoid).
    const end = edge - closing * run;
    cut += ((edge + Math.max(0, end)) / 2) * run;
    toe = half + run;
  } else if (edge < 0) {
    const closing = 1 / fillRun + slope;
    const run = closing > 0 ? Math.min(BERM.maxBank, -edge / closing) : BERM.maxBank;
    const end = -edge - closing * run;
    fill += ((-edge + Math.max(0, end)) / 2) * run;
    toe = half + run;
  }
  return { cut, fill, toe };
}

/** A berm (`bermOperator` makes its edit). */
export interface BermEdit {
  /** Its centerline, unit directions, xyz interleaved (at least two points). */
  points: Float64Array;
  /** Per point: height (m), top's half-width (m), flanks' tangent (m/m). */
  height: Float64Array;
  top: Float64Array;
  tan: Float64Array;
  /** Per point: its section (m², `moundArea`), and the road's length per m of berm there. */
  area: Float64Array;
  /** How far its flanks reach beyond its top (m). */
  reach: number;
  /** The volume its records hold (m³: its sections along it, by Simpson's rule per segment). */
  volume: number;
  /** The spoil of its road's stations (m³: the bulked residual); `volume` less this is the share
   * its tapered ends leave with the road. */
  spoil: number;
  /** The rock its spoil mostly came from (`RockKind`), for the tools. */
  rock: number;
  /** The link and alignment point of its road's first station, and its side (1 left, −1 right). */
  source: { link: number; first: number; side: 1 | -1 };
}

/** What the bake found (m³ and counts). */
export interface BermStats {
  /** The formations' cut and fill over the roads' corridors, in place (m³). */
  cut: number;
  fill: number;
  /** The bulked cut less the fill, where positive (m³). */
  spoil: number;
  /** Cast into berms (m³), and left where no berm could go (portals, bends, short runs). */
  cast: number;
  kept: number;
  berms: number;
  ms: number;
}

/** Linear arc-length moving average over ± `half` m (`s` the stations). */
function smoothAlong(
  v: Float64Array,
  s: Float64Array,
  half: number,
  out = new Float64Array(v.length),
): Float64Array {
  const n = v.length;
  let lo = 0;
  let hi = 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    while (hi < n && s[hi]! <= s[i]! + half) sum += v[hi++]!;
    while (s[lo]! < s[i]! - half) sum -= v[lo++]!;
    out[i] = sum / (hi - lo);
  }
  return out;
}

/** The largest value within ± `half` m. */
function maxAlong(v: Float64Array, s: Float64Array, half: number): Float64Array {
  const n = v.length;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let m = -Infinity;
    for (let j = i; j >= 0 && s[j]! >= s[i]! - half; j--) m = Math.max(m, v[j]!);
    for (let j = i + 1; j < n && s[j]! <= s[i]! + half; j++) m = Math.max(m, v[j]!);
    out[i] = m;
  }
  return out;
}

/** Beyond a corridor's bounding sphere, the farthest a berm's footprint reaches plus its
 * clearance (m): the bank's longest run, the gap, the widest top and flanks, and BERM.portalClear
 * with its taper, with room. */
const NEAR_MOUTH = 1000;

function smooth01(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * The berms of the aligned roads' `corridors` (`alignmentCorridors`' output, its mouths' cones
 * skipped): their sections from the record's ground and sides (`al.side`; none for a record
 * without them), carved and bulked by the rock of `geology` (plain runs, bulking 1.3 and repose
 * 0.6 without), kept `BERM.portalClear` m from every mouth's apex in `apexes`.
 */
export function corridorBerms(
  corridors: readonly CorridorEdit[],
  al: Alignments,
  geology: GeologyRecord | null,
  apexes: readonly Vec3d[],
): { berms: BermEdit[]; stats: BermStats } {
  const t0 = performance.now();
  const R = al.radius;
  const stats: BermStats = { cut: 0, fill: 0, spoil: 0, cast: 0, kept: 0, berms: 0, ms: 0 };
  const berms: BermEdit[] = [];
  if (!al.side) return { berms, stats: { ...stats, ms: performance.now() - t0 } };
  const carver = geology ? new Carver(geology) : null;
  const words = new Float64Array(CARVE_WORDS);
  const kinds = { cover: 0, bedrock: 0 };
  const p = new Vec3d();
  const q = new Vec3d();
  const r = new Vec3d();
  for (const c of corridors) {
    if (!c.source) continue;
    const n = c.elevation.length;
    if (n < 3) continue;
    const older = 1 + AGE.run * (c.organic?.age ?? 0);
    // Per point: stations, the left normal, the spoil per side, the toe per side, the repose.
    const st = new Float64Array(n);
    const pts: Vec3d[] = [];
    for (let i = 0; i < n; i++)
      pts.push(new Vec3d(c.points[i * 3]!, c.points[i * 3 + 1]!, c.points[i * 3 + 2]!));
    for (let i = 1; i < n; i++) st[i] = st[i - 1]! + pts[i]!.distanceTo(pts[i - 1]!) * R;
    const left: Vec3d[] = [];
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)]!;
      const b = pts[Math.min(n - 1, i + 1)]!;
      const along = b.clone().sub(a);
      along.addScaled(pts[i]!, -along.dot(pts[i]!)).normalize();
      left.push(pts[i]!.clone().cross(along).normalize());
    }
    const spoil = [new Float64Array(n), new Float64Array(n)];
    const toe = [new Float64Array(n), new Float64Array(n)];
    const fall = [new Float64Array(n), new Float64Array(n)];
    const repose = new Float64Array(n).fill(reposeOf(RockKind.None));
    const rockOf = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      const k = c.source.first + i;
      const ground = al.ground[k]!;
      const design = c.elevation[i]!;
      const delta = ground - design;
      const sl = al.side[k * 2]!;
      const sr = al.side[k * 2 + 1]!;
      // The banks' runs: the carving's where the corridor carries one, lengthened by the age.
      const cw = c.carve;
      const rockRun = (cw ? cw[i * CARVE_WORDS]! : c.cutRun) * older;
      const coverRun = (cw ? cw[i * CARVE_WORDS + 1]! : c.cutRun) * older;
      const fillRun = (cw ? cw[i * CARVE_WORDS + 2]! : c.fillRun) * older;
      const head = cw ? cw[i * CARVE_WORDS + 3]! : 0;
      const bench = cw ? cw[i * CARVE_WORDS + 5]! : 0;
      // The cut's run over its height: the cover's to the rockhead, the rock's below (its benches
      // averaged in), from the deeper side's edge.
      const deep = Math.max(delta + sl * c.halfWidth, delta + sr * c.halfWidth, 0);
      const rockPart = Math.max(0, deep - head);
      const rockAvg = rockPart > 0 ? rockRiseInverse(rockPart, rockRun, bench) / rockPart : rockRun;
      const cutRun =
        deep > 0 ? (Math.min(deep, head) * coverRun + rockPart * rockAvg) / deep : coverRun;
      const L = halfSection(delta, sl, c.halfWidth, Math.max(cutRun, 1e-3), fillRun);
      const Rr = halfSection(delta, sr, c.halfWidth, Math.max(cutRun, 1e-3), fillRun);
      const cut = L.cut + Rr.cut;
      const fill = L.fill + Rr.fill;
      const ds = (st[Math.min(n - 1, i + 1)]! - st[Math.max(0, i - 1)]!) / 2;
      stats.cut += cut * ds;
      stats.fill += fill * ds;
      // The bulking and the repose by the rock the cut passes: the cover's share over the rockhead.
      let bulk = BULKING[RockKind.None]!;
      if (carver && cut > 0) {
        carver.carve(pts[i]!, ground, design, words, 0, kinds);
        const coverShare = deep > 0 ? Math.min(1, words[3]! / deep) : 1;
        const coverKind = kinds.cover === RockKind.None ? kinds.bedrock : kinds.cover;
        bulk = coverShare * BULKING[coverKind]! + (1 - coverShare) * BULKING[kinds.bedrock]!;
        rockOf[i] = coverShare >= 0.5 ? coverKind : kinds.bedrock;
        repose[i] = reposeOf(rockOf[i]!);
      }
      const s = Math.max(0, bulk * cut - fill);
      stats.spoil += s * ds;
      // The side slope across the road (rise toward the left): over BERM.sideSlope all of it
      // goes downhill, else half each way.
      const across = (sl - sr) / 2;
      const toLeft = across > BERM.sideSlope ? 0 : across < -BERM.sideSlope ? 1 : 0.5;
      spoil[0]![i] = s * toLeft;
      spoil[1]![i] = s * (1 - toLeft);
      toe[0]![i] = L.toe;
      toe[1]![i] = Rr.toe;
      fall[0]![i] = Math.max(0, -sl);
      fall[1]![i] = Math.max(0, -sr);
    }
    // The run's own spoil, before anything is kept back.
    let runSpoil = 0;
    for (let i = 0; i < n; i++) {
      const ds = (st[Math.min(n - 1, i + 1)]! - st[Math.max(0, i - 1)]!) / 2;
      runSpoil += (spoil[0]![i]! + spoil[1]![i]!) * ds;
    }
    const tanS = smoothAlong(repose, st, BERM.smooth);
    // The mouths near enough to matter: within the corridor's bounding sphere and a berm's
    // widest reach beyond it.
    const centre = pts[n >> 1]!;
    let span = 0;
    for (let i = 0; i < n; i++) span = Math.max(span, pts[i]!.distanceTo(centre) * R);
    const near = apexes.filter((a) => a.distanceTo(centre) * R < span + NEAR_MOUTH);
    let runCast = 0;
    for (let side = 0; side < 2; side++) {
      const sign = side === 0 ? 1 : -1;
      const A = smoothAlong(spoil[side]!, st, BERM.smooth);
      const foot = smoothAlong(maxAlong(toe[side]!, st, BERM.smooth), st, BERM.smooth / 2);
      const slope = smoothAlong(fall[side]!, st, BERM.smooth);
      const total = st[n - 1]!;
      // The shape per point; its centerline offset beyond the toe.
      const H = new Float64Array(n);
      const T = new Float64Array(n);
      const tan = new Float64Array(n);
      const off = new Float64Array(n);
      const shape = (i: number, raw: number) => {
        // The running sums leave a rounding's worth below zero where there is no spoil.
        const area = Math.max(0, raw);
        const tn = Math.max(BERM.tanMin, tanS[i]! - slope[i]!);
        // The least top: the crest's rounding (`moundArea`'s closed form holds from it on).
        let h = Math.sqrt((area * tn) / (2 * BERM_SHAPE.round + MOUND_FLANKS));
        let t = (BERM_SHAPE.round * h) / tn;
        if (h > BERM.hMax) {
          h = BERM.hMax;
          t = Math.min(BERM.topMax, (area - (MOUND_FLANKS * h * h) / tn) / (2 * h));
        }
        H[i] = h;
        T[i] = t;
        tan[i] = tn;
        off[i] = foot[i]! + BERM.gap + t + ((1 + BERM_SHAPE.round) * h) / tn;
      };
      for (let i = 0; i < n; i++) shape(i, A[i]!);
      // The corridor's ends and the mouths keep it back: no berm's footprint within
      // `portalClear` m of an apex (the road's point less the berm's offset and width, a bound).
      for (let i = 0; i < n; i++) {
        let keep = smooth01(0, BERM.taper, st[i]!) * smooth01(0, BERM.taper, total - st[i]!);
        const width = off[i]! + T[i]! + ((1 + BERM_SHAPE.round) * H[i]!) / tan[i]!;
        for (const a of near) {
          const d = pts[i]!.distanceTo(a) * R - width;
          if (d < BERM.portalClear + BERM.taper)
            keep *= smooth01(BERM.portalClear, BERM.portalClear + BERM.taper, d);
        }
        if (keep < 1) {
          A[i] = A[i]! * keep;
          shape(i, A[i]!);
        }
      }
      // The inside of tight bends: none where the berm's outer edge passes the bend's center.
      for (let i = 1; i < n - 1; i++) {
        const d1 = pts[i]!.clone().sub(pts[i - 1]!);
        const d2 = pts[i + 1]!.clone().sub(pts[i]!);
        const turn = d1.clone().cross(d2).dot(pts[i]!);
        if (turn * sign <= 0) continue;
        const angle = exact.acos(Math.min(1, d1.clone().normalize().dot(d2.clone().normalize())));
        if (!(angle > 1e-6)) continue;
        const rho = (st[i + 1]! - st[i - 1]!) / 2 / angle;
        const outer = off[i]! + T[i]! + ((1 + BERM_SHAPE.round) * H[i]!) / tan[i]!;
        if (outer * BERM.bend > rho) A[i] = 0;
      }
      // Runs of enough spoil, each with one point of none at either end. A run whose centerline
      // turns sharply or doubles back (the offset of a tight bend's inside, a berm's width
      // changing fast) is cut there and laid out again (BERM.turn).
      const side_: BermEdit[] = [];
      let sideCast = 0;
      // A run laid out whole is not laid out again in the next pass (its spoil is unchanged).
      const laid = new Map<number, BermEdit>();
      for (let pass = 0; pass < 6; pass++) {
        side_.length = 0;
        sideCast = 0;
        let cut = false;
        let i = 0;
        while (i < n) {
          if (!(A[i]! >= BERM.minArea)) {
            i++;
            continue;
          }
          let j = i;
          while (j < n && A[j]! >= BERM.minArea) j++;
          const a = Math.max(0, i - 1);
          const b = Math.min(n - 1, j);
          const before = laid.get(a * (n + 1) + b);
          if (before) {
            side_.push(before);
            sideCast += before.volume;
          } else if (st[b]! - st[a]! >= BERM.minRun && b - a >= 2) {
            const m = b - a + 1;
            const points = new Float64Array(m * 3);
            const height = new Float64Array(m);
            const top = new Float64Array(m);
            const tanOut = new Float64Array(m);
            const area = new Float64Array(m);
            // The berm's centerline, then its sections on it: the road's spoil per m of road, over
            // the berm's length per m of road there.
            for (let k = 0; k < m; k++) {
              // The ends stand where their neighbor does, so a berm's foot does not kink in.
              const e = a + k;
              const o = off[k === 0 ? a + 1 : k === m - 1 ? b - 1 : e]!;
              q.copy(pts[e]!)
                .addScaled(left[e]!, (sign * o) / R)
                .normalize();
              points.set([q.x, q.y, q.z], k * 3);
            }
            let sharp = false;
            for (let k = 1; k + 1 < m; k++) {
              const e = a + k;
              p.set(points[k * 3 - 3]!, points[k * 3 - 2]!, points[k * 3 - 1]!);
              q.set(points[k * 3]!, points[k * 3 + 1]!, points[k * 3 + 2]!);
              r.set(points[k * 3 + 3]!, points[k * 3 + 4]!, points[k * 3 + 5]!);
              const d1 = q.clone().sub(p);
              const d2 = r.clone().sub(q);
              const u = pts[e + 1]!.clone().sub(pts[e - 1]!);
              const back = d1.dot(u) <= 0 || d2.dot(u) <= 0;
              const l = d1.length() * d2.length();
              if (back || (l > 0 && d1.dot(d2) < exact.cos(BERM.turn) * l)) {
                A[e] = 0;
                if (back) {
                  A[e - 1] = 0;
                  A[e + 1] = 0;
                }
                sharp = true;
              }
            }
            if (sharp) {
              cut = true;
              i = j;
              continue;
            }
            const bs = new Float64Array(m);
            for (let k = 1; k < m; k++) {
              r.set(points[k * 3]!, points[k * 3 + 1]!, points[k * 3 + 2]!);
              p.set(points[(k - 1) * 3]!, points[(k - 1) * 3 + 1]!, points[(k - 1) * 3 + 2]!);
              bs[k] = bs[k - 1]! + r.distanceTo(p) * R;
            }
            let spoilOf = 0;
            const rockVol = new Map<number, number>();
            for (let k = 0; k < m; k++) {
              const e = a + k;
              const k0 = Math.max(0, k - 1);
              const k1 = Math.min(m - 1, k + 1);
              const ratio =
                bs[k1]! > bs[k0]!
                  ? Math.min(2, Math.max(0.5, (st[a + k1]! - st[a + k0]!) / (bs[k1]! - bs[k0]!)))
                  : 1;
              const spoilHere = e === a || e === b ? 0 : A[e]!;
              shape(e, spoilHere * ratio);
              height[k] = spoilHere > 0 ? H[e]! : 0;
              top[k] = spoilHere > 0 ? T[e]! : 0;
              tanOut[k] = tan[k === 0 ? a + 1 : k === m - 1 ? b - 1 : e]!;
              const ds = (st[a + k1]! - st[a + k0]!) / 2;
              spoilOf += spoilHere * ds;
              rockVol.set(rockOf[e]!, (rockVol.get(rockOf[e]!) ?? 0) + spoilHere * ds);
            }
            // Its footprint widens and narrows gently (BERM.spread m of half-width per m along,
            // from nothing at its ends), so its ends fall gentler than the repose and no point's
            // round end reaches past a narrower neighbour; the rest stays with the road.
            const W = new Float64Array(m);
            for (let k = 0; k < m; k++)
              W[k] =
                height[k]! > 0 ? top[k]! + ((1 + BERM_SHAPE.round) * height[k]!) / tanOut[k]! : 0;
            for (let k = 1; k < m; k++)
              W[k] = Math.min(W[k]!, W[k - 1]! + BERM.spread * (bs[k]! - bs[k - 1]!));
            for (let k = m - 2; k >= 0; k--)
              W[k] = Math.min(W[k]!, W[k + 1]! + BERM.spread * (bs[k + 1]! - bs[k]!));
            for (let k = 0; k < m; k++) {
              const h = height[k]!;
              const tn = tanOut[k]!;
              if (h > 0 && top[k]! + ((1 + BERM_SHAPE.round) * h) / tn > W[k]! + 1e-9) {
                let hh = h;
                let tt = W[k]! - ((1 + BERM_SHAPE.round) * h) / tn;
                if (tt < (BERM_SHAPE.round * h) / tn) {
                  hh = (W[k]! * tn) / (1 + 2 * BERM_SHAPE.round);
                  tt = (BERM_SHAPE.round * hh) / tn;
                }
                height[k] = hh;
                top[k] = tt;
              }
              area[k] = height[k]! > 0 ? moundArea(height[k]!, top[k]!, tn) : 0;
            }
            // What its records draw: each segment's sections (interpolated as the stack does) by
            // Simpson's rule over eight steps, on its length.
            let volume = 0;
            for (let k = 0; k + 1 < m; k++) {
              let sum = 0;
              for (let u = 0; u <= 8; u++) {
                const f = u / 8;
                const w = u === 0 || u === 8 ? 1 : u % 2 === 1 ? 4 : 2;
                sum +=
                  w *
                  moundArea(
                    height[k]! + (height[k + 1]! - height[k]!) * f,
                    top[k]! + (top[k + 1]! - top[k]!) * f,
                    tanOut[k]! + (tanOut[k + 1]! - tanOut[k]!) * f,
                  );
              }
              volume += ((bs[k + 1]! - bs[k]!) * sum) / 24;
            }
            // Too low to see: left with the road.
            if (Math.max(...height) < BERM.minHeight) {
              i = j;
              continue;
            }
            let reach = 0;
            for (let k = 0; k < m; k++)
              if (height[k]! > 0)
                reach = Math.max(reach, ((1 + BERM_SHAPE.round) * height[k]!) / tanOut[k]!);
            let rock = RockKind.None as number;
            let best = -1;
            for (const [kind, v] of rockVol) if (v > best) [best, rock] = [v, kind];
            const berm: BermEdit = {
              points,
              height,
              top,
              tan: tanOut,
              area,
              reach: reach + 0.5,
              volume,
              spoil: spoilOf,
              rock,
              source: { link: c.source.link, first: c.source.first + a, side: sign as 1 | -1 },
            };
            laid.set(a * (n + 1) + b, berm);
            side_.push(berm);
            sideCast += volume;
          }
          i = j;
        }
        if (!cut) break;
      }
      berms.push(...side_);
      runCast += sideCast;
    }
    stats.cast += runCast;
    stats.kept += Math.max(0, runSpoil - runCast);
  }
  stats.berms = berms.length;
  stats.ms = performance.now() - t0;
  return { berms, stats };
}

/** `corridorBerms` with the apexes of `al`'s tunnel mouths. */
export function alignmentBerms(
  al: Alignments,
  corridors: readonly CorridorEdit[],
  geology: GeologyRecord | null,
): { berms: BermEdit[]; stats: BermStats } {
  const apexes = tunnelMouths(al).map((m) => alignedPoint(al, m.link, m.apex));
  return corridorBerms(corridors, al, geology, apexes);
}

/**
 * The volume balance of one berm (P-043, D-547): the raise its edit draws, integrated over a
 * raster of its footprint on level ground (at most `largest` m, a sixth of its narrowest half-width
 * for a narrow one; the stack's own evaluation of its records,
 * the CPU twin's), against the spoil it was given. `ratio` is drawn / given.
 */
export function bermBalance(
  b: BermEdit,
  radius: number,
  largest = 1,
): { drawn: number; given: number; ratio: number; cells: number; step: number } {
  const edits = new TerrainEdits({ radius, berms: [b] });
  const n = b.height.length;
  const mid = new Vec3d(
    b.points[Math.floor(n / 2) * 3]!,
    b.points[Math.floor(n / 2) * 3 + 1]!,
    b.points[Math.floor(n / 2) * 3 + 2]!,
  );
  const frame = gnomonic(mid, radius);
  const xy: [number, number][] = [];
  const d = new Vec3d();
  for (let i = 0; i < n; i++) {
    d.set(b.points[i * 3]!, b.points[i * 3 + 1]!, b.points[i * 3 + 2]!);
    xy.push(frame.toPlane(d));
  }
  // The cells within each segment's reach, once each.
  let wide = 0;
  let narrow = Infinity;
  for (let i = 0; i < n; i++) {
    wide = Math.max(wide, b.top[i]!);
    if (b.height[i]! > 0)
      narrow = Math.min(narrow, b.top[i]! + ((1 + BERM_SHAPE.round) * b.height[i]!) / b.tan[i]!);
  }
  // The raster: `largest` m, finer for a narrow berm (a sixth of its narrowest half-width).
  const step = Math.min(largest, Math.max(0.25, narrow / 6));
  const far = wide + b.reach + 2 * step;
  const cells = new Set<string>();
  for (let i = 0; i + 1 < n; i++) {
    const [ax, ay] = xy[i]!;
    const [bx, by] = xy[i + 1]!;
    const x0 = Math.floor((Math.min(ax, bx) - far) / step);
    const x1 = Math.ceil((Math.max(ax, bx) + far) / step);
    const y0 = Math.floor((Math.min(ay, by) - far) / step);
    const y1 = Math.ceil((Math.max(ay, by) + far) / step);
    const ex = bx - ax;
    const ey = by - ay;
    const l2 = ex * ex + ey * ey;
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const px = (x + 0.5) * step - ax;
        const py = (y + 0.5) * step - ay;
        const t = l2 > 0 ? Math.min(1, Math.max(0, (px * ex + py * ey) / l2)) : 0;
        if (exact.hypot(px - t * ex, py - t * ey) <= far) cells.add(`${x},${y}`);
      }
  }
  // The gnomonic plane's cell is (1 + r²/R²)^(-3/2) of its area on the sphere's tangent: small
  // within a few km of the middle, and taken into account.
  let drawn = 0;
  const base = 1000;
  for (const c of cells) {
    const [x, y] = c.split(',').map(Number) as [number, number];
    const px = (x + 0.5) * step;
    const py = (y + 0.5) * step;
    frame.toSphere(px, py, d);
    const k = 1 + (px * px + py * py) / (radius * radius);
    drawn += (edits.apply(d, base) - base) * step * step * exact.pow(k, -1.5);
  }
  return {
    drawn,
    given: b.volume,
    ratio: b.volume > 0 ? drawn / b.volume : 1,
    cells: cells.size,
    step,
  };
}

/** One line of what the bake found, for the console and the tools. */
export function bermLine(s: BermStats): string {
  const k = (v: number) => `${(v / 1e3).toFixed(0)}k m³`;
  return (
    `Berms: ${s.berms} from the roads' cuts in ${s.ms.toFixed(0)} ms; cut ${k(s.cut)}, fill ${k(s.fill)}, ` +
    `spoil ${k(s.spoil)} bulked, ${k(s.cast)} cast and ${k(s.kept)} left with the road (hauled to its fills: the ends, mouths, bends, the widest tops)`
  );
}
