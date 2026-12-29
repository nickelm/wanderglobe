/**
 * The snow line's and the tree line's shape (WP-2.80, D-370 to D-372): how far a place's
 * exposure and a low-frequency noise move both lines, one function for every distance and every
 * consumer, so the far line follows the terrain instead of a contour and nothing changes where a
 * nearer level of detail takes over.
 *
 * Both lines follow temperature by altitude (the snow where the surface temperature falls
 * under 0 °C, `LandShading.snowSmooth`; the tree line where the warmest month falls under
 * 10 °C, forest.ts). This module gives the shift of a place's temperature, in °C, that each
 * reads on top (a line moves by the shift over the lapse rate, 154 m per °C):
 *
 * - **Exposure.** A slope facing the sun's side takes more sun and is warmer, one facing away is
 *   colder: `exposureC` at full, growing with the slope's steepness (`exposureSlope`, m/m). The
 *   sun's side is the equator's at middle and high latitudes and turns to the east toward the
 *   equator (`exposureLat`, |sin|), where the sun stands high at noon and clear mornings warm
 *   the east-facing slopes. The aspect is the downhill direction of the surface's gradient.
 *   The snow reads the drawn surface's gradient (as its steepness), so a gully's pole-facing
 *   wall holds snow lower; the tree line the global slope's in the tile kernel (the finer
 *   octaves' gradient differs between tile levels and would square the forest at a tile's
 *   border), so it follows a range's faces, not each gully's walls.
 * - **Noise.** Value noise on the sea-level sphere of `noise` cells (m), at most `noiseC` °C
 *   either way: the line rises and falls by a few hundred meters along a range, over kilometers.
 *   Its lattice hash is the canopy's (`cellHash`, canopy.ts), seeded by the world's canopy seed
 *   and `SEED_SNOW_LINE`, so the GPU (TSL in the renderer, WGSL in the tile kernel) and the CPU
 *   (`snowDepthAt`, the cameras' clearance) agree bit for bit on the lattice.
 *
 * The tree line takes the same shift scaled by `TREE_LINE.share`, and thins over a wider band
 * (`TREE_LINE.band` m) ragged by a finer noise (`TREE_LINE.rag`), so the forest gives way in
 * scattered, shrinking stands (krummholz) rather than at a contour. The tile kernel adds the
 * prevailing wind's shelter to its flank shift (`treeLineShelter`, WP-2.108, D-559): the line
 * creeps up the lee flank and drops on the windward one. Biome stays the climate's
 * (Rule 13): the shift is the climate's own variation with exposure, and no landform reads it.
 */
import * as exact from '../core/exact';
import { cellHash, hashBits } from './canopy';
import { LAPSE_RATE } from './climate';

/** The snow line's shape: exposure and noise, as shifts of the temperature (°C). */
export const SNOW_LINE = {
  /** Value noise octaves: cells (m) and weights. */
  noise: [
    { cell: 7000, weight: 0.6 },
    { cell: 2500, weight: 0.4 },
  ],
  /** °C at the noise's extremes (its sum normalized to −1..1): ±920 m, about ±300 m typically. */
  noiseC: 11,
  /** °C at full exposure: a steep slope facing the sun warmer, one facing away colder (±620 m). */
  exposureC: 5,
  /** The slope's steepness (m/m) over which exposure grows from none to full. */
  exposureSlope: [0.05, 0.5],
  /**
   * |sin latitude| over which the sunny direction turns from the east (the tropics) to the
   * equator (about 3° to 20°).
   */
  exposureLat: [0.05, 0.35],
} as const;

/** The tree line's shape on top of the snow line's shift (WP-2.80, D-371). */
export const TREE_LINE = {
  /** The share of the snow line's shift (°C) the tree line takes. */
  share: 0.4,
  /** The band (physical m) over which the forest thins round its line, each way. */
  band: 90,
  /** A finer noise that rags the line (cell m, m at most either way). */
  rag: { cell: 260, meters: 70 },
  /**
   * Where the line takes its shape (WP-2.80 follow-up, 2026-12-08): the global slope (m/m) and
   * the tectonic uplift (reference m, the kernel's `mountain` measure) over which it grows from
   * none to full. Elsewhere the line keeps the level contour and band of before. Where a cold
   * climate brings the line down into rolling lowland (seed 1983's walk and saga paths, at 57°
   * and 60° S: slopes under 0.2, uplift under 500 m), a shift of a hundred meters moved the
   * forest's edge by kilometers; the shape belongs on a mountain's flanks.
   */
  slope: [0.1, 0.25],
  uplift: [500, 1000],
  /**
   * The wind's shelter (WP-2.108, D-559), in meters of Earth-like elevation at full
   * alignment on a wind past the second speed: the line creeps up a lee flank, which the
   * prevailing wind crosses over and descends — a range's inner, sheltered country, as
   * the Alps' inner valleys — and drops on the flank that faces the wind, whose trees
   * the wind batters and whose snow lies late. It grows with the wind's speed over the
   * first speed to the second, in the climate stage's prevailing-wind field's own
   * relative scale (`prevailingWind`: its belts run 0.5 to 1, the calms between them
   * near 0; 0.15 and 0.7 read as about 1.5 and 7 m/s), and rides the same slope and
   * uplift ramps, and the floor's compression, as the sun's exposure.
   */
  wind: { meters: 240, speed: [0.15, 0.7] },
  /**
   * The subalpine thinning (WP-2.108, D-559): how far below the line (physical m) the
   * forest keeps thinning from its full base, where the band above ends it. Real
   * subalpine country opens over a few hundred meters — larch and stone-pine parkland,
   * scattered stands on the way to the krummholz — rather than holding its base to a
   * narrow band and stopping dead. On gentle or low ground the line keeps the narrow
   * contour band of before, as with the rest of the shape.
   */
  thinning: 250,
} as const;

