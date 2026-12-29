/**
 * The earthen houses' surface kit (P-069, WP-2.209): five tiling textures baked in code from fixed
 * salts, which `render/world/city/earthMaterial.ts` reads on the walls, roofs, courts and timber of
 * a massive pack's houses. As the objects' painted kit (`materialKit.ts`), but with the relief that
 * a low sun rakes across. No picture is loaded.
 *
 * Every layer is a square tile that wraps both ways. R is a tone over 2 with a mean of 1, G and B
 * the slope of its relief along u and v (0.5 level, `EARTH_KIT.slope` at the ends), so that the
 * mipmaps fade a far wall to its own color and to a flat face. A is the layer's own mask:
 *
 * - **Plaster**: mud and chopped straw laid by hand: arcs of the trowel, straw flecks and the dents
 *   they left, grit. A: hairline cracks.
 * - **Brick**: mud bricks in a running bond, each its own tone, worn round. A: 1 brick, 0 joint.
 * - **Earth**: a trodden floor: scuffs, grit, small stones, bits of straw. A: the stones.
 * - **Wood**: weathered planks and poles, u along the grain: ridges, splits, knots. A: where old
 *   paint holds longest, evenly spread over 0..1.
 * - **Macro**: what is larger than a hand, for thresholds, evenly spread over 0..1. R broad clouds,
 *   G a ragged edge, B runs of water, long down v; A: the wider cracks.
 *
 * Pure: no DOM and no GPU. It is baked in the material kit's worker, or in process in Node.
 */
import * as exact from '../core/exact';

export const EARTH_LAYER = { plaster: 0, brick: 1, earth: 2, wood: 3, macro: 4 } as const;

export const EARTH_KIT = {
  /** Side of each layer's tile (m). */
  meters: [1.6, 2.4, 1.6, 1.2, 7.2],
  layers: 5,
  /** The steepest slope the relief keeps. */
  slope: 1,
  /** Brick length and course height (m). */
  brick: [0.4, 0.15],
} as const;

/** The baked kit: RGBA bytes, layer after layer. */
export interface EarthKit {
  size: number;
  layers: number;
  data: Uint8Array;
  /** Time the bake took (ms). */
  ms: number;
}

export const wrap = (i: number, n: number) => ((i % n) + n) % n;
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** A hash of three integers in 0..1. */
export function hash(x: number, y: number, salt: number): number {
  let h = Math.imul(x ^ 0x5bd1e995, 0x9e3779b1) ^ Math.imul(y ^ 0x27d4eb2f, 0x85ebca6b);
  h ^= Math.imul(salt, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 13), 0x297a2d39);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** A square field that wraps, `S` m a side. */
export class Tile {
  readonly v: Float32Array;
  constructor(
    readonly n: number,
    readonly S: number,
  ) {
    this.v = new Float32Array(n * n);
  }

