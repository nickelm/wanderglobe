/**
 * Natural banks on the CPU: the same bank noise the river
 * shader draws (`render/common/water/riverShading.ts`), for what must keep out of the drawn water:
 * the trees along and near rivers, and for where the world queries find a river's water
 * (`world/query/river.ts`, WP-2.118). The functions mirror the TSL line for line
 * (value noise on a mod-289 lattice hash, octave bands blended by width), in
 * float64 where the shader works in float32, which moves a bank by millimeters.
 *
 * The shader evaluates the noise at the fragment's planet-centered position,
 * terrain height included; callers pass the same: the unit direction times the
 * radius plus the ground's height.
 */
import * as exact from '../../core/exact';
import type { Vec3d } from '../../core/vec3d';
import { EDGE_REACH, edgeFactor } from '../water/plannedWater';

/**
 * Bank noise: amplitudes as shares of the half-width, wavelengths in
 * half-widths (see riverShading.ts, which reads these).
 */
export const NATURAL_BANKS = {
  /** Sideways wander: swing (share of the half-width, at most `wanderMax` m), wavelength. */
  wander: 4,
  wanderMax: 40,
  wanderWavelength: 20,
  /** Swelling and narrowing of the width. */
  swell: 0.6,
  swellWavelength: 12,
  /** Ragged edges, two octaves. */
  rough: 0.35,
  roughWavelength: 3,
  fine: 0.18,
  fineWavelength: 1,
  /**
   * The banks keep to level ground (WP-2.135, D-753): over a slope between these (m/m) the
   * wander and the swell fade to none, so the drawn water keeps the carved channel's line; the
   * ragged edge stays.
   */
  levelSlope: [0.03, 0.07] as const,
};

/** The natural banks' share on ground rising `steep` m per m (`NATURAL_BANKS.levelSlope`). */
export function bankLevel(steep: number): number {
  const [a, b] = NATURAL_BANKS.levelSlope;
  const t = Math.min(1, Math.max(0, (steep - a) / (b - a)));
  return 1 - t * t * (3 - 2 * t);
}

function permute(x: number): number {
  return ((x * 34 + 1) * x) % 289;
}

function latticeHash(x: number, y: number, z: number): number {
  const m = (v: number) => v - Math.floor(v / 289) * 289;
  return permute(permute(permute(m(x)) + m(y)) + m(z)) / 289;
}

/** Value noise in [-1, 1] at planet-centered (x, y, z) m on a lattice of `cell` m. */
export function bankNoise(x: number, y: number, z: number, cell: number, salt: number): number {
  const qx = x / cell + salt * 17.13;
  const qy = y / cell + salt * 31.7;
  const qz = z / cell + salt * 7.31;
  const ix = Math.floor(qx);
  const iy = Math.floor(qy);
  const iz = Math.floor(qz);
  const fx = qx - ix;
  const fy = qy - iy;
  const fz = qz - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);
  const at = (dx: number, dy: number, dz: number) => latticeHash(ix + dx, iy + dy, iz + dz);
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  const x00 = mix(at(0, 0, 0), at(1, 0, 0), ux);
  const x10 = mix(at(0, 1, 0), at(1, 1, 0), ux);
  const x01 = mix(at(0, 0, 1), at(1, 0, 1), ux);
  const x11 = mix(at(0, 1, 1), at(1, 1, 1), ux);
  return mix(mix(x00, x10, uy), mix(x01, x11, uy), uz) * 2 - 1;
}

/** Noise at wavelength `lambda` (m): the two power-of-two octaves around it, blended. */
export function bandNoise(x: number, y: number, z: number, lambda: number, salt: number): number {
  const b = exact.log2(Math.max(lambda, 1));
  const lo = exact.pow(2, Math.floor(b));
  const f = b - Math.floor(b);
  return bankNoise(x, y, z, lo, salt) * (1 - f) + bankNoise(x, y, z, lo * 2, salt + 1) * f;
}

/**
 * The drawn bank's displacement at planet-centered (x, y, z) for a river of
 * half-width `half` (m): the centerline's sideways offset (m, toward the side
 * whose signed distance is positive), the width's factor, and the ragged edge
 * (m, added to the distance from the moved centerline) at full strength, as the
 * shader draws it near the camera.
 */
