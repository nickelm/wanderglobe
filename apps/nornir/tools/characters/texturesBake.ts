/**
 * Bakes one set's two images from its painted color, its normals and what each texel is dyed as
 * (P-051; the encoding is in `manifest.ts`). Works at twice the final size.
 */
import sharp from 'sharp';
import { DYE_CHANNELS } from '../../src/game/items';
import type { DyeChannel } from '../../src/game/items';
import { SIZE } from './texturesAtlas';
import { luma, oklab, plane, resample, rgbOf } from './texturesImage';
import type { Plane, Rgb } from './texturesImage';

/** The size the sources are brought to and everything is told apart at (px). */
export const WORK = 2 * SIZE;
/** The detail's exponent: `manifest.ts`. */
export const GAMMA = 2.2;

export type Palette = Partial<Record<DyeChannel, Rgb>>;

export interface Painted {
  /** The painted base color in linear light, WORK square. */
  color: Plane;
  /** The index of each texel's dye channel in DYE_CHANNELS, −1 where nothing is painted. */
  channel: Int8Array;
  /** The palette of each texel. */
  palette: Int16Array;
  /** The colors the detail is relative to. */
  palettes: readonly Palette[];
  /** How far a primary or secondary texel goes toward the accent, 0 to 1. */
  toAccent?: Float32Array;
  /** Where each texel copies from (`nearestUsed`), −1 for nowhere. */
  from: Int32Array;
  /** The normal map with +y up, 0 to 1, and the occlusion; null for an open surface. */
  normal: Plane;
  occlusion: Float32Array | null;
}

export interface Baked {
  mask: Uint8Array;
  surface: Uint8Array;
  /** The painted color at the final size, and the palette of each texel (−1 where unused). */
  color: Plane;
  palette: Int16Array;
}

/** Where a channel lies in the mask's G and B. */
export const CORNERS: Record<DyeChannel, readonly [number, number]> = {
  primary: [0, 0],
  secondary: [1, 0],
  metal: [0, 1],
  accent: [1, 1],
};

/** The dyes' mix at a place of the mask, as `manifest.ts` defines it. */
export function mixDyes(palette: Palette, g: number, b: number): Rgb {
  const accent = Math.min(g, b);
  const secondary = Math.max(g - b, 0);
  const metal = Math.max(b - g, 0);
  const weights = [1 - Math.max(g, b), secondary, metal, accent];
  const base = palette.primary ?? palette.secondary ?? palette.metal ?? palette.accent;
  if (!base) throw new Error('A palette without colors');
  const out = [0, 0, 0];
  DYE_CHANNELS.forEach((c, i) => {
    const dye = palette[c] ?? base;
    for (let k = 0; k < 3; k++) out[k] += weights[i] * dye[k];
  });
  return [out[0], out[1], out[2]];
}

/** The color a texel of the mask shows with a palette. */
export function dyed(palette: Palette, r: number, g: number, b: number): Rgb {
  const m = mixDyes(palette, g, b);
  const f = (2 * r) ** GAMMA;
  return [m[0] * f, m[1] * f, m[2] * f];
}

/** How far from another dye's border a texel's own paint counts (texels of WORK). */
const MARGIN = 3;

/** The mean over a square of 2 r + 1 texels, by rows and then by columns. */
export function soften(values: Float32Array, r: number): Float32Array {
  let from = values;
  for (const step of [1, WORK]) {
    const to = new Float32Array(values.length);
    for (let i = 0; i < to.length; i++) {
      const place = step === 1 ? i % WORK : (i / WORK) | 0;
      let sum = 0;
      for (let k = -r; k <= r; k++)
        sum += from[i + step * (Math.min(WORK - 1, Math.max(0, place + k)) - place)];
      to[i] = sum / (2 * r + 1);
    }
    from = to;
  }
  return from;
}

/**
 * The detail of every texel as the mask has it. Beside a border between two
 * dyes the painted edge and the mask's do not meet to the texel, and a light texel in a dark
 * channel would show as a bright tooth under any other dye; so there it is taken from the nearest
 * texel of the same dye away from the border. A line too thin to have any keeps its own.
 */
function details(p: Painted, dye: Float32Array): Float32Array {
  const n = WORK * WORK;
  const key = Int32Array.from({ length: n }, (_, i) =>
    p.from[i] < 0 ? -1 : 4 * p.palette[p.from[i]] + p.channel[p.from[i]],
  );
  const value = new Float32Array(n);
  let front: number[] = [];
  const known = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const j = p.from[i];
    if (j < 0) {
      value[i] = 0.5;
      known[i] = 1;
      continue;
    }
    const c = p.color.data;
    const ratio =
      luma(c[3 * j], c[3 * j + 1], c[3 * j + 2]) /
      Math.max(1e-5, luma(dye[3 * i], dye[3 * i + 1], dye[3 * i + 2]));
    value[i] = 0.5 * ratio ** (1 / GAMMA);
  }
  // First along rows, then along columns: whether a square of MARGIN holds another dye.
  const mixed = new Uint8Array(n);
  for (const step of [1, WORK])
    for (let i = 0; i < n; i++) {
      const place = step === 1 ? i % WORK : (i / WORK) | 0;
      for (let k = -MARGIN; k <= MARGIN; k++) {
        const at = place + k;
        if (at < 0 || at >= WORK) continue;
        const other = i + step * k;
        if (key[other] >= 0 && key[i] >= 0 && key[other] !== key[i]) mixed[i] |= 1;
        if (step === WORK && mixed[other] & 1 && key[other] === key[i]) mixed[i] |= 2;
      }
    }
  for (let i = 0; i < n; i++)
    if (!known[i] && !mixed[i]) {
      known[i] = 1;
      front.push(i);
    }
  for (let step = 0; step < 3 * MARGIN; step++) {
    const next: number[] = [];
    for (const i of front) {
      const x = i % WORK;
      for (const m of [x > 0 ? i - 1 : -1, x < WORK - 1 ? i + 1 : -1, i - WORK, i + WORK]) {
        if (m < 0 || m >= n || known[m] || key[m] !== key[i]) continue;
        known[m] = 1;
        value[m] = value[i];
        next.push(m);
      }
    }
    front = next;
  }
  return value;
}

