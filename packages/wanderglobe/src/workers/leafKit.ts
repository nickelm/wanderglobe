/**
 * The painted leaves of the grown trees (P-078, WP-2.248): one atlas of leaf sprays for every kind,
 * cut out by its alpha, that the cards of a grown crown wear (`tools/treeKit/`,
 * `forest/grownTree.ts`). Baked once at load, as the bark and the leaf clusters are
 * (`forestKit.ts`): nothing is downloaded.
 *
 * - **A tile** (`LEAF_TILES` of `LEAF_TILE` texels, `LEAF_GRID` a side; `LEAF_SHEET` says what each
 *   holds) is painted from the back forward, each leaf its own value, a lighter midrib and tip, and a
 *   soft dark edge on the leaves under it. A cushion of a few hundred oak or linden leaves seen from
 *   outside; birch twigs that hang; a fir's bough from its foot (below) to its tip; tufts of long
 *   pine needles; and the bare twigs that every leafy card shows in winter. Leaves reach past the
 *   outline one by one, so a crown's edge is made of leaves.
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

/** The kinds of leaf the atlas holds; `twig` is a leafless crown's. */
export type LeafKind = 'oak' | 'broad' | 'birch' | 'fir' | 'pine';

/** What each tile shows, row by row; tools/treeKit/grow/crown.py TILES names the same places. */
export const LEAF_SHEET = [
  'oak',
  'oak',
  'broad',
  'broad',
  'birch',
  'birch',
  'fir',
  'pine',
  'twig',
] as const satisfies readonly (LeafKind | 'twig')[];
/** The tile a leafy card shows once its leaves have fallen. */
export const TWIG_TILE = LEAF_SHEET.indexOf('twig');
/** A tile's side (texels), the tiles a side of the atlas and how many there are. */
export const LEAF_TILE = 512;
export const LEAF_GRID = 3;
export const LEAF_TILES = LEAF_GRID * LEAF_GRID;
/** The tone's encoding: a byte b stands for b / 255 · LEAF_SPRAY_TONE. */
export const LEAF_SPRAY_TONE = 2;
/** The alpha at which a leaf is cut out. */
export const LEAF_CUT = 0.5;

export interface LeafAtlas {
  size: number;
  /** RGBA8 per level, the first `size` a side, each next half. */
  mips: Uint8Array[];
  /** The share of the atlas its leaves cover, at the first level; and of each tile. */
  cover: number;
  covers: number[];
  ms: number;
}

const steps = 64;
/** A leaf's half width (of its length) at `t` along it, 0 the stalk, 1 the tip. */
export const profile = (f: (t: number) => number) =>
  Float32Array.from({ length: steps + 1 }, (_, i) => f(i / steps));
