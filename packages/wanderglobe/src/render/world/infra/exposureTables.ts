/**
 * The banks' exposure in the road tables (WP-2.95b, D-589 (c)): the terrain's fragment stage
 * sits on WebGPU's eight storage buffers, so the exposure rides in the roads' segment buffer
 * after the roads' own segments — per fine road segment EXPOSURE_SEGMENT_WORDS values (six vec4),
 * then the corridors' records (six vec4 each; world/edits/exposure.ts). No list names them, so
 * no loop over the segments reaches them; the openings and the paths that `TunnelTables` and
 * `PathTables` append come after, their ids past the block, as before.
 *
 * `EXPOSURE_SHOULDER` is the WGSL twin of organic.ts's `organicShoulder` with the carving's
 * words as values (gpuEdits.ts's `eOrganic` reads them from the job's buffer instead), for the
 * shading's `RoadShading.exposure`.
 */
import { wgslFn } from 'three/tsl';
import type { RiverRange, RiverTables } from '../../common/water/riverTables';
import type { TileKey } from '../../../core/tiles';
import { CARVE_WGSL } from '../../../world/edits/carving';
import { ORGANIC } from '../../../world/edits/organic';
import {
  EXPOSURE,
  EXPOSURE_RECORD_WORDS,
  EXPOSURE_SEGMENT_WORDS,
} from '../../../world/edits/exposure';
import type { SegmentBuffers } from './tunnelTables';

/** Where the exposure block lies in the segment buffer (vec4 indices) and how far it reaches. */
export interface ExposureLayout {
  /** The first fine road segment's six vec4. */
  segAt: number;
  /** The first corridor record's six vec4. */
  recAt: number;
  /** Road segments with a block: ids below this. */
  fine: number;
}

/** The road tables with the exposure block after their segments. */
export class ExposedRoads implements SegmentBuffers {
  readonly segments: Float32Array;
  readonly lists: Uint32Array;
  readonly layout: ExposureLayout;

  constructor(
    private readonly roads: RiverTables,
    exposure: { segments: Float32Array; records: Float32Array },
  ) {
    const base = roads.segments;
    const fine = exposure.segments.length / EXPOSURE_SEGMENT_WORDS;
    this.segments = new Float32Array(
      base.length + exposure.segments.length + exposure.records.length,
    );
    this.segments.set(base);
    this.segments.set(exposure.segments, base.length);
    this.segments.set(exposure.records, base.length + exposure.segments.length);
    this.lists = roads.lists;
    this.layout = {
      segAt: base.length / 4,
      recAt: (base.length + exposure.segments.length) / 4,
      fine,
    };
    // Whole segments of two vec4, so the ids that follow stay whole.
    if (EXPOSURE_SEGMENT_WORDS % 8 !== 0 || EXPOSURE_RECORD_WORDS % 8 !== 0)
      throw new Error('exposure: blocks must be whole segments');
  }

  rangeFor(t: TileKey): RiverRange {
    return this.roads.rangeFor(t);
  }
}

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));

const smooth = wgslFn(/* wgsl */ `
fn exSmooth(a: f32, b: f32, x: f32) -> f32 {
  if (b <= a) { return select(1.0, 0.0, x < a); }
  let t = clamp((x - a) / (b - a), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}`);
const smax = wgslFn(/* wgsl */ `
fn exSmax(a: f32, b: f32, k: f32) -> f32 {
  if (k <= 0.0) { return max(a, b); }
  let q = max(k - abs(a - b), 0.0);
  return max(a, b) + q * q / (4.0 * k);
}`);
const wave = wgslFn(/* wgsl */ `
fn exWave(x: f32) -> f32 {
  let t = 1.0 - 4.0 * abs(x - floor(x) - 0.5);
  return t * (1.5 - 0.5 * t * t);
}`);
const noise = wgslFn(
  /* wgsl */ `
fn exNoise(s: f32, len: f32, phase: f32) -> f32 {
  return ${f(1 - ORGANIC.octaveWeight)} * exWave(s / len + phase) +
    ${f(ORGANIC.octaveWeight)} * exWave(s / (len * ${f(ORGANIC.octave)}) + 3.0 * phase + 0.5);
}`,
  [wave] as never,
);
const ease = wgslFn(/* wgsl */ `
fn exEase(k: f32, h: f32) -> f32 {
  if (!(k > 0.0)) { return 0.0; }
  return 2.0 * h * k / (2.0 * h + k);
}`);
const soft = wgslFn(/* wgsl */ `
fn exSoft(x: f32, r: f32) -> f32 {
  if (!(r > 0.0)) { return x; }
  if (x < r) { return x * x / (2.0 * r); }
  return x - r / 2.0;
}`);
// carving.ts's three functions, each its own include.
const [riseCode, inverseCode, cutCode] = CARVE_WGSL.split(/(?=^fn )/m)
  .map((c) => c.trim())
  .filter((c) => c.startsWith('fn '));