/**
 * How much of its shape the tree line takes (0..1) on ground of a global slope (m/m) and a
 * tectonic uplift (reference m): 1 on a mountain's flanks, 0 on gentle or low ground, where the
 * line is the level contour as before WP-2.80.
 */
export function treeLineShape(slope: number, uplift: number): number {
  return (
    smooth(TREE_LINE.slope[0], TREE_LINE.slope[1], slope) *
    smooth(TREE_LINE.uplift[0], TREE_LINE.uplift[1], uplift)
  );
}

/** The snow line's lattice seed, XORed with the world's canopy seed (canopy.ts). */
export const SEED_SNOW_LINE = 0x3a8c51;
/** The tree line's rag's lattice seed. */
export const SEED_TREE_RAG = 0x4e2d17;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Value noise in [−1, 1] on a lattice of `cell` m (as `canopyLumpAt`). */
function valueNoise(x: number, y: number, z: number, cell: number, seed: number): number {
  const qx = x / cell;
  const qy = y / cell;
  const qz = z / cell;
  const ix = Math.floor(qx);
  const iy = Math.floor(qy);
  const iz = Math.floor(qz);
  const s = (t: number) => t * t * (3 - 2 * t);
  const ux = s(qx - ix);
  const uy = s(qy - iy);
  const uz = s(qz - iz);
  const at = (dx: number, dy: number, dz: number) =>
    hashBits(cellHash(ix + dx, iy + dy, iz + dz, seed), 0);
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const x0 = lerp(lerp(at(0, 0, 0), at(1, 0, 0), ux), lerp(at(0, 1, 0), at(1, 1, 0), ux), uy);
  const x1 = lerp(lerp(at(0, 0, 1), at(1, 0, 1), ux), lerp(at(0, 1, 1), at(1, 1, 1), ux), uy);
  return lerp(x0, x1, uz) * 2 - 1;
}

/** The snow line's noise, −1..1, at a point on the sea-level sphere (m). */
export function snowLineNoise(x: number, y: number, z: number, canopySeed: number): number {
  let n = 0;
  let total = 0;
  SNOW_LINE.noise.forEach((o, k) => {
    n += o.weight * valueNoise(x, y, z, o.cell, (canopySeed ^ (SEED_SNOW_LINE + k)) >>> 0);
    total += o.weight;
  });
  return n / total;
}

/**
 * How a slope faces, −1 to 1, 0 on level ground: `up` the unit radial direction, `g` the
 * surface's gradient (m/m). The sunny direction is the equator's at middle and high latitudes
 * and turns to the east toward the equator (`exposureLat`), where the sun stands high at noon
 * and the clear mornings warm the east-facing slopes; the sum grows with steepness.
 */
export function snowLineExposure(
  up: readonly [number, number, number],
  g: readonly [number, number, number],
): number {
  // The gradient across the ground.
  const gu = g[0] * up[0] + g[1] * up[1] + g[2] * up[2];
  const gx = g[0] - up[0] * gu;
  const gy = g[1] - up[1] * gu;
  const gz = g[2] - up[2] * gu;
  const s = exact.hypot(gx, gy, gz);
  if (s < 1e-9) return 0;
  // Toward the equator across the ground: the north tangent, turned south in the north.
  const nx = -up[0] * up[1];
  const ny = 1 - up[1] * up[1];
  const nz = -up[2] * up[1];
  const nl = Math.max(exact.hypot(nx, ny, nz), 1e-9);
  const toward = up[1] < 0 ? 1 / nl : -1 / nl;
  // East across the ground.
  const el = Math.max(exact.hypot(up[2], up[0]), 1e-9);
  const w = smooth(SNOW_LINE.exposureLat[0], SNOW_LINE.exposureLat[1], Math.abs(up[1]));
  let sx = w * nx * toward + ((1 - w) * up[2]) / el;
  let sy = w * ny * toward;
  let sz = w * nz * toward - ((1 - w) * up[0]) / el;
  const sl = Math.max(exact.hypot(sx, sy, sz), 1e-9);
  sx /= sl;
  sy /= sl;
  sz /= sl;
  // Downhill (−g) against it.
  const facing = -(gx * sx + gy * sy + gz * sz) / s;
  return facing * smooth(SNOW_LINE.exposureSlope[0], SNOW_LINE.exposureSlope[1], s);
}

