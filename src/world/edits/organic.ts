/**
 * Organic earthworks (P-042's _Organic forms_, D-492, WP-2.94a): the figures that make a road's
 * banks read as soil rather than a model, and a road's age (D-508). The stack (stack.ts) draws
 * the shapes analytically from an operator's `Shoulder.organic`; this module holds the figures,
 * the wave both twins evaluate, and the draw of a road's age and its phases.
 *
 * Beside a corridor's formation, at the offset x beyond its edge and the station s:
 *
 * - **The edge** widens by 0 to `edge` m along the station (never narrows, so the road keeps its
 *   width: P-042's ±0.3 m, one-sided).
 * - **The outline** is pushed out by 0 to `warp` m along the station, eased in over `3 × warp` m
 *   from the edge, so the catch line wanders while the formation's edge stays put.
 * - **The banks' runs** lengthen by 0 to `runNoise` of the run along the station (P-042's ±25% over
 *   40 to 80 m, one-sided), so a cutting is gentler in places.
 *
 * Every variation is one-sided so that no bank is ever steeper than its run (D-572): a steeper
 * bank sharpens the creases where it meets the ground or another bank past the spike check's
 * floor (D-512), which the first build, with two-sided variations, did at 107 of seed 1983's 257
 * windows.
 * - **The formation's corner** (a fill's crest at the road, a cut's foot) rounds over `round` m.
 * - **The toe and the crest** (where a bank meets the ground) round by P-042's smooth max and min,
 *   radius `toe` and `crest` (m of height), eased toward twice the bank's height there (2hk /
 *   (2h + k)), so the rounding never reaches the road.
 *
 * An old road's earthworks are softer (D-492, D-508): its radii grow by `1 + 2 · age`, its runs by
 * `1 + AGE.run · age`. The settle pass, the vegetation on old banks and the rock's own runs are
 * WP-2.94b's and WP-2.95's.
 *
 * **Before a mouth** (D-572 (f), WP-2.94b) the shape fades to the plain bank: a road's corridor
 * that ends at a tunnel mouth's cone keeps the plain banks (its age's runs too) over the cone and
 * its reach, and takes the shape back over the next `ORGANIC.mouthFade` m, a station ramp in the
 * record (`plainTo`, `plainFrom`), so a portal's seams meet the banks they were fitted to.
 */
import { rng } from '../../core/rng';
import type { WorldSeed } from '../../core/rng';
import { cutRise } from './carving';

/** The organic shape of one operator's shoulder, as its record carries it (stack.ts). */
export interface ShoulderShape {
  /** Smooth-min radius at a cut's crest (m of height). */
  crest: number;
  /** Smooth-max radius at a fill's toe (m of height). */
  toe: number;
  /** The formation's corner rounded over this many m. */
  round: number;
  /** The runs lengthened by 0 to this share along the station, over `runWave` m. */
  runNoise: number;
  runWave: number;
  /** The shoulder's outline pushed out by 0 to this many m, over `warpWave` m. */
  warp: number;
  warpWave: number;
  /** The formation's edge widened by 0 to this many m, over `edgeWave` m. */
  edge: number;
  edgeWave: number;
  /** Phases (cycles) of the runs', the outline's and the edge's waves. */
  phase: readonly [number, number, number];
  /** The runs' lengthening by age (1 + AGE.run · age), already in the operator's runs: the fade
   * before a mouth takes it back out. 1 by default. */
  older?: number;
  /** The shape is plain up to this station and from `plainFrom` on, fading in over
   * `ORGANIC.mouthFade` m beyond each (a mouth's cone at that end, D-572 (f)); none by default. */
  plainTo?: number;
  plainFrom?: number;
}

