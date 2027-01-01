/**
 * The forest's painted kit (WP-2.54a, its cost follow-up): the near trees' bark and leaf clusters,
 * baked once into tiling textures, so the shaders read them in one or two texture fetches instead
 * of evaluating gradient and cellular noise per pixel every frame (`forestPaint.ts`).
 *
 * - **Bark** (`BARK_KIT`): a texture array, one layer per bark kind (`BARK`), each a tile that
 *   wraps once round the trunk (u: the angle round the tree's axis) and repeats every `period` m
 *   up it (v). Each texel is the bark's tone at the point of a trunk of `radius` m at that angle
 *   and height, from the same formulas and the same look (`BARK_LOOK`) as the per-pixel bark of
 *   before: furrows counted round the trunk, plates and lenticels in meters on the trunk of
 *   `radius`, and the large patches of lighter and darker bark baked in. Every lattice repeats
 *   a whole number of times over the tile, so it has no seam (its frequencies along the trunk
 *   are rounded to that). RGB is the tone over `BARK_TONE_MAX` as painted; the mipmaps average a
 *   far trunk to its mean (`BARK_MEANS`), which the shader lifts to 1; A carries the birch's blotch noise, which
 *   the shader darkens toward the foot.
 * - **Leaves** (`LEAF_KIT`): a 3D tile of `cells` leaf clusters a side that wraps on all three
 *   axes, read in the tree's frame at each octave's scale. Each texel holds a cluster's
 *   tone (its own value, lighter toward its top, a dark gap toward its border), its normal's lean
 *   and its radial position `s`, as the cellular noise of before gave them.
 *
 * Deterministic: pure hash noise from fixed salts, the same kit in every world. Pure: no DOM, no
 * GPU; it runs in `forestKit.worker.ts` in the browser and in process in Node.
 */

import * as exact from '../core/exact';
import type { LeafKind } from './leafKit';

/** The bark's kinds (the near trees' per-mesh `bark`), and their layers in the bark array. */
export const BARK = { furrowed: 0, plated: 1, birch: 2 } as const;

/**
 * The bark's look: the furrows' and the lenticels' sizes (m), how dark they are, and the patches'
 * size and spread.
 */
export const BARK_LOOK = {
  /**
   * Furrowed: `count` ridges round the trunk, wandering by up to `wander` of their spacing over
   * `length` m up it; furrows `dark` darker.
   */
  furrowed: { count: 16, length: 2.2, wander: 0.9, dark: 0.58 },
  /** Plated: plates `width` m across and `length` m tall; cracks `dark` darker; a warm plate. */
  plated: { width: 0.16, length: 0.3, dark: 0.6, warm: [1.12, 1.0, 0.88] as const },
  /** Birch: lenticels `width` m long and `length` m tall, `dark`; dark patches near the foot. */
  birch: { width: 0.07, length: 0.012, dark: 0.7, foot: 1.6 },
  /** Patches of lighter and darker bark (m) and their spread (±). */
  patch: 0.7,
  patchSpread: 0.22,
} as const;

/**
 * The bark kit: texels round the trunk and up it, and per layer (in `BARK` order) the tile's
 * height up the trunk (m) and the trunk radius (m) its metric patterns are painted for: a thicker
 * trunk has more plates round it, a thinner one fewer, as furrows always did.
 */
export const BARK_KIT = {
  width: 512,
  height: 512,
  layers: [
    { kind: 'furrowed', period: 8.8, radius: 0.6 },
    { kind: 'plated', period: 2.4, radius: 0.6 },
    { kind: 'birch', period: 2.4, radius: 0.45 },
  ],
} as const;

/**
 * Each bark layer's mean tone per channel (`bakeBark`'s `means`, tests/forestKit.test.ts): a
 * near trunk wears the tone as painted, as before the bake, and a far one is lifted to the
 * tree's own color, as the fade to the mean did.
 */
export const BARK_MEANS = [
  [0.949, 0.949, 0.95],
  [0.732, 0.679, 0.627],
  [0.881, 0.881, 0.882],
] as const;

/** The bark's encoding: a byte b stands for b / 255 · BARK_TONE_MAX. */
export const BARK_TONE_MAX = 2;

/**
 * The leaf clusters' look: the value spread between clusters, the lift toward a cluster's top
 * (of its radius) and the darkening of the gaps between them (from `gapFrom` of the radius), and
 * how far a cluster's normal leans out at its border.
 */
