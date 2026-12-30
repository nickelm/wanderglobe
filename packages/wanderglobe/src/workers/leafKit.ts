/**
 * The painted leaves of the grown trees (P-078, WP-2.248a): an atlas of leaf sprays, cut out by its
 * alpha, that the cards of a grown crown wear (`tools/treeKit/`, `forest/grownTree.ts`). Baked once
 * at load, as the bark and the leaf clusters are (`forestKit.ts`): nothing is downloaded.
 *
 * - **A tile** (`LEAF_TILES` of `LEAF_TILE` texels, two by two) is a cushion of a few hundred
 *   leaves seen from outside: painted from the back forward, each leaf its own value, a lighter
 *   midrib and tip, and a soft dark edge on the leaves under it. Leaves reach past the cushion's
 *   ragged outline one by one, so a crown's edge is made of leaves.
 * - **R** is the tone (× `LEAF_SPRAY_TONE`), a factor round 1 on the tree's own leaf color; **G**, **B**
 *   the leaf's lean in the card's plane (0.5 none); **A** the distance to the leaves' edge, 0.5 on
 *   it, so that the cut stays crisp near by.
 * - **The levels** (`mips`) are made here and not by the renderer: averaging alone would thin the
 *   leaves out level by level until a far crown went bald, so each level's alpha is scaled until as
 *   much of the tile passes the cut as at the first level. The chain ends where a tile is 8 texels.
 *
 * Deterministic (Rule 5): fixed salts, the exact sines. Pure: no DOM, no GPU.
 */
import { cos, pow, sin } from '../core/exact';

/** The kinds of leaf an atlas can be painted with. */
export type LeafKind = 'oak';

/** A tile's side (texels) and how many there are; two by two in the atlas. */
export const LEAF_TILE = 512;
export const LEAF_TILES = 4;
/** The tone's encoding: a byte b stands for b / 255 · LEAF_SPRAY_TONE. */
export const LEAF_SPRAY_TONE = 2;
/** The alpha at which a leaf is cut out. */
export const LEAF_CUT = 0.5;

export interface LeafAtlas {
  size: number;
  /** RGBA8 per level, the first `size` a side, each next half. */
  mips: Uint8Array[];
  /** The share of the atlas its leaves cover, at the first level. */
  cover: number;
  ms: number;
}

/** A leaf's half width (of its length) at `t` along it, 0 the stalk, 1 the tip. */
const OUTLINE: Record<LeafKind, (t: number) => number> = {
  // Round lobes, widest past the middle.
  oak: (t) => {
    const body = 0.33 * pow(Math.max(0, sin(Math.PI * pow(t, 1.3))), 0.6);
    const lobe = pow(Math.abs(cos(Math.PI * 3.7 * t + 0.3)), 0.55);
    return t < 0.1 ? 0.02 : body * (0.62 + 0.44 * lobe);
  },
};

/** How a kind's spray is laid: a leaf's length (of the tile), leaves a tile, how they splay. */
const SPRAY: Record<LeafKind, { length: number; leaves: number }> = {
  oak: { length: 0.098, leaves: 620 },
};

