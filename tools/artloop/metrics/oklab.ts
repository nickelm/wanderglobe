/**
 * OKLab, Björn Ottosson's perceptual space, as the art loop's color basis (WP-2.110a, P-046,
 * Section 3: all color work is in OKLab or OKLCh). Conversions start at sRGB bytes and go
 * through linear light; the Euclidean distance in the space is ΔE.
 *
 * Locked code (P-046, Section 3): the loop's iterations never edit this file.
 */
import { srgbByteToLinear } from '../srgb';

/** The linear light of each sRGB byte, 0 to 255, as one table. */
export const BYTE_LINEAR = new Float32Array(256);
for (let b = 0; b < 256; b++) BYTE_LINEAR[b] = srgbByteToLinear(b);

/** A color in OKLab. */
export interface Lab {
  L: number;
  a: number;
  b: number;
}

/** One sRGB pixel's bytes (0 to 255 each) as OKLab. */
export function byteToOklab(r: number, g: number, b: number): Lab {
  const lr = BYTE_LINEAR[r]!;
  const lg = BYTE_LINEAR[g]!;
  const lb = BYTE_LINEAR[b]!;
  // Linear light to the cone-like LMS, then its cube root, then the lab axes.
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995421 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return {
    L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

/** An image as OKLab and as linear light, one entry per pixel. */
export interface OklabImage {
  width: number;
  height: number;
  /** OKLab lightness, one per pixel. */
  L: Float32Array;
  /** OKLab a and b, one per pixel each. */
  a: Float32Array;
  b: Float32Array;
  /** Linear sRGB, three per pixel (r, g, b). */
  linear: Float32Array;
}

/** An RGB image's bytes (three per pixel, as the renderer's frames read back) as OKLab. */
export function oklabImage(rgb: Uint8Array, width: number, height: number): OklabImage {
  const n = width * height;
  const L = new Float32Array(n);
  const a = new Float32Array(n);
  const b = new Float32Array(n);
  const linear = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const r = BYTE_LINEAR[rgb[i * 3]!]!;
    const g = BYTE_LINEAR[rgb[i * 3 + 1]!]!;
    const u = BYTE_LINEAR[rgb[i * 3 + 2]!]!;
    linear[i * 3] = r;
    linear[i * 3 + 1] = g;
    linear[i * 3 + 2] = u;
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * u);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995421 * g + 0.1073969566 * u);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * u);
    L[i] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
    a[i] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    b[i] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  }
  return { width, height, L, a, b, linear };
}

/** The perceptual distance ΔE between two OKLab colors. */
export function deltaE(x: Lab, y: Lab): number {
  return Math.hypot(x.L - y.L, x.a - y.a, x.b - y.b);
}

/** The chroma of an OKLab color. */
export function chromaOf(x: Lab): number {
  return Math.hypot(x.a, x.b);
}

/** The hue of an OKLab color, radians. */
export function hueOf(x: Lab): number {
  return Math.atan2(x.b, x.a);
}
