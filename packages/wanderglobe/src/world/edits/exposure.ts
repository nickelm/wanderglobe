/**
 * Rock exposure and made ground (P-042's _Rock exposure_, D-589 (c), WP-2.95b): what a road's
 * banks show, computed from the road's own design wherever the ground is drawn, so a bank a few
 * meters wide reads as rock or made ground from a tile whose vertices stand 20 m apart.
 *
 * The terrain's fragment stage has no input to spare (eight storage buffers), so the exposure
 * rides in the road tables it already reads (D-589 (c)): per drawn road segment of an aligned
 * link, `EXPOSURE_SEGMENT_WORDS` values — the design and the ground at both ends, the stations,
 * the corridor's record and the carving's words at both ends (carving.ts) — and per corridor
 * `EXPOSURE_RECORD_WORDS` — its organic shape (organic.ts's `shapeRecord`), its runs with the
 * age in them, its half-width and falloff. At a fragment the shading takes the road whose edge
 * lies nearest, its signed distance from the formation's edge and the station there, and
 * evaluates the stack's own organic shoulder (`organicShoulder`) across the bank: its slope is
 * the bank's, its rise over the design says cut or fill, and the rockhead's height says rock
 * face or cover. `exposureAt` is the CPU twin of `RoadShading.exposure` (roadShading.ts); the
 * edits report's material check reads it.
 *
 * **The ground the bank meets.** The shading does not know the unedited ground at the fragment.
 * It takes the ground as a plane across the road through the centerline's ground (the
 * alignment's), its cross slope the one under which the bank's height at the pixel is the drawn
 * height (`crossSlope`, bisection), so a sidelong road's uphill cut climbs to its crest and its
 * rockhead with the ground, and a pixel past a crest where the ground falls away is the ground
 * itself. The fit runs only on a cut through a cover, the one bank whose shape moves with the
 * ground over it (its rockhead); elsewhere the face is the design's whatever the ground, and
 * the plane stands `EXPOSURE.margin` past the drawn height (on a fill, under it), since at the
 * coarser levels the drawn height is the mesh's interpolation and a fit would chase its error.
 * The price: past a crest where the ground falls away, a band of the bank's width at the
 * margin's height takes the bank's material (D-590).
 *
 * **The rock threshold by rock** (P-042's _Per-rock thresholds_, D-591): the shading's bare
 * threshold, 0.52 (about 27°) where no rock is known, becomes 0.52 · √talus for the rock at the
 * pixel (`rockBare`): a soft shale slope shows its scree from 22°, granite stands soil to 33°; the
 * bands of a face come in from `rockFace` and are whole by 0.9 · tan(faceDeg), at most 1.2.
 *
 * Pure: no three.js.
 */
import * as exact from '../../core/exact';
import { CARVE_WORDS } from './carving';
import type { CorridorEdit } from './corridor';
import { corridorOperator } from './operators';
import { organicShoulder, ORGANIC, AGE, SHAPE_WORDS, shapeRecord } from './organic';
import { ROCK_KIND_COUNT, ROCK_PROFILES, RockKind } from '../geology/rocks';