/** A small seeded stream (mulberry32); `core/rng.ts` is the world's and has no seed here. */
function stream(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The leaf atlas of a kind. `tile` below `LEAF_TILE` is for tests. */
export function leafAtlas(kind: LeafKind = 'oak', tile = LEAF_TILE): LeafAtlas {
  const t0 = performance.now();
  const size = tile * 2;
  const tone = new Float32Array(size * size).fill(0.8);
  const lx = new Float32Array(size * size);
  const ly = new Float32Array(size * size);
  // The distance to the nearest leaf's edge in texels, positive inside.
  const edge = new Float32Array(size * size).fill(-1e3);
  const spray = SPRAY[kind];
  const outline = OUTLINE[kind];
  const steps = 64;
  const profile = Float32Array.from({ length: steps + 1 }, (_, i) => outline(i / steps));

  for (let k = 0; k < LEAF_TILES; k++) {
    const r = stream(7919 * (k + 1));
    const ox = (k % 2) * tile;
    const oy = Math.floor(k / 2) * tile;
    // The cushion's ragged outline: a few waves round it.
    const waves = [2, 3, 5, 7].map((n) => ({
      n,
      a: (0.09 / Math.sqrt(n)) * (0.6 + r()),
      p: r() * 6.283,
    }));
    // Nearer a square than a round, so that little of a card is drawn for nothing.
    const reach = (a: number) => {
      const wide = 1 / pow(pow(Math.abs(cos(a)), 5) + pow(Math.abs(sin(a)), 5), 0.2);
      return 0.425 * wide * (1 + waves.reduce((s, w) => s + w.a * sin(w.n * a + w.p), 0));
    };
    for (let i = 0; i < spray.leaves; i++) {
      // From the back forward: the first leaves reach furthest out, the last crown the middle.
      const front = i / spray.leaves;
      const a = r() * 2 * Math.PI;
      const far = Math.sqrt(r()) * reach(a) * (1.06 - 0.3 * front);
      const len = spray.length * (0.8 + 0.45 * r()) * tile;
      const cx = (0.5 + far * cos(a)) * tile;
      const cy = (0.5 + far * sin(a)) * tile;
      // Leaves point outward, more so toward the outline.
      const turn = a + (r() - 0.5) * (far > 0.34 ? 2.2 : 6.2);
      const c = cos(turn);
      const s = sin(turn);
      const own = (0.62 + 0.5 * front) * (0.86 + 0.28 * r());
      const tilt = (r() - 0.5) * 0.7;
      const slim = 0.75 + 0.3 * r();
      const x0 = cx - (c * len) / 2;
      const y0 = cy - (s * len) / 2;
      const pad = 5;
      const box = len * 0.62 + pad;
      for (let y = Math.floor(cy - box); y <= cy + box; y++)
        for (let x = Math.floor(cx - box); x <= cx + box; x++) {
          if (x < 2 || y < 2 || x >= tile - 2 || y >= tile - 2) continue;
          const u = ((x - x0) * c + (y - y0) * s) / len;
          // A leaf bows a little sideways.
          const v = ((y - y0) * c - (x - x0) * s) / len - 0.09 * sin(Math.PI * u) * tilt * 2;
          const at = Math.min(steps, Math.max(0, u * steps));
          const j = Math.min(steps - 1, Math.floor(at));
          const w = (profile[j]! + (profile[j + 1]! - profile[j]!) * (at - j)) * slim;
          const ends = Math.min(u, 1 - u);
          const d = Math.min(w - Math.abs(v), ends < 0 ? ends : 1) * len;
          if (d < -pad) continue;
          const o = (oy + y) * size + ox + x;
          if (d > 0) {
            // The midrib and the tip catch the light, one half of the leaf more than the other.
            const rib = Math.abs(v) < 0.018 ? 0.12 : 0;
            const half = v * tilt > 0 ? 0.07 : -0.05;
            tone[o] = own * (0.93 + 0.14 * u + rib + half);
            lx[o] = c * 0.35 * (u - 0.4) - s * (v > 0 ? 0.35 : -0.35) + tilt * 0.3;
            ly[o] = s * 0.35 * (u - 0.4) + c * (v > 0 ? 0.35 : -0.35) - tilt * 0.3;
          } else if (d > -3) tone[o] = tone[o]! * (1 - 0.2 * (1 + d / 3));
          edge[o] = Math.max(edge[o]!, d);
        }
    }
  }

  let level: Level = {
    size,
    tone,
    lx,
    ly,
    a: Float32Array.from(edge, (d) => clamp01(0.5 + d / 6)),
  };
  const want = covers(level, tile);
  const mips = [encode(level)];
  const last = Math.max(8, tile / 64);
  for (let t = tile / 2; t >= last; t /= 2) {
    level = halve(level);
    keepCover(level, t, want);
    mips.push(encode(level));
  }
  return {
    size,
    mips,
    cover: want.reduce((s, x) => s + x, 0) / LEAF_TILES,
    ms: performance.now() - t0,
  };
}

interface Level {
  size: number;
  tone: Float32Array;
  lx: Float32Array;
  ly: Float32Array;
  a: Float32Array;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** The share of each tile that passes the cut with its alpha times `gain`. */
function covers(l: Level, tile: number, gain = 1, only = -1): number[] {
  const out = [0, 0, 0, 0];
  for (let k = 0; k < LEAF_TILES; k++) {
    if (only >= 0 && k !== only) continue;
    let n = 0;
    for (let y = 0; y < tile; y++)
      for (let x = 0; x < tile; x++)
        if (l.a[(Math.floor(k / 2) * tile + y) * l.size + (k % 2) * tile + x]! * gain > LEAF_CUT)
          n++;
    out[k] = n / (tile * tile);
  }
  return out;
}

/** Scales a level's alpha, tile by tile, until as much passes the cut as at the first level. */
function keepCover(l: Level, tile: number, want: number[]): void {
  for (let k = 0; k < LEAF_TILES; k++) {
    let lo = 0.5;
    let hi = 4;
    for (let i = 0; i < 14; i++) {
      const mid = (lo + hi) / 2;
      if (covers(l, tile, mid, k)[k]! < want[k]!) lo = mid;
      else hi = mid;
    }
    const gain = (lo + hi) / 2;
    for (let y = 0; y < tile; y++)
      for (let x = 0; x < tile; x++) {
        const o = (Math.floor(k / 2) * tile + y) * l.size + (k % 2) * tile + x;
        l.a[o] = clamp01(l.a[o]! * gain);
      }
  }
}

/** Half the size: tone and lean averaged by how much leaf there is, the alpha plainly. */
function halve(l: Level): Level {
  const n = l.size / 2;
  const make = () => new Float32Array(n * n);
  const out: Level = { size: n, tone: make(), lx: make(), ly: make(), a: make() };
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      let w = 0;
      let a = 0;
      const o = y * n + x;
      for (const q of [0, 1, l.size, l.size + 1]) {
        const i = y * 2 * l.size + x * 2 + q;
        const s = l.a[i]! + 1e-3;
        w += s;
        a += l.a[i]!;
        out.tone[o] = out.tone[o]! + l.tone[i]! * s;
        out.lx[o] = out.lx[o]! + l.lx[i]! * s;
        out.ly[o] = out.ly[o]! + l.ly[i]! * s;
      }
      out.tone[o] = out.tone[o]! / w;
      out.lx[o] = out.lx[o]! / w;
      out.ly[o] = out.ly[o]! / w;
      out.a[o] = a / 4;
    }
  return out;
}

function encode(l: Level): Uint8Array {
  const out = new Uint8Array(l.size * l.size * 4);
  const byte = (x: number) => Math.round(clamp01(x) * 255);
  for (let i = 0; i < l.a.length; i++) {
    out[i * 4] = byte(l.tone[i]! / LEAF_SPRAY_TONE);
    out[i * 4 + 1] = byte(0.5 + l.lx[i]! / 2);
    out[i * 4 + 2] = byte(0.5 + l.ly[i]! / 2);
    out[i * 4 + 3] = byte(l.a[i]!);
  }
  return out;
}
