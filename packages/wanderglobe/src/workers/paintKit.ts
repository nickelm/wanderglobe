/**
 * The painted kit (WP-2.43a, P-033 option 4): a tileable texture per ground material, painted
 * in code the way a hand-painted texture reads (a few saturated hues, large soft blotches, a few
 * crisp strokes), never photographic and never fine high-frequency noise.
 *
 * Each material is an albedo that **modulates** the ground's own color (`landShading.ts`: the
 * biome palette, the covers, the climate), so it varies around a mean of 1 in linear terms per
 * channel, and the palette and cover logic stay the source of color; a height (for blending one
 * material into another by its relief) and the height's gradient (m per m, the normal map's
 * tilt). The painter works in texels of a square tile that wraps on both axes, so every
 * stroke and every noise is periodic and the tile repeats without a seam.
 *
 * Deterministic from its own fixed seed (`PAINT_SEED`), not the world's: the kit is the same in
 * every world, so a material reads the same everywhere. Pure: no DOM, no GPU; it runs in
 * `paint.worker.ts` in the browser and in process in Node (tests, previews).
 */
import * as exact from '../core/exact';
import { rng } from '../core/rng';
import type { Rng } from '../core/rng';

/** The kit's own seed: a material reads the same in every world. */
export const PAINT_SEED = 'wanderglobe-painted-ground-1';

/** Texels across a material's tile. */
export const PAINT_SIZE = 512;

/**
 * The materials, in layer order: the ground shader names them by index (`PAINT_LAYER`).
 * `period` is the tile's width on the ground (m; a power of two, so it divides the shader's
 * coordinate period), `second` whether the shader blends in a second, turned tiling to hide
 * the repeat (rows and ripples keep their own regular order).
 */
export const PAINT_MATERIALS = [
  { name: 'grass', period: 4, second: true },
  { name: 'dirt', period: 4, second: true },
  { name: 'sand', period: 8, second: false },
  { name: 'granite', period: 8, second: true },
  { name: 'sandstone', period: 8, second: true },
  { name: 'snow', period: 8, second: true },
  { name: 'ice', period: 8, second: true },
  { name: 'forest', period: 4, second: true },
  { name: 'crop', period: 4, second: false },
  { name: 'stubble', period: 4, second: false },
  { name: 'plowed', period: 4, second: false },
] as const;

export type PaintMaterial = (typeof PAINT_MATERIALS)[number]['name'];

/** Each material's layer in the texture arrays. */
export const PAINT_LAYER = Object.fromEntries(PAINT_MATERIALS.map((m, i) => [m.name, i])) as Record<
  PaintMaterial,
  number
>;

/** The albedo's encoding: a byte b stands for b / 255 · ALBEDO_MAX (linear, so filtering is exact). */
export const ALBEDO_MAX = 3;
/** The gradient's encoding: a byte b stands for (b / 255 · 2 − 1) · SLOPE_MAX (m per m). */
export const SLOPE_MAX = 2;

/** The painted kit: two texture arrays' level-0 data, layer after layer. */
export interface PaintKit {
  size: number;
  layers: number;
  /** RGBA8 per texel: the albedo (ALBEDO_MAX scale) and the relief, 0..1 over the tile's range. */
  albedo: Uint8Array;
  /** RG8 per texel: the relief's gradient along the tile's x and y (SLOPE_MAX scale). */
  slope: Uint8Array;
  /** Milliseconds the painting took. */
  ms: number;
}

/** One material's canvas: albedo multipliers and the relief (m), texel by texel. */
class Canvas {
  readonly r: Float32Array;
  readonly g: Float32Array;
  readonly b: Float32Array;
  readonly h: Float32Array;
  constructor(
    readonly size: number,
    /** Meters per texel. */
    readonly texel: number,
  ) {
    const n = size * size;
    this.r = new Float32Array(n).fill(1);
    this.g = new Float32Array(n).fill(1);
    this.b = new Float32Array(n).fill(1);
    this.h = new Float32Array(n);
  }

  /** Multiplies the albedo at texel `i` toward `c` by `a` (0..1). */
  tint(i: number, c: Rgb, a: number): void {
    this.r[i] = this.r[i]! + (c[0] - this.r[i]!) * a;
    this.g[i] = this.g[i]! + (c[1] - this.g[i]!) * a;
    this.b[i] = this.b[i]! + (c[2] - this.b[i]!) * a;
  }

  /** Scales the albedo at texel `i` by `c` weighted by `a`. */
  shade(i: number, c: Rgb, a: number): void {
    this.r[i] = this.r[i]! * (1 + (c[0] - 1) * a);
    this.g[i] = this.g[i]! * (1 + (c[1] - 1) * a);
    this.b[i] = this.b[i]! * (1 + (c[2] - 1) * a);
  }

  /** Runs `f(i, u, v)` on every texel, u and v in [0, 1). */
  each(f: (i: number, u: number, v: number) => void): void {
    const s = this.size;
    for (let y = 0; y < s; y++)
      for (let x = 0; x < s; x++) f(y * s + x, (x + 0.5) / s, (y + 0.5) / s);
  }

