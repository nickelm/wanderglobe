/**
 * What the water carries: accumulations over the global drainage beyond its discharge. Each cell
 * passes its load to its receiver, upstream cells first, so every value is a sum (or a decayed
 * maximum) over the catchment. Lakes trap the load.
 */
import * as exact from '../../core/exact';
import { NEIGHBOR_OFFSETS } from '../../core/cubeGrid';
import { Biome } from '../biomes';
import { neighbors8 } from '../drainage';
import type { Drainage } from '../drainage';
import { Rock, rockOf } from '../lithology';
import { Province } from '../provinces';
import { smoothstep } from './hydraulics';

export const FIELD_TUNING = {
  /** Sediment yield (t/km²/yr) of steep, soft, wet ground, and the slope that counts as steep. */
  yield: 1400,
  yieldSlope: 0.14,
  /** Share of the load a lake cell keeps. */
  trap: 0.85,
  /** Coarse gravel wears down over this distance (m). */
  gravelWear: 30_000,
  /** A valley glacier's reach past its ice: the share kept per cell downstream. */
  glacierDecay: 0.94,
};

/** Dryness by biome, 0 to 1. */
const ARID: Partial<Record<number, number>> = {
  [Biome.ColdDesert]: 0.85,
  [Biome.HotDesert]: 1,
  [Biome.RockyDesert]: 1,
  [Biome.RedRockDesert]: 1,
  [Biome.FogDesert]: 1,
  [Biome.Shrubland]: 0.55,
  [Biome.Savanna]: 0.4,
  [Biome.TemperateGrassland]: 0.2,
};

/** Share of ground an ice age covered, by biome, 0 to 1. */
const ICE: Partial<Record<number, number>> = {
  [Biome.IceSheet]: 1,
  [Biome.Alpine]: 0.9,
  [Biome.Tundra]: 0.8,
  [Biome.Taiga]: 0.3,
};

/** How fast each rock wears, relative to till. */
const SOFT: Record<number, number> = {
  [Rock.None]: 0.5,
  [Rock.Granite]: 0.35,
  [Rock.Schist]: 0.8,
  [Rock.Sandstone]: 0.9,
  [Rock.Shale]: 2,
  [Rock.Limestone]: 0.5,
  [Rock.Basalt]: 0.4,
  [Rock.Ash]: 1.8,
  [Rock.Loess]: 3,
  [Rock.Till]: 1.25,
};

export interface WaterFieldsInput {
  n: number;
  radius: number;
  height: Float32Array;
  drainage: Drainage;
  biome: Uint8Array;
  treeline: Float32Array;
  lithology?: Uint8Array;
  province?: Uint8Array;
  /** Boundary uplift (reference m): how much relief of its own the ground carries. */
  uplift?: Float32Array;
}

export interface WaterFields {
  /** Land cells, each after all that drain into it. */
  order: Int32Array;
  /** Catchment (km²), the cell's own included. */
  area: Float32Array;
  /** Suspended load (t/yr). */
  sediment: Float32Array;
  /** Coarse gravel from ice and steep ground, 0 to about 1. */
  gravel: Float32Array;
  /** Glaciers' reach, 0 to 1: the ground's own ice and the valley glaciers it fed. */
  ice: Float32Array;
  /** Dryness, 0 to 1. */
  arid: Float32Array;
  /** Steepest fall to a neighbor (m/m). */
  slope: Float32Array;
}

/** The fields that streams are still built from once the plan is made. */
export type KeptFields = Omit<WaterFields, 'order' | 'area'>;

export function keptFields(f: KeptFields): KeptFields {
  const { sediment, gravel, ice, arid, slope } = f;
  return { sediment, gravel, ice, arid, slope };
}

/** The area (m²) of cell (i, j) of a face on an n-per-face grid. */
export function cellArea(n: number, i: number, j: number, radius: number): number {
  const x = exact.tan((Math.PI / 4) * ((2 * (i + 0.5)) / n - 1));
  const y = exact.tan((Math.PI / 4) * ((2 * (j + 0.5)) / n - 1));
  const side = ((Math.PI / 2) * radius) / n;
  return (side * side * (1 + x * x) * (1 + y * y)) / exact.pow(1 + x * x + y * y, 1.5);
}