/**
 * The shift of a place's temperature for the snow line (°C): its exposure and its noise. `p`
 * the point on the sea-level sphere (m), `up` the unit radial direction, `g` the surface's
 * gradient (m/m).
 */
export function snowLineShift(
  p: readonly [number, number, number],
  up: readonly [number, number, number],
  g: readonly [number, number, number],
  canopySeed: number,
): number {
  return (
    SNOW_LINE.exposureC * snowLineExposure(up, g) +
    SNOW_LINE.noiseC * snowLineNoise(p[0], p[1], p[2], canopySeed)
  );
}

/**
 * The wind's share of the tree line's shift (physical m) at a place (WP-2.108, D-559):
 * the prevailing surface wind's east and north components in the local frame, in the
 * climate stage's prevailing-wind field's own relative scale (0..1), and the surface's
 * gradient (m/m) as `snowLineExposure` reads it. Positive on a lee flank, which the
 * wind crosses over and descends — the sheltered inner country, where the line stands
 * higher — and negative on a windward flank, whose face the wind blows up and whose
 * line drops. It grows with the wind's speed (`TREE_LINE.wind.speed`); a calm leaves
 * the line where the sun alone puts it.
 */
export function treeLineShelter(
  up: readonly [number, number, number],
  g: readonly [number, number, number],
  windEast: number,
  windNorth: number,
): number {
  // The gradient across the ground.
  const gu = g[0] * up[0] + g[1] * up[1] + g[2] * up[2];
  const gx = g[0] - up[0] * gu;
  const gy = g[1] - up[1] * gu;
  const gz = g[2] - up[2] * gu;
  const s = exact.hypot(gx, gy, gz);
  if (s < 1e-9) return 0;
  // The wind across the ground, from its east and north components in the local frame
  // (the east tangent, the north tangent — toward the pole, not the equator).
  const el = Math.max(exact.hypot(up[2], up[0]), 1e-9);
  const nl = Math.max(exact.hypot(-up[0] * up[1], 1 - up[1] * up[1], -up[2] * up[1]), 1e-9);
  const wx = (windEast * up[2]) / el + (windNorth * -up[0] * up[1]) / nl;
  const wy = (windNorth * (1 - up[1] * up[1])) / nl;
  const wz = (windEast * -up[0]) / el + (windNorth * -up[2] * up[1]) / nl;
  const speed = exact.hypot(wx, wy, wz);
  if (speed < 1e-9) return 0;
  // Uphill against the wind: the windward flank's uphill points with the wind, the lee
  // flank's against it, so the lee takes the line higher.
  const facing = (gx * wx + gy * wy + gz * wz) / (s * speed);
  const ramp = smooth(TREE_LINE.wind.speed[0], TREE_LINE.wind.speed[1], speed);
  return -TREE_LINE.wind.meters * facing * ramp;
}

/**
 * The tile kernel's twin (WGSL): `snowLineShift(p, up, g)` in °C, and
 * `treeLineShift(p, up, g, wind)` in physical meters (the tree line's share of the shift
 * over the lapse rate, plus its rag, plus the wind's shelter), for a world's canopy seed, a u32
 * of the kernel's.
 * Needs nothing else of the kernel.
 */