  /**
   * Visits the texels within `reach` texels of (cx, cy), wrapping round the tile: `f(i, dx, dy)`
   * with the offset from the center (texels).
   */
  around(cx: number, cy: number, reach: number, f: (i: number, dx: number, dy: number) => void) {
    const s = this.size;
    const x0 = Math.floor(cx - reach);
    const x1 = Math.ceil(cx + reach);
    const y0 = Math.floor(cy - reach);
    const y1 = Math.ceil(cy + reach);
    for (let y = y0; y <= y1; y++) {
      const wy = ((y % s) + s) % s;
      for (let x = x0; x <= x1; x++) {
        const wx = ((x % s) + s) % s;
        f(wy * s + wx, x + 0.5 - cx, y + 0.5 - cy);
      }
    }
  }
}

type Rgb = readonly [number, number, number];

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** An integer hash of a lattice point and a salt, in [0, 1). */
function hash(x: number, y: number, salt: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ salt;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Value noise in [0, 1], periodic: `f` cells across the tile (u, v in tile units). */
function noise(u: number, v: number, f: number, salt: number): number {
  const x = u * f;
  const y = v * f;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let fx = x - ix;
  let fy = y - iy;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const w = (i: number) => ((i % f) + f) % f;
  const a = hash(w(ix), w(iy), salt);
  const b = hash(w(ix + 1), w(iy), salt);
  const c = hash(w(ix), w(iy + 1), salt);
  const d = hash(w(ix + 1), w(iy + 1), salt);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/** A few octaves of `noise`, each twice as fine, in [0, 1]. */
function fbm(u: number, v: number, f: number, octaves: number, salt: number): number {
  let sum = 0;
  let amp = 1;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    sum += noise(u, v, f << o, salt + o * 101) * amp;
    total += amp;
    amp *= 0.5;
  }
  return sum / total;
}

/**
 * A painted blotch, 0..1: warped low-frequency noise through a soft threshold, so patches have
 * a shape with a soft but definite edge, the way a brush lays a daub, not a gradient.
 */
function blotch(u: number, v: number, f: number, cover: number, soft: number, salt: number) {
  const wu = u + (noise(u, v, f * 2, salt + 7) - 0.5) * (0.6 / f);
  const wv = v + (noise(u, v, f * 2, salt + 13) - 0.5) * (0.6 / f);
  const n = fbm(wu, wv, f, 3, salt);
  const t = 1 - cover;
  return smooth(t - soft, t + soft, n);
}

/**
 * A tapered stroke from (x, y) along `angle`, `length` texels long, `w0` wide at its root and
 * `w1` at its tip: its albedo runs from `root` to `tip`, its edge crisp over about a texel, and
 * it raises the relief by `lift` (m) at its root to `liftTip` at its tip, rounded across.
 */
function stroke(
  c: Canvas,
  x: number,
  y: number,
  angle: number,
  length: number,
  w0: number,
  w1: number,
  root: Rgb,
  tip: Rgb,
  lift: number,
  liftTip = lift,
  bend = 0,
): void {
  const dx = exact.cos(angle);
  const dy = exact.sin(angle);
  // A slight bend: the stroke's midline curves sideways by `bend` texels at its tip.
  c.around(
    x + (dx * length) / 2,
    y + (dy * length) / 2,
    length / 2 + Math.max(w0, w1) + 2,
    (i, ox, oy) => {
      const px = ox + (dx * length) / 2;
      const py = oy + (dy * length) / 2;
      const along = px * dx + py * dy;
      const t = Math.min(1, Math.max(0, along / length));
      const side = -px * dy + py * dx - bend * t * t;
      const halfW = (w0 + (w1 - w0) * t) / 2;
      const beyond = Math.max(-along, along - length, 0);
      const d = exact.hypot(Math.abs(side) - halfW > 0 ? Math.abs(side) - halfW : 0, beyond);
      const a = 1 - smooth(0, 1, d);
      if (a <= 0) return;
      const col: Rgb = [
        root[0] + (tip[0] - root[0]) * t,
        root[1] + (tip[1] - root[1]) * t,
        root[2] + (tip[2] - root[2]) * t,
      ];
      c.tint(i, col, a);
      const across = halfW > 0 ? Math.max(0, 1 - exact.pow(side / Math.max(halfW, 0.5), 2)) : 0;
      const raise = (lift + (liftTip - lift) * t) * Math.sqrt(across) * a;
      if (raise > c.h[i]!) c.h[i] = raise;
    },
  );
}

/**
 * A rounded spot (pebble, leaf, fleck): an ellipse `rx` by `ry` texels turned by `angle`, its
 * fill `fill`, with an optional darker rim `rim` of `rimWidth` texels, and a dome of `lift` m
 * (negative digs a hollow). `point` > 0 pinches both ends to a point, as a leaf.
 */
function spot(
  c: Canvas,
  x: number,
  y: number,
  rx: number,
  ry: number,
  angle: number,
  fill: Rgb,
  lift: number,
  rim: Rgb | null = null,
  rimWidth = 1,
  point = 0,
  alpha = 1,
): void {
  const ca = exact.cos(angle);
  const sa = exact.sin(angle);
  c.around(x, y, Math.max(rx, ry) + 2, (i, ox, oy) => {
    const lx = (ox * ca + oy * sa) / rx;
    const ly = (-ox * sa + oy * ca) / ry;
    // A leaf narrows toward both ends.
    const pinch = point > 0 ? 1 - point * lx * lx : 1;
    const r = exact.hypot(lx, ly / Math.max(pinch, 0.05));
    const edge = (r - 1) * Math.min(rx, ry);
    const a = (1 - smooth(-0.5, 0.5, edge)) * alpha;
    if (a <= 0) return;
    if (rim) {
      const inner = 1 - smooth(-rimWidth - 0.5, -rimWidth + 0.5, edge);
      c.tint(i, rim, a);
      c.tint(i, fill, inner * a);
    } else c.tint(i, fill, a);
    const dome = lift * Math.sqrt(Math.max(0, 1 - r * r)) * a;
    if (lift >= 0 ? dome > c.h[i]! : true) c.h[i] = lift >= 0 ? dome : c.h[i]! + dome;
  });
}

/**
 * A crack: a jagged line from (x, y) by a random walk of `steps` segments `step` texels long,
 * darkened to `dark` over `width` texels and cut `depth` m into the relief; it forks now and
 * then.
 */
function crack(
  c: Canvas,
  r: Rng,
  x: number,
  y: number,
  angle: number,
  steps: number,
  step: number,
  width: number,
  dark: Rgb,
  depth: number,
  fork = 0.08,
): void {
  let a = angle;
  for (let k = 0; k < steps; k++) {
    a += r.range(-0.45, 0.45);
    const nx = x + exact.cos(a) * step;
    const ny = y + exact.sin(a) * step;
    const w = width * (1 - (0.6 * k) / steps);
    line(c, x, y, nx, ny, w, dark, depth);
    if (r.chance(fork) && steps - k > 4)
      crack(
        c,
        r,
        nx,
        ny,
        a + r.range(0.6, 1.2) * (r.chance(0.5) ? 1 : -1),
        (steps - k) >> 1,
        step,
        w * 0.7,
        dark,
        depth * 0.7,
        0,
      );
    x = nx;
    y = ny;
  }
}

/** A straight line of `width` texels, crisp, darkening to `col` and cut `depth` m deep. */
function line(
  c: Canvas,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  width: number,
  col: Rgb,
  depth: number,
) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = exact.hypot(dx, dy) || 1;
  c.around((x0 + x1) / 2, (y0 + y1) / 2, len / 2 + width + 2, (i, ox, oy) => {
    const px = ox + (x1 - x0) / 2;
    const py = oy + (y1 - y0) / 2;
    const t = Math.min(1, Math.max(0, (px * dx + py * dy) / (len * len)));
    const d = exact.hypot(px - dx * t, py - dy * t) - width / 2;
    const a = 1 - smooth(-0.5, 0.7, d);
    if (a <= 0) return;
    c.tint(i, col, a);
    const cut = -depth * a;
    if (cut < c.h[i]! - 0 && c.h[i]! + cut < c.h[i]!)
      c.h[i] = Math.min(c.h[i]!, cut + c.h[i]! * (1 - a));
  });
}