export function waterFields(input: WaterFieldsInput): WaterFields {
  const { n, radius, height, drainage, biome, treeline } = input;
  const t = FIELD_TUNING;
  const { receiver, discharge, lakeDepth } = drainage;
  const count = 6 * n * n;
  const nb = new Int32Array(8);
  const cell = ((Math.PI / 2) * radius) / n;
  const pending = new Uint8Array(count);
  let land = 0;
  for (let c = 0; c < count; c++) {
    if (height[c]! > 0 || lakeDepth[c]! > 0) land++;
    const r = receiver[c]!;
    if (r >= 0) pending[r]!++;
  }
  const area = new Float32Array(count);
  const sediment = new Float32Array(count);
  const gravel = new Float32Array(count);
  const ice = new Float32Array(count);
  const arid = new Float32Array(count);
  const slope = new Float32Array(count);
  for (let c = 0; c < count; c++) {
    const h = height[c]!;
    if (h <= 0) continue;
    let s = 0;
    neighbors8(n, c, nb);
    for (let k = 0; k < 8; k++) {
      const q = nb[k]!;
      if (q >= 0)
        s = Math.max(
          s,
          (h - Math.max(0, height[q]!)) /
            (NEIGHBOR_OFFSETS[k]![0] === 0 || NEIGHBOR_OFFSETS[k]![1] === 0 ? cell : 1.414 * cell),
        );
    }
    slope[c] = s;
    const b = biome[c]!;
    arid[c] = ARID[b] ?? 0;
    const above = smoothstep(-700, 300, h - treeline[c]!) * (1 - arid[c]!);
    const lowland = input.province?.[c] === Province.GlaciatedLowland ? 0.6 : 0;
    ice[c] = Math.max(ICE[b] ?? 0, above, lowland);
  }
  const order = new Int32Array(land);
  let head = 0;
  let tail = 0;
  for (let c = 0; c < count && tail < land; c++)
    if ((height[c]! > 0 || lakeDepth[c]! > 0) && pending[c] === 0) order[tail++] = c;
  const wear = exact.exp(-cell / t.gravelWear);
  while (head < tail) {
    const c = order[head++]!;
    const j = Math.floor((c % (n * n)) / n);
    const km2 = cellArea(n, c % n, j, radius) / 1e6;
    area[c]! += km2;
    const lith = input.lithology?.[c];
    const soft = lith === undefined ? 1 : (SOFT[rockOf(lith)] ?? 1);
    const s = slope[c]!;
    const wet = 1 - 0.5 * arid[c]!;
    sediment[c]! += km2 * t.yield * Math.min(1, s / t.yieldSlope) * Math.min(1.6, soft) * wet;
    // Gravel: ice and steep ground supply it, by the share of the water that comes from there.
    const own =
      Math.max(
        smoothstep(0.35, 0.9, ice[c]!) * smoothstep(0.004, 0.05, s),
        smoothstep(0.08, 0.25, s),
      ) * (biome[c] === Biome.IceSheet ? 1.2 : 1);
    gravel[c] = Math.max(gravel[c]!, own);
    if (lakeDepth[c]! > 0.5) {
      sediment[c]! *= 1 - t.trap;
      gravel[c]! *= 1 - t.trap;
    }
    const r = receiver[c]!;
    if (r < 0) continue;
    area[r]! += area[c]!;
    sediment[r]! += sediment[c]!;
    const share = Math.min(1, discharge[c]! / Math.max(discharge[r]!, 1e-6));
    gravel[r] = Math.max(gravel[r]!, gravel[c]! * wear * Math.sqrt(share));
    // Glaciers run down valleys where the ground is steep enough to feed them.
    if (ice[c]! > 0.5 && height[r]! > 0)
      ice[r] = Math.max(ice[r]!, ice[c]! * t.glacierDecay * (share > 0.35 ? 1 : 0.7));
    if (--pending[r]! === 0 && tail < land && (height[r]! > 0 || lakeDepth[r]! > 0))
      order[tail++] = r;
  }
  return { order: order.subarray(0, tail), area, sediment, gravel, ice, arid, slope };
}
