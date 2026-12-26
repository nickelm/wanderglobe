/**
 * The brushwork of the water's surface: two tileable textures of soft noise, made in code. Their
 * mipmaps average what a pixel cannot show, so nothing shimmers.
 *
 * `brushTexture` is round dabs: the bed's stones, and patches of wind and calm.
 *
 * | channel | content                                               |
 * | ------- | ----------------------------------------------------- |
 * | R       | three octaves of noise, 16 cells to the texture       |
 * | G, B    | its slopes along s and t, ± `BRUSH.slope` per texel   |
 * | A       | other noise with firmer edges: dabs of a loaded brush |
 *
 * `strokeTexture` is strokes: the same noise drawn out along a line, a layer for each of
 * `STROKES.turns` headings over half a turn. The texture's coordinates cannot turn with the flow
 * without a seam, but a blend of the two layers nearest the flow's heading does, and as all layers
 * are smears of one noise, the blend is a stroke too.
 *
 * | channel | content                                                             |
 * | ------- | ------------------------------------------------------------------- |
 * | R       | the noise along the layer's heading                                 |
 * | G, B    | its slopes along s and t                                            |
 * | A       | finer noise, 32 cells to the texture, across the layer's heading    |
 */
import {
  DataArrayTexture,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  RGBAFormat,
  UnsignedByteType,
} from 'three/webgpu';
import { cos, sin } from '../../../../core/exact';

export const BRUSH = {
  /** Texels per edge, a power of two, and lattice cells of the coarsest octave. */
  size: 256,
  cells: 16,
  /** The slope a full byte stands for (height per texel). */
  slope: 0.12,
};

export const STROKES = {
  size: BRUSH.size,
  /** Layers over half a turn: layer k is drawn out along the angle πk / turns from s to t. */
  turns: 16,
  /**
   * Where along the heading the noise is laid down again (texels), and for A across it. Few places
   * keep a stroke's ragged edge, which an even smear blurs; uneven ones keep it from a comb. They
   * are the same from both ends, since half a turn on the first layer follows the last.
   */
  along: [-21, -8, 8, 21] as const,
  across: [-12, -5, 5, 12] as const,
  /** Each channel's spread over its mean in the bytes: height, slope per texel, height. */
  gain: { height: 1.5, slope: 9, across: 1.5 },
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

function octaves(salt: number, weights: readonly number[], cells = BRUSH.cells): Float32Array {
  const n = BRUSH.size;
  const out = new Float32Array(n * n);
  let lo = Infinity;
  let hi = -Infinity;
  for (let y = 0, q = 0; y < n; y++)
    for (let x = 0; x < n; x++, q++) {
      let h = 0;
      weights.forEach((w, o) => {
        h += w * noise(x, y, cells * 2 ** o, salt + o);
      });
      out[q] = h;
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
  return out.map((h) => (h - lo) / (hi - lo));
}

const byte = (x: number) => Math.round(255 * Math.min(1, Math.max(0, x)));

/** The dabs' bytes, RGBA. */
export function brushBytes(): Uint8Array<ArrayBuffer> {
  const n = BRUSH.size;
  const soft = octaves(11, [0.55, 0.3, 0.15]);
  const dabs = octaves(29, [0.7, 0.2, 0.1]);
  const out = new Uint8Array(4 * n * n);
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

/** The mean of `from` at `places` along `angle` (texels). */
function drawnOut(from: Float32Array, angle: number, places: readonly number[]): Float32Array {
  const { size: n } = STROKES;
  const out = new Float32Array(n * n);
  const share = 1 / places.length;
  for (const place of places) {
    const dx = Math.round(place * cos(angle)) + n;
    const dy = Math.round(place * sin(angle)) + n;
    for (let y = 0, q = 0; y < n; y++) {
      const row = ((y + dy) % n) * n;
      for (let x = 0; x < n; x++, q++) out[q]! += share * from[row + ((x + dx) & (n - 1))]!;
    }
  }
  return out;
}

const mean = (a: Float32Array) => a.reduce((sum, h) => sum + h, 0) / a.length;

/** The strokes' bytes, RGBA, layer after layer. */
export function strokeBytes(): Uint8Array<ArrayBuffer> {
  const { size: n, turns, gain } = STROKES;
  const soft = octaves(11, [0.55, 0.3, 0.15]);
  const other = octaves(47, [0.65, 0.35], 2 * BRUSH.cells);
  const level = mean(soft);
  const otherLevel = mean(other);
  const out = new Uint8Array(4 * n * n * turns);
  for (let k = 0, o = 0; k < turns; k++) {
    const angle = (Math.PI * k) / turns;
    const h = drawnOut(soft, angle, STROKES.along);
    const across = drawnOut(other, angle + Math.PI / 2, STROKES.across);
    for (let y = 0, q = 0; y < n; y++) {
      const row = y * n;
      const above = ((y + 1) & (n - 1)) * n;
      const below = ((y - 1) & (n - 1)) * n;
      for (let x = 0; x < n; x++, q++, o += 4) {
        const ds = h[row + ((x + 1) & (n - 1))]! - h[row + ((x - 1) & (n - 1))]!;
        const dt = h[above + x]! - h[below + x]!;
        out[o] = byte(0.5 + (h[q]! - level) * gain.height);
        out[o + 1] = byte(0.5 + 0.5 * ds * gain.slope);
        out[o + 2] = byte(0.5 + 0.5 * dt * gain.slope);
        out[o + 3] = byte(0.5 + (across[q]! - otherLevel) * gain.across);
      }
    }
  }
  return out;
}

function painted<T extends DataTexture | DataArrayTexture>(t: T, name: string): T {
  t.name = name;
  t.format = RGBAFormat;
  t.type = UnsignedByteType;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

export const brushTexture = (): DataTexture =>
  painted(new DataTexture(brushBytes(), BRUSH.size, BRUSH.size), 'water brushwork');

export const strokeTexture = (): DataArrayTexture =>
  painted(
    new DataArrayTexture(strokeBytes(), STROKES.size, STROKES.size, STROKES.turns),
    'water strokes',
  );
