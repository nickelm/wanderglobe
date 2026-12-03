/**
 * A zone's palette shift on the terrain's colors: hue, saturation
 * and value from its recipe, within the limits of docs/visual-style.md (*Zones*).
 * The shift fades to nothing at a boundary, from both sides, so neighboring zones
 * meet without a seam; where a barrier divides them the boundary sits on it.
 * Pure: no three.js, so tests and tools use it as the renderer does.
 */
import { directionToCubeFace } from '../../core/coords';
import type { Vec3d } from '../../core/vec3d';
import { NO_ZONE, ZONE_TUNING } from '../../world/zones';
import type { Zones } from '../../world/zones';
import type { Rgb } from './palette';

function rgbToHsv([r, g, b]: Rgb): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 1e-9) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, max > 0 ? d / max : 0, max];
}

function hsvToRgb(h: number, s: number, v: number): Rgb {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  const k = Math.floor(h / 60) % 6;
  const [r, g, b] =
    k === 0
      ? [c, x, 0]
      : k === 1
        ? [x, c, 0]
        : k === 2
          ? [0, c, x]
          : k === 3
            ? [0, x, c]
            : k === 4
              ? [x, 0, c]
              : [c, 0, x];
  return [r + m, g + m, b + m];
}

/**
 * A color shifted by the zone under direction `d`, or as it was at sea and on boundaries;
 * with the zones and the grid's size it was made from, so the GPU's meshes can shift
 * alike (meshKernel.ts).
 */
export type ZoneShift = ((rgb: Rgb, d: Readonly<Vec3d>) => Rgb) & {
  readonly table?: { zones: Zones; n: number };
  /** The shift of the zone in global cell `cell` (`zoneCellOfSample`), for the terrain's meshes. */
  readonly cell: (rgb: Rgb, cell: number) => Rgb;
  /** The shift blended between the four cells round face sample (gx, gy) (`zoneBlendOfSample`). */
  readonly blend: (rgb: Rgb, face: number, gx: number, gy: number, samples: number) => Rgb;
};

/** The global cell (of n per face edge) a zone shift reads under direction `d`. */
export function zoneCellOf(
  d: Readonly<Vec3d>,
  n: number,
  uv = { face: 0, u: 0, v: 0 } as ReturnType<typeof directionToCubeFace>,
): number {
  directionToCubeFace(d, uv);
  const i = Math.min(n - 1, Math.max(0, Math.floor(uv.u * n)));
  const j = Math.min(n - 1, Math.max(0, Math.floor(uv.v * n)));
  return (uv.face * n + j) * n + i;
}

/**
 * The global cell (of n per face edge) a zone shift reads at face sample (gx, gy) of `samples`
 * per face edge on cube face `face` (D-132): from the integers alone, so the CPU's meshes and the
 * GPU's agree exactly, and the cell at or above a cell's edge (on a face's last edge, the cell
 * below it). `samples` is a power of two (TILE_TEXELS · 2^level), so the division is exact.
 */
export function zoneCellOfSample(
  face: number,
  gx: number,
  gy: number,
  samples: number,
  n: number,
): number {
  const i = Math.min(n - 1, Math.floor((gx * n) / samples));
  const j = Math.min(n - 1, Math.floor((gy * n) / samples));
  return (face * n + j) * n + i;
}

/**
 * The four global cells round face sample (gx, gy) and their bilinear weights (WP-2.44, D-245):
 * a zone's shift blends between cell centers, so it draws no square of a cell's edge. From the
 * integers as `zoneCellOfSample`, so the CPU's meshes and the GPU's agree; cells clamp to the face.
 */
