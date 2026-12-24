/**
 * The lithology byte and the finishing of the province map.
 *
 * The byte is a rock per cell (`Rock`, ten values, with `LAYERED` on horizontally layered
 * sedimentary rock) that today's readers take: the erosion's erodibility, the biomes, the tile
 * kernel's landform masks (strata, mesas and buttes only in layered sedimentary rock in a dry
 * climate), the props and the wonders. Since WP-2.69 it is derived from the rock function at the
 * surface (`geology/lithologyByte.ts`, D-395); the geological record holds the rock itself.
 *
 * `finishProvinces` carves the province map's last three provinces, as the lithology stage did
 * before the geology: sedimentary basins become karst platforms where a broad noise passes a
 * threshold and soft sediment where it falls below another, and cold shields and basins that an
 * ice age would have covered become glaciated lowland. It draws from `rng(seed, "lithology")` as
 * before, so the provinces are what they were.
 */
import * as exact from '../core/exact';
import { landformScale, PLANET_RADIUS } from '../core/units';
import type { CubeGrid } from '../core/cubeGrid';
import { Noise3 } from '../core/noise';
import type { Rng } from '../core/rng';
import { Vec3d } from '../core/vec3d';
import { effectAt } from './characters';
import { Province } from './provinces';
import type { CharacterMap } from './provinces';

export const Rock = {
  None: 0,
  /** Granite and gneiss. */
  Granite: 1,
  Schist: 2,
  Sandstone: 3,
  Shale: 4,
  Limestone: 5,
  Basalt: 6,
  /** Volcanic ash and tuff. */
  Ash: 7,
  Loess: 8,
  /** Glacial till. */
  Till: 9,
} as const;
export type Rock = (typeof Rock)[keyof typeof Rock];
export const ROCK_COUNT = 10;
/** Bit set on horizontally layered sedimentary rock. */
export const LAYERED = 0x80;

export const ROCK_NAMES: readonly string[] = [
  'none',
  'granite and gneiss',
  'schist',
  'sandstone',
  'shale',
  'limestone',
  'basalt',
  'volcanic ash',
  'loess',
  'glacial till',
];

export const rockOf = (lith: number): Rock => (lith & 0x7f) as Rock;
export const isLayered = (lith: number): boolean => (lith & LAYERED) !== 0;

/**
 * Erodibility relative to today's uniform erosion (1): hard crystalline rock
 * resists, weak deposits wash away. Tuning knobs.
 */
export const ROCK_ERODIBILITY: readonly number[] = [
  1, // none (sea floor)
  0.55, // granite and gneiss
  0.75, // schist
  1.0, // sandstone
  1.35, // shale
  0.9, // limestone
  0.6, // basalt
  1.6, // ash
  2.0, // loess
  1.25, // till
];

export const LITHOLOGY_TUNING = {
  /** Sedimentary basins on limestone (noise above) become karst platforms. */
  karstThreshold: 0.16,
  /** Sedimentary basins on loess (noise below) become soft sediment. */
  loessThreshold: -0.24,
  /** Annual mean temperature (°C, at the cell's height) below which an ice age covered low ground. */
  glaciatedBelow: 3,
  /** Glaciated lowland stays low: highest physical height (m). */
  glaciatedMaxHeight: 900,
  /**
   * Smoothing passes for the erodibility field on the tectonic grid: enough that
   * hard and soft rock meet over tens of kilometers, never in a straight scarp
   * along a province edge.
   */
  erodibilityBlur: 6,
};

/**
 * Finishes the province map in place (karst platform, soft sediment, glaciated lowland) and
 * returns the provinces as they were before the ice ages (glaciated lowland's shield or basin),
 * which the geology reads.
 */
export function finishProvinces(
  grid: CubeGrid,
  province: Uint8Array,
  height: Float32Array,
  temperature: Float32Array,
  r: Rng,
  characters?: CharacterMap,
  radius = PLANET_RADIUS,
): { preGlacial: Uint8Array } {
  const L = LITHOLOGY_TUNING;
  // Patches set per unit sphere at R₀: scaled, they keep their size (D-086).
  const ls = landformScale(radius);
  const n = grid.cellCount;
  const broad = new Noise3(r.fork('broad'));
  const preGlacial = new Uint8Array(n);
  const x = new Vec3d();
  for (let c = 0; c < n; c++) {
    grid.center(c, x);
    const land = height[c]! > 0;
    const fx = effectAt(characters, c);
    // Land outside the tectonic provinces (coastal plains on the shelf's crust) is a sedimentary basin.
    if (land && province[c] === Province.None) province[c] = Province.SedimentaryBasin;
    if (province[c] === Province.SedimentaryBasin) {
      const n1 = broad.fbm(x.x * 5 * ls, x.y * 5 * ls, x.z * 5 * ls, 3);
      if (n1 > L.karstThreshold + fx.karst) province[c] = Province.KarstPlatform;
      else if (n1 < L.loessThreshold + fx.loess) province[c] = Province.SoftSediment;
    }
    const pv = province[c]!;
    preGlacial[c] = pv;
    // Ground an ice age would have covered: shields and basins.
    if (
      land &&
      temperature[c]! < L.glaciatedBelow &&
      height[c]! < L.glaciatedMaxHeight &&
      (pv === Province.Shield ||
        pv === Province.SedimentaryBasin ||
        pv === Province.SoftSediment ||
        pv === Province.KarstPlatform)
    )
      province[c] = Province.GlaciatedLowland;
  }
  return { preGlacial };
}

/**
 * Erodibility per cell (factor on the incision), smoothed so hard and soft rock
 * meet over a few cells rather than at one edge.
 */
export function erodibilityField(grid: CubeGrid, lithology: Uint8Array): Float32Array {
  const n = grid.cellCount;
  let a = new Float32Array(n);
  for (let c = 0; c < n; c++) a[c] = exact.log(ROCK_ERODIBILITY[rockOf(lithology[c]!)] ?? 1);
  let b = new Float32Array(n);
  for (let p = 0; p < LITHOLOGY_TUNING.erodibilityBlur; p++) {
    for (let c = 0; c < n; c++) {
      let sum = 2 * a[c]!;
      let w = 2;
      for (let k = 0; k < 8; k++) {
        const nb = grid.neighbors8[c * 8 + k]!;
        if (nb >= 0) {
          sum += a[nb]!;
          w++;
        }
      }
      b[c] = sum / w;
    }
    [a, b] = [b, a];
  }
  for (let c = 0; c < n; c++) a[c] = exact.exp(a[c]!);
  return a;
}