/** The exposure's figures (tuning values; D-590). */
export const EXPOSURE = {
  /**
   * Where the bank's shape does not depend on the ground above it, the plane stands this much
   * past the drawn height at the pixel (m), so the face keeps its slope up to its true crest.
   */
  margin: 1,
  /** The cross slope's bisection: its span (±), steps and height tolerance (m). */
  slopeSpan: 2,
  steps: 10,
  tolerance: 0.05,
  /** A bank's slope counts from this far off the ground it meets, in full from the second (m). */
  ground: [0.02, 0.2] as const,
  /** The bank's slope by central differences this far either side of the fragment (m). */
  delta: 0.25,
  /** A bank counts as cut or fill once it stands this far over or under the design (m). */
  rise: [0.15, 0.5] as const,
  /** The rock face reads as rock up to the rockhead, over this much height either side (m). */
  rockhead: 0.4,
  /** The banks' tone (`docs/visual-style.md`): fill lighter, cut darker, by these shares… */
  fillTone: 0.1,
  cutTone: 0.1,
  /** …fading with the road's age to this share of themselves at age 1. */
  toneAge: 0.4,
  /** A fill of broken rock takes this share of the rock's hue (made ground, like scree). */
  rubble: 0.7,
  /**
   * A bed this far over its ground (m) begins to show that rock, from the second it shows it
   * whole: a low bank is heaped of the soil beside it, and grass takes it.
   */
  rubbleFrom: [1.5, 3.5] as const,
  /** Trees keep this far beyond a bank's crest or toe (m): no crown leans over a cut. */
  crown: 4,
} as const;

/** Floats per drawn road segment in the exposure block (six vec4; see `packSegment`). */
export const EXPOSURE_SEGMENT_WORDS = 24;
/** Floats per corridor record (six vec4; see `corridorRecord`). */
export const EXPOSURE_RECORD_WORDS = 24;
/** Where the runs, the half-width and the falloff start in a record (after the shape). */
export const RECORD_FILL = SHAPE_WORDS;

/** The shading's bare rock threshold where no rock is known (tan; `LandShading.rockCover`). */
export const ROCK_BARE = 0.52;

/** The bare rock threshold (tan of the slope) for a `RockKind` (D-591); `ROCK_BARE` for none. */
export function rockBare(kind: number): number {
  const p = ROCK_PROFILES[kind];
  return p ? ROCK_BARE * Math.sqrt(p.talus) : ROCK_BARE;
}

/** The slope (tan) by which a rock's face is whole, its bands in full (D-591). */
export function rockFaceFull(kind: number): number {
  const p = kind === RockKind.None ? undefined : ROCK_PROFILES[kind];
  if (!p) return 1.2;
  return Math.min(1.2, 0.9 * exact.tan((p.faceDeg * Math.PI) / 180));
}

/** `rockBare` and `rockFaceFull` per `RockKind`, for the shader's tables. */
export const ROCK_BARE_TABLE: readonly number[] = Array.from({ length: ROCK_KIND_COUNT }, (_, k) =>
  rockBare(k),
);
export const ROCK_FACE_TABLE: readonly number[] = Array.from({ length: ROCK_KIND_COUNT }, (_, k) =>
  rockFaceFull(k),
);

/** The corridors of `alignmentCorridors` that came from a link's run (`source`), by index. */
export interface RoadExposure {
  /** Per corridor: `EXPOSURE_RECORD_WORDS` values (`corridorRecord`). */
  records: Float32Array;
  /**
   * Per alignment point p: the corridor whose segment p → p + 1 is (−1 for none) and p's index
   * in it.
   */
  segCorridor: Int32Array;
  segIndex: Int32Array;
  /** Per corridor: its stations (m, chord × R as the stack measures them), one per point. */
  stations: Float64Array[];
  corridors: readonly CorridorEdit[];
}

/**
 * The record of one corridor: its shape (SHAPE_WORDS), then fill and cut runs (the age's in
 * them), the half-width, the falloff's inner and outer edge (m beyond the formation's edge), 1
 * where it carries a carving, and the age.
 */
export function corridorRecord(c: CorridorEdit): number[] {
  const op = corridorOperator(c, 0);
  const sh = op.shoulder!;
  const rec = shapeRecord(sh.organic);
  rec.push(
    sh.fillRun,
    sh.cutRun,
    c.halfWidth,
    op.falloff.inner,
    op.falloff.outer,
    op.footprint.kind === 'spline' && op.footprint.carve ? 1 : 0,
    op.age ?? 0,
  );
  while (rec.length < EXPOSURE_RECORD_WORDS) rec.push(0);
  return rec;
}