export const LEAF_LOOK = { spread: 0.45, top: 0.3, gapFrom: 0.8, gap: 0.2, lean: 0.55 } as const;

/** The leaf kit: `cells` clusters a side, `texels` texels a cluster. */
export const LEAF_KIT = { cells: 4, texels: 16 } as const;

/** The leaves' tone encoding: a byte b stands for b / 255 · LEAF_TONE_MAX. */
export const LEAF_TONE_MAX = 2;

/** What the worker is asked for: the kit, or the grown trees' leaf atlas of a kind (WP-2.248c). */
export interface ForestKitRequest {
  leaves?: LeafKind;
  /** The undergrowth's sprays (`sprayKit.ts`, WP-2.159). */
  sprays?: boolean;
  /** The ferns' fronds and the open land's bushes (`openKit.ts`, WP-2.160a). */
  open?: boolean;
}

/** The forest kit's level-0 data. */
export interface ForestKit {
  bark: {
    width: number;
    height: number;
    layers: number;
    /** RGBA8 per texel, layer after layer: the tone (BARK_TONE_MAX scale), A the birch's blotches. */
    data: Uint8Array;
  };
  leaves: {
    /** Texels a side. */
    size: number;
    /** RGBA8 per texel: the lean (×LEAF_LOOK.lean, 0.5 none) and the tone (LEAF_TONE_MAX scale). */
    cluster: Uint8Array;
    /** R8 per texel: the radial position `s`, 0 at a cluster's site, 1 on its border. */
    radial: Uint8Array;
  };
  /** Milliseconds the baking took. */
  ms: number;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const fract = (x: number) => x - Math.floor(x);
const wrap = (i: number, n: number) => (n > 0 ? ((i % n) + n) % n : i);

/** An integer hash of a lattice point and a salt, as 32 bits. */
function hash3(x: number, y: number, z: number, salt: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x1b873593) ^ salt;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
/** Ten bits of a hash from `shift`, in [0, 1], as the shaders' `hashBitsNode`. */
const bits = (h: number, shift: number) => ((h >>> shift) & 1023) / 1023;

/**
 * Gradient noise in about [-1, 1] (MaterialX's Perlin noise, as the shaders' `mx_noise_float`):
 * its lattice repeats every `py` cells along y (0: not at all), and along x and z every `px`
 * and `pz` cells.
 */
function perlin(x: number, y: number, z: number, salt: number, py = 0, px = 0, pz = 0): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  const u = fade(fx);
  const v = fade(fy);
  const w = fade(fz);
  const grad = (dx: number, dy: number, dz: number) => {
    const h = hash3(wrap(ix + dx, px), wrap(iy + dy, py), wrap(iz + dz, pz), salt) & 15;
    const gx = fx - dx;
    const gy = fy - dy;
    const gz = fz - dz;
    const a = h < 8 ? gx : gy;
    const b = h < 4 ? gy : h === 12 || h === 14 ? gx : gz;
    return (h & 1 ? -a : a) + (h & 2 ? -b : b);
  };
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const r = lerp(
    lerp(lerp(grad(0, 0, 0), grad(1, 0, 0), u), lerp(grad(0, 1, 0), grad(1, 1, 0), u), v),
    lerp(lerp(grad(0, 0, 1), grad(1, 0, 1), u), lerp(grad(0, 1, 1), grad(1, 1, 1), u), v),
    w,
  );
  return 0.982 * r;
}

/** One octave of cellular noise at a point: radial position, the unit vector out from the site, its hash. */
interface Cell {
  s: number;
  out: [number, number, number];
  hash: number;
}

/**
 * Cellular noise at (x, y, z) in cells, sites jittered over the middle half of their cells (as
 * the shaders' `clumpsAt`), the lattice repeating every `px`, `py` and `pz` cells (0: not at
 * all): `s` is 0 at the nearest site and 1 on the bisector with the second nearest.
 */
