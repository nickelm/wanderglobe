/**
 * The brushwork of the water's surface: one tileable texture of soft noise, made in code. Every
 * pattern on the water reads it at some scale, smeared along the flow into strokes, streaks of
 * foam or the bed's dabs. Its mipmaps average what a pixel cannot show, so nothing shimmers.
 *
 * | channel | content                                              |
 * | ------- | ---------------------------------------------------- |
 * | R       | three octaves of noise, 16 cells to the texture      |
 * | G, B    | its slopes along s and t, ± `BRUSH.slope` per texel  |
 * | A       | other noise with firmer edges: dabs of a loaded brush |
 */
import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  RGBAFormat,
  UnsignedByteType,
} from 'three/webgpu';

export const BRUSH = {
  /** Texels per edge, and lattice cells of the coarsest octave. */
  size: 256,
  cells: 16,
  /** The slope a full byte stands for (height per texel). */
  slope: 0.12,
};

/** Hash of a lattice point in [0, 1). */
function hash(x: number, y: number, salt: number): number {
  let h = Math.imul(x, 0x27d4eb2f) ^ Math.imul(y, 0x165667b1) ^ Math.imul(salt, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Tileable value noise with `cells` lattice cells over the texture, at texel (x, y). */
function noise(x: number, y: number, cells: number, salt: number): number {
  const u = (x / BRUSH.size) * cells;
  const v = (y / BRUSH.size) * cells;
  const i = Math.floor(u);
  const j = Math.floor(v);
  const f = u - i;
  const g = v - j;
  const a = f * f * (3 - 2 * f);
  const b = g * g * (3 - 2 * g);
  const at = (p: number, q: number) => hash((i + p) % cells, (j + q) % cells, salt);
  const lo = at(0, 0) + (at(1, 0) - at(0, 0)) * a;
  const hi = at(0, 1) + (at(1, 1) - at(0, 1)) * a;
  return lo + (hi - lo) * b;
}

function octaves(salt: number, weights: readonly number[]): Float32Array {
  const n = BRUSH.size;
  const out = new Float32Array(n * n);
  let lo = Infinity;
  let hi = -Infinity;
  for (let y = 0, q = 0; y < n; y++)
    for (let x = 0; x < n; x++, q++) {
      let h = 0;
      weights.forEach((w, o) => {
        h += w * noise(x, y, BRUSH.cells * 2 ** o, salt + o);
      });
      out[q] = h;
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
  return out.map((h) => (h - lo) / (hi - lo));
}

/** The texture's bytes, RGBA. */
export function brushBytes(): Uint8Array<ArrayBuffer> {
  const n = BRUSH.size;
  const soft = octaves(11, [0.55, 0.3, 0.15]);
  const dabs = octaves(29, [0.7, 0.2, 0.1]);
  const out = new Uint8Array(4 * n * n);
  const byte = (x: number) => Math.round(255 * Math.min(1, Math.max(0, x)));
  for (let y = 0, q = 0; y < n; y++)
    for (let x = 0; x < n; x++, q++) {
      const at = (a: number, b: number) => soft[((y + b + n) % n) * n + ((x + a + n) % n)]!;
      const e = Math.min(1, Math.max(0, (dabs[q]! - 0.38) / 0.24));
      out.set(
        [
          byte(soft[q]!),
          byte(0.5 + (at(1, 0) - at(-1, 0)) / (4 * BRUSH.slope)),
          byte(0.5 + (at(0, 1) - at(0, -1)) / (4 * BRUSH.slope)),
          byte(e * e * (3 - 2 * e)),
        ],
        4 * q,
      );
    }
  return out;
}

export function brushTexture(): DataTexture {
  const t = new DataTexture(brushBytes(), BRUSH.size, BRUSH.size, RGBAFormat, UnsignedByteType);
  t.name = 'water brushwork';
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}