/** Periodic Worley cells: the nearest and second-nearest feature distances (texels) and the nearest's id. */
function cells(c: Canvas, n: number, salt: number) {
  const s = c.size;
  const cell = s / n;
  const pts: [number, number][] = [];
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++)
      pts.push([
        (i + 0.15 + 0.7 * hash(i, j, salt)) * cell,
        (j + 0.15 + 0.7 * hash(i, j, salt + 1)) * cell,
      ]);
  const f1 = new Float32Array(s * s);
  const f2 = new Float32Array(s * s);
  const id = new Int32Array(s * s);
  for (let y = 0; y < s; y++)
    for (let x = 0; x < s; x++) {
      const ci = Math.floor(x / cell);
      const cj = Math.floor(y / cell);
      let d1 = Infinity;
      let d2 = Infinity;
      let best = 0;
      for (let dj = -2; dj <= 2; dj++)
        for (let di = -2; di <= 2; di++) {
          const ii = ci + di;
          const jj = cj + dj;
          const k = (((jj % n) + n) % n) * n + (((ii % n) + n) % n);
          const p = pts[k]!;
          // The feature's copy next to this texel.
          const px = p[0] + Math.floor(ii / n) * s;
          const py = p[1] + Math.floor(jj / n) * s;
          const d = exact.hypot(px - x - 0.5, py - y - 0.5);
          if (d < d1) {
            d2 = d1;
            d1 = d;
            best = k;
          } else if (d < d2) d2 = d;
        }
      const i = y * s + x;
      f1[i] = d1;
      f2[i] = d2;
      id[i] = best;
    }
  return { f1, f2, id };
}