export const PROFILE = {
  // Round lobes, widest past the middle.
  oak: profile((t) => {
    const body = 0.33 * pow(Math.max(0, sin(Math.PI * pow(t, 1.3))), 0.6);
    const lobe = pow(Math.abs(cos(Math.PI * 3.7 * t + 0.3)), 0.55);
    return t < 0.1 ? 0.02 : body * (0.62 + 0.44 * lobe);
  }),
  // A heart drawn out to a point.
  broad: profile((t) =>
    t < 0.12 ? 0.02 : 0.4 * pow(Math.max(0, sin(Math.PI * pow((t - 0.12) / 0.88, 0.62))), 0.75),
  ),
  // A small lozenge with a point.
  birch: profile((t) =>
    t < 0.14 ? 0.03 : 0.52 * Math.min(1, (t - 0.12) / 0.22) * (1 - pow(t, 2.2)),
  ),
  // Even for most of the way, then a point: a needle, a twig.
  needle: profile((t) => 0.5 * Math.min(1, (1 - t) * 2.5)),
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

/** How far past a leaf's edge its distance is known (texels), and how far its dark edge reaches. */
const PAD = 5;
const RIM = 3;

/** One tile of an atlas (`paintSheet`) while it is painted; lengths are shares of its side, y up the card. */
export class Tile {
  constructor(
    readonly level: Level,
    readonly ox: number,
    readonly oy: number,
    readonly side: number,
  ) {}

  /**
   * One leaf, or one needle or twig: from (x, y) along `turn`, `length` long, `wide` times its
   * profile; `own` its tone, `tilt` (±1) how it leans; `rib` whether it shows a midrib. `comb` texels
   * (of a tile of 512) between the needles of a twig that has them.
   */
  leaf(
    x: number,
    y: number,
    turn: number,
    length: number,
    shape: Float32Array,
    wide: number,
    own: number,
    tilt: number,
    rib: number,
    comb = 0,
  ): void {
    const { side: n, level: l } = this;
    const c = cos(turn);
    const s = sin(turn);
    const len = length * n;
    const [x0, y0] = [x * n, y * n];
    let most = 0;
    for (const w of shape) if (w > most) most = w;
    const half = most * wide * len + PAD + 0.1 * Math.abs(tilt) * len;
    const pitch = (comb * n) / 512;
    // The rows of the leaf's slanted box, and in each the columns inside it.
    const ys = [0, 1].flatMap((u) => [-half, half].map((v) => y0 + u * len * s + v * c));
    const lo = Math.max(2, Math.floor(Math.min(...ys) - PAD));
    const hi = Math.min(n - 3, Math.ceil(Math.max(...ys) + PAD));
    for (let py = lo; py <= hi; py++) {
      let [from, to] = [2, n - 3];
      const dy = py - y0;
      // -PAD <= dx c + dy s <= len + PAD and |dy c - dx s| <= half.
      const cut = (k: number, a: number, b: number) => {
        if (Math.abs(k) < 1e-6) {
          if (a > 0 || b < 0) to = -1;
          return;
        }
        from = Math.max(from, Math.floor(x0 + Math.min(a / k, b / k)));
        to = Math.min(to, Math.ceil(x0 + Math.max(a / k, b / k)));
      };
      cut(c, -PAD - dy * s, len + PAD - dy * s);
      cut(-s, -half - dy * c, half - dy * c);
      for (let px = from; px <= to; px++) {
        const dx = px - x0;
        const u = (dx * c + dy * s) / len;
        // A leaf bows a little sideways.
        const v = (dy * c - dx * s) / len - 0.36 * u * (1 - u) * tilt;
        const at = Math.min(steps, Math.max(0, u * steps));
        const j = Math.min(steps - 1, Math.floor(at));
        const w = (shape[j]! + (shape[j + 1]! - shape[j]!) * (at - j)) * wide;
        const ends = Math.min(u, 1 - u);
        let d = Math.min(w - Math.abs(v), ends < 0 ? ends : 1) * len;
        let line = 0;
        if (pitch > 0 && d > -PAD) {
          // Needles that leave the twig forward, with sky between their tips.
          const out = Math.abs(v) * len;
          const f = (u * len - out * 0.9) / pitch;
          line = Math.abs(f - Math.floor(f) - 0.5) * 2;
          d = Math.min(d, Math.max(1.6 - out, (0.72 - line) * pitch * 0.5));
        }
        if (d < -PAD) continue;
        const o = (this.oy + py) * l.size + this.ox + px;
        if (d > 0) {
          // The midrib and the tip catch the light, one half of the leaf more than the other.
          const mid = Math.abs(v) < 0.018 ? 0.12 * rib : 0;
          const lit = v * tilt > 0 ? 0.07 : -0.05;
          l.tone[o] =
            own * (0.93 + 0.14 * u + mid + lit * rib + (0.5 - line) * 0.16 * +(pitch > 0));
          l.lx[o] = c * 0.35 * (u - 0.4) - s * (v > 0 ? 0.35 : -0.35) + tilt * 0.3;
          l.ly[o] = s * 0.35 * (u - 0.4) + c * (v > 0 ? 0.35 : -0.35) - tilt * 0.3;
        } else if (d > -RIM) l.tone[o] = l.tone[o]! * (1 - 0.2 * (1 + d / RIM));
        l.a[o] = Math.max(l.a[o]!, d);
      }
    }
  }
}

const TURN = 2 * Math.PI;

/** A cushion's ragged outline: how far it reaches toward `a`, nearer a square than a round. */
function ragged(r: () => number, wide: number): (a: number) => number {
  const waves = [2, 3, 5, 7].map((n) => ({
    n,
    a: (0.09 / Math.sqrt(n)) * (0.6 + r()),
    p: r() * 6.283,
  }));
  return (a) => {
    const square = 1 / pow(pow(Math.abs(cos(a)), 5) + pow(Math.abs(sin(a)), 5), 0.2);
    return wide * square * (1 + waves.reduce((s, w) => s + w.a * sin(w.n * a + w.p), 0));
  };
}

/** A cushion of `leaves` leaves of `length` (of the tile). */
function cushion(t: Tile, r: () => number, shape: Float32Array, length: number, leaves: number) {
  const reach = ragged(r, 0.41);
  for (let i = 0; i < leaves; i++) {
    // From the back forward: the first leaves reach furthest out, the last crown the middle.
    const front = i / leaves;
    const a = r() * TURN;
    const far = Math.sqrt(r()) * reach(a) * (1.06 - 0.3 * front);
    const len = length * (0.8 + 0.45 * r());
    // Leaves point outward, more so toward the outline.
    const turn = a + (r() - 0.5) * (far > 0.34 ? 2.2 : 6.2);
    const own = (0.62 + 0.5 * front) * (0.86 + 0.28 * r());
    const tilt = (r() - 0.5) * 0.7;
    const slim = 0.75 + 0.3 * r();
    // No leaf is cut off at the tile's edge.
    const keep = (x: number) => Math.min(1 - 0.6 * len - 0.008, Math.max(0.6 * len + 0.008, x));
    const cx = keep(0.5 + far * cos(a));
    const cy = keep(0.5 + far * sin(a));
    t.leaf(
      cx - (cos(turn) * len) / 2,
      cy - (sin(turn) * len) / 2,
      turn,
      len,
      shape,
      slim,
      own,
      tilt,
      1,
    );
  }
}

/** Birch twigs that hang from over the tile's middle, each with its row of small leaves. */
function hanging(t: Tile, r: () => number) {
  const count = 27;
  const inside = (x: number, len: number) => Math.min(0.99 - len, Math.max(0.01 + len, x));
  for (let i = 0; i < count; i++) {
    const front = i / count;
    // Any order across, so that the front twigs are not all at one side.
    const across = (((i * 10) % count) + r()) / count;
    // A veil: longest in the middle, its top a bow.
    const bow = 1 - 4 * (across - 0.5) * (across - 0.5);
    let x = 0.12 + 0.76 * across;
    let y = 0.7 + 0.26 * bow - 0.34 * r() * r();
    const low = 0.03 + 0.2 * (1 - bow) + 0.5 * r() * r();
    const drift = (across - 0.5) * 0.3;
    let turn = -Math.PI / 2 + drift * 3.4 + (r() - 0.5) * 1.1;
    const own = (0.66 + 0.44 * front) * (0.88 + 0.24 * r());
    const piece = 0.03;
    while (y > low + 0.03) {
      t.leaf(x, y, turn, piece * 1.25, PROFILE.needle, 0.06, 0.45, 0, 0);
      x = inside(x + cos(turn) * piece, 0.03);
      y += sin(turn) * piece;
      turn += (-Math.PI / 2 + drift - turn) * 0.22 + (r() - 0.5) * 0.34;
      for (const side of [-1, 1]) {
        if (r() < 0.24) continue;
        const len = 0.047 * (0.7 + 0.6 * r());
        const away = turn + side * (0.35 + 1.0 * r());
        const tone = own * (0.8 + 0.45 * r());
        const slim = 0.7 + 0.35 * r();
        t.leaf(
          inside(x, len),
          Math.max(y, len + 0.01),
          away,
          len,
          PROFILE.birch,
          slim,
          tone,
          (r() - 0.5) * 0.6,
          0.8,
        );
      }
    }
    t.leaf(x, Math.max(y, 0.06), turn, 0.045, PROFILE.birch, 0.8, own * 1.1, 0, 0.8);
  }
}

/**
 * A fir's bough seen from over it: a stem and side twigs that reach forward, each a feather of
 * needles with sky between it and the next, so that a far bough is ragged and no leaf.
 */
function bough(t: Tile, r: () => number) {
  const brush = (x: number, y: number, turn: number, len: number, own: number) =>
    t.leaf(x, y, turn, len, PROFILE.needle, 0.032 / len, own, (r() - 0.5) * 0.3, 0.4, 5.4);
  const up = Math.PI / 2;
  const sway = (y: number) => 0.5 + 0.022 * sin(y * 5.1 + 0.7);
  // Old needles in the bough's shade, close along its stem.
  for (let i = 0; i < 24; i++)
    brush(sway(0.032 * i), 0.032 * i + 0.02, up + (i % 2 ? 1 : -1) * 0.7, 0.12, 0.42 + 0.012 * i);
  const rows = 10;
  for (let i = 0; i < rows; i++) {
    const at = i / (rows - 1);
    // Widest a third of the way out, pointed at the tip.
    const reach = 0.42 * pow(Math.max(0, sin(Math.PI * pow(0.12 + 0.84 * at, 0.62))), 0.8) + 0.05;
    for (const side of [-1, 1]) {
      const y0 = 0.05 + 0.75 * at + side * 0.018 + (r() - 0.5) * 0.02;
      const x0 = sway(y0);
      let turn = up - side * (1.02 - 0.36 * at + (r() - 0.5) * 0.2);
      const len = reach * (0.7 + 0.42 * r());
      const own = (0.5 + 0.22 * at) * (0.86 + 0.28 * r());
      const small = Math.max(3, Math.round(len / 0.048));
      let [px, py] = [x0, y0];
      for (let j = 0; j < small; j++) {
        const s = j / small;
        const step = len / small;
        // It bends forward on its way out, its feather narrowing, its tips fresh and light.
        turn += side * 0.035;
        const l = (0.092 - 0.05 * s) * (0.75 + 0.5 * r());
        const light = own * (0.8 + 0.85 * s);
        for (const q of [-1, 1]) if (j > 0) brush(px, py, turn + q * 0.62, l, light);
        brush(px, py, turn, step * 1.9, light * 1.12);
        px += cos(turn) * step;
        py += sin(turn) * step;
      }
    }
  }
  // Needles over the stem itself, short and close, or it would be a bare rib.
  for (let i = 0; i < 26; i++) {
    const y = 0.1 + 0.031 * i;
    brush(sway(y), y, up + (i % 2 ? 1 : -1) * (0.36 + 0.2 * r()), 0.085, 0.55 + 0.016 * i);
  }
  brush(sway(0.85), 0.86, up, 0.1, 1);
  // The stem, where the needles are old.
  t.leaf(sway(0.01), 0.01, up, 0.6, PROFILE.needle, 0.016, 0.4, 0, 0);
}

/** Tufts of long needles on a cushion: a pine's. */
function tufts(t: Tile, r: () => number) {
  const reach = ragged(r, 0.38);
  const count = 120;
  for (let i = 0; i < count; i++) {
    const front = i / count;
    const a = r() * TURN;
    const far = Math.sqrt(r()) * reach(a) * (1.08 - 0.32 * front);
    const cx = 0.5 + far * cos(a);
    const cy = 0.5 + far * sin(a);
    // A tuft looks outward; those in front, toward the eye, are nearly round.
    const face = a + (r() - 0.5) * 1.4;
    const wide = 1.5 + 3.4 * (1 - far / 0.45) * front + 1.4 * r();
    const own = (0.56 + 0.52 * front) * (0.88 + 0.24 * r());
    const size = 0.088 * (0.8 + 0.4 * r());
    const needles = 24;
    for (let k = 0; k < needles; k++) {
      const f = (((k * 11) % needles) + r()) / needles - 0.5;
      const turn = face + f * wide;
      let len = size * (0.7 + 0.45 * r());
      // Inside the tile, whatever the way.
      const [ex, ey] = [cx + cos(turn) * len, cy + sin(turn) * len];
      const over = Math.max(0, 0.012 - ex, ex - 0.988, 0.012 - ey, ey - 0.988);
      len = Math.max(0.03, len - over * 1.5);
      const tone = own * (0.8 + 0.4 * r());
      t.leaf(cx, cy, turn, len, PROFILE.needle, 0.0082 / len, tone, (r() - 0.5) * 0.4, 0);
    }
  }
}

/** Bare twigs out of the tile's middle, sagging a little: a leafy crown in winter. */
function twigs(t: Tile, r: () => number) {
  const grow = (x: number, y: number, turn: number, len: number, wide: number, deep: number) => {
    const parts = deep === 0 ? 7 : deep === 1 ? 5 : 3;
    for (let i = 0; i < parts; i++) {
      const l = len / parts;
      const w = wide * (1 - (0.75 * i) / parts);
      t.leaf(
        x,
        y,
        turn,
        l * 1.2,
        PROFILE.needle,
        Math.max(w * 1.6, 0.0062) / l,
        0.7 + 0.35 * r(),
        0,
        0,
      );
      x += cos(turn) * l;
      y += sin(turn) * l;
      if (x < 0.03 || x > 0.97 || y < 0.03 || y > 0.97) return;
      const sag = 0.1 * cos(turn);
      turn += (r() - 0.5) * 0.42 - sag;
      if (deep < 2 && i > 0)
        grow(
          x,
          y,
          turn + (i % 2 ? 1 : -1) * (0.5 + 0.45 * r()),
          len * (0.62 - 0.05 * i) * (0.8 + 0.4 * r()),
          w * 0.62,
          deep + 1,
        );
    }
  };
  const stems = 12;
  for (let i = 0; i < stems; i++)
    grow(0.5, 0.5, ((i + 0.7 * r()) / stems) * TURN, 0.45 * (0.8 + 0.3 * r()), 0.0135, 0);
}

const PAINT: Record<LeafKind | 'twig', (t: Tile, r: () => number) => void> = {
  oak: (t, r) => cushion(t, r, PROFILE.oak, 0.098, 620),
  broad: (t, r) => cushion(t, r, PROFILE.broad, 0.082, 720),
  birch: hanging,
  fir: bough,
  pine: tufts,
  twig: twigs,
};

/**
 * The one leaf atlas: every kind's tiles, whatever kind is asked for, so that all grown trees share
 * a texture. `tile` below `LEAF_TILE` is for tests.
 */
export function leafAtlas(_kind: LeafKind = 'oak', tile = LEAF_TILE): LeafAtlas {
  return paintSheet(
    LEAF_SHEET.map((kind) => PAINT[kind]),
    tile,
  );
}

/**
 * An atlas of `LEAF_GRID` tiles a side, each painted by its own function with a stream of its own; also
 * the undergrowth's (`sprayKit.ts`).
 */
export function paintSheet(
  sheet: readonly ((t: Tile, r: () => number) => void)[],
  tile: number,
): LeafAtlas {
  const t0 = performance.now();
  const size = tile * LEAF_GRID;
  // While it is painted, `a` is the distance to the nearest leaf's edge in texels, positive inside.
  let level: Level = {
    size,
    tone: new Float32Array(size * size).fill(0.8),
    lx: new Float32Array(size * size),
    ly: new Float32Array(size * size),
    a: new Float32Array(size * size).fill(-1e3),
  };
  sheet.forEach((paint, k) =>
    paint(
      new Tile(level, (k % LEAF_GRID) * tile, Math.floor(k / LEAF_GRID) * tile, tile),
      stream(7919 * (k + 1)),
    ),
  );
  for (let i = 0; i < level.a.length; i++) level.a[i] = clamp01(0.5 + level.a[i]! / 6);
  const want = sheet.map((_, k) => covers(level, tile, k));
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
    covers: want,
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

/** Where tile `k` begins. */
const corner = (l: Level, tile: number, k: number) =>
  Math.floor(k / LEAF_GRID) * tile * l.size + (k % LEAF_GRID) * tile;

/** The share of tile `k` that passes the cut with its alpha times `gain`. */
function covers(l: Level, tile: number, k: number, gain = 1): number {
  const o = corner(l, tile, k);
  let n = 0;
  for (let y = 0; y < tile; y++)
    for (let x = 0; x < tile; x++) if (l.a[o + y * l.size + x]! * gain > LEAF_CUT) n++;
  return n / (tile * tile);
}

/** Scales a level's alpha, tile by tile, until as much passes the cut as at the first level. */
function keepCover(l: Level, tile: number, want: readonly number[]): void {
  for (let k = 0; k < LEAF_TILES; k++) {
    // How many texels lie at each alpha: the gain is read off it.
    const bins = new Uint32Array(1025);
    const o = corner(l, tile, k);
    for (let y = 0; y < tile; y++)
      for (let x = 0; x < tile; x++) {
        const b = Math.floor(l.a[o + y * l.size + x]! * 1024);
        bins[b] = bins[b]! + 1;
      }
    let [b, over] = [1024, bins[1024]!];
    while (b > 128 && over < want[k]! * tile * tile) over += bins[--b]!;
    const gain = Math.min(4, (LEAF_CUT * 1024) / Math.max(b, 1));
    for (let y = 0; y < tile; y++)
      for (let x = 0; x < tile; x++) {
        const i = o + y * l.size + x;
        l.a[i] = clamp01(l.a[i]! * gain);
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