  /** Adds smooth noise of `cu` × `cv` m cells, −1..1 times `k`; warped by `at` where given. */
  noise(cu: number, cv: number, k: number, salt: number, warp?: (i: number, j: number) => number) {
    const { n, S, v } = this;
    const nu = Math.max(1, Math.round(S / cu));
    const nv = Math.max(1, Math.round(S / cv));
    const lat = new Float32Array(nu * nv);
    for (let b = 0; b < nv; b++) for (let a = 0; a < nu; a++) lat[b * nu + a] = hash(a, b, salt);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const w = warp ? warp(i, j) : 0;
        const x = ((i + 0.5) / n + w / S) * nu;
        const y = ((j + 0.5) / n) * nv;
        const [x0, y0] = [Math.floor(x), Math.floor(y)];
        let [fx, fy] = [x - x0, y - y0];
        fx = fx * fx * (3 - 2 * fx);
        fy = fy * fy * (3 - 2 * fy);
        const [a0, a1] = [wrap(x0, nu), wrap(x0 + 1, nu)];
        const [b0, b1] = [wrap(y0, nv) * nu, wrap(y0 + 1, nv) * nu];
        const p = lat[b0 + a0]! * (1 - fx) + lat[b0 + a1]! * fx;
        const q = lat[b1 + a0]! * (1 - fx) + lat[b1 + a1]! * fx;
        v[j * n + i] = v[j * n + i]! + k * (2 * (p + (q - p) * fy) - 1);
      }
    return this;
  }

  /** Octaves of noise from `size` m down, each half as strong as the last. */
  fbm(size: number, k: number, salt: number, octaves: number) {
    let part = 1;
    for (let o = 0; o < octaves; o++) {
      this.noise(size * part, size * part, k * part, salt + o * 7);
      part /= 2;
    }
    return this;
  }

  /** Pulls the field about by up to `by` m, so that no edge in it keeps to the noise's grid. */
  bent(by: number, salt: number) {
    const { n, S } = this;
    const du = new Tile(n, S).noise(S / 9, S / 9, by, salt).noise(S / 31, S / 31, by / 3, salt + 1);
    const dv = new Tile(n, S)
      .noise(S / 9, S / 9, by, salt + 2)
      .noise(S / 31, S / 31, by / 3, salt + 3);
    const was = this.v.slice();
    const at = (x: number) => wrap(Math.round((x / S) * n), n);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const k = j * n + i;
        this.v[k] = was[wrap(j + at(dv.v[k]!), n) * n + wrap(i + at(du.v[k]!), n)]!;
      }
    return this;
  }

  /** One stamp round (u, v) of reach `r` m: `f` gets the offsets (m) and the present value. */
  stamp(u: number, v: number, r: number, f: (du: number, dv: number, was: number) => number) {
    const { n, S } = this;
    const px = n / S;
    for (let j = Math.floor((v - r) * px); j <= (v + r) * px; j++)
      for (let i = Math.floor((u - r) * px); i <= (u + r) * px; i++) {
        const k = wrap(j, n) * n + wrap(i, n);
        this.v[k] = f((i + 0.5) / px - u, (j + 0.5) / px - v, this.v[k]!);
      }
  }

  /** Every value by its rank: evenly spread over 0..1. */
  even() {
    const { v } = this;
    const bins = 4096;
    let [lo, hi] = [Infinity, -Infinity];
    for (const x of v) {
      if (x < lo) lo = x;
      if (x > hi) hi = x;
    }
    const at = (x: number) => Math.min(bins - 1, Math.floor(((x - lo) / (hi - lo || 1)) * bins));
    const sum = new Float64Array(bins + 1);
    for (const x of v) sum[at(x) + 1]!++;
    for (let i = 0; i < bins; i++) sum[i + 1]! += sum[i]!;
    for (let i = 0; i < v.length; i++) v[i] = sum[at(v[i]!) + 1]! / v.length;
    return this;
  }
}

/** Cracks where the cells of scattered points meet, `cell` m apart: 1 in the crack, 0 off it. */
function cracks(n: number, S: number, cell: number, wide: number, salt: number, share: number) {
  const out = new Tile(n, S);
  const bend = new Tile(n, S).noise(cell * 0.5, cell * 0.5, cell * 0.16, salt + 1);
  bend.noise(cell * 0.14, cell * 0.14, cell * 0.05, salt + 2);
  const where = new Tile(n, S).fbm(cell * 1.7, 1, salt + 3, 3).even();
  const m = Math.max(2, Math.round(S / cell));
  const size = S / m;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      const here = where.v[k]!;
      if (here > share) continue;
      const u = ((i + 0.5) / n) * S + bend.v[k]!;
      const v = ((j + 0.5) / n) * S + bend.v[wrap(j + (n >> 2), n) * n + i]!;
      const [a, b] = [Math.floor(u / size), Math.floor(v / size)];
      let [d1, d2] = [9, 9];
      for (let y = b - 1; y <= b + 1; y++)
        for (let x = a - 1; x <= a + 1; x++) {
          const [p, q] = [wrap(x, m), wrap(y, m)];
          const du = (x + 0.15 + 0.7 * hash(p, q, salt + 4)) * size - u;
          const dv = (y + 0.15 + 0.7 * hash(p, q, salt + 5)) * size - v;
          const d = Math.sqrt(du * du + dv * dv);
          if (d < d1) [d1, d2] = [d, d1];
          else if (d < d2) d2 = d;
        }
      // A crack runs out where there is less of it.
      const w = wide * smooth(share, share * 0.55, here);
      out.v[k] = w > 0 ? smooth(w, w * 0.25, d2 - d1) : 0;
    }
  return out;
}