export function zoneBlendOfSample(
  face: number,
  gx: number,
  gy: number,
  samples: number,
  n: number,
): { cells: [number, number, number, number]; weights: [number, number, number, number] } {
  const axis = (g: number): [number, number, number] => {
    // The position in cells less half a cell, times `samples`: whole cells and the remainder.
    const p = g * n - samples / 2;
    if (p <= 0) return [0, 0, 0];
    const c = Math.floor(p / samples);
    if (c >= n - 1) return [n - 1, n - 1, 0];
    return [c, c + 1, Math.fround((p - c * samples) / samples)];
  };
  const [i0, i1, tx] = axis(gx);
  const [j0, j1, ty] = axis(gy);
  const at = (i: number, j: number) => (face * n + j) * n + i;
  return {
    cells: [at(i0, j0), at(i1, j0), at(i0, j1), at(i1, j1)],
    weights: [(1 - tx) * (1 - ty), tx * (1 - ty), (1 - tx) * ty, tx * ty],
  };
}

/**
 * The same in WGSL: `zoneBlend(rgb, face, gx, gy, samples, n) -> vec3f`, calling the kernel's own
 * `zoneShiftCell(rgb, cell) -> vec3f`. g · n stays under 2^32 (checked on the CPU).
 */
export const ZONE_BLEND_WGSL = /* wgsl */ `
fn zoneAxis(g: u32, samples: u32, n: u32) -> vec3f {
  let p = g * n;
  let half = samples / 2u;
  if (p <= half) { return vec3f(0.0, 0.0, 0.0); }
  let c = (p - half) / samples;
  if (c >= n - 1u) { return vec3f(f32(n - 1u), f32(n - 1u), 0.0); }
  return vec3f(f32(c), f32(c + 1u), f32(p - half - c * samples) / f32(samples));
}
fn zoneBlend(rgb: vec3f, face: u32, gx: u32, gy: u32, samples: u32, n: u32) -> vec3f {
  let ax = zoneAxis(gx, samples, n);
  let ay = zoneAxis(gy, samples, n);
  let base = face * n;
  let i0 = u32(ax.x); let i1 = u32(ax.y); let j0 = u32(ay.x); let j1 = u32(ay.y);
  let a = mix(zoneShiftCell(rgb, (base + j0) * n + i0), zoneShiftCell(rgb, (base + j0) * n + i1), ax.z);
  let b = mix(zoneShiftCell(rgb, (base + j1) * n + i0), zoneShiftCell(rgb, (base + j1) * n + i1), ax.z);
  return mix(a, b, ay.z);
}
`;

export function makeZoneShift(zones: Zones, n: number): ZoneShift {
  const uv = { face: 0, u: 0, v: 0 } as ReturnType<typeof directionToCubeFace>;
  const E = ZONE_TUNING.edgeCells;
  const shift = (rgb: Rgb, d: Readonly<Vec3d>): Rgb => shiftCell(rgb, zoneCellOf(d, n, uv));
  const shiftCell = (rgb: Rgb, c: number): Rgb => {
    const z = zones.zone[c]!;
    if (z === NO_ZONE) return rgb;
    const rec = zones.records[z];
    if (!rec) return rgb;
    const w = Math.min(1, (zones.edge[c]! + 0.5) / E);
    const [h, s, v] = rgbToHsv(rgb);
    const r = rec.recipe;
    // Warm hues (red rock, sand) shift only toward orange: toward magenta they read pink
    //
    const hue = h < 50 || h > 330 ? Math.abs(r.hue) : r.hue;
    const out = hsvToRgb(
      (h + w * hue + 360) % 360,
      Math.min(1, s * (1 + w * (r.saturation - 1))),
      Math.min(1, v * (1 + w * (r.value - 1))),
    );
    return out;
  };
  const blend = (rgb: Rgb, face: number, gx: number, gy: number, samples: number): Rgb => {
    const { cells, weights } = zoneBlendOfSample(face, gx, gy, samples, n);
    const out: Rgb = [0, 0, 0];
    for (let k = 0; k < 4; k++) {
      if (weights[k] === 0) continue;
      const c = shiftCell(rgb, cells[k]!);
      for (let i = 0; i < 3; i++) out[i] += weights[k]! * c[i];
    }
    return out;
  };
  return Object.assign(shift, { table: { zones, n }, cell: shiftCell, blend });
}
