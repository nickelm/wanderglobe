/**
 * The flowers' pictures (WP-2.160b): one tile a sort (`FLOWER_SORTS`), painted in code with soft
 * edges, each petal over the next with the shade it throws. The colors run on past a petal's edge,
 * so that no dark rim shows where a pixel holds half of it, and the smaller levels are made here
 * with the tiles kept apart.
 */
import { cos, hypot, pow, sin } from '../core/exact';
import { FLOWER_SORTS } from '../world/placement/flowerSorts';
import type { FlowerShape } from '../world/placement/flowerSorts';

/** A tile's side (px), the tiles to a row, and the levels (the last tile 8 px wide). */
export const FLOWER_TILE = 128;
export const FLOWER_COLUMNS = 4;
export const FLOWER_ROWS = Math.ceil(FLOWER_SORTS.length / FLOWER_COLUMNS);
export const FLOWER_LEVELS = 5;

type Rgb = readonly [number, number, number];
const hex = (h: number): Rgb => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const linearToSrgb = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * pow(v, 1 / 2.4) - 0.055);
const srgbToLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4));
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** A small hash to 0..1, for the petals' unevenness. */
function wobble(i: number, k: number): number {
  let h = Math.imul(i + 1, 0x27d4eb2d) ^ Math.imul(k + 7, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/** A tile being painted: color (0..255) and cover (0..1), the middle at 0, its edges at ±1. */
class Tile {
  readonly rgb = new Float32Array(FLOWER_TILE * FLOWER_TILE * 3);
  readonly a = new Float32Array(FLOWER_TILE * FLOWER_TILE);

  constructor(ground: Rgb) {
    for (let k = 0; k < this.a.length; k++) this.rgb.set(ground, k * 3);
  }

  /**
   * Paints a form over what is there: `at` gives how far (x, y) lies inside it (over 0 inside, in
   * the tile's units), `color` its color at the place asked about last; outside it throws a soft
   * shade.
   */
  form(
    x0: number,
    y0: number,
    reach: number,
    at: (x: number, y: number) => number,
    color: () => Rgb,
    shade = 0.3,
  ): void {
    const n = FLOWER_TILE;
    const px = 2 / n;
    const lo = (v: number) => Math.max(0, Math.floor(((v - reach - 0.08 + 1) / 2) * n));
    const hi = (v: number) => Math.min(n, Math.ceil(((v + reach + 0.08 + 1) / 2) * n));
    for (let j = lo(y0); j < hi(y0); j++)
      for (let i = lo(x0); i < hi(x0); i++) {
        const x = (i + 0.5) * px - 1;
        const y = (j + 0.5) * px - 1;
        // Nothing reaches the tile's edge, where the next one begins.
        const inside = Math.min(at(x, y), 0.95 - Math.max(Math.abs(x), Math.abs(y)));
        if (inside < -0.08) continue;
        const k = j * n + i;
        const over = smooth(-px, px, inside);
        const dark = 1 - shade * smooth(-0.07, 0, inside) * (1 - over) * this.a[k]!;
        // Where nothing was painted yet the color runs on past the edge.
        const t = this.a[k]! > 0 ? over : 1;
        const own = t > 0 ? color() : null;
        for (let c = 0; c < 3; c++) {
          const was = this.rgb[k * 3 + c]! * dark;
          this.rgb[k * 3 + c] = own ? was + (own[c]! - was) * t : was;
        }
        this.a[k] = Math.max(this.a[k]!, over);
      }
  }

  /** A round button, lit from above. */
  button(x: number, y: number, r: number, light: Rgb, dark: Rgb, dots = 0): void {
    let px = 0;
    let py = 0;
    this.form(
      x,
      y,
      r,
      (qx, qy) => {
        px = qx;
        py = qy;
        return r - hypot(px - x, py - y);
      },
      () => {
        const lit = 1 - smooth(0.1, 1, hypot(px - x + r * 0.25, py - y - r * 0.3) / r);
        const grain = dots ? 0.18 * sin(px * dots) * sin(py * dots) : 0;
        return mixRgb(dark, light, Math.min(1, lit + grain + 0.15));
      },
    );
  }

  /**
   * A petal from (x, y) outward at `turn`: `long` and `wide` in the tile's units, widest at `belly`
   * (0..1 of its length), its tip round (`notch` 0) or notched, colored from `base` to `tip` with a
   * soft crease along it.
   */
  petal(p: {
    x?: number;
    y?: number;
    turn: number;
    from?: number;
    long: number;
    wide: number;
    belly?: number;
    notch?: number;
    base: Rgb;
    tip: Rgb;
    blotch?: { color: Rgb; to: number };
    crease?: number;
    shade?: number;
  }): void {
    const { x = 0, y = 0, turn, from = 0, long, wide, belly = 0.6, notch = 0 } = p;
    const c = cos(turn);
    const s = sin(turn);
    const mx = x + c * (from + long / 2);
    const my = y + s * (from + long / 2);
    const reach = Math.max(long / 2, wide) + 0.02;
    let t = 0;
    let side = 0;
    this.form(
      mx,
      my,
      reach,
      (px, py) => {
        const dx = px - x;
        const dy = py - y;
        t = (dx * c + dy * s - from) / long;
        side = -dx * s + dy * c;
        // An egg: its half width rises to the belly and closes round at the tip.
        const e = t < belly ? (belly - t) / belly : (t - belly) / (1 - belly);
        const half = wide * 0.5 * Math.sqrt(Math.max(0, 1 - e * e));
        const cut = notch * Math.max(0, 1 - Math.abs(side) / (wide * 0.22)) * long;
        return Math.min(
          half - Math.abs(side),
          (1 - Math.abs(e)) * (t < belly ? belly : 1 - belly) * long - cut,
        );
      },
      () => {
        const u = Math.min(1, Math.max(0, t));
        let color = mixRgb(p.base, p.tip, smooth(0, 0.75, u));
        if (p.blotch)
          color = mixRgb(p.blotch.color, color, smooth(p.blotch.to - 0.1, p.blotch.to + 0.06, u));
        // The crease along it, and the side turned from the light.
        const across = side / (wide * 0.5);
        const tone =
          1 -
          (p.crease ?? 0.1) * (1 - smooth(0, 0.3, Math.abs(across))) * (1 - u * 0.5) -
          0.09 * smooth(0.2, 1, across * (c > 0 ? -1 : 1));
        return [color[0] * tone, color[1] * tone, color[2] * tone];
      },
      p.shade ?? 0.3,
    );
  }
}

const TAU = 2 * Math.PI;

/** A ring of petals, each a little off its place. */
function ring(
  t: Tile,
  n: number,
  o: Omit<Parameters<Tile['petal']>[0], 'turn'> & { turn?: number; uneven?: number },
  salt: number,
): void {
  const un = o.uneven ?? 0.1;
  for (let i = 0; i < n; i++) {
    const w = wobble(i, salt) - 0.5;
    const v = wobble(i, salt + 50) - 0.5;
    const k = 1 + v * 0.16;
    t.petal({
      ...o,
      turn: (o.turn ?? 0) + ((i + w * un * 3) / n) * TAU,
      long: o.long * (1 + w * un * 1.5),
      base: [o.base[0] * k, o.base[1] * k, o.base[2] * k],
      tip: [Math.min(255, o.tip[0] * k), Math.min(255, o.tip[1] * k), Math.min(255, o.tip[2] * k)],
    });
  }
}

const PAINT: Record<FlowerShape, () => Tile> = {
  daisy: () => {
    const t = new Tile(hex(0xf2f0e2));
    const petal = { from: 0.1, belly: 0.66, base: hex(0xd9dcc4), tip: hex(0xfffdf4) };
    ring(t, 13, { ...petal, long: 0.84, wide: 0.3, turn: 0.24, base: hex(0xc6ccb6) }, 1);
    ring(t, 13, { ...petal, long: 0.8, wide: 0.28 }, 2);
    t.button(0, 0, 0.27, hex(0xffd93a), hex(0xd98a14), 34);
    return t;
  },
  buttercup: () => {
    const t = new Tile(hex(0xf6cf22));
    const petal = { belly: 0.6, base: hex(0xd99a10), tip: hex(0xffe23c), crease: 0.08 };
    ring(t, 5, { ...petal, from: 0.02, long: 0.9, wide: 0.92, uneven: 0.06 }, 3);
    for (let i = 0; i < 11; i++) {
      const r = 0.17 + 0.05 * wobble(i, 9);
      t.button(
        cos((i / 11) * TAU) * r,
        sin((i / 11) * TAU) * r,
        0.05,
        hex(0xffec7a),
        hex(0xd7a016),
      );
    }
    t.button(0, 0, 0.13, hex(0xc9d04a), hex(0x8a9a24));
    return t;
  },
  poppy: () => {
    const t = new Tile(hex(0xe0371f));
    const petal = {
      belly: 0.58,
      base: hex(0xa81a12),
      tip: hex(0xf4502c),
      blotch: { color: hex(0x35101c), to: 0.2 },
      crease: 0.12,
      uneven: 0.05,
    };
    ring(t, 2, { ...petal, long: 0.91, wide: 1.5, turn: 0.1 }, 4);
    ring(
      t,
      2,
      { ...petal, long: 0.92, wide: 1.38, turn: 0.1 + Math.PI / 2, tip: hex(0xfa5f36) },
      5,
    );
    for (let i = 0; i < 14; i++) {
      const r = 0.2 + 0.07 * wobble(i, 11);
      t.button(
        cos((i / 14) * TAU) * r,
        sin((i / 14) * TAU) * r,
        0.035,
        hex(0x5a3a52),
        hex(0x1c1018),
      );
    }
    t.button(0, 0, 0.13, hex(0x9aa85a), hex(0x4a5a2c));
    return t;
  },
  cornflower: () => {
    const t = new Tile(hex(0x4f74e4));
    const petal = {
      belly: 0.78,
      notch: 0.24,
      base: hex(0x2b3fae),
      tip: hex(0x6c92ff),
      crease: 0.14,
    };
    ring(t, 9, { ...petal, from: 0.06, long: 0.9, wide: 0.52, uneven: 0.1 }, 6);
    ring(t, 8, { ...petal, from: 0.04, long: 0.58, wide: 0.34, turn: 0.3, tip: hex(0x5b78f0) }, 7);
    ring(t, 8, { from: 0, long: 0.3, wide: 0.12, base: hex(0x5a2a90), tip: hex(0xa05fd0) }, 8);
    t.button(0, 0, 0.1, hex(0x8a52bc), hex(0x43206c));
    return t;
  },
  cushion: () => {
    // Seven small flowers to a tile, close together.
    const t = new Tile(hex(0xe480b6));
    const at = [
      [-0.48, -0.42],
      [0.42, -0.5],
      [-0.6, 0.3],
      [0.58, 0.28],
      [-0.05, 0.62],
      [0.02, -0.08],
    ] as const;
    at.forEach(([x, y], k) => {
      const light = k % 2 ? hex(0xffb4d6) : hex(0xf597c4);
      ring(
        t,
        5,
        {
          x,
          y,
          from: 0.01,
          long: 0.34,
          wide: 0.32,
          belly: 0.62,
          notch: 0.08,
          turn: k * 0.7,
          base: hex(0xc04a8c),
          tip: light,
          uneven: 0.05,
        },
        20 + k,
      );
      t.button(x, y, 0.07, hex(0xfff0a0), hex(0xdba83a));
    });
    return t;
  },
  spike: () => {
    const t = new Tile(hex(0xc868a6));
    t.form(
      0,
      -0.1,
      1,
      (x, y) => Math.min(0.045 - Math.abs(x), 0.8 - y, y + 0.94),
      () => hex(0x6f8046),
    );
    // Small open flowers round it, from the tip's green buds down, each over those above it, no
    // two rows alike.
    for (let r = 0; r < 10; r++) {
      const y = 0.82 - r * 0.15;
      const open = smooth(1, 6, r);
      const w = 0.07 + 0.36 * smooth(0, 7, r);
      const n = r < 2 ? 1 : r < 5 ? 2 : 3;
      for (let i = 0; i < n; i++) {
        const k = wobble(r * 7 + i, 31);
        const v = wobble(r * 7 + i, 77);
        const u = n === 1 ? 0 : ((i + 0.5) / n - 0.5) * 2;
        const x = u * w * 1.25 + (r % 2 ? 0.09 : -0.09) * open + (k - 0.5) * 0.12;
        const size = (0.15 + 0.15 * open) * (0.85 + 0.3 * v);
        const bud = hex(0xa9b56a);
        const tip = mixRgb(bud, mixRgb(hex(0xffc2e6), hex(0xe07cc4), k), 0.25 + 0.75 * open);
        const base = mixRgb(hex(0x7d8a48), hex(0xb04a92), open);
        for (let q = 0; q < 3; q++)
          t.petal({
            x,
            y: y + (v - 0.5) * 0.1,
            turn: -Math.PI / 2 + (q - 1) * 1.1 + u * 0.7,
            long: size,
            wide: size * 0.95,
            base,
            tip,
          });
      }
    }
    return t;
  },
  gold: () => {
    const t = new Tile(hex(0xf5a01f));
    const petal = { belly: 0.5, base: hex(0xd96a10), tip: hex(0xffb92c), crease: 0.16 };
    ring(t, 9, { ...petal, from: 0.1, long: 0.84, wide: 0.44, turn: 0.35, tip: hex(0xf5a01f) }, 12);
    ring(
      t,
      9,
      { ...petal, from: 0.1, long: 0.8, wide: 0.38, blotch: { color: hex(0x9c3a10), to: 0.14 } },
      13,
    );
    t.button(0, 0, 0.24, hex(0xa8642c), hex(0x4c220e), 30);
    return t;
  },
  iris: () => {
    const t = new Tile(hex(0x8473d6));
    const fall = {
      belly: 0.66,
      base: hex(0x4f3ea8),
      tip: hex(0x9d8cec),
      crease: 0.16,
      uneven: 0.03,
    };
    ring(
      t,
      3,
      { ...fall, from: 0.02, long: 0.95, wide: 0.78, blotch: { color: hex(0xf3cc48), to: 0.3 } },
      14,
    );
    ring(
      t,
      3,
      { ...fall, from: 0.02, long: 0.64, wide: 0.38, turn: Math.PI / 3, tip: hex(0xb4a6f6) },
      15,
    );
    t.button(0, 0, 0.1, hex(0xc9bdfa), hex(0x5a48b0));
    return t;
  },
  bell: () => {
    const t = new Tile(hex(0x6f79dc));
    // A stem that leans over, its bells hanging to both sides.
    const lean = (y: number) => 0.2 * smooth(-0.2, 1, y);
    t.form(
      0,
      0,
      1,
      (x, y) => Math.min(0.05 - Math.abs(x - lean(y)), 0.9 - y, y + 0.94),
      () => hex(0x667f4a),
    );
    for (let r = 0; r < 7; r++) {
      const y = 0.86 - r * 0.2;
      const side = r % 2 ? 1 : -1;
      const k = 0.15 + 0.09 * smooth(0, 4, r);
      const x = lean(y) + side * k * (1.05 + 0.35 * wobble(r, 19));
      const tip = mixRgb(hex(0xa9b2ff), hex(0x7c86f0), wobble(r, 41));
      const bell = { x, y: y + 0.08, base: hex(0x4b50b4), tip, crease: 0.1 };
      for (const q of [-1, 1, 0])
        t.petal({
          ...bell,
          turn: -Math.PI / 2 + side * 0.3 + q * 0.42,
          long: k * (q ? 1.8 : 1.95),
          wide: k * 1.1,
          belly: 0.55,
        });
    }
    return t;
  },
};

export interface FlowerAtlas {
  /** RGBA, sRGB, a level after the other. */
  readonly levels: { data: Uint8Array<ArrayBuffer>; width: number; height: number }[];
  /** Each sort's mean color (sRGB 0..1), weighted by its cover, and how much of its tile it covers. */
  readonly means: { color: [number, number, number]; cover: number }[];
  readonly ms: number;
}

/** Paints the atlas: some 200 ms, so a page has it done in the ground paint's worker. */
export function paintFlowers(): FlowerAtlas {
  const t0 = performance.now();
  const width = FLOWER_TILE * FLOWER_COLUMNS;
  const height = FLOWER_TILE * FLOWER_ROWS;
  const data = new Uint8Array(width * height * 4);
  const means = FLOWER_SORTS.map(({ name }, s) => {
    const t = PAINT[name]();
    const ox = (s % FLOWER_COLUMNS) * FLOWER_TILE;
    const oy = Math.floor(s / FLOWER_COLUMNS) * FLOWER_TILE;
    const sum = [0, 0, 0];
    let cover = 0;
    for (let j = 0; j < FLOWER_TILE; j++)
      for (let i = 0; i < FLOWER_TILE; i++) {
        const k = j * FLOWER_TILE + i;
        const o = ((oy + j) * width + ox + i) * 4;
        const a = t.a[k]!;
        cover += a;
        for (let c = 0; c < 3; c++) {
          data[o + c] = Math.min(255, Math.max(0, t.rgb[k * 3 + c]!));
          sum[c]! += srgbToLinear(data[o + c]! / 255) * a;
        }
        data[o + 3] = a * 255;
      }
    return {
      color: sum.map((v) => linearToSrgb(v / cover)) as [number, number, number],
      cover: cover / (FLOWER_TILE * FLOWER_TILE),
    };
  });
  const levels: FlowerAtlas['levels'] = [{ data, width, height }];
  for (let l = 1; l < FLOWER_LEVELS; l++) levels.push(half(levels[l - 1]!));
  return { levels, means, ms: performance.now() - t0 };
}

/** The next smaller level: colors weighted by their cover. */
function half(from: FlowerAtlas['levels'][number]): FlowerAtlas['levels'][number] {
  const width = from.width / 2;
  const height = from.height / 2;
  const data = new Uint8Array(width * height * 4);
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const at = [0, 1, from.width, from.width + 1].map(
        (d) => (j * 2 * from.width + i * 2 + d) * 4,
      );
      let a = 0;
      let all = 0;
      const c = [0, 0, 0];
      for (const k of at) {
        const w = from.data[k + 3]! + 1;
        a += from.data[k + 3]!;
        all += w;
        for (let n = 0; n < 3; n++) c[n]! += from.data[k + n]! * w;
      }
      const o = (j * width + i) * 4;
      for (let n = 0; n < 3; n++) data[o + n] = c[n]! / all;
      data[o + 3] = a / 4;
    }
  return { data, width, height };
}
