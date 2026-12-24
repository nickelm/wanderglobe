/**
 * Relief at 50 to 500 m (WP-2.62, P-039 section 2, D-310): the tile kernel's band-pass gain and
 * the spurs and hollows along the fall line, as WGSL for the kernel (`microReliefWgsl`) and as
 * their CPU twin (the functions below), which the GPU self-tests hold to the kernel's.
 *
 * - **The band-pass gain.** `h' = h + g · (h − G_σ ∗ h)` on the level-6 data, before the edits
 *   and the channels. The kernel builds its relief from components of known wavelength (the
 *   detail octaves, the gullies, the hill country's nooks and dells), so the residual of a
 *   Gaussian of width σ is taken per component: one of wavelength λ is multiplied by
 *   `1 + g · (1 − exp(−2π²σ²/λ²))`, the Gaussian's complement at its frequency (`microBand`).
 *   Every form keeps its cause; the forms below about 2πσ stand out. The hill country's swells,
 *   knolls and drumlins are left as they are (the knolls and drumlins become stamps, WP-2.63).
 * - **The gain** `g` comes from the ground (`microGain`): from `gain[0]` on hard rock in a dry
 *   climate to `gain[1]` on soft rock in a wet one, the two read from the landform masks
 *   (hardness, aridity), as erosion dissects soft, wet ground finest. None in the mountains,
 *   which have their own octaves, and fading on steep ground (`gainSlope`), so the slopes stay
 *   under 45°.
 * - **Spurs and hollows** (`microHollows`): hillsides are dissected into shallow hollows and
 *   convex spurs running down the fall line. Waves across the slope, on a jittered lattice of
 *   `hollowLattice` m, each with its own wavelength from `hollowWavelength` and a compact window
 *   (so the 27 lattice points around a sample hold every point that reaches it, and the field is
 *   continuous); a window spans about two wavelengths along the slope, so a hollow runs about
 *   four times longer than it is wide. Their depth (`hollowDepth`) grows from `hollowDepth[0]`
 *   on hard rock in a dry climate to `hollowDepth[1]` on soft rock in a wet one, comes in with
 *   the slope (`hollowSlope`: no fall line, no hollow) and is held so the hollows' own slope
 *   leaves the ground under `slopeLimit` (`hollowSlopeRoom`).
 *
 * The kernel calms both where the hill country is calm (rivers and their floodplains, lakes,
 * coasts, the lowest ground), in the settlements' folds and on lake beds; the road corridors and
 * the river channels are cut after it (Rule 12). `microRelief` 0 in TILE_SYNTH_TUNING draws
 * generator 20's tiles bit for bit.
 */
import * as exact from '../../core/exact';

/** WGSL's smoothstep. */
function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

export const MICRO_RELIEF = {
  /** σ (m) of the Gaussian whose residual the gain amplifies. */
  sigma: 150,
  /** The gain on hard, dry ground and on soft, wet ground. */
  gain: [0.4, 1.2] as [number, number],
  /** Global slopes (m/m) over which the gain fades out. */
  gainSlope: [0.45, 0.8] as [number, number],
  /** Hardness (landform mask) over which rock counts from soft to hard. */
  hardness: [0.3, 0.7] as [number, number],
  /** Aridity (landform mask) over which the climate counts from wet to dry. */
  aridity: [0.15, 0.7] as [number, number],
  /** Lattice spacing of the hollows' waves (m): about a hollow's length. */
  hollowLattice: 480,
  /** Range of the hollows' wavelength across the slope (m), one per lattice point. */
  hollowWavelength: [190, 300] as [number, number],
  /** Depth (m, crest to hollow at full wave) on hard, dry ground and on soft, wet ground. */
  hollowDepth: [3, 15] as [number, number],
  /** Slopes (m/m) of the fall line over which the hollows come in. */
  hollowSlope: [0.01, 0.06] as [number, number],
  /** The steepest slope (m/m) the hollows may leave: 45° less a margin for the detail. */
  slopeLimit: 0.9,
  /** Wavelengths (m) of the gullies whose gradient joins the fall line: the coarser octaves. */
  fallWavelength: 500,
  /** Step (m) of the finite differences of the hill country's swells for the fall line. */
  fallStep: 100,
  /** The kernel's octave resolution: an octave fades out between these samples per wavelength. */
  resolve: [2.5, 4] as [number, number],
};

export type MicroReliefTuning = typeof MICRO_RELIEF;

/** The Gaussian's complement at wavelength `lambda` (m): 0 for long waves, 1 for short ones. */
export function microBand(lambda: number, t: MicroReliefTuning = MICRO_RELIEF): number {
  const k = (Math.PI * t.sigma) / lambda;
  return 1 - exact.exp(-2 * k * k);
}