/** Writes a layer: tone (its mean brought to 1), the slope of `height` (m) and a mask 0..1. */
export function write(data: Uint8Array, layer: number, tone: Tile, height: Tile, mask: Tile): void {
  const { n, S } = tone;
  let mean = 0;
  for (const x of tone.v) mean += x;
  mean /= tone.v.length;
  const px = n / S / 2;
  const h = height.v;
  const byte = (x: number) => clamp(Math.round(x * 255), 0, 255);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      const du = (h[j * n + wrap(i + 1, n)]! - h[j * n + wrap(i - 1, n)]!) * px;
      const dv = (h[wrap(j + 1, n) * n + i]! - h[wrap(j - 1, n) * n + i]!) * px;
      const o = (layer * n * n + k) * 4;
      data[o] = byte(tone.v[k]! / mean / 2);
      data[o + 1] = byte(0.5 + du / EARTH_KIT.slope / 2);
      data[o + 2] = byte(0.5 + dv / EARTH_KIT.slope / 2);
      data[o + 3] = byte(mask.v[k]!);
    }
}

/** Short stalks: a paler line, a little proud, or the dent one left. */
function straw(tone: Tile, height: Tile, count: number, salt: number, long: number, k = 1) {
  const { S, n } = tone;
  const least = (0.9 * S) / n;
  for (let q = 0; q < count; q++) {
    const h = (i: number) => hash(q, i, salt);
    const [u, v] = [h(0) * S, h(1) * S];
    const a = h(2) * Math.PI;
    const l = long * (0.35 + 0.65 * h(3));
    const w = Math.max(least, 0.0016 + 0.0014 * h(4));
    const [c, s] = [exact.cos(a), exact.sin(a)];
    const bend = (h(5) - 0.5) * 12;
    const dent = h(6) < 0.35;
    const lift = dent ? -0.0012 : 0.001;
    const pale = (dent ? -0.13 : 0.12 + 0.2 * h(7)) * k;
    const near = (du: number, dv: number) => {
      const x = du * c + dv * s;
      const y = dv * c - du * s - bend * x * x;
      return Math.abs(x) < l / 2 ? smooth(w, w * 0.3, Math.abs(y)) : 0;
    };
    tone.stamp(u, v, l / 2 + w, (du, dv, was) => was + pale * near(du, dv));
    height.stamp(u, v, l / 2 + w, (du, dv, was) => was + lift * near(du, dv));
  }
}