/**
 * The exposure of the aligned roads: per corridor from a link's run (`CorridorEdit.source`), its
 * record and stations, and per alignment point the corridor its segment belongs to.
 */
export function roadExposure(
  points: number,
  corridors: readonly CorridorEdit[],
  radius: number,
): RoadExposure {
  const segCorridor = new Int32Array(points).fill(-1);
  const segIndex = new Int32Array(points);
  const records = new Float32Array(corridors.length * EXPOSURE_RECORD_WORDS);
  const stations: Float64Array[] = [];
  corridors.forEach((c, ci) => {
    const n = c.elevation.length;
    const st = new Float64Array(n);
    for (let q = 1; q < n; q++) {
      const o = q * 3;
      st[q] =
        st[q - 1]! +
        exact.hypot(
          c.points[o]! - c.points[o - 3]!,
          c.points[o + 1]! - c.points[o - 2]!,
          c.points[o + 2]! - c.points[o - 1]!,
        ) *
          radius;
    }
    stations.push(st);
    if (!c.source || !c.organic) return;
    records.set(corridorRecord(c), ci * EXPOSURE_RECORD_WORDS);
    for (let q = 0; q + 1 < n; q++) {
      const p = c.source.first + q;
      if (p < 0 || p >= points) continue;
      segCorridor[p] = ci;
      segIndex[p] = q;
    }
  });
  return { records, segCorridor, segIndex, stations, corridors };
}

/**
 * The exposure block's values for alignment segment p → p + 1, into `out` at `at` (all zero
 * where it has none): (zA, zB, gA, gB), (sA, sB, corridor + 1, 1), the carving at a (seven
 * values and a spare) and at b. `ground` is the alignment's ground per point.
 */
export function packSegment(
  ex: RoadExposure,
  p: number,
  ground: ArrayLike<number>,
  out: Float32Array,
  at: number,
): boolean {
  out.fill(0, at, at + EXPOSURE_SEGMENT_WORDS);
  const ci = ex.segCorridor[p]!;
  if (ci < 0) return false;
  const c = ex.corridors[ci]!;
  const q = ex.segIndex[p]!;
  out[at] = c.elevation[q]!;
  out[at + 1] = c.elevation[q + 1]!;
  out[at + 2] = ground[p]!;
  out[at + 3] = ground[p + 1]!;
  out[at + 4] = ex.stations[ci]![q]!;
  out[at + 5] = ex.stations[ci]![q + 1]!;
  out[at + 6] = ci + 1;
  out[at + 7] = 1;
  if (c.carve) {
    for (let w = 0; w < CARVE_WORDS; w++) {
      out[at + 8 + w] = c.carve[q * CARVE_WORDS + w]!;
      out[at + 16 + w] = c.carve[(q + 1) * CARVE_WORDS + w]!;
    }
  }
  return true;
}

/** What `exposureAt` finds at a point beside a road. */
export interface Exposure {
  /** The bank's slope across (tan), weighted by the edit's falloff and the bank's share. */
  steep: number;
  /** How surely the point lies on a cut bank, and on a fill bank (0..1). */
  cut: number;
  fill: number;
  /** How surely it lies on a cut's rock face, under the rockhead (0..1). */
  rock: number;
  /** Fill of broken rock (no cover at the road: 1) rather than the cover's soil (0). */
  rubble: number;
  /** The road's age (0..1): the banks' tone fades with it. */
  age: number;
}

export const NO_EXPOSURE: Readonly<Exposure> = {
  steep: 0,
  cut: 0,
  fill: 0,
  rock: 0,
  rubble: 0,
  age: 0,
};

function smoothstep(a: number, b: number, x: number): number {
  if (b <= a) return x < a ? 0 : 1;
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * The ground's cross slope beside the road (D-590): the `k` for which `f(k)` (the bank's height
 * at the pixel under the plane of slope `k` through the centerline's ground, less the drawn
 * height) is zero, nearest zero where many are (a face whose shape does not depend on the ground
 * above its crest), by bisection over ±`EXPOSURE.slopeSpan`. `f` rises with `k`. `x` is the
 * pixel's distance from the centerline (m).
 */