/** How soft and how wet the ground is (0..1 each), from the landform masks. */
function softWet(aridity: number, hardness: number, t: MicroReliefTuning): number {
  const soft = 1 - smoothstep(t.hardness[0], t.hardness[1], hardness);
  const wet = 1 - smoothstep(t.aridity[0], t.aridity[1], aridity);
  return 0.5 * soft + 0.5 * wet;
}

/**
 * The band-pass gain `g` of the ground (before the kernel's calm): from the rock's hardness and
 * the climate's aridity (landform masks), none in the mountains (`mountain` 1) and fading on
 * steep ground (`slope`, m/m).
 */
export function microGain(
  aridity: number,
  hardness: number,
  mountain: number,
  slope: number,
  t: MicroReliefTuning = MICRO_RELIEF,
): number {
  const g = t.gain[0] + (t.gain[1] - t.gain[0]) * softWet(aridity, hardness, t);
  return g * (1 - mountain) * (1 - smoothstep(t.gainSlope[0], t.gainSlope[1], slope));
}

/**
 * The hollows' depth (m) on ground of this hardness and aridity whose fall line has slope
 * `slope` (m/m): none on level ground, held so the ground stays under `slopeLimit`.
 */
export function hollowDepth(
  aridity: number,
  hardness: number,
  slope: number,
  t: MicroReliefTuning = MICRO_RELIEF,
): number {
  const depth =
    (t.hollowDepth[0] + (t.hollowDepth[1] - t.hollowDepth[0]) * softWet(aridity, hardness, t)) *
    smoothstep(t.hollowSlope[0], t.hollowSlope[1], slope);
  // A wave of depth D and wavelength λ is at most πD/λ steep (D crest to hollow).
  const room = (Math.max(0, t.slopeLimit - slope) * t.hollowWavelength[0]) / Math.PI;
  return Math.min(depth, room);
}

const F = Math.fround;

/** The kernel's `pcg3` hash on three u32. */
export function pcg3(a: number, b: number, c: number): [number, number, number] {
  let x = (Math.imul(a, 1664525) + 1013904223) >>> 0;
  let y = (Math.imul(b, 1664525) + 1013904223) >>> 0;
  let z = (Math.imul(c, 1664525) + 1013904223) >>> 0;
  x = (x + Math.imul(y, z)) >>> 0;
  y = (y + Math.imul(z, x)) >>> 0;
  z = (z + Math.imul(x, y)) >>> 0;
  x = (x ^ (x >>> 16)) >>> 0;
  y = (y ^ (y >>> 16)) >>> 0;
  z = (z ^ (z >>> 16)) >>> 0;
  x = (x + Math.imul(y, z)) >>> 0;
  y = (y + Math.imul(z, x)) >>> 0;
  z = (z + Math.imul(x, y)) >>> 0;
  return [x, y, z];
}

/** The hollows' lattice salt. */
const SALT = [0x3c6e, 0x91b3, 0x2f57];

type V3 =
  | readonly [number, number, number]
  | { readonly x: number; readonly y: number; readonly z: number };
const xyz = (v: V3): [number, number, number] =>
  Array.isArray(v)
    ? [v[0]!, v[1]!, v[2]!]
    : [(v as { x: number }).x, (v as { y: number }).y, (v as { z: number }).z];

/**
 * The spurs and hollows at the unit direction `d` (m, mean zero, ±`depth` at a full wave): waves
 * across the fall line `fall` (a tangent vector, any length) on a jittered lattice, each point's
 * wave with its own wavelength, faded where a tile of this sample spacing (m) cannot draw it.
 * `R` is the planet's radius (m). The lattice coordinate is taken in float32, as the kernel
 * takes it, so both pick the same cells.
 */
export function microHollows(
  d: V3,
  fall: V3,
  depth: number,
  spacing: number,
  R: number,
  t: MicroReliefTuning = MICRO_RELIEF,
): number {
  const [dx, dy, dz] = xyz(d);
  const [fx, fy, fz] = xyz(fall);
  const s = exact.hypot(fx, fy, fz);
  if (s < 1e-5 || depth <= 0) return 0;
  // Across the slope: d × fall, normalized.
  let ax = dy * fz - dz * fy;
  let ay = dz * fx - dx * fz;
  let az = dx * fy - dy * fx;
  const al = exact.hypot(ax, ay, az);
  if (al < 1e-12) return 0;
  ax /= al;
  ay /= al;
  az /= al;
  const k = F(R / t.hollowLattice);
  const qx = F(F(dx) * k);
  const qy = F(F(dy) * k);
  const qz = F(F(dz) * k);
  const cx = Math.floor(qx);
  const cy = Math.floor(qy);
  const cz = Math.floor(qz);
  const [l0, l1] = t.hollowWavelength;
  let sum = 0;
  let wsum = 0;
  for (let n = 0; n < 27; n++) {
    const ix = cx + (n % 3) - 1;
    const iy = cy + (Math.floor(n / 3) % 3) - 1;
    const iz = cz + Math.floor(n / 9) - 1;
    const [hx, hy, hz] = pcg3(
      ((ix | 0) + SALT[0]!) >>> 0,
      ((iy | 0) + SALT[1]!) >>> 0,
      ((iz | 0) + SALT[2]!) >>> 0,
    );
    const ex = qx - (ix + (hx & 0xffff) / 65535);
    const ey = qy - (iy + (hy & 0xffff) / 65535);
    const ez = qz - (iz + (hz & 0xffff) / 65535);
    const r2 = ex * ex + ey * ey + ez * ez;
    if (r2 >= 1) continue;
    const u = 1 - r2;
    const w = u * u * u;
    const lambda = l0 + ((l1 - l0) * (hz >>> 16)) / 65535;
    const res = smoothstep(t.resolve[0], t.resolve[1] + 1e-6, lambda / spacing);
    const phase = ((2 * Math.PI * t.hollowLattice) / lambda) * (ex * ax + ey * ay + ez * az);
    sum += w * res * exact.cos(phase);
    wsum += w;
  }
  return (depth * sum) / Math.max(wsum, 0.3);
}

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));