/** The figures (tuning values; P-042's _Organic forms_, D-572). */
export const ORGANIC = {
  crest: 2,
  toe: 2.5,
  round: 1,
  runNoise: 0.25,
  /** The runs' wavelength is drawn per road between these (m). */
  runWave: [40, 80] as const,
  /** The outline's warp and its wavelength are drawn per road between these (m). */
  warp: [1, 3] as const,
  warpWave: [10, 25] as const,
  edge: 0.3,
  edgeWave: 12,
  /** The outline's warp eases in over this many times its amplitude from the edge. */
  warpRamp: 3,
  /** The second octave's wavelength (a share of the first) and its weight. */
  octave: 0.37,
  octaveWeight: 0.35,
  /** Before a mouth's cone the shape fades to plain over this many m (D-572 (f)). */
  mouthFade: 30,
  /** A station far beyond any road's: no plain end (float32 holds it to the meter). */
  noEnd: 1e7,
} as const;

/** What age does (D-492, D-573): radii × (1 + `radius` · age), runs × (1 + `run` · age). */
export const AGE = {
  radius: 2,
  run: 0.4,
  /** A road's age is drawn per class between these (D-508: great roads old, tracks of any age). */
  byPriority: {
    4: [0.5, 1],
    2: [0.3, 0.9],
    1: [0.2, 0.8],
  } as Readonly<Record<number, readonly [number, number]>>,
  /** Every other class: any age. */
  other: [0, 1] as const,
};

/**
 * The wave both twins evaluate (no `sin`, so float32 and float64 agree to their rounding): a
 * triangle of period 1 through −1 and 1, eased by t · (3 − t²) / 2, smooth (C¹) everywhere.
 */
export function wave(x: number): number {
  const u = x - Math.floor(x);
  const t = 1 - 4 * Math.abs(u - 0.5);
  return t * (1.5 - 0.5 * t * t);
}

/** Two octaves of `wave` at station `s` (m), wavelength `len` (m) and phase `phase` (cycles): ±1. */
export function organicNoise(s: number, len: number, phase: number): number {
  const a = wave(s / len + phase);
  const b = wave(s / (len * ORGANIC.octave) + 3 * phase + 0.5);
  return (1 - ORGANIC.octaveWeight) * a + ORGANIC.octaveWeight * b;
}

/** C¹ rounding of the corner at 0 over `r` m: x²/(2r) below r, x − r/2 beyond. */
export function softCorner(x: number, r: number): number {
  if (!(r > 0)) return x;
  return x < r ? (x * x) / (2 * r) : x - r / 2;
}

/** A road's organic draw: its age and its waves' phases and wavelengths. */
export interface RoadOrganic {
  age: number;
  phase: readonly [number, number, number];
  runWave: number;
  warp: number;
  warpWave: number;
}

/**
 * The organic draw of every link (D-508, D-573): `rng(seed, 'edits').fork('age')`, one sub-stream
 * per link, the age from the link's class (its corridor priority) and the waves' phases and
 * wavelengths. A pure function of the seed, the link and its class.
 */
export function roadOrganic(seed: WorldSeed, link: number, priority: number): RoadOrganic {
  const r = rng(seed, 'edits').fork('age').fork(String(link));
  const [a0, a1] = AGE.byPriority[priority] ?? AGE.other;
  const age = a0 + (a1 - a0) * r.nextFloat();
  const phase = [r.nextFloat(), r.nextFloat(), r.nextFloat()] as const;
  const lerp = (x: readonly [number, number], u: number) => x[0] + (x[1] - x[0]) * u;
  return {
    age,
    phase,
    runWave: lerp(ORGANIC.runWave, r.nextFloat()),
    warp: lerp(ORGANIC.warp, r.nextFloat()),
    warpWave: lerp(ORGANIC.warpWave, r.nextFloat()),
  };
}

/** A road's shoulder shape from its draw: the figures, the radii grown by its age. */
export function shoulderShape(o: RoadOrganic): ShoulderShape {
  const soft = 1 + AGE.radius * o.age;
  return {
    crest: ORGANIC.crest * soft,
    toe: ORGANIC.toe * soft,
    round: ORGANIC.round * soft,
    runNoise: ORGANIC.runNoise,
    runWave: o.runWave,
    warp: o.warp,
    warpWave: o.warpWave,
    edge: ORGANIC.edge,
    edgeWave: ORGANIC.edgeWave,
    phase: o.phase,
    older: 1 + AGE.run * o.age,
  };
}

