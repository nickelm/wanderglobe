/**
 * The surface kit of houses in a wet land (P-069, WP-2.212): tiling textures baked in code, which
 * `render/world/city/dampMaterial.ts` reads on their mats, bamboo, thatch and timber. The layers
 * have the earthen kit's packing (`earthKit.ts`: R a tone over 2, G and B the relief's slope, A a
 * mask), and its wood and its macro layer are this kit's too, at the same places.
 *
 * - **Mat**: flat strips of split bamboo plaited in twill, two over and two under. A: a strip that
 *   has broken or gone dark.
 * - **Split**: bamboo split and laid side by side along v, each its own tone, its nodes a dark
 *   ring. A: the gaps.
 * - **Palm**: leaf blades of a thatch, along v with their tips at the foot of each course. A: where
 *   blades are missing and the shade shows.
 *
 * Pure: no DOM and no GPU.
 */
import { EARTH_KIT, hash, macro, smooth, Tile, wood, wrap, write, type EarthKit } from './earthKit';

export const DAMP_LAYER = { mat: 0, split: 1, palm: 2, wood: 3, macro: 4 } as const;

export const DAMP_KIT = {
  /** Side of each layer's tile (m). */
  meters: [1.2, 1.2, 1.8, EARTH_KIT.meters[3], EARTH_KIT.meters[4]],
  layers: EARTH_KIT.layers,
  /** Strips across a tile of matting, a multiple of four; stems across one of split bamboo. */
  strips: 28,
  stems: 19,
  /** Courses of leaves up a tile of thatch. */
  courses: 9,
} as const;

function mat(data: Uint8Array, n: number): void {
  const S = DAMP_KIT.meters[0];
  const N = DAMP_KIT.strips;
  const [tone, height, mask] = [new Tile(n, S), new Tile(n, S), new Tile(n, S)];
  const sag = new Tile(n, S).noise(0.3, 0.3, 0.006, 201).noise(0.1, 0.1, 0.003, 202);
  const fiber = new Tile(n, S).noise(0.004, 0.12, 0.5, 203);
  const fibers = new Tile(n, S).noise(0.12, 0.004, 0.5, 204);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      const x = (((i + 0.5) / n) * S + sag.v[k]!) * (N / S);
      const y = (((j + 0.5) / n) * S + sag.v[wrap(j + (n >> 1), n) * n + i]!) * (N / S);
      const [a, b] = [Math.floor(x), Math.floor(y)];
      const upright = wrap(a + b, 4) < 2;
      // Across the strip on top, −1..1, and along its stretch over two others.
      const across = 2 * (upright ? x - a : y - b) - 1;
      const run = upright ? wrap(a + b, 4) + (y - b) : wrap(a + b, 4) - 2 + (x - a);
      const own = upright ? hash(wrap(a, N), 0, 205) : hash(wrap(b, N), 1, 205);
      const here = hash(wrap(a, N), wrap(b, N), 206);
      const edge = smooth(1, 0.72, Math.abs(across));
      const lie = smooth(0, 0.35, run) * smooth(2, 1.65, run);
      tone.v[k] =
        (0.55 + 0.45 * edge) *
        (0.78 + 0.22 * lie) *
        (0.8 + 0.34 * own + 0.12 * here) *
        (upright ? 1.05 : 0.95) *
        (1 + 0.14 * (upright ? fiber : fibers).v[k]!);
      height.v[k] = 0.003 * edge * (0.4 + 0.6 * lie);
      mask.v[k] = here < 0.035 ? edge : 0;
    }
  write(data, DAMP_LAYER.mat, tone, height, mask);
}

function split(data: Uint8Array, n: number): void {
  const S = DAMP_KIT.meters[1];
  const N = DAMP_KIT.stems;
  const [tone, height, mask] = [new Tile(n, S), new Tile(n, S), new Tile(n, S)];
  const sway = new Tile(n, S).noise(0.4, 0.4, 0.006, 211);
  const fiber = new Tile(n, S).noise(0.005, 0.3, 0.6, 212).noise(0.012, 0.6, 0.5, 213);
  const blot = new Tile(n, S).noise(0.06, 0.16, 0.6, 214).noise(0.03, 0.05, 0.4, 215);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      const x = (((i + 0.5) / n) * S + sway.v[k]!) * (N / S);
      const a = Math.floor(x);
      const stem = wrap(a, N);
      const across = 2 * (x - a) - 1;
      const edge = smooth(1, 0.78, Math.abs(across));
      // Three joints a tile, at each stem's own height.
      const v = ((j + 0.5) / n) * 3 + hash(stem, 0, 216);
      const near = Math.abs(v - Math.round(v)) * (S / 3);
      const node = smooth(0.012, 0.004, near);
      const bright = 1 - 0.3 * across * across;
      tone.v[k] =
        (0.38 + 0.62 * edge) *
        bright *
        (0.74 + 0.42 * hash(stem, 1, 216)) *
        (1 - 0.34 * node) *
        (1 + 0.08 * smooth(0.03, 0.014, near)) *
        (1 + 0.1 * fiber.v[k]! + 0.09 * blot.v[k]!);
      height.v[k] = edge * 0.007 * Math.sqrt(Math.max(0, 1.1 - across * across)) + 0.002 * node;
      mask.v[k] = 1 - edge;
    }
  write(data, DAMP_LAYER.split, tone, height, mask);
}

function palm(data: Uint8Array, n: number): void {
  const S = DAMP_KIT.meters[2];
  const [tone, height, mask] = [new Tile(n, S), new Tile(n, S), new Tile(n, S)];
  const sway = new Tile(n, S).noise(0.25, 0.3, 0.012, 221).noise(0.08, 0.2, 0.004, 222);
  const blade = new Tile(n, S)
    .noise(0.022, 0.5, 0.55, 223, (i, j) => sway.v[j * n + i]!)
    .noise(0.009, 0.35, 0.45, 224, (i, j) => sway.v[j * n + i]!);
  const broad = new Tile(n, S).noise(0.12, 0.35, 0.5, 225).noise(0.4, 0.3, 0.4, 226);
  // Every blade hangs a little lower or higher than its course.
  const tip = new Tile(n, S).noise(0.016, 0.9, 0.05, 227).noise(0.07, 0.9, 0.045, 228);
  const high = S / DAMP_KIT.courses;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      const v = ((j + 0.5) / n) * S + tip.v[k]!;
      const up = v / high - Math.floor(v / high);
      // Dark under the tips of the course above, light on them.
      const shade = smooth(1, 0.72, up);
      const lip = smooth(0.24, 0.02, up);
      const gone = smooth(0.62, 0.8, 0.5 - 0.5 * blade.v[k]!) * smooth(0.45, 0.95, up);
      tone.v[k] =
        (1 + 0.2 * blade.v[k]! + 0.13 * broad.v[k]!) *
        (0.76 + 0.24 * shade + 0.14 * lip) *
        (1 - 0.35 * gone);
      height.v[k] = 0.002 * blade.v[k]! + 0.007 * (1 - up);
      mask.v[k] = gone;
    }
  write(data, DAMP_LAYER.palm, tone, height, mask);
}

/** Bakes the kit at `size` texels a side. */
export function dampKit(size: number): EarthKit {
  const t0 = performance.now();
  const data = new Uint8Array(size * size * 4 * DAMP_KIT.layers);
  for (const bake of [mat, split, palm, wood, macro]) bake(data, size);
  return { size, layers: DAMP_KIT.layers, data, ms: performance.now() - t0 };
}