export function crossSlope(f: (k: number) => number, x: number): number {
  const tol = EXPOSURE.tolerance;
  const f0 = f(0);
  if (Math.abs(f0) <= tol || x <= 0) return 0;
  let a = f0 < 0 ? 0 : -EXPOSURE.slopeSpan;
  let b = f0 < 0 ? EXPOSURE.slopeSpan : 0;
  for (let i = 0; i < EXPOSURE.steps; i++) {
    const m = (a + b) / 2;
    const v = f(m);
    // Toward zero: on rising ground the least k that reaches the drawn height, on falling the
    // greatest that comes down to it.
    if (f0 < 0 ? v >= -tol : v > tol) b = m;
    else a = m;
  }
  const k = f0 < 0 ? b : a;
  // A face whose height does not move with the ground over it: the plane a margin on.
  const k2 = k + (f0 < 0 ? EXPOSURE.margin : -EXPOSURE.margin) / x;
  return Math.abs(f(k2)) <= tol ? k2 : k;
}

/**
 * The exposure at a point `d` m from the road segment's centerline, `t` along it (0..1), whose
 * drawn height is `h` (m), from the segment's block values `seg` at `so` and its corridor's
 * record `rec` at `ro` (`packSegment`, `corridorRecord`). The CPU twin of
 * `RoadShading.exposure`.
 */
export function exposureAt(
  seg: ArrayLike<number>,
  so: number,
  rec: ArrayLike<number>,
  ro: number,
  d: number,
  t: number,
  h: number,
): Exposure {
  if (!(seg[so + 7]! > 0)) return NO_EXPOSURE;
  const lerp = (k: number) => seg[so + k]! + (seg[so + k + 1]! - seg[so + k]!) * t;
  const F = ro + RECORD_FILL;
  const halfWidth = rec[F + 2]!;
  const sd = d - halfWidth;
  if (!(sd > 0)) return NO_EXPOSURE;
  const outer = rec[F + 4]!;
  if (sd >= outer) return NO_EXPOSURE;
  const weight = 1 - smoothstep(rec[F + 3]!, outer, sd);
  const z = lerp(0);
  const g = lerp(2);
  const s = lerp(4);
  const carved = rec[F + 5]! > 0;
  const carve = carved ? new Array<number>(CARVE_WORDS) : null;
  if (carve)
    for (let w = 0; w < CARVE_WORDS; w++) {
      const a = seg[so + 8 + w]!;
      carve[w] = a + (seg[so + 16 + w]! - a) * t;
    }
  const fill = rec[F]!;
  const cut = rec[F + 1]!;
  // The ground the bank meets (D-590): a plane across the road through the centerline's ground,
  // its cross slope `k` the one under which the bank's height at the pixel is the drawn one.
  const x = sd + halfWidth;
  const T = (at: number, kk: number) =>
    organicShoulder(rec, ro, fill, cut, at, s, z, g + kk * (at + halfWidth), carve);
  // Only a cut through a cover moves with the ground over it (its rockhead); elsewhere the face
  // is the design's whatever the ground, and the drawn height a margin on stands for the ground
  // (the fit would chase the coarse levels' interpolated heights instead).
  const covered = carve !== null && carve[3]! > 0 && h > z;
  const k = covered
    ? crossSlope((kk) => T(sd, kk) - h, x)
    : ((h > z ? Math.max(g, h + EXPOSURE.margin) : Math.min(g, h - EXPOSURE.margin)) - g) / x;
  const e = g + k * x;
  const D = EXPOSURE.delta;
  const a0 = Math.max(sd - D, 1e-4);
  const lo = T(a0, k);
  const hi = T(sd + D, k);
  const mid = T(sd, k);
  // Cut or fill by how far the bank stands from the ground it meets; the slope is the bank's
  // only where it stands off the ground (past a crest or a toe the plane is no bank's).
  const depth = (e - mid) * weight;
  const on = smoothstep(EXPOSURE.ground[0], EXPOSURE.ground[1], Math.abs(depth));
  const steep = (Math.abs(hi - lo) / (sd + D - a0)) * weight * on;
  const cutW = smoothstep(EXPOSURE.rise[0], EXPOSURE.rise[1], depth);
  const fillW = smoothstep(EXPOSURE.rise[0], EXPOSURE.rise[1], -depth);
  // The rock face: under the rockhead (the ground less the cover), as the stack carves it.
  let rock = 0;
  let rubble = 0;
  if (carve) {
    const hr = e - carve[3]! - z;
    rock =
      hr > 0 ? cutW * (1 - smoothstep(hr - EXPOSURE.rockhead, hr + EXPOSURE.rockhead, mid - z)) : 0;
    rubble = carve[3]! > 0 ? 0 : smoothstep(EXPOSURE.rubbleFrom[0], EXPOSURE.rubbleFrom[1], z - g);
  }
  return {
    steep,
    cut: cutW,
    fill: fillW,
    rock,
    rubble,
    age: Math.min(1, Math.max(0, rec[F + 6]!)),
  };
}