function cellular(x: number, y: number, z: number, salt: number, px = 0, py = 0, pz = 0): Cell {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  let f1 = Infinity;
  let f2 = Infinity;
  let out: [number, number, number] = [0, 0, 1];
  let best = 0;
  for (let dz = -1; dz <= 1; dz++)
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const cx = ix + dx;
        const cy = iy + dy;
        const cz = iz + dz;
        const h = hash3(wrap(cx, px), wrap(cy, py), wrap(cz, pz), salt);
        const rx = x - (cx + 0.25 + 0.5 * bits(h, 0));
        const ry = y - (cy + 0.25 + 0.5 * bits(h, 10));
        const rz = z - (cz + 0.25 + 0.5 * bits(h, 20));
        const d = rx * rx + ry * ry + rz * rz;
        if (d < f1) {
          f2 = f1;
          f1 = d;
          out = [rx, ry, rz];
          best = h;
        } else if (d < f2) f2 = d;
      }
  const d1 = Math.sqrt(f1);
  const d2 = Math.sqrt(f2);
  const len = Math.max(d1, 1e-9);
  return {
    s: Math.min(1, Math.max(0, (2 * d1) / Math.max(d1 + d2, 1e-9))),
    out: [out[0] / len, out[1] / len, out[2] / len],
    hash: best,
  };
}

/** Cells of `size` m over `period` m, rounded to a whole number so the tile repeats. */
const cellsOver = (period: number, size: number) => Math.max(1, Math.round(period / size));

/**
 * One bark layer's tones (linear RGB, before normalizing) and its A channel at texel (u, v) of the
 * tile, u round the trunk and v up it, both in [0, 1).
 */
function barkTexel(kind: number, u: number, v: number): [number, number, number, number] {
  const L = BARK_KIT.layers[kind]!;
  const a = 2 * Math.PI * u;
  const rx = exact.cos(a);
  const rz = exact.sin(a);
  const R = L.radius;
  const V = L.period;
  // Along the trunk each lattice repeats a whole number of times over the tile.
  const along = (size: number) => {
    const n = cellsOver(V, size);
    return { y: v * n, n };
  };
  let r: number;
  let g: number;
  let b: number;
  let alpha = 0.5;
  if (kind === BARK.furrowed) {
    const F = BARK_LOOK.furrowed;
    const w = along(F.length);
    const wander = perlin(rx * 1.6, w.y, rz * 1.6, 0x51ed27, w.n);
    const t = u * F.count + wander * F.wander;
    const across = Math.abs(fract(t) - 0.5) * 2;
    const k = along(F.length * 0.35);
    const broken = smooth(-0.35, 0.05, perlin(rx * 5, k.y, rz * 5, 0x2f6b13, k.n));
    const furrow = smooth(0.62, 0.86, across) * broken;
    r = g = b = 1.1 - furrow * F.dark - across * 0.08;
  } else if (kind === BARK.plated) {
    const P = BARK_LOOK.plated;
    const k = along(P.length);
    const c = cellular((rx * R) / P.width, k.y, (rz * R) / P.width, 0x5a3c17, 0, k.n, 0);
    const crack = smooth(0.62, 0.92, c.s);
    const value = (bits(c.hash, 4) - 0.5) * 0.3 + 1.1;
    const dark = 1 - P.dark;
    r = P.warm[0] * value + (dark - P.warm[0] * value) * crack;
    g = P.warm[1] * value + (dark - P.warm[1] * value) * crack;
    b = P.warm[2] * value + (dark - P.warm[2] * value) * crack;
  } else {
    const B = BARK_LOOK.birch;
    const k = along(B.length);
    const dash = smooth(
      0.22,
      0.4,
      perlin((rx * R) / B.width, k.y, (rz * R) / B.width, 0x7c1d55, k.n),
    );
    const o = along(1 / 2.2);
    const n = perlin(rx * R * 2.2, o.y, rz * R * 2.2, 0x3e9a61, o.n);
    // The blotches as they are above the foot; the shader adds the foot's (from A).
    const blot = smooth(0.15, 0.4, n) * 0.75;
    r = g = b = 1.08 - Math.max(dash * B.dark, blot);
    alpha = Math.min(1, Math.max(0, n * 0.5 + 0.5));
  }
  // Patches of lighter and darker bark, a little warmer where lighter.
  const pp = along(BARK_LOOK.patch);
  const n3 = perlin((rx * R) / BARK_LOOK.patch, pp.y, (rz * R) / BARK_LOOK.patch, 0x1f4a3d, pp.n);
  const s = n3 * BARK_LOOK.patchSpread;
  return [r * (1 + s), g * (1 + 0.9 * s), b * (1 + 0.75 * s), alpha];
}

