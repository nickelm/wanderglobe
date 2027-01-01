/**
 * The snow's depth on the CPU (WP-2.47): the twin of `LandShading.snowDepth`, the vertex stage's
 * lift of the drawn surface where snow lies (WP-2.45, D-249, `SNOW_DEPTH`), so the cameras keep
 * their clearance from the drawn snow's surface rather than from the ground under it. The ground
 * and the one height function stay as they are (Rule 12); the walker's feet sink by the depth
 * (D-251).
 *
 * `snowDepthAt` takes the same inputs as the vertex stage (the climate texel, with the season's
 * phase and the temperature offset; the coarse cover's estimate from the detail noise; the
 * "lasting" ramp; habitability; the roads' gap; the fade with distance from the camera) and
 * the same constants, and repeats its arithmetic step for step. The noise's lattice hash is an
 * integer hash (`latticeHash`, D-258), the same to the bit on the CPU and every GPU, so the twin
 * differs from the drawn depth only by the float arithmetic after it. A change to
 * `LandShading.snowDepth` changes this function in the same commit, and
 * tests/gpu/snowDepth.test.ts compares the two.
 */
import { LAPSE_RATE } from '../../../world/climate';
import { latticeHash } from '../../common/latticeHash';
import { WARMEST_PHASE } from '../../common/seasons';
import { WAVE_PERIOD } from '../water/waterShading';
import { SNOW_LINE_ON } from '../../common/snowLineNode';
import { snowLineShift } from '../../../world/snowLine';
import {
  SNOW_DEPTH,
  SNOW_DRIFTS,
  SNOW_FINE,
  SNOW_HOLLOW,
  SNOW_LINE_REACH,
  SNOW_PATCH,
  SOFT_EDGE,
} from './landShading';
import type { LandShading } from './landShading';

const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** `hash3` of landShading.ts: the lattice hash, exact on the CPU as on every GPU (D-258). */
export const hash3 = latticeHash;

/** `periodicValueNoise` of landShading.ts on the CPU: value noise in [-1, 1], periodic with WAVE_PERIOD. */
export function periodicValueNoise(px: number, py: number, pz: number, cell: number): number {
  const period = WAVE_PERIOD / cell;
  const qx = px / cell;
  const qy = py / cell;
  const qz = pz / cell;
  const ix = Math.floor(qx);
  const iy = Math.floor(qy);
  const iz = Math.floor(qz);
  const fade = (f: number) => f * f * (3 - 2 * f);
  const ux = fade(qx - ix);
  const uy = fade(qy - iy);
  const uz = fade(qz - iz);
  const wrap = (c: number) => c - Math.floor(c / period) * period;
  const at = (dx: number, dy: number, dz: number) =>
    hash3(wrap(ix + dx), wrap(iy + dy), wrap(iz + dz));
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  const x00 = mix(at(0, 0, 0), at(1, 0, 0), ux);
  const x10 = mix(at(0, 1, 0), at(1, 1, 0), ux);
  const x01 = mix(at(0, 0, 1), at(1, 0, 1), ux);
  const x11 = mix(at(0, 1, 1), at(1, 1, 1), ux);
  return mix(mix(x00, x10, uy), mix(x01, x11, uy), uz) * 2 - 1;
}

/** The detail noise's octaves, as `LandShading.detailNoise` (cell m, weight). */
const DETAIL_OCTAVES = [
  [256, 0.5],
  [64, 0.3],
  [16, 0.2],
] as const;

/** `LandShading.detailNoise` with a footprint of one meter (every octave in full), as the vertex stage takes it. */
export function detailNoise(px: number, py: number, pz: number): number {
  let n = 0;
  let total = 0;
  for (const [cell, weight] of DETAIL_OCTAVES) {
    const visible = smoothstep(2, 6, cell);
    n += periodicValueNoise(px, py, pz, cell) * weight * visible;
    total += weight;
  }
  return n / total;
}

/** `earthElevationNode` on the CPU: the Earth-like elevation over the valley floor. */
function earthElevation(height: number, floor: number, reliefScale: number): number {
  const h = Math.max(height, 0);
  const f = Math.max(floor, 0);
  return Math.min(h, f) / reliefScale + Math.max(h - f, 0);
}

/** The LandShading uniforms the snow's depth reads (`snowParamsOf` takes them from a LandShading). */
export interface SnowParams {
  /** `enabled` (1 shading, 0 debug colors). */
  enabled: number;
  /** `snowDepthScale` (1 on, 0 `OFF=snowDepth`). */
  depthScale: number;
  /** `detail`: the detail noise's weight. */
  detail: number;
  /** `fineSnow` (1 on, 0 `OFF=snowPatches`). */
  fineSnow: number;
  /** `drifts` (1 on, 0 `OFF=drifts`). */
  drifts: number;
  reliefScale: number;
  seasonPhase: number;
  /** °C added to the climate (the weather's and the previews' winters). */
  temperatureOffset: number;
  /** The snow line's shape (WP-2.80): `SNOW_LINE_ON`, the planet's radius and the canopy seed. */
  snowLine?: number;
  radius?: number;
  fieldSeed?: number;
  /** `snowTowns`: the settlements near the eye. */
  towns?: readonly { x: number; y: number; z: number; w: number }[];
}