/** Values of a shape in an operator's record (stack.ts, OP_HEAD): see `shapeRecord`. */
export const SHAPE_WORDS = 16;

/**
 * A shape as its record's values: crest, toe, round, run noise, run wavelength, warp, warp
 * wavelength, edge, edge wavelength, the three phases, the age's run factor, the stations to
 * which and from which it is plain, and the fade's length; all zero for no shape (the run
 * wavelength 0 marks it).
 */
export function shapeRecord(sh: ShoulderShape | undefined): number[] {
  if (!sh) return new Array<number>(SHAPE_WORDS).fill(0);
  return [
    sh.crest,
    sh.toe,
    sh.round,
    sh.runNoise,
    sh.runWave,
    sh.warp,
    sh.warpWave,
    sh.edge,
    sh.edgeWave,
    sh.phase[0],
    sh.phase[1],
    sh.phase[2],
    sh.older ?? 1,
    sh.plainTo ?? -ORGANIC.noEnd,
    sh.plainFrom ?? ORGANIC.noEnd,
    ORGANIC.mouthFade,
  ];
}

/**
 * How much of the shape acts at station `s` from the record at `rec[at]` (D-572 (f)): 0 up to the
 * station `plainTo` and from `plainFrom` on, 1 a fade's length beyond each.
 */
export function shapeAmount(rec: ArrayLike<number>, at: number, s: number): number {
  const fade = rec[at + 15]!;
  return (
    smoothstep(rec[at + 13]!, rec[at + 13]! + fade, s) *
    (1 - smoothstep(rec[at + 14]! - fade, rec[at + 14]!, s))
  );
}

/**
 * The organic target of a profile's shoulder from the shape's record at `rec[at]` (both twins:
 * stack.ts's `targetOf`, gpuEdits.ts's `eTarget`): beyond the widened edge, the bank's offset
 * warped and rounded, the runs varied, the toe and the crest smoothed. `sd` is the signed
 * distance from the formation's edge (m, > 0 beside it), `s` the station, `z` the design, `e` the
 * ground so far, `fill` and `cut` the runs (the age's lengthening in them). Every variation, and
 * the age's runs, scale by `shapeAmount`, so where it is 0 this is the plain bank exactly.
 *
 * With `carve` (the carving's words at the point, carving.ts, WP-2.95a) the banks are the ground's:
 * the fill at its run, the cut through the cover to the rockhead, a berm, the rock face with its
 * benches, the crest rounded by the ground's radius; each blended from the plain bank by the same
 * amount, so the fade before a mouth hands over to the plain bank as before.
 */
export function organicShoulder(
  rec: ArrayLike<number>,
  at: number,
  fill: number,
  cut: number,
  sd: number,
  s: number,
  z: number,
  e: number,
  carve: ArrayLike<number> | null = null,
): number {
  const a = shapeAmount(rec, at, s);
  const x = sd - a * rec[at + 7]! * (0.5 + 0.5 * organicNoise(s, rec[at + 8]!, rec[at + 11]!));
  if (!(x > 0)) return z;
  const warp = a * rec[at + 5]!;
  const w =
    warp *
    (0.5 + 0.5 * organicNoise(s, rec[at + 6]!, rec[at + 10]!)) *
    smoothstep(0, ORGANIC.warpRamp * warp, x);
  const b = softCorner(x - w, a * rec[at + 2]!);
  // The age's runs, taken back out where the shape fades: × (1 + (older − 1) a) / older.
  const older = rec[at + 12]!;
  const n =
    ((1 + (older - 1) * a) / older) *
    (1 + a * rec[at + 3]! * (0.5 + 0.5 * organicNoise(s, rec[at + 4]!, rec[at + 9]!)));
  if (carve) {
    // The plain runs (the operator's, its age taken out) blended toward the ground's; the age
    // and the noise scale them alike: N = n · older.
    const N = n * older;
    const plainFill = fill / older;
    const plainCut = cut / older;
    const fr = plainFill + (carve[2]! - plainFill) * a;
    const rr = plainCut + (carve[0]! - plainCut) * a;
    const cr = plainCut + (carve[1]! - plainCut) * a;
    const down = b / (fr * N);
    const up = cutRise(b / N, e - a * carve[3]! - z, rr, cr, a * carve[4]!, a * carve[5]!);
    const crest = a * rec[at]! * (carve[6]! / ORGANIC.crest);
    return smin(smax(e, z - down, ease(a * rec[at + 1]!, down)), z + up, ease(crest, up));
  }
  const down = b / (fill * n);
  const up = b / (cut * n);
  return smin(smax(e, z - down, ease(a * rec[at + 1]!, down)), z + up, ease(a * rec[at]!, up));
}