function plaster(data: Uint8Array, n: number): void {
  const S = EARTH_KIT.meters[0];
  const tone = new Tile(n, S);
  const height = new Tile(n, S);
  tone.v.fill(1);
  // Each stroke of the trowel or the palm leaves a shallow trough with a ridge at its outer side.
  for (let q = 0; q < 130; q++) {
    const h = (i: number) => hash(q, i, 11);
    const [u, v] = [h(0) * S, h(1) * S];
    const r = 0.22 + 0.3 * h(2);
    const mid = h(3) * 2 * Math.PI;
    const wide = 0.035 + 0.05 * h(4);
    const span = 0.5 + 0.7 * h(5);
    const [cu, cv] = [exact.cos(mid) * r, exact.sin(mid) * r];
    const t = (h(6) - 0.5) * 0.11;
    const near = (du: number, dv: number): [number, number] => {
      const [x, y] = [du + cu, dv + cv];
      const d = Math.sqrt(x * x + y * y);
      // The angle off the stroke's middle, by its chord.
      const c = (x * cu + y * cv) / (d * r || 1);
      const turn = Math.sqrt(Math.max(0, 2 - 2 * c));
      const along = smooth(span, span * 0.55, turn);
      return [along, (d - r) / wide];
    };
    const reach = 0.3;
    height.stamp(u, v, reach, (du, dv, was) => {
      const [k, x] = near(du, dv);
      if (k <= 0 || x < -1.3 || x > 1.3) return was;
      const trough = -0.0013 * smooth(1, 0.2, Math.abs(x));
      const ridge =
        0.001 * smooth(0.3, 0, Math.abs(x - 1)) + 0.0005 * smooth(0.24, 0, Math.abs(x + 1));
      const fingers = 0.00022 * exact.sin(x * 15 + h(7) * 6);
      return (
        was * (1 - 0.6 * k * smooth(1.1, 0.8, Math.abs(x))) +
        k * (trough + ridge + fingers * smooth(1, 0.8, Math.abs(x)))
      );
    });
    tone.stamp(u, v, reach, (du, dv, was) => {
      const [k, x] = near(du, dv);
      return (
        was + t * k * smooth(1, 0.75, Math.abs(x)) - 0.05 * k * smooth(0.2, 0, Math.abs(x - 1.15))
      );
    });
  }
  height
    .noise(0.16, 0.16, 0.003, 20)
    .noise(0.075, 0.075, 0.0017, 21)
    .noise(0.035, 0.035, 0.0008, 22)
    .noise(0.013, 0.013, 0.0005, 23);
  tone.noise(0.25, 0.25, 0.05, 24).noise(0.06, 0.06, 0.035, 25).noise(0.012, 0.012, 0.045, 26);
  straw(tone, height, 1500, 31, 0.045);
  // Grit washed clear.
  for (let q = 0; q < 420; q++) {
    const [u, v] = [hash(q, 0, 41) * S, hash(q, 1, 41) * S];
    const r = Math.max((1.1 * S) / n, 0.003 + 0.005 * hash(q, 2, 41));
    const t = (hash(q, 3, 41) - 0.6) * 0.4;
    const f = (du: number, dv: number) => smooth(r, r * 0.3, Math.sqrt(du * du + dv * dv));
    tone.stamp(u, v, r, (du, dv, was) => was + t * f(du, dv));
    height.stamp(u, v, r, (du, dv, was) => was + 0.0015 * f(du, dv));
  }
  const hair = cracks(n, S, 0.4, Math.max(0.006, (1.4 * S) / n), 51, 0.62);
  write(data, EARTH_LAYER.plaster, tone, height, hair);
}

function brick(data: Uint8Array, n: number): void {
  const S = EARTH_KIT.meters[1];
  const [long, high] = EARTH_KIT.brick;
  const [across, rows] = [Math.round(S / long), Math.round(S / high)];
  const tone = new Tile(n, S);
  const height = new Tile(n, S);
  const mask = new Tile(n, S);
  const edge = new Tile(n, S).noise(0.12, 0.12, 0.011, 61).noise(0.035, 0.035, 0.007, 62);
  // No course is level and no brick quite as long as the next.
  const sag = new Tile(n, S).noise(0.6, 0.6, 0.016, 60).noise(0.2, 0.2, 0.007, 59);
  const pit = new Tile(n, S).noise(0.05, 0.05, 0.5, 63).noise(0.018, 0.018, 0.5, 64);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      const lie = ((j + 0.5) / n) * S + sag.v[k]!;
      const level = Math.floor(lie / high);
      const row = wrap(level, rows);
      const v = lie - (level - row) * high;
      const lean = sag.v[wrap(j + (n >> 1), n) * n + i]! * 2;
      const shift = (row % 2) * long * 0.5 + (hash(row, 0, 65) - 0.5) * 0.12;
      const u = ((i + 0.5) / n) * S + shift + lean;
      const col = wrap(Math.floor(u / long), across);
      const id = row * across + col;
      const x = u - Math.floor(u / long) * long;
      const y = v - row * high;
      const e = Math.min(x, long - x, y, high - y) + edge.v[k]!;
      const face = smooth(0.002, 0.024, e);
      const gone = hash(id, 1, 65) < 0.09 ? 0.012 : 0;
      mask.v[k] = face;
      height.v[k] =
        face * (0.0085 - gone * 0.5 + 0.004 * hash(id, 2, 65)) + 0.003 * pit.v[k]! * face;
      tone.v[k] =
        (0.66 + 0.34 * face) * (0.82 + 0.34 * hash(id, 3, 65) - gone * 7) * (1 + 0.09 * pit.v[k]!);
    }
  straw(tone, height, 1300, 67, 0.05, 0.7);
  write(data, EARTH_LAYER.brick, tone, height, mask);
}