/** The uniforms' values now. */
export function snowParamsOf(land: LandShading, out: Partial<SnowParams> = {}): SnowParams {
  out.enabled = land.enabled.value;
  out.depthScale = land.snowDepthScale.value;
  out.detail = land.detail.value;
  out.fineSnow = land.fineSnow.value;
  out.drifts = land.drifts.value;
  out.reliefScale = land.reliefScale.value;
  out.seasonPhase = land.seasonPhase.value;
  out.temperatureOffset = land.temperatureOffset.value;
  out.snowLine = SNOW_LINE_ON.value;
  out.radius = land.radius.value;
  out.fieldSeed = land.fieldSeed.value;
  out.towns = land.snowTowns;
  return out as SnowParams;
}

/** What `snowDepthAt` reads at a point of the ground (`SnowDepthInputs` of the vertex stage). */
export interface SnowDepthPoint {
  /** Meters from the camera to the ground point. */
  distance: number;
  /** Unit radial direction. */
  dir: { x: number; y: number; z: number };
  /** The displayed height (m, true scale). */
  height: number;
  /** The drawn surface's unit normal (true scale). */
  normal: { x: number; y: number; z: number };
  /** The biome albedo (linear r, g, b): the ice sheet's bed, told by its color. */
  albedo: ArrayLike<number>;
  /** The ground point modulo WAVE_PERIOD (m, per axis). */
  wrapped: ArrayLike<number>;
  /** The climate texel at `dir` (T sea-level °C, half-range K, moisture, valley floor m). */
  climate: ArrayLike<number>;
  /** How far the ground lies in a hollow, −1 to 1 (WP-2.15a); 0 without. */
  hollow?: number;
  /** Habitability at `dir`, 0..1. */
  settled: number;
  /** Meters to the nearest road's edge, if roads are drawn; asked only where there is depth. */
  roadGap?: () => number;
}

/** `LandShading.icyOf` on the CPU. */
function icyOf(r: number, b: number): number {
  return (
    smoothstep(SOFT_EDGE.iceBlue[0], SOFT_EDGE.iceBlue[1], b) *
    smoothstep(SOFT_EDGE.iceTint[0], SOFT_EDGE.iceTint[1], b - r)
  );
}

/**
 * The snow's depth (m) at a ground point, as `LandShading.snowDepth` lifts the drawn surface
 * there: 0 to about 1.1 m, none beyond `SNOW_DEPTH.range[1]` from the camera.
 */
