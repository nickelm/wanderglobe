/** Images as float planes in linear light, and the color math of the texture bake (P-051). */
import sharp from 'sharp';

/** An image of `channels` interleaved floats per texel, top row first. */
export interface Plane {
  width: number;
  height: number;
  channels: number;
  data: Float32Array;
}

export function plane(width: number, height: number, channels: number): Plane {
  return { width, height, channels, data: new Float32Array(width * height * channels) };
}

/** An image file's first three channels as bytes. */
async function bytes(file: string): Promise<{ data: Buffer; width: number; height: number }> {
  const { data, info } = await sharp(file)
    .toColourspace('srgb')
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (info.channels !== 3) throw new Error(`${file}: ${info.channels} channels`);
  return { data, width: info.width, height: info.height };
}

export function toLinear(s: number): number {
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}
export function toSrgb(l: number): number {
  const c = Math.min(1, Math.max(0, l));
  return c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
}

/** Reads a painted color image into linear light. */
export async function loadColor(file: string): Promise<Plane> {
  const { data, width, height } = await bytes(file);
  const table = Float32Array.from({ length: 256 }, (_, i) => toLinear(i / 255));
  return { width, height, channels: 3, data: Float32Array.from(data, (b) => table[b]) };
}

/** Reads a data image (normals, occlusion) as it stands, 0 to 1. */
export async function loadData(file: string): Promise<Plane> {
  const { data, width, height } = await bytes(file);
  return { width, height, channels: 3, data: Float32Array.from(data, (b) => b / 255) };
}

/**
 * Resamples to another size, each axis for itself: a box over the source texels a target texel
 * covers when it shrinks, linear between them when it grows. `rows` and `cols` take a span of the
 * source's rows and columns, 0 to 1.
 */
export function resample(
  source: Plane,
  width: number,
  height: number,
  rows: readonly [number, number] = [0, 1],
  cols: readonly [number, number] = [0, 1],
): Plane {
  const { channels } = source;
  const wide = plane(width, source.height, channels);
  const across = kernel(source.width, width, cols[0], cols[1]);
  for (let y = 0; y < source.height; y++)
    for (let x = 0; x < width; x++)
      for (const [at, weight] of across[x])
        for (let c = 0; c < channels; c++)
          wide.data[(y * width + x) * channels + c] +=
            weight * source.data[(y * source.width + at) * channels + c];
  const out = plane(width, height, channels);
  const down = kernel(source.height, height, rows[0], rows[1]);
  const span = width * channels;
  for (let y = 0; y < height; y++)
    for (const [at, weight] of down[y])
      for (let i = 0; i < span; i++) out.data[y * span + i] += weight * wide.data[at * span + i];
  return out;
}

function kernel(from: number, to: number, start: number, end: number): [number, number][][] {
  const step = (from * (end - start)) / to;
  return Array.from({ length: to }, (_, i) => {
    const lo = from * start + i * step;
    if (step < 1) {
      const c = lo + step / 2 - 0.5;
      const a = Math.floor(c);
      const clamp = (n: number) => Math.min(from - 1, Math.max(0, n));
      return [
        [clamp(a), 1 - (c - a)],
        [clamp(a + 1), c - a],
      ];
    }
    const hi = Math.min(from, lo + step);
    const taps: [number, number][] = [];
    for (let n = Math.floor(lo + 1e-6); n < hi - 1e-6; n++)
      taps.push([n, (Math.min(n + 1, hi) - Math.max(n, lo)) / (hi - lo)]);
    return taps;
  });
}

export type Rgb = readonly [number, number, number];

/** OKLab to linear RGB. */
export function rgbOf(L: number, a: number, b: number): Rgb {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

/** Linear RGB to OKLab. */
export function oklab(r: number, g: number, b: number): [number, number, number] {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** Luminance of linear RGB. */
export const luma = (r: number, g: number, b: number): number =>
  0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Linear RGB to an sRGB hex color and back. */
export function hex(c: Rgb): string {
  return (
    '#' +
    c
      .map((v) =>
        Math.round(toSrgb(v) * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}

/**
 * Which way a normal map's green points: the sideways slope's change along y and the upward
 * slope's change along x agree in any height field. Above 0 for +y up (glTF), below for +y down.
 */
export function greenUp(normal: Plane): number {
  const p = resample(normal, normal.width >> 1, normal.height >> 1);
  const slope = (x: number, y: number, k: number) => {
    const at = 3 * (y * p.width + x);
    return (2 * p.data[at + k] - 1) / Math.max(0.2, 2 * p.data[at + 2] - 1);
  };
  let [ab, aa, bb] = [0, 0, 0];
  for (let y = 1; y < p.height - 1; y++)
    for (let x = 1; x < p.width - 1; x++) {
      const a = slope(x, y - 1, 0) - slope(x, y + 1, 0);
      const b = slope(x + 1, y, 1) - slope(x - 1, y, 1);
      if (Math.abs(a) > 0.5 || Math.abs(b) > 0.5) continue;
      ab += a * b;
      aa += a * a;
      bb += b * b;
    }
  return ab / Math.sqrt(aa * bb || 1);
}