/**
 * How far beyond the formation's edge a corridor's banks reach at a point (m), from its design
 * `z`, its ground `g` and its carving (`carve` at `at`, or none), with the age's runs `older`:
 * the bank's run across its height, the berm and the benches, the shape's warp, edge and
 * rounding, and the runs' noise at its longest. The trees keep `EXPOSURE.crown` m beyond it.
 */
export function bankReach(
  z: number,
  g: number,
  carve: ArrayLike<number> | null,
  at: number,
  older: number,
  plainFill: number,
  plainCut: number,
): number {
  const deep = Math.abs(g - z);
  if (deep < 0.25) return 0;
  const n = older * (1 + ORGANIC.runNoise);
  let run: number;
  if (g < z) run = deep * (carve ? carve[at + 2]! : plainFill) * n;
  else if (carve) {
    const head = Math.max(0, deep - carve[at + 3]!);
    const benches = carve[at + 5]! > 0 ? Math.floor(head / 9) * carve[at + 5]! : 0;
    run =
      (head * carve[at]! + (deep - head) * carve[at + 1]!) * n +
      (carve[at + 3]! > 0 ? carve[at + 4]! : 0) +
      benches;
  } else run = deep * plainCut * n;
  const soft = 1 + AGE.radius * ((older - 1) / AGE.run);
  return run + ORGANIC.warp[1] + ORGANIC.edge + (ORGANIC.round * soft) / 2;
}

/**
 * The steepest crease a bank draws by design (m/m on the edits report's raster, D-587 (a)): twice
 * the steepest of its runs at the segment's ends (the rock face, the cover, the fill), as D-512's
 * floor is twice the plain bank's 1 : 1; at least `floor`.
 */
export function bankCreaseFloor(seg: ArrayLike<number>, so: number, floor: number): number {
  if (!(seg[so + 7]! > 0)) return floor;
  let run = Infinity;
  for (const o of [so + 8, so + 16])
    for (const w of [0, 1, 2]) {
      const r = seg[o + w]!;
      if (r > 0) run = Math.min(run, r);
    }
  return Number.isFinite(run) ? Math.max(floor, 2 / run) : floor;
}

/**
 * The exposure over the drawn road segments, on the CPU (the edits report's material and spike
 * checks): the road whose edge is nearest a point, as `RoadShading.coverage`'s `near` finds it,
 * and its exposure there (`exposureAt`). `segments` holds a.xyz, b.xyz and the two widths (m) per
 * segment (`InfraScene.segments.data`); the widths' negative marks paved yards, which no near
 * takes.
 */
