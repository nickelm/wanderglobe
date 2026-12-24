/**
 * A tile's water cells as two four-channel layers for the GPU (docs/water/water-data.md), as half
 * floats for an `rgba16float` texture or as floats for an `rgba32float` one:
 *
 * | layer | R                            | G             | B              | A               |
 * | ----- | ---------------------------- | ------------- | -------------- | --------------- |
 * | a     | the water's level − base (m) | depth (m)     | flow east (m/s) | flow north (m/s) |
 * | b     | turbulence                   | turbidity     | shore (m)      | kind            |
 *
 * The level and the depth run on over dry ground, where the depth is negative, so a linear filter
 * finds the waterline between two cells; the kind alone has to be read unfiltered.
 *
 * A half float holds meters to a centimeter only near 0, so the level is given over the tile's
 * `base`, a whole multiple of `PACK.base`, in steps of `PACK.step`. Two tiles that share a cell
 * give the same `base + R` while it lies within 8 m of both bases, and else differ by a half
 * float's own step there (8 mm at 16 m, 6 cm at 100 m). Every other channel is the same word.
 */
import { toHalf } from '../gpu/tileSynth';
import { NO_WATER } from './waterData';
import type { WaterCells } from './waterData';

export const PACK = {
  /** The bases' step, and the level's (m). */
  base: 16,
  step: 1 / 256,
  /** The deepest water a layer tells (m). */
  deepest: 4000,
  /** Values per cell and layer. */
  channels: 4,
};

export interface PackedWater<T extends Uint16Array | Float32Array = Uint16Array | Float32Array> {
  /** Texels per edge: the tile's cells and its border. */
  width: number;
  border: number;
  base: number;
  a: T;
  b: T;
}

/** The tile's base: the middle of its water's levels, on a whole multiple of `PACK.base`. */
function baseOf(c: WaterCells): number {
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of c.level)
    if (v !== NO_WATER) {
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  return lo > hi ? 0 : Math.round((lo + hi) / 2 / PACK.base) * PACK.base;
}

function pack<T extends Uint16Array | Float32Array>(
  c: WaterCells,
  a: T,
  b: T,
  word: (x: number) => number,
): PackedWater<T> {
  const base = baseOf(c);
  const { step, deepest } = PACK;
  for (let q = 0, o = 0; q < c.level.length; q++, o += 4) {
    const level = c.level[q]!;
    a[o] = word(level === NO_WATER ? 0 : Math.round(level / step) * step - base);
    a[o + 1] = word(Math.min(deepest, c.depth[q]!));
    a[o + 2] = word(c.flowEast[q]!);
    a[o + 3] = word(c.flowNorth[q]!);
    b[o] = word(c.turbulence[q]!);
    b[o + 1] = word(c.turbidity[q]!);
    b[o + 2] = word(c.shore[q]!);
    b[o + 3] = word(c.kind[q]!);
  }
  return { width: c.stride, border: c.border, base, a, b };
}

/** The cells as half floats, for two `rgba16float` textures of `width`² texels. */
export function packWaterCells(
  c: WaterCells,
  out?: Pick<PackedWater<Uint16Array>, 'a' | 'b'>,
): PackedWater<Uint16Array> {
  const n = PACK.channels * c.level.length;
  return pack(c, out?.a ?? new Uint16Array(n), out?.b ?? new Uint16Array(n), toHalf);
}

/** The same as floats, for `rgba32float` textures or a storage buffer. */
export function packWaterFloats(
  c: WaterCells,
  out?: Pick<PackedWater<Float32Array>, 'a' | 'b'>,
): PackedWater<Float32Array> {
  const n = PACK.channels * c.level.length;
  return pack(c, out?.a ?? new Float32Array(n), out?.b ?? new Float32Array(n), (x) => x);
}