export function snowDepthAt(p: SnowDepthPoint, s: SnowParams): number {
  const fade =
    smoothstep(SNOW_DEPTH.range[1], SNOW_DEPTH.range[0], p.distance) * s.depthScale * s.enabled;
  if (!(fade > 0) || !(p.height > 0.5)) return 0;
  const { dir, normal: n, climate: c, wrapped: w } = p;
  const len = Math.hypot(dir.x, dir.y, dir.z) || 1;
  const ux = dir.x / len;
  const uy = dir.y / len;
  const uz = dir.z / len;
  const cosUp = Math.max(n.x * ux + n.y * uy + n.z * uz, 0.05);
  const steep = Math.sqrt(Math.max(1 - cosUp * cosUp, 0)) / cosUp;
  // `surfaceTemperature`.
  const elevation = earthElevation(p.height, c[3]!, s.reliefScale);
  const hemisphere = Math.min(1, Math.max(-1, uy * 20));
  const seasonal = Math.cos((s.seasonPhase - WARMEST_PHASE) * 2 * Math.PI) * hemisphere;
  const t0 = c[0]! - elevation * LAPSE_RATE + c[1]! * seasonal + s.temperatureOffset;
  if (!(t0 < s.detail * 1.5 + SNOW_LINE_REACH + SNOW_HOLLOW.cold)) return 0;
  const noise = detailNoise(w[0]!, w[1]!, w[2]!) * s.detail;
  // The snow line's shape (WP-2.80), from the drawn normal: its gradient is up − n / cos.
  const R = s.radius ?? 1e6;
  const open = 1 - Math.max(p.hollow ?? 0, 0) * SNOW_HOLLOW.shade;
  const shift = s.snowLine
    ? s.snowLine *
      snowLineShift(
        [ux * R, uy * R, uz * R],
        [ux, uy, uz],
        [(ux - n.x / cosUp) * open, (uy - n.y / cosUp) * open, (uz - n.z / cosUp) * open],
        s.fieldSeed ?? 0,
      )
    : 0;
  const t = t0 + noise * 1.5 + shift;
  const near = s.fineSnow * smoothstep(SNOW_FINE.range[1], SNOW_FINE.range[0], p.distance);
  // `snowSmooth` with the coarse patches.
  const icy = icyOf(p.albedo[0]!, p.albedo[2]!);
  const H = (p.hollow ?? 0) * (1 - icy);
  const cold = smoothstep(0, -5, t - H * SNOW_HOLLOW.cold);
  const sticks = 1 - smoothstep(0.55, 1.0, steep * (1 - Math.max(H, 0) * SNOW_HOLLOW.hold));
  const wetEnough = Math.max(smoothstep(0.03, 0.2, c[2]!), icy);
  const wind = smoothstep(SNOW_HOLLOW.steep[0], SNOW_HOLLOW.steep[1], steep);
  const x =
    cold * sticks * wetEnough +
    Math.min(H, 0) * SNOW_HOLLOW.scour * wind +
    noise * SNOW_PATCH * (1 - near * SNOW_FINE.coarseCut);
  const cover = smoothstep(SNOW_DEPTH.taper[0], SNOW_DEPTH.taper[1], x);
  if (!(cover > 0)) return 0;
  const gentle = smoothstep(SNOW_DEPTH.gentle[0], SNOW_DEPTH.gentle[1], steep);
  let drift = 0;
  let total = 0;
  SNOW_DRIFTS.slice(0, 2).forEach((o, k) => {
    const shift = o.cell * (k + 1);
    drift +=
      periodicValueNoise(w[0]! + 0.37 * shift, w[1]! + 0.71 * shift, w[2]! + 0.13 * shift, o.cell) *
      o.height;
    total += o.height;
  });
  const amount =
    SNOW_DEPTH.ledge +
    (SNOW_DEPTH.deep - SNOW_DEPTH.ledge) * gentle +
    (drift / total) * SNOW_DEPTH.drift * gentle * s.drifts;
  // Snow that lasts the year lies deep; a lowland winter's stays shallow.
  const annual = c[0]! - elevation * LAPSE_RATE;
  const lasting = smoothstep(SNOW_DEPTH.lasting[0], SNOW_DEPTH.lasting[1], annual);
  const settled = smoothstep(SNOW_DEPTH.settled[1], SNOW_DEPTH.settled[0], p.settled);
  const cap = SNOW_DEPTH.seasonal + (1e3 - SNOW_DEPTH.seasonal) * lasting;
  let d = Math.max(Math.min(amount, cap), 0) * cover * settled * fade;
  if (d > 0)
    for (const town of s.towns ?? []) {
      if (!(town.w > 0)) continue;
      const [a, b, c2, e] = SNOW_DEPTH.town;
      const away = Math.hypot(ux - town.x, uy - town.y, uz - town.z) * R;
      d *= smoothstep(town.w * a + b, town.w * c2 + e, away);
    }
  if (d > 0 && p.roadGap) d *= smoothstep(SNOW_DEPTH.road[0], SNOW_DEPTH.road[1], p.roadGap());
  return d;
}

/**
 * Puts the settlements nearest the eye into `out` (`LandShading.snowTowns`): `lists` hold 8 numbers
 * each, a unit direction first and the built-up radius (m) sixth (`InfraScene.lights`, `hamlets`).
 */
export function townsNear(
  lists: readonly Float32Array[],
  eye: { x: number; y: number; z: number },
  radius: number,
  out: { set(x: number, y: number, z: number, w: number): unknown }[],
): void {
  const found: { d: number; list: Float32Array; o: number }[] = [];
  for (const list of lists)
    for (let o = 0; o + 8 <= list.length; o += 8) {
      const r = list[o + 5]!;
      const d = Math.hypot(
        eye.x - list[o]! * radius,
        eye.y - list[o + 1]! * radius,
        eye.z - list[o + 2]! * radius,
      );
      if (d < SNOW_DEPTH.range[1] + 2 * r + 2 * TOWN_STEP) found.push({ d: d - r, list, o });
    }
  found.sort((a, b) => a.d - b.d);
  out.forEach((v, k) => {
    const f = found[k];
    if (f) v.set(f.list[f.o]!, f.list[f.o + 1]!, f.list[f.o + 2]!, f.list[f.o + 5]!);
    else v.set(0, 0, 0, 0);
  });
}

/** The eye goes this far (m) before the settlements near it are looked up again. */
export const TOWN_STEP = 50;

/** The deepest the drawn snow can be (m): the most `snowDepthAt` returns. */
export const SNOW_DEPTH_MAX = SNOW_DEPTH.deep + SNOW_DEPTH.drift;

/** A coordinate modulo WAVE_PERIOD, in [0, WAVE_PERIOD). */
export function wrapWave(x: number): number {
  return ((x % WAVE_PERIOD) + WAVE_PERIOD) % WAVE_PERIOD;
}