const rockRise = wgslFn(riseCode!);
const rockRiseInverse = wgslFn(inverseCode!);
const cutRise = wgslFn(cutCode!, [rockRise, rockRiseInverse] as never);

/**
 * organic.ts's `organicShoulder`: the shape's record in s0..s3 (crest, toe, round, run noise;
 * run wave, warp, warp wave, edge; edge wave, three phases; the age's run factor, the plain
 * ends, the fade), the runs (the age's in them), the signed distance from the formation's edge,
 * the station, the design, the ground so far, and the carving (c0: rock run, cover run, fill run,
 * rockhead; c1: berm, bench, crest) where `carved` > 0.
 */
export const EXPOSURE_SHOULDER = wgslFn(
  /* wgsl */ `
fn exShoulder(s0: vec4f, s1: vec4f, s2: vec4f, s3: vec4f, fill: f32, cut: f32, sd: f32, s: f32, z: f32, e: f32, carved: f32, c0: vec4f, c1: vec4f) -> f32 {
  let k = exSmooth(s3.y, s3.y + s3.w, s) * (1.0 - exSmooth(s3.z - s3.w, s3.z, s));
  let x = sd - k * s1.w * (0.5 + 0.5 * exNoise(s, s2.x, s2.w));
  if (!(x > 0.0)) { return z; }
  let warp = k * s1.y;
  let w = warp * (0.5 + 0.5 * exNoise(s, s1.z, s2.z)) * exSmooth(0.0, ${f(ORGANIC.warpRamp)} * warp, x);
  let b = exSoft(x - w, k * s0.z);
  let older = s3.x;
  let n = ((1.0 + (older - 1.0) * k) / older) * (1.0 + k * s0.w * (0.5 + 0.5 * exNoise(s, s1.x, s2.y)));
  if (carved > 0.0) {
    let N = n * older;
    let pf = fill / older;
    let pc = cut / older;
    let fr = pf + (c0.z - pf) * k;
    let rr = pc + (c0.x - pc) * k;
    let cr = pc + (c0.y - pc) * k;
    let cdown = b / (fr * N);
    let cup = eCutRise(b / N, e - k * c0.w - z, rr, cr, k * c1.x, k * c1.y);
    let crest = k * s0.x * (c1.z / ${f(ORGANIC.crest)});
    let clo = exSmax(e, z - cdown, exEase(k * s0.y, cdown));
    return -exSmax(-clo, -(z + cup), exEase(crest, cup));
  }
  let down = b / (fill * n);
  let up = b / (cut * n);
  let lo = exSmax(e, z - down, exEase(k * s0.y, down));
  return -exSmax(-lo, -(z + up), exEase(k * s0.x, up));
}`,
  [smooth, smax, noise, ease, soft, cutRise] as never,
);

/**
 * The ground's cross slope beside the road (D-590), the twin of exposure.ts's `crossSlope` with
 * the bank's height `exShoulder` under the plane through the centerline's ground `g`: the `k`
 * whose plane makes the bank's height at `sd` the drawn height `h`, nearest zero, a margin on
 * where the face does not move with the ground; off a cut through a cover, the drawn height a
 * margin on. `hw` is the corridor's half-width.
 */
export const EXPOSURE_CROSS = wgslFn(
  /* wgsl */ `
fn exCross(s0: vec4f, s1: vec4f, s2: vec4f, s3: vec4f, fill: f32, cut: f32, sd: f32, s: f32, z: f32, g: f32, carved: f32, c0: vec4f, c1: vec4f, hw: f32, h: f32) -> f32 {
  let x = sd + hw;
  if (!(carved > 0.0 && c0.w > 0.0 && h > z)) {
    let e = select(min(g, h - ${f(EXPOSURE.margin)}), max(g, h + ${f(EXPOSURE.margin)}), h > z);
    return (e - g) / max(x, 1e-3);
  }
  let tol = ${f(EXPOSURE.tolerance)};
  let f0 = exShoulder(s0, s1, s2, s3, fill, cut, sd, s, z, g, carved, c0, c1) - h;
  if (abs(f0) <= tol || x <= 0.0) { return 0.0; }
  let up = f0 < 0.0;
  var a = select(-${f(EXPOSURE.slopeSpan)}, 0.0, up);
  var b = select(0.0, ${f(EXPOSURE.slopeSpan)}, up);
  for (var i = 0; i < ${EXPOSURE.steps}; i++) {
    let m = 0.5 * (a + b);
    let v = exShoulder(s0, s1, s2, s3, fill, cut, sd, s, z, g + m * x, carved, c0, c1) - h;
    let toB = select(v > tol, v >= -tol, up);
    if (toB) { b = m; } else { a = m; }
  }
  let k = select(a, b, up);
  let k2 = k + select(-${f(EXPOSURE.margin)}, ${f(EXPOSURE.margin)}, up) / x;
  let v2 = exShoulder(s0, s1, s2, s3, fill, cut, sd, s, z, g + k2 * x, carved, c0, c1) - h;
  return select(k, k2, abs(v2) <= tol);
}`,
  [EXPOSURE_SHOULDER] as never,
);