export function bake(p: Painted): Baked {
  const n = WORK * WORK;
  const color = plane(WORK, WORK, 3);
  const place = [new Float32Array(n), new Float32Array(n)];
  const dye = new Float32Array(3 * n).fill(1);
  const surface = plane(WORK, WORK, 4);
  for (let i = 0; i < n; i++) {
    const j = p.from[i];
    if (j < 0) {
      color.data.fill(1, 3 * i, 3 * i + 3);
      surface.data[4 * i + 2] = 1;
      surface.data[4 * i + 3] = 1;
      continue;
    }
    const name = DYE_CHANNELS[p.channel[j]];
    const t = p.toAccent?.[j] ?? 0;
    const g = name === 'primary' ? t : CORNERS[name][0];
    const b = name === 'primary' || name === 'secondary' ? t : CORNERS[name][1];
    place[0][i] = g;
    place[1][i] = b;
    dye.set(mixDyes(p.palettes[p.palette[j]], g, b), 3 * i);
    for (let k = 0; k < 3; k++) {
      color.data[3 * i + k] = p.color.data[3 * j + k];
      surface.data[4 * i + k] = 2 * p.normal.data[3 * j + k] - 1;
    }
    surface.data[4 * i + 3] = p.occlusion ? p.occlusion[j] : 1;
  }
  // The borders between dyes are a texel of the final size wide.
  const [g, b] = place.map((v) => soften(v, 1));
  const value = details(p, dye);
  const paint = plane(WORK, WORK, 3);
  for (let i = 0; i < n; i++) paint.data.set([Math.min(1, value[i]), g[i], b[i]], 3 * i);
  const [c, m, s] = [color, paint, surface].map((q) => resample(q, SIZE, SIZE));
  const byte = (v: number) => Math.round(255 * Math.min(1, Math.max(0, v)));
  const mask = Uint8Array.from(m.data, byte);
  const out = new Uint8Array(SIZE * SIZE * 3);
  const palette = new Int16Array(SIZE * SIZE).fill(-1);
  for (let i = 0; i < SIZE * SIZE; i++) {
    const [x, y, z, ao] = s.data.subarray(4 * i, 4 * i + 4);
    const long = Math.hypot(x, y, z) || 1;
    out[3 * i] = byte(0.5 + (0.5 * x) / long);
    out[3 * i + 1] = byte(0.5 + (0.5 * y) / long);
    out[3 * i + 2] = byte(ao);
    const at = p.from[2 * ((i / SIZE) | 0) * WORK + 2 * (i % SIZE)];
    if (at >= 0) palette[i] = p.palette[at];
  }
  return { mask, surface: out, color: c, palette };
}

/** The mean color of each palette's channels, over the texels `use` lets through. */
export function meanColors(
  color: Plane,
  channel: Int8Array,
  palette: Int16Array,
  count: number,
  use: (texel: number) => boolean = () => true,
): Palette[] {
  const sums = new Float64Array(count * 4 * 4);
  for (let i = 0; i < channel.length; i++) {
    if (channel[i] < 0 || palette[i] < 0 || !use(i)) continue;
    const at = 4 * (4 * palette[i] + channel[i]);
    const lab = oklab(color.data[3 * i], color.data[3 * i + 1], color.data[3 * i + 2]);
    for (let k = 0; k < 3; k++) sums[at + k] += lab[k];
    sums[at + 3]++;
  }
  return Array.from({ length: count }, (_, q) => {
    const out: Palette = {};
    DYE_CHANNELS.forEach((c, i) => {
      const s = sums.subarray(16 * q + 4 * i, 16 * q + 4 * i + 4);
      if (s[3] > 0) out[c] = rgbOf(s[0] / s[3], s[1] / s[3], s[2] / s[3]);
    });
    return out;
  });
}

/**
 * All lossy, for half the bytes. WebP halves the resolution of what it takes for color, where the
 * mask has its dyes: with `smartSubsample` a dye is off by over an eighth on less than one texel in
 * a hundred, along the borders. The surface's error is a degree or two.
 */
const ENCODING = {
  mask: { quality: 92, effort: 6, smartSubsample: true },
  surface: { quality: 92, effort: 6, smartSubsample: true },
  // What we paint ourselves is soft enough for less.
  painted: { quality: 86, effort: 6, smartSubsample: true },
  relief: { quality: 80, effort: 6, smartSubsample: true },
} as const;

/** Three channels, or four where the mask has things cut out. */
export async function writeWebp(
  data: Uint8Array,
  file: string,
  kind: keyof typeof ENCODING,
): Promise<number> {
  const channels = data.length === SIZE * SIZE * 4 ? 4 : 3;
  const info = await sharp(data, { raw: { width: SIZE, height: SIZE, channels } })
    .webp(ENCODING[kind])
    .toFile(file);
  return info.size;
}

/** An image file's bytes, RGB. */
export async function readBytes(file: string): Promise<Uint8Array> {
  return new Uint8Array(await sharp(file).removeAlpha().raw().toBuffer());
}