const byte = (x: number) => Math.min(255, Math.max(0, Math.round(x)));

/**
 * Bakes one bark layer: RGBA8, the tone as painted (the shader lifts its mean to 1 as a pixel
 * grows, by `BARK_MEANS`), and the tone's mean per channel.
 */
export function bakeBark(kind: number, width = BARK_KIT.width, height = BARK_KIT.height) {
  const n = width * height;
  const rgb = [new Float32Array(n), new Float32Array(n), new Float32Array(n)] as const;
  const alpha = new Float32Array(n);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const t = barkTexel(kind, (x + 0.5) / width, (y + 0.5) / height);
      const i = y * width + x;
      rgb[0][i] = t[0];
      rgb[1][i] = t[1];
      rgb[2][i] = t[2];
      alpha[i] = t[3];
    }
  const means = rgb.map((ch) => {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += ch[i]!;
    return sum / n;
  });
  const out = new Uint8Array(n * 4);
  const k = 255 / BARK_TONE_MAX;
  for (let i = 0; i < n; i++) {
    out[i * 4] = byte(rgb[0][i]! * k);
    out[i * 4 + 1] = byte(rgb[1][i]! * k);
    out[i * 4 + 2] = byte(rgb[2][i]! * k);
    out[i * 4 + 3] = byte(alpha[i]! * 255);
  }
  return { data: out, means };
}

/** Bakes the leaf clusters: the 3D tile's two textures' data. */
export function bakeLeaves(cells: number = LEAF_KIT.cells, texels: number = LEAF_KIT.texels) {
  const size = cells * texels;
  const n = size * size * size;
  const tone = new Float32Array(n);
  const cluster = new Uint8Array(n * 4);
  const radial = new Uint8Array(n);
  let sum = 0;
  const L = LEAF_LOOK;
  for (let z = 0; z < size; z++)
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const c = cellular(
          ((x + 0.5) / size) * cells,
          ((y + 0.5) / size) * cells,
          ((z + 0.5) / size) * cells,
          0x6b2f11,
          cells,
          cells,
          cells,
        );
        const i = (z * size + y) * size + x;
        // Its own value, lighter toward its top, eased to the mean toward its border, so two
        // clusters meet in a soft dark gap rather than along a cell's straight edge.
        const value =
          ((bits(c.hash, 3) - 0.5) * L.spread + c.out[1] * c.s * L.top) *
          smooth(1, L.gapFrom - 0.25, c.s);
        const gap = smooth(L.gapFrom, 1, c.s) * L.gap;
        tone[i] = 1 + value - gap;
        sum += tone[i]!;
        // The lean, out from its center, as a cushion's: none at its center or on its border.
        const cushion = 4 * c.s * (1 - c.s);
        for (let k = 0; k < 3; k++)
          cluster[i * 4 + k] = byte((c.out[k]! * cushion * 0.5 + 0.5) * 255);
        radial[i] = byte(c.s * 255);
      }
  const mean = sum / n;
  for (let i = 0; i < n; i++) cluster[i * 4 + 3] = byte((tone[i]! / mean / LEAF_TONE_MAX) * 255);
  return { size, cluster, radial, mean };
}

/** Bakes the whole kit (every bark layer, the leaf clusters) and encodes it for the GPU. */
export function forestKit(): ForestKit {
  const t0 = performance.now();
  const { width, height } = BARK_KIT;
  const layers = BARK_KIT.layers.length;
  const data = new Uint8Array(width * height * 4 * layers);
  for (let k = 0; k < layers; k++) data.set(bakeBark(k).data, k * width * height * 4);
  const leaves = bakeLeaves();
  return {
    bark: { width, height, layers, data },
    leaves: { size: leaves.size, cluster: leaves.cluster, radial: leaves.radial },
    ms: performance.now() - t0,
  };
}

/** The kit's GPU memory (bytes): the bark array with its mipmaps (4/3) and the leaves' 3D tile. */
export function forestKitBytes(): number {
  const { width, height, layers } = BARK_KIT;
  const leaf = exact.pow(LEAF_KIT.cells * LEAF_KIT.texels, 3);
  return Math.round((width * height * layers.length * 4 * 4) / 3) + leaf * (4 + 1);
}