export function snowLineWgsl(canopySeed: string): string {
  const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : `${x}`);
  const octaves = SNOW_LINE.noise
    .map(
      (o, k) =>
        `  n += ${f(o.weight)} * slValueNoise(p, ${f(o.cell)}, ${canopySeed} ^ ${(SEED_SNOW_LINE + k) >>> 0}u);`,
    )
    .join('\n');
  const total = SNOW_LINE.noise.reduce((a, o) => a + o.weight, 0);
  return /* wgsl */ `
fn slHash(c: vec3i, seed: u32) -> u32 {
  var h = (u32(c.x) * 0x8da6b343u) ^ (u32(c.y) * 0xd8163841u) ^ (u32(c.z) * 0xcb1ab31fu) ^ seed;
  h ^= h >> 16u;
  h *= 0x7feb352du;
  h ^= h >> 15u;
  h *= 0x846ca68bu;
  h ^= h >> 16u;
  return h;
}
fn slBits(h: u32) -> f32 { return f32(h & 1023u) / 1023.0; }
fn slValueNoise(p: vec3f, cell: f32, seed: u32) -> f32 {
  let q = p / cell;
  let i = vec3i(floor(q));
  let t = q - floor(q);
  let u = t * t * (3.0 - 2.0 * t);
  let x00 = mix(slBits(slHash(i, seed)), slBits(slHash(i + vec3i(1, 0, 0), seed)), u.x);
  let x10 = mix(slBits(slHash(i + vec3i(0, 1, 0), seed)), slBits(slHash(i + vec3i(1, 1, 0), seed)), u.x);
  let x01 = mix(slBits(slHash(i + vec3i(0, 0, 1), seed)), slBits(slHash(i + vec3i(1, 0, 1), seed)), u.x);
  let x11 = mix(slBits(slHash(i + vec3i(0, 1, 1), seed)), slBits(slHash(i + vec3i(1, 1, 1), seed)), u.x);
  return mix(mix(x00, x10, u.y), mix(x01, x11, u.y), u.z) * 2.0 - 1.0;
}
fn snowLineExposure(up: vec3f, g: vec3f) -> f32 {
  let gt = g - up * dot(g, up);
  let s = length(gt);
  if (s < 1e-9) { return 0.0; }
  let north = vec3f(-up.x * up.y, 1.0 - up.y * up.y, -up.z * up.y);
  let toward = select(-1.0, 1.0, up.y < 0.0) / max(length(north), 1e-9);
  let east = vec3f(up.z, 0.0, -up.x) / max(length(vec2f(up.z, up.x)), 1e-9);
  let w = smoothstep(${f(SNOW_LINE.exposureLat[0])}, ${f(SNOW_LINE.exposureLat[1])}, abs(up.y));
  let sunny = w * north * toward + (1.0 - w) * east;
  let facing = -dot(gt, sunny / max(length(sunny), 1e-9)) / s;
  return facing * smoothstep(${f(SNOW_LINE.exposureSlope[0])}, ${f(SNOW_LINE.exposureSlope[1])}, s);
}
fn snowLineShift(p: vec3f, up: vec3f, g: vec3f) -> f32 {
  var n = 0.0;
${octaves}
  return ${f(SNOW_LINE.exposureC)} * snowLineExposure(up, g) + ${f(SNOW_LINE.noiseC)} * n / ${f(total)};
}
fn treeLineShelter(up: vec3f, g: vec3f, wind: vec2f) -> f32 {
  let gt = g - up * dot(g, up);
  let s = length(gt);
  if (s < 1e-9) { return 0.0; }
  let east = vec3f(up.z, 0.0, -up.x) / max(length(vec2f(up.z, up.x)), 1e-9);
  let north = vec3f(-up.x * up.y, 1.0 - up.y * up.y, -up.z * up.y)
    / max(length(vec3f(-up.x * up.y, 1.0 - up.y * up.y, -up.z * up.y)), 1e-9);
  let w = wind.x * east + wind.y * north;
  let speed = length(w);
  if (speed < 1e-9) { return 0.0; }
  // Uphill against the wind: the windward flank's uphill points with the wind, the lee
  // flank's against it, so the lee takes the line higher (WP-2.108, D-559).
  let facing = dot(gt, w / speed) / s;
  let ramp = smoothstep(${f(TREE_LINE.wind.speed[0])}, ${f(TREE_LINE.wind.speed[1])}, speed);
  return -${f(TREE_LINE.wind.meters)} * facing * ramp;
}
fn treeLineShift(p: vec3f, up: vec3f, g: vec3f, wind: vec2f) -> f32 {
  let rag = slValueNoise(p, ${f(TREE_LINE.rag.cell)}, ${canopySeed} ^ ${SEED_TREE_RAG >>> 0}u);
  return ${f(TREE_LINE.share / LAPSE_RATE)} * snowLineShift(p, up, g) + ${f(TREE_LINE.rag.meters)} * rag
    + treeLineShelter(up, g, wind);
}
`;
}

/**
 * The tree line's shift (physical m) at a place: the CPU twin of the kernel's
 * `treeLineShift`, the wind's east and north components in the local frame (the
 * climate stage's prevailing-wind field's relative scale, 0..1) beside the
 * surface's gradient.
 */
export function treeLineShift(
  p: readonly [number, number, number],
  up: readonly [number, number, number],
  g: readonly [number, number, number],
  windEast: number,
  windNorth: number,
  canopySeed: number,
): number {
  const rag = valueNoise(p[0], p[1], p[2], TREE_LINE.rag.cell, (canopySeed ^ SEED_TREE_RAG) >>> 0);
  return (
    (TREE_LINE.share / LAPSE_RATE) * snowLineShift(p, up, g, canopySeed) +
    TREE_LINE.rag.meters * rag +
    treeLineShelter(up, g, windEast, windNorth)
  );
}