function earth(data: Uint8Array, n: number): void {
  const S = EARTH_KIT.meters[2];
  const tone = new Tile(n, S);
  const height = new Tile(n, S);
  const mask = new Tile(n, S);
  tone.v.fill(1);
  tone.fbm(0.6, 0.1, 71, 5);
  height.noise(0.3, 0.3, 0.004, 81).noise(0.09, 0.09, 0.002, 82).noise(0.02, 0.02, 0.0009, 83);
  tone.noise(0.01, 0.01, 0.05, 84);
  // Scuffs of feet: shallow, their rim pushed up.
  for (let q = 0; q < 46; q++) {
    const h = (i: number) => hash(q, i, 91);
    const a = h(2) * Math.PI;
    const [c, s] = [exact.cos(a), exact.sin(a)];
    const near = (du: number, dv: number) => {
      const [x, y] = [(du * c + dv * s) / 0.12, (dv * c - du * s) / 0.045];
      return Math.sqrt(x * x + y * y);
    };
    height.stamp(h(0) * S, h(1) * S, 0.17, (du, dv, was) => {
      const d = near(du, dv);
      return was - 0.0026 * smooth(1, 0.6, d) + 0.0014 * smooth(0.3, 0, Math.abs(d - 1.12));
    });
    tone.stamp(
      h(0) * S,
      h(1) * S,
      0.17,
      (du, dv, was) => was - 0.05 * smooth(1, 0.7, near(du, dv)),
    );
  }
  straw(tone, height, 420, 93, 0.06, 0.9);
  for (let q = 0; q < 520; q++) {
    const h = (i: number) => hash(q, i, 95);
    const r = Math.max((1.2 * S) / n, 0.004 + 0.012 * h(2) * h(2) * h(2));
    const t = (h(3) - 0.45) * 0.45;
    const f = (du: number, dv: number) => smooth(r, r * 0.55, Math.sqrt(du * du + dv * dv));
    tone.stamp(h(0) * S, h(1) * S, r, (du, dv, was) => was + t * f(du, dv));
    height.stamp(h(0) * S, h(1) * S, r, (du, dv, was) => was + 0.35 * r * f(du, dv));
    mask.stamp(h(0) * S, h(1) * S, r, (du, dv, was) => Math.max(was, f(du, dv)));
  }
  write(data, EARTH_LAYER.earth, tone, height, mask);
}