export function naturalBank(
  x: number,
  y: number,
  z: number,
  half: number,
  level = 1,
): { offset: number; swell: number; rough: number } {
  const N = NATURAL_BANKS;

  const wander =
    bandNoise(x, y, z, half * N.wanderWavelength, 0) * 0.75 +
    bandNoise(x, y, z, half * (N.wanderWavelength / 2.3), 12) * 0.35;
  return {
    offset: level * Math.min(half * N.wander, N.wanderMax) * wander,
    swell: 1 + level * N.swell * bandNoise(x, y, z, half * N.swellWavelength, 3),
    rough:
      half *
      (bandNoise(x, y, z, half * N.roughWavelength, 6) * N.rough +
        bandNoise(x, y, z, half * N.fineWavelength, 9) * N.fine),
  };
}

/** A river segment for `waterDistance`: unit directions of its ends and its width (m). */
export interface WaterStretch {
  a: Vec3d;
  b: Vec3d;
  width: number;
  /** A planned channel's pattern clock at its ends and its phase: its own ragged edge (`edgeFactor`). */
  edge?: { turnsA: number; turnsB: number; phase: number };
}

/**
 * Signed distance (m) from unit direction `p` at ground height `h` to the
 * nearest drawn river water among `stretches`: negative inside. The lesser of
 * the natural banks and the smooth ones, since a distant river is drawn smooth
 * (with `smooth` false, the natural banks alone, as the shader draws them close up). With the
 * ground's slope `steep` (m/m) the banks keep to level ground as the shader's do (`bankLevel`,
 * WP-2.135); without it they swing in full, the widest the water can reach (the trees' margin).
 * The nearest river is chosen as the shader does, by the distance to its bank.
 */
export function waterDistance(
  stretches: readonly WaterStretch[],
  p: Readonly<Vec3d>,
  h: number,
  radius: number,
  smooth = true,
  steep?: number,
): number {
  let best = Infinity;
  let signed = 0;
  let half = 0;
  let planned = false;
  for (const s of stretches) {
    const abx = s.b.x - s.a.x;
    const aby = s.b.y - s.a.y;
    const abz = s.b.z - s.a.z;
    const px = p.x - s.a.x;
    const py = p.y - s.a.y;
    const pz = p.z - s.a.z;
    const l2 = abx * abx + aby * aby + abz * abz;
    const t = l2 > 1e-30 ? Math.min(1, Math.max(0, (px * abx + py * aby + pz * abz) / l2)) : 0;
    const ox = px - t * abx;
    const oy = py - t * aby;
    const oz = pz - t * abz;
    const d = Math.sqrt(ox * ox + oy * oy + oz * oz) * radius;
    let hw = s.width / 2;
    if (s.edge && d - hw * (1 + EDGE_REACH) < best)
      hw *= edgeFactor(s.edge.turnsA + (s.edge.turnsB - s.edge.turnsA) * t, s.edge.phase);
    if (d - hw >= best) continue;
    best = d - hw;
    // The side: the offset against the segment's sideways direction ua × ab.
    const cx = s.a.y * abz - s.a.z * aby;
    const cy = s.a.z * abx - s.a.x * abz;
    const cz = s.a.x * aby - s.a.y * abx;
    signed = ox * cx + oy * cy + oz * cz >= 0 ? d : -d;
    half = hw;
    planned = s.edge !== undefined;
  }
  if (best === Infinity) return Infinity;
  if (planned) return best;
  // Farther from the smooth bank than the noise can move it (its bands stay within
  // about ±0.6): no need to evaluate it.
  const N = NATURAL_BANKS;
  const reach =
    0.6 * (Math.min(half * N.wander, N.wanderMax) * 1.1 + half * (N.swell + N.rough + N.fine));
  if (smooth && best > reach + 1) return best;
  const r = radius + h;
  const bank = naturalBank(
    p.x * r,
    p.y * r,
    p.z * r,
    half,
    steep === undefined ? 1 : bankLevel(steep),
  );
  const natural = Math.abs(signed - bank.offset) - bank.rough - half * bank.swell;
  return smooth ? Math.min(best, natural) : natural;
}