/** A smooth radius `k` eased toward a bank `h` m high: 2hk / (2h + k), never more than 2h, so
 * the rounding (at most a quarter of the radius) never reaches halfway to the road. */
function ease(k: number, h: number): number {
  return k > 0 ? (2 * h * k) / (2 * h + k) : 0;
}

function smoothstep(a: number, b: number, x: number): number {
  if (b <= a) return x < a ? 0 : 1;
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function smax(a: number, b: number, k: number): number {
  if (k <= 0) return Math.max(a, b);
  const q = Math.max(k - Math.abs(a - b), 0);
  return Math.max(a, b) + (q * q) / (4 * k);
}

function smin(a: number, b: number, k: number): number {
  return -smax(-a, -b, k);
}

/**
 * How much farther than its plain banks an organic shoulder can reach (m): the runs' share of the
 * bank's width `bank` (m), the edge, the warp, half the corner's rounding and the toe's run.
 */
export function organicReach(sh: ShoulderShape, bank: number, fill: number): number {
  const n = 1 + sh.runNoise;
  return bank * (n - 1) + sh.edge + sh.warp + sh.round / 2 + sh.toe * fill * n;
}

/**
 * The organic road's surface (WP-2.104a, P-043's _Organic roads_, networks/organicRoads.ts):
 * per point of a road's spline, SECTION_WORDS values — the crossfall (m/m, + rising to the
 * left), the crown (m over the edges at the centerline) and the undulation's scale (0 to 1:
 * the pin field and the grade's headroom) — and per operator the undulation's two waves in the
 * target's parameters (`UNDULATION_PARAMS`: per wave its frequency 1/λ (1/m), its phase
 * (cycles) and its amplitude (m)). Both twins evaluate them by these functions (stack.ts's
 * `targetOf`, gpuEdits.ts's `eTarget`).
 */
export const SECTION_WORDS = 3;
/** The undulation's waves in a profile target's parameters (OP_PARAMS): 1/λ, phase, amplitude. */
export const UNDULATION_WAVES = 2;
export const UNDULATION_PARAMS = 3 * UNDULATION_WAVES;
/** `wave`'s steepest slope and sharpest curvature per unit amplitude and frequency. */
export const WAVE_SLOPE = 6;
export const WAVE_CURVE = 48;

/** The undulation (m) at station `s` from the waves at `p[at]` (UNDULATION_PARAMS values). */
export function undulationAt(p: ArrayLike<number>, at: number, s: number): number {
  let u = 0;
  for (let j = 0; j < UNDULATION_WAVES; j++) {
    const a = p[at + 3 * j + 2]!;
    if (a !== 0) u += a * wave(s * p[at + 3 * j]! + p[at + 3 * j + 1]!);
  }
  return u;
}

/**
 * The section's lift (m) over the design at the signed offset `x` (m, + left) across a formation
 * of half-width `hw`: the crossfall `c` times the offset held to the formation, and the crown, the
 * edges `k` below the centerline as a parabola (and `k` below past them): the centerline keeps
 * the design, so the crown's fade at a pin adds nothing to the road's grade.
 */
export function sectionLift(x: number, hw: number, c: number, k: number): number {
  const xc = Math.max(-hw, Math.min(hw, x));
  const q = hw > 0 ? xc / hw : 0;
  return c * xc - k * q * q;
}