export class ExposureField {
  private cand: number[] = [];

  constructor(
    private readonly segments: ArrayLike<number>,
    private readonly block: ArrayLike<number>,
    private readonly records: ArrayLike<number>,
    private readonly radius: number,
  ) {}

  /** Keeps the segments within `reach` m of `center` for the next queries. */
  focus(center: { x: number; y: number; z: number }, reach: number): void {
    const s = this.segments;
    const n = Math.floor(s.length / 8);
    const lim = reach / this.radius;
    this.cand = [];
    for (let k = 0; k < n; k++) {
      const o = k * 8;
      const mx = (s[o]! + s[o + 3]!) / 2;
      const my = (s[o + 1]! + s[o + 4]!) / 2;
      const mz = (s[o + 2]! + s[o + 5]!) / 2;
      const half = exact.hypot(s[o + 3]! - s[o]!, s[o + 4]! - s[o + 1]!, s[o + 5]! - s[o + 2]!) / 2;
      if (exact.hypot(mx - center.x, my - center.y, mz - center.z) < lim + half) this.cand.push(k);
    }
  }

  /** The nearest road segment's id at `dir`, its distance (m) and where along it (−1 for none). */
  nearest(dir: { x: number; y: number; z: number }): { id: number; d: number; t: number } {
    const s = this.segments;
    let best = -1;
    let bestGap = Infinity;
    let bd = 0;
    let bt = 0;
    for (const k of this.cand) {
      const o = k * 8;
      if (s[o + 6]! < 0) continue;
      const abx = s[o + 3]! - s[o]!;
      const aby = s[o + 4]! - s[o + 1]!;
      const abz = s[o + 5]! - s[o + 2]!;
      const len2 = abx * abx + aby * aby + abz * abz;
      const t = Math.min(
        1,
        Math.max(
          0,
          ((dir.x - s[o]!) * abx + (dir.y - s[o + 1]!) * aby + (dir.z - s[o + 2]!) * abz) /
            Math.max(len2, 1e-20),
        ),
      );
      const d =
        exact.hypot(
          dir.x - s[o]! - abx * t,
          dir.y - s[o + 1]! - aby * t,
          dir.z - s[o + 2]! - abz * t,
        ) * this.radius;
      const half = (s[o + 6]! + (s[o + 7]! - s[o + 6]!) * t) / 2;
      const gap = d - half;
      if (gap < bestGap) {
        bestGap = gap;
        best = k;
        bd = d;
        bt = t;
      }
    }
    return { id: best, d: bd, t: bt };
  }

  /** The exposure at `dir` whose drawn height is `h` (m). */
  at(dir: { x: number; y: number; z: number }, h: number): Exposure {
    const n = this.nearest(dir);
    if (n.id < 0) return NO_EXPOSURE;
    const so = n.id * EXPOSURE_SEGMENT_WORDS;
    if (!(this.block[so + 7]! > 0)) return NO_EXPOSURE;
    const ro = (Math.round(this.block[so + 6]!) - 1) * EXPOSURE_RECORD_WORDS;
    return exposureAt(this.block, so, this.records, ro, n.d, n.t, h);
  }

  /** The spike check's floor at `dir` (D-587 (a)): `bankCreaseFloor` of the nearest bank. */
  creaseFloor(dir: { x: number; y: number; z: number }, floor: number): number {
    const n = this.nearest(dir);
    if (n.id < 0) return floor;
    const so = n.id * EXPOSURE_SEGMENT_WORDS;
    const ro = (Math.round(this.block[so + 6]!) - 1) * EXPOSURE_RECORD_WORDS;
    if (!(this.block[so + 7]! > 0)) return floor;
    // Within the corridor's reach only.
    if (n.d - this.records[ro + RECORD_FILL + 2]! > this.records[ro + RECORD_FILL + 4]!)
      return floor;
    return bankCreaseFloor(this.block, so, floor);
  }
}