/** A random color between two, for variety among strokes of one kind. */
function between(r: Rng, a: Rgb, b: Rgb): Rgb {
  const t = r.nextFloat();
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

// ----- The materials. Colors are multipliers of the ground's own color (linear). -----

function grass(c: Canvas, r: Rng): void {
  const s = c.size;
  // Large soft daubs: warm sunny greens, cool blue-greens and darker patches.
  c.each((i, u, v) => {
    c.shade(i, [1.14, 1.1, 0.78], blotch(u, v, 3, 0.35, 0.06, 11));
    c.shade(i, [0.86, 0.94, 1.1], blotch(u, v, 2, 0.35, 0.06, 23));
    c.shade(i, [0.8, 0.82, 0.8], blotch(u, v, 5, 0.25, 0.05, 37));
    c.h[i] = 0.004 * fbm(u, v, 4, 2, 41);
  });
  // Loose blades lying the same way, more or less: the brush's direction.
  const lie = r.range(0, Math.PI * 2);
  for (let k = 0; k < 900; k++) {
    const len = r.range(7, 15);
    const light = r.chance(0.55);
    stroke(
      c,
      r.range(0, s),
      r.range(0, s),
      lie + r.range(-0.7, 0.7),
      len,
      r.range(1.6, 2.4),
      0.4,
      light ? [0.95, 1, 0.9] : [0.72, 0.78, 0.74],
      light ? between(r, [1.3, 1.25, 0.8], [1.18, 1.22, 0.95]) : [0.86, 0.9, 0.86],
      0.002,
      0.004,
      r.range(-2, 2),
    );
  }
  // Clumps: a dark heart and blades fanning out from it, light at the tips.
  for (let k = 0; k < 150; k++) {
    const x = r.range(0, s);
    const y = r.range(0, s);
    const rad = r.range(7, 13);
    spot(c, x, y, rad, rad * r.range(0.7, 1), r.range(0, 3.14), [0.74, 0.8, 0.76], 0.008);
    const blades = 7 + r.int(7);
    for (let b = 0; b < blades; b++) {
      const a = (b / blades) * Math.PI * 2 + r.range(-0.3, 0.3);
      stroke(
        c,
        x + exact.cos(a) * rad * 0.3,
        y + exact.sin(a) * rad * 0.3,
        a,
        rad * r.range(1.1, 1.7),
        r.range(2, 3),
        0.5,
        [0.7, 0.76, 0.72],
        between(r, [1.35, 1.3, 0.78], [1.2, 1.28, 0.92]),
        0.008,
        0.012,
        r.range(-3, 3),
      );
    }
  }
  // A few flower flecks, in small clusters: yellow, white, a muted lilac.
  const flowers: Rgb[] = [
    [2.9, 2.2, 0.45],
    [2.6, 2.4, 2.7],
    [2.1, 1.35, 2.6],
  ];
  for (let k = 0; k < 14; k++) {
    const x = r.range(0, s);
    const y = r.range(0, s);
    const col = flowers[r.int(flowers.length)]!;
    for (let f = 0, n = 3 + r.int(4); f < n; f++) {
      const fx = x + r.range(-14, 14);
      const fy = y + r.range(-14, 14);
      const fr = r.range(1.6, 2.4);
      spot(c, fx, fy, fr, fr, 0, col, 0.006, [0.9, 0.95, 0.8], 0.6);
    }
  }
}

function dirt(c: Canvas, r: Rng): void {
  const s = c.size;
  c.each((i, u, v) => {
    c.shade(i, [1.08, 0.99, 0.9], blotch(u, v, 3, 0.4, 0.07, 51));
    c.shade(i, [0.88, 0.87, 0.9], blotch(u, v, 4, 0.3, 0.05, 63));
    c.shade(i, [1.08, 1.06, 1.02], blotch(u, v, 6, 0.25, 0.05, 77));
    c.h[i] = 0.006 * fbm(u, v, 3, 3, 83);
  });
  for (let k = 0; k < 7; k++)
    crack(
      c,
      r,
      r.range(0, s),
      r.range(0, s),
      r.range(0, 6.28),
      18 + r.int(16),
      r.range(4, 7),
      1.6,
      [0.5, 0.48, 0.5],
      0.004,
    );
  // Pebbles: pale and dark stones with a dark rim, half buried.
  for (let k = 0; k < 260; k++) {
    const rad = r.range(1.4, 3.6) * (r.chance(0.12) ? 1.8 : 1);
    const pale = r.chance(0.6);
    spot(
      c,
      r.range(0, s),
      r.range(0, s),
      rad,
      rad * r.range(0.65, 1),
      r.range(0, 3.14),
      pale ? between(r, [1.45, 1.4, 1.3], [1.3, 1.25, 1.25]) : [0.78, 0.76, 0.76],
      rad * c.texel * 0.45,
      [0.6, 0.58, 0.58],
      0.8,
    );
  }
}

function sand(c: Canvas, r: Rng): void {
  const s = c.size;
  // Ripples across the tile's y axis: a whole number per tile, their crests wavering.
  const waves = 60;
  c.each((i, u, v) => {
    c.shade(i, [1.06, 1.04, 0.96], blotch(u, v, 2, 0.4, 0.08, 91));
    c.shade(i, [0.86, 0.85, 0.88], blotch(u, v, 3, 0.22, 0.06, 97));
    const wobble =
      0.35 * exact.sin(2 * Math.PI * (u * 2 + 0.3 * exact.sin(2 * Math.PI * v))) +
      0.2 * exact.sin(2 * Math.PI * u * 5);
    const phase = (((v * waves + wobble) % 1) + 1) % 1;
    // Long windward face, short lee face.
    const p = phase < 0.75 ? phase / 0.75 : 1 - (phase - 0.75) / 0.25;
    // The ripples come and go in patches: smooth sand between ripple fields.
    const field = 0.25 + 0.75 * blotch(u, v, 2, 0.45, 0.18, 99);
    const crest = smooth(0.82, 1, p) * field;
    c.shade(i, [1.06, 1.05, 1.03], crest);
    c.shade(i, [0.96, 0.95, 0.96], smooth(0.25, 0, p) * field);
    c.h[i] = 0.005 * field * p * p * (3 - 2 * p);
  });
  // A few shells and dark grains.
  for (let k = 0; k < 40; k++) {
    const pale = r.chance(0.6);
    const rad = r.range(1.2, 2.6);
    spot(
      c,
      r.range(0, s),
      r.range(0, s),
      rad,
      rad * 0.7,
      r.range(0, 3.14),
      pale ? [1.35, 1.3, 1.25] : [0.72, 0.68, 0.66],
      0.002,
    );
  }
}

function granite(c: Canvas, r: Rng): void {
  const s = c.size;
  // Joint blocks: each a slab of its own tone, rounded off toward its joints, which are dark
  // crisp lines.
  const w = cells(c, 4, 101);
  const tones = Array.from({ length: 16 }, () =>
    between(r, [0.86, 0.88, 0.94], [1.12, 1.08, 1.02]),
  );
  c.each((i, u, v) => {
    const t = tones[w.id[i]!]!;
    c.shade(i, t, 1);
    const edge = w.f2[i]! - w.f1[i]!;
    // Some joints close up: the line fades along its length.
    const open = smooth(0.35, 0.65, noise(u, v, 6, 103));
    c.shade(i, [0.45, 0.45, 0.48], (1 - smooth(0.6, 2.2, edge)) * open);
    c.shade(i, [0.86, 0.87, 0.9], (1 - smooth(2, 16, edge)) * open);
    c.h[i] = 0.06 * (1 - open * (1 - smooth(0, 20, edge))) + 0.03 * fbm(u, v, 3, 3, 107);
    c.shade(i, [0.88, 0.9, 0.96], blotch(u, v, 2, 0.35, 0.07, 109));
    c.shade(i, [1.1, 1.06, 0.98], blotch(u, v, 3, 0.25, 0.06, 113));
  });
  for (let k = 0; k < 4; k++)
    crack(
      c,
      r,
      r.range(0, s),
      r.range(0, s),
      r.range(0, 6.28),
      14 + r.int(10),
      r.range(5, 9),
      1.4,
      [0.45, 0.45, 0.48],
      0.01,
    );
  // Lichen: clusters of yellow, orange and pale gray-green dots.
  const lichens: Rgb[] = [
    [1.7, 1.5, 0.55],
    [1.75, 1.2, 0.5],
    [1.2, 1.32, 1.05],
  ];
  for (let k = 0; k < 22; k++) {
    const x = r.range(0, s);
    const y = r.range(0, s);
    const col = lichens[r.int(lichens.length)]!;
    for (let d = 0, n = 6 + r.int(12); d < n; d++) {
      const rad = r.range(1.5, 4.5);
      spot(
        c,
        x + r.range(-16, 16),
        y + r.range(-16, 16),
        rad,
        rad * r.range(0.7, 1),
        r.range(0, 3),
        col,
        0.001,
        null,
        1,
        0,
        0.85,
      );
    }
  }
}

function sandstone(c: Canvas, r: Rng): void {
  const s = c.size;
  // Beds across the tile's y axis, thicknesses filling the tile exactly, each its own tone,
  // their edges small ledges; a thin dark line at some.
  const beds: { start: number; tone: Rgb; line: boolean; step: number }[] = [];
  const thick: number[] = [];
  let total = 0;
  while (total < s) {
    const t = r.range(12, 40);
    thick.push(t);
    total += t;
  }
  let at = 0;
  for (const t of thick) {
    beds.push({
      start: (at * s) / total,
      tone: between(r, [0.88, 0.86, 0.88], [1.14, 1.06, 0.94]),
      line: r.chance(0.45),
      step: r.range(-0.012, 0.012),
    });
    at += t;
  }
  c.each((i, u, v) => {
    // The beds waver a little along their length.
    const y = (((v + 0.012 * exact.sin(2 * Math.PI * (u * 2 + 0.2))) % 1) + 1) % 1;
    const py = y * s;
    let k = beds.length - 1;
    while (k > 0 && beds[k]!.start > py) k--;
    const bed = beds[k]!;
    const next = k + 1 < beds.length ? beds[k + 1]!.start : s;
    const into = py - bed.start;
    const left = next - py;
    c.shade(i, bed.tone, 1);
    if (bed.line) c.shade(i, [0.6, 0.55, 0.55], 1 - smooth(0.4, 1.6, into));
    // Each bed's top edge rounded, its relief a gentle ledge.
    c.h[i] =
      0.02 + bed.step + 0.012 * smooth(0, 6, Math.min(into, left)) + 0.006 * fbm(u, v, 6, 2, 131);
    c.shade(i, [1.1, 1.0, 0.9], blotch(u, v, 2, 0.35, 0.07, 137));
    c.shade(i, [0.86, 0.84, 0.86], blotch(u, v, 3, 0.25, 0.06, 139));
  });
  // Joints: short cracks across the beds.
  for (let k = 0; k < 10; k++)
    crack(
      c,
      r,
      r.range(0, s),
      r.range(0, s),
      Math.PI / 2 + r.range(-0.3, 0.3),
      6 + r.int(8),
      r.range(4, 7),
      1.4,
      [0.55, 0.5, 0.5],
      0.008,
      0.02,
    );
}

function snow(c: Canvas, r: Rng): void {
  const s = c.size;
  c.each((i, u, v) => {
    c.shade(i, [0.92, 0.96, 1.06], blotch(u, v, 2, 0.4, 0.1, 151));
    c.shade(i, [1.04, 1.03, 0.99], blotch(u, v, 3, 0.3, 0.08, 157));
    // Soft drifts: long gentle waves, wind-shaped.
    const d =
      0.5 +
      0.3 * exact.sin(2 * Math.PI * (v * 3 + 0.4 * exact.sin(2 * Math.PI * u))) +
      0.2 * (fbm(u, v, 3, 2, 163) - 0.5) * 2;
    c.h[i] = 0.09 * d;
  });
  // A few crisp wind-cut edges, a little brighter.
  for (let k = 0; k < 12; k++)
    stroke(
      c,
      r.range(0, s),
      r.range(0, s),
      r.range(-0.3, 0.3),
      r.range(30, 70),
      3,
      1,
      [1.05, 1.05, 1.03],
      [1.03, 1.03, 1.02],
      0.02,
      0.006,
      r.range(-8, 8),
    );
}

function ice(c: Canvas, r: Rng): void {
  const s = c.size;
  c.each((i, u, v) => {
    c.shade(i, [0.86, 0.95, 1.1], blotch(u, v, 2, 0.4, 0.1, 171));
    c.shade(i, [1.08, 1.08, 1.04], blotch(u, v, 3, 0.3, 0.08, 173));
    c.h[i] = 0.03 * fbm(u, v, 2, 3, 179);
  });
  for (let k = 0; k < 6; k++)
    crack(
      c,
      r,
      r.range(0, s),
      r.range(0, s),
      r.range(0, 6.28),
      20 + r.int(20),
      r.range(6, 10),
      1.6,
      [1.25, 1.25, 1.2],
      0.012,
      0.1,
    );
  // Trapped bubbles.
  for (let k = 0; k < 40; k++) {
    const rad = r.range(1, 2.2);
    spot(c, r.range(0, s), r.range(0, s), rad, rad, 0, [1.2, 1.2, 1.15], 0.001);
  }
}

function forest(c: Canvas, r: Rng): void {
  const s = c.size;
  c.each((i, u, v) => {
    c.shade(i, [0.84, 0.85, 0.86], blotch(u, v, 4, 0.35, 0.07, 191));
    c.shade(i, [0.95, 1.18, 0.86], blotch(u, v, 3, 0.2, 0.06, 193));
    c.shade(i, [1.15, 1.02, 0.85], blotch(u, v, 4, 0.25, 0.06, 197));
    c.h[i] = 0.006 * fbm(u, v, 3, 3, 199);
  });
  // Needles, then leaves in clumps, then a few twigs.
  for (let k = 0; k < 700; k++)
    stroke(
      c,
      r.range(0, s),
      r.range(0, s),
      r.range(0, 6.28),
      r.range(4, 8),
      1.3,
      0.8,
      [1.3, 1.06, 0.82],
      [1.22, 1.02, 0.8],
      0.003,
      0.003,
    );
  const leaves: [Rgb, Rgb][] = [
    [
      [1.5, 1.3, 0.8],
      [1.4, 1.22, 0.82],
    ],
    [
      [1.5, 1.05, 0.75],
      [1.38, 1.0, 0.76],
    ],
    [
      [1.25, 1.02, 0.8],
      [1.15, 0.98, 0.8],
    ],
  ];
  for (let k = 0; k < 75; k++) {
    const x = r.range(0, s);
    const y = r.range(0, s);
    for (let l = 0, n = 4 + r.int(9); l < n; l++) {
      const [a, b] = leaves[r.int(leaves.length)]!;
      const len = r.range(4.5, 8);
      spot(
        c,
        x + r.range(-18, 18),
        y + r.range(-18, 18),
        len,
        len * 0.5,
        r.range(0, 3.14),
        between(r, a, b),
        0.005,
        [0.8, 0.65, 0.5],
        0.5,
        0.6,
      );
    }
  }
  for (let k = 0; k < 22; k++)
    stroke(
      c,
      r.range(0, s),
      r.range(0, s),
      r.range(0, 6.28),
      r.range(14, 32),
      1.6,
      1,
      [0.55, 0.45, 0.4],
      [0.6, 0.5, 0.42],
      0.005,
      0.004,
      r.range(-3, 3),
    );
}

/**
 * Positions along a row of `s` texels, spaced `lo` to `hi` apart and evenly round the wrap, so
 * the row has no crowding or gap where the tile meets itself.
 */
function along(r: Rng, s: number, lo: number, hi: number): number[] {
  const gaps: number[] = [];
  let total = 0;
  while (total < s) {
    const g = r.range(lo, hi);
    gaps.push(g);
    total += g;
  }
  const k = s / total;
  const out: number[] = [];
  // Each row starts at its own place, so rows do not line up across the tile.
  let x = r.range(0, s);
  for (const g of gaps) {
    out.push(x);
    x += g * k;
  }
  return out;
}

/** Rows across the tile's y axis, `rows` to a tile: the phase within a row, 0..1, and the row's index. */
const rowAt = (v: number, rows: number) => {
  const p = v * rows;
  return { phase: p - Math.floor(p), index: Math.floor(p) };
};

function crop(c: Canvas, r: Rng): void {
  const s = c.size;
  const rows = 6;
  c.each((i, u, v) => {
    const { phase } = rowAt(v, rows);
    const row = Math.max(0, 1 - Math.abs(phase - 0.5) * 2.6);
    // Bare soil between the rows, the plants' color on them.
    c.shade(i, [1.25, 0.6, 0.85], 1 - smooth(0.05, 0.4, row));
    c.shade(i, [1.08, 1.06, 0.9], blotch(u, v, 2, 0.35, 0.08, 211));
    c.h[i] = 0.025 * smooth(0, 1, row);
  });
  // Leafy plants along each row.
  for (let row = 0; row < rows; row++) {
    const y = ((row + 0.5) / rows) * s;
    for (const x of along(r, s, 5, 9)) {
      const rad = r.range(4, 7);
      spot(
        c,
        x,
        y + r.range(-6, 6),
        rad,
        rad * r.range(0.6, 1),
        r.range(0, 3.14),
        between(r, [0.85, 0.95, 0.85], [1.25, 1.18, 0.9]),
        0.03,
        [0.72, 0.78, 0.74],
        0.8,
        0.4,
      );
    }
  }
}

function stubble(c: Canvas, r: Rng): void {
  const s = c.size;
  const rows = 10;
  c.each((i, u, v) => {
    const { phase } = rowAt(v, rows);
    c.shade(i, [0.88, 0.86, 0.84], smooth(0.2, 0.5, Math.abs(phase - 0.5)));
    c.shade(i, [1.08, 1.04, 0.92], blotch(u, v, 2, 0.35, 0.07, 223));
    c.shade(i, [0.86, 0.84, 0.84], blotch(u, v, 3, 0.25, 0.06, 227));
    c.h[i] = 0.004 * fbm(u, v, 4, 2, 229);
  });
  // Short cut stalks, in the rows and strewn straw between them.
  for (let row = 0; row < rows; row++) {
    const y = ((row + 0.5) / rows) * s;
    for (const x of along(r, s, 2.5, 4.5))
      stroke(
        c,
        x,
        y + r.range(-5, 5),
        -Math.PI / 2 + r.range(-0.5, 0.5),
        r.range(3, 5),
        1.6,
        1.2,
        [0.85, 0.8, 0.7],
        [1.3, 1.25, 1.1],
        0.004,
        0.006,
      );
  }
  for (let k = 0; k < 300; k++)
    stroke(
      c,
      r.range(0, s),
      r.range(0, s),
      r.range(0, 6.28),
      r.range(6, 12),
      1.2,
      0.8,
      [1.25, 1.2, 1.05],
      [1.3, 1.25, 1.1],
      0.002,
      0.002,
      r.range(-2, 2),
    );
}

function plowed(c: Canvas, r: Rng): void {
  const s = c.size;
  const rows = 8;
  c.each((i, u, v) => {
    const { phase } = rowAt(v + 0.01 * exact.sin(2 * Math.PI * u * 2), rows);
    const ridge = exact.sin(Math.PI * phase);
    c.shade(i, [1.12, 1.08, 1.02], smooth(0.6, 1, ridge));
    c.shade(i, [0.7, 0.68, 0.7], 1 - smooth(0, 0.35, ridge));
    c.shade(i, [1.06, 0.98, 0.92], blotch(u, v, 2, 0.35, 0.08, 241));
    c.h[i] = 0.04 * ridge;
  });
  // Clods along the ridges.
  for (let row = 0; row < rows; row++) {
    const y = ((row + 0.5) / rows) * s;
    for (const x of along(r, s, 6, 12)) {
      const rad = r.range(2.5, 5);
      spot(
        c,
        x,
        y + r.range(-10, 10),
        rad,
        rad * r.range(0.6, 1),
        r.range(0, 3),
        [1.12, 1.08, 1.04],
        0.04 + rad * c.texel * 0.4,
        [0.75, 0.72, 0.72],
        0.8,
      );
    }
  }
}

const PAINTERS: Record<PaintMaterial, (c: Canvas, r: Rng) => void> = {
  grass,
  dirt,
  sand,
  granite,
  sandstone,
  snow,
  ice,
  forest,
  crop,
  stubble,
  plowed,
};

/** Softens the relief once with a 3 × 3 box, wrapping: painted bumps are soft. */
function soften(c: Canvas): void {
  const s = c.size;
  const h = c.h;
  const out = new Float32Array(h.length);
  for (let y = 0; y < s; y++)
    for (let x = 0; x < s; x++) {
      let sum = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) sum += h[((y + dy + s) % s) * s + ((x + dx + s) % s)]!;
      out[y * s + x] = sum / 9;
    }
  h.set(out);
}