/**
 * WGSL for the kernel: `microBand(lambda)`, `microGain(aridity, hardness, mountain, slope)`,
 * `hollowDepth(aridity, hardness, slope)` and `microHollows(d, fall, depth, spacing)`, with the
 * planet's radius `R` built in. Self-contained (its own hash).
 */
export function microReliefWgsl(R: number, t: MicroReliefTuning = MICRO_RELIEF): string {
  const [l0, l1] = t.hollowWavelength;
  return /* wgsl */ `
fn mrHash(v0: vec3u) -> vec3u {
  var v = v0 * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> vec3u(16u);
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}

// The Gaussian's complement at wavelength lambda (m): the band-pass gain's share there.
fn microBand(lambda: f32) -> f32 {
  let k = ${f(Math.PI * t.sigma)} / lambda;
  return 1.0 - exp(-2.0 * k * k);
}

fn mrSoftWet(aridity: f32, hardness: f32) -> f32 {
  let soft = 1.0 - smoothstep(${f(t.hardness[0])}, ${f(t.hardness[1])}, hardness);
  let wet = 1.0 - smoothstep(${f(t.aridity[0])}, ${f(t.aridity[1])}, aridity);
  return 0.5 * soft + 0.5 * wet;
}

fn microGain(aridity: f32, hardness: f32, mountain: f32, slope: f32) -> f32 {
  let g = ${f(t.gain[0])} + ${f(t.gain[1] - t.gain[0])} * mrSoftWet(aridity, hardness);
  return g * (1.0 - mountain) * (1.0 - smoothstep(${f(t.gainSlope[0])}, ${f(t.gainSlope[1])}, slope));
}

fn hollowDepth(aridity: f32, hardness: f32, slope: f32) -> f32 {
  let depth = (${f(t.hollowDepth[0])} + ${f(t.hollowDepth[1] - t.hollowDepth[0])} * mrSoftWet(aridity, hardness))
    * smoothstep(${f(t.hollowSlope[0])}, ${f(t.hollowSlope[1])}, slope);
  let room = max(0.0, ${f(t.slopeLimit)} - slope) * ${f(t.hollowWavelength[0] / Math.PI)};
  return min(depth, room);
}

// Spurs and hollows along the fall line: waves across it on a jittered lattice, each point's
// with its own wavelength, in a compact window (microRelief.ts).
fn microHollows(d: vec3f, fall: vec3f, depth: f32, spacing: f32) -> f32 {
  let s = length(fall);
  if (s < 1e-5 || depth <= 0.0) { return 0.0; }
  let ac = cross(d, fall);
  let al = length(ac);
  if (al < 1e-12) { return 0.0; }
  let across = ac / al;
  let q = d * ${f(Math.fround(R / t.hollowLattice))};
  let cell = floor(q);
  var sum = 0.0;
  var wsum = 0.0;
  for (var k = 0; k < 27; k++) {
    let o = vec3f(f32(k % 3 - 1), f32((k / 3) % 3 - 1), f32(k / 9 - 1));
    let lc = cell + o;
    let h = mrHash(bitcast<vec3u>(vec3i(lc)) + vec3u(${SALT[0]}u, ${SALT[1]}u, ${SALT[2]}u));
    let e = q - (lc + vec3f(h & vec3u(0xffffu)) / 65535.0);
    let r2 = dot(e, e);
    if (r2 >= 1.0) { continue; }
    let u = 1.0 - r2;
    let w = u * u * u;
    let lambda = ${f(l0)} + ${f(l1 - l0)} * f32(h.z >> 16u) / 65535.0;
    let res = smoothstep(${f(t.resolve[0])}, ${f(t.resolve[1] + 1e-6)}, lambda / spacing);
    sum += w * res * cos(${f(2 * Math.PI * t.hollowLattice)} / lambda * dot(e, across));
    wsum += w;
  }
  return depth * sum / max(wsum, 0.3);
}
`;
}