export function wood(data: Uint8Array, n: number): void {
  const S = EARTH_KIT.meters[3];
  const tone = new Tile(n, S);
  const height = new Tile(n, S);
  const mask = new Tile(n, S);
  const wave = new Tile(n, S).noise(0.5, 0.1, 0.012, 101).noise(0.2, 0.06, 0.004, 102);
  const line = (cu: number, cv: number, salt: number) => {
    const t = new Tile(n, S).noise(cu, cv, 1, salt);
    // The grain wanders: read across it by the wave.
    const o = new Float32Array(t.v.length);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const y = wrap(Math.round(j + (wave.v[j * n + i]! / S) * n), n);
        o[j * n + i] = t.v[y * n + i]!;
      }
    return o;
  };
  const [fine, mid, broad] = [line(0.24, 0.0055, 103), line(0.5, 0.014, 104), line(0.8, 0.05, 105)];
  tone.v.fill(1);
  for (let k = 0; k < n * n; k++) {
    tone.v[k]! += 0.16 * fine[k]! + 0.15 * mid[k]! + 0.09 * broad[k]!;
    height.v[k] = 0.0007 * fine[k]! + 0.0012 * mid[k]!;
  }
  // Splits along the grain, open in their middle.
  for (let q = 0; q < 44; q++) {
    const h = (i: number) => hash(q, i, 111);
    const [l, w] = [0.05 + 0.22 * h(2) * h(2), Math.max((0.8 * S) / n, 0.0016 + 0.002 * h(3))];
    const f = (du: number, dv: number) => {
      const o = w * (1 - (du / l) * (du / l));
      return o > 0 ? smooth(o, o * 0.3, Math.abs(dv - 0.004 * exact.sin(du * 19 + q))) : 0;
    };
    tone.stamp(h(0) * S, h(1) * S, l, (du, dv, was) => was * (1 - 0.55 * f(du, dv)));
    height.stamp(h(0) * S, h(1) * S, l, (du, dv, was) => was - 0.003 * f(du, dv));
  }
  for (let q = 0; q < 7; q++) {
    const h = (i: number) => hash(q, i, 113);
    const r = 0.012 + 0.012 * h(2);
    const f = (du: number, dv: number) => Math.sqrt((du * du) / 3.2 + dv * dv) / r;
    tone.stamp(h(0) * S, h(1) * S, r * 2.4, (du, dv, was) => {
      const d = f(du, dv);
      return was * (1 - 0.3 * smooth(1, 0.5, d) - 0.12 * smooth(0.25, 0, Math.abs(d - 1.1)));
    });
  }
  mask.noise(0.4, 0.13, 0.4, 121).noise(0.07, 0.01, 0.4, 122).noise(0.02, 0.005, 0.45, 123).even();
  write(data, EARTH_LAYER.wood, tone, height, mask);
}

export function macro(data: Uint8Array, n: number): void {
  const S = EARTH_KIT.meters[4];
  const cloud = new Tile(n, S).fbm(2.4, 1, 131, 4).bent(0.45, 135).even();
  const ragged = new Tile(n, S)
    .fbm(1.2, 1, 141, 4)
    .bent(0.3, 145)
    .noise(0.075, 0.075, 0.1, 147)
    .noise(0.03, 0.03, 0.07, 148)
    .even();
  const sway = new Tile(n, S).noise(0.5, 0.9, 0.05, 151);
  const runs = new Tile(n, S)
    .noise(0.16, 1.8, 0.7, 152, (i, j) => sway.v[j * n + i]!)
    .noise(0.06, 1.2, 0.5, 153, (i, j) => sway.v[j * n + i]!)
    .noise(0.03, 0.4, 0.2, 154)
    .even();
  const wide = cracks(n, S, 1.5, Math.max(0.022, (1.5 * S) / n), 161, 0.55);
  for (let k = 0; k < n * n; k++) {
    const o = (EARTH_LAYER.macro * n * n + k) * 4;
    data[o] = Math.round(cloud.v[k]! * 255);
    data[o + 1] = Math.round(ragged.v[k]! * 255);
    data[o + 2] = Math.round(runs.v[k]! * 255);
    data[o + 3] = Math.round(wide.v[k]! * 255);
  }
}

/** Bakes the kit at `size` texels a side. */
export function earthKit(size: number): EarthKit {
  const t0 = performance.now();
  const data = new Uint8Array(size * size * 4 * EARTH_KIT.layers);
  for (const bake of [plaster, brick, earth, wood, macro]) bake(data, size);
  return { size, layers: EARTH_KIT.layers, data, ms: performance.now() - t0 };
}

/** The kit's GPU memory (bytes): the array with its mipmaps (4/3). */
export const earthKitBytes = (size: number): number =>
  Math.round((size * size * EARTH_KIT.layers * 4 * 4) / 3);