/** Scales each channel so its mean is 1 (linear), within the encoding's range. */
function normalize(c: Canvas): void {
  for (const ch of [c.r, c.g, c.b]) {
    for (let pass = 0; pass < 4; pass++) {
      let sum = 0;
      for (let i = 0; i < ch.length; i++) sum += ch[i]!;
      const k = ch.length / sum;
      for (let i = 0; i < ch.length; i++) ch[i] = Math.min(ALBEDO_MAX, Math.max(0, ch[i]! * k));
    }
  }
}

/** Paints one material at `size` texels: its canvas, normalized and softened. */
export function paintMaterial(name: PaintMaterial, size = PAINT_SIZE): Canvas {
  const m = PAINT_MATERIALS[PAINT_LAYER[name]]!;
  // Strokes are drawn in texels of the default size: a smaller kit scales them down.
  const c = new Canvas(size, m.period / size);
  PAINTERS[name](c, rng(PAINT_SEED, 'paint').fork(name));
  soften(c);
  normalize(c);
  return c;
}

/** Paints the whole kit (every material, in layer order) and encodes it for the GPU. */
export function paintKit(size = PAINT_SIZE): PaintKit {
  const t0 = performance.now();
  const layers = PAINT_MATERIALS.length;
  const n = size * size;
  const albedo = new Uint8Array(n * 4 * layers);
  const slope = new Uint8Array(n * 2 * layers);
  const byte = (x: number) => Math.min(255, Math.max(0, Math.round(x)));
  PAINT_MATERIALS.forEach((m, layer) => {
    const c = paintMaterial(m.name, size);
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < n; i++) {
      lo = Math.min(lo, c.h[i]!);
      hi = Math.max(hi, c.h[i]!);
    }
    const range = Math.max(hi - lo, 1e-6);
    const k = (255 / ALBEDO_MAX) as number;
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const i = y * size + x;
        const o = (layer * n + i) * 4;
        albedo[o] = byte(c.r[i]! * k);
        albedo[o + 1] = byte(c.g[i]! * k);
        albedo[o + 2] = byte(c.b[i]! * k);
        albedo[o + 3] = byte(((c.h[i]! - lo) / range) * 255);
        // The relief's gradient by central differences, wrapping (m per m).
        const gx =
          (c.h[y * size + ((x + 1) % size)]! - c.h[y * size + ((x - 1 + size) % size)]!) /
          (2 * c.texel);
        const gy =
          (c.h[((y + 1) % size) * size + x]! - c.h[((y - 1 + size) % size) * size + x]!) /
          (2 * c.texel);
        const so = (layer * n + i) * 2;
        slope[so] = byte((gx / SLOPE_MAX + 1) * 127.5);
        slope[so + 1] = byte((gy / SLOPE_MAX + 1) * 127.5);
      }
  });
  return { size, layers, albedo, slope, ms: performance.now() - t0 };
}

/** The kit's GPU memory (bytes) with its mipmaps: the two arrays' level 0 times 4/3. */
export function paintKitBytes(size = PAINT_SIZE, layers = PAINT_MATERIALS.length): number {
  return Math.round((size * size * layers * (4 + 2) * 4) / 3);
}
