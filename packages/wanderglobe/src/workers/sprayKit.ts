/**
 * The painted sprays of the forest floor's saplings and bushes (WP-2.159): one small atlas, painted by
 * the trees' own leaf painter (`leafKit.ts`), so that the leaves are the same. A tree's card is a cushion
 * of hundreds of leaves; a young plant's shows one twig with its leaves seen singly.
 *
 * - **A tile** holds one spray that leaves its branch at the tile's foot (the middle of its lower edge)
 *   and points up the tile: two of a broad leaf, one of birch and one of hazel, two boughs of a young
 *   fir; then the far form's two, a branch of small leaves and a fir's, each for several sprays; then
 *   the bare twig that every leafy spray shows in winter.
 * - The encoding and the levels are `leafKit.ts`'s.
 *
 * Deterministic (Rule 5): fixed salts, the exact sines. Pure: no DOM, no GPU.
 */
import { cos, pow, sin } from '../core/exact';
import { paintSheet, PROFILE, profile } from './leafKit';
import type { LeafAtlas, Tile } from './leafKit';

/** What each tile shows, row by row; tools/treeKit/grow/under.py TILES names the same places. */
export const SPRAY_SHEET = [
  'broad',
  'broad',
  'birch',
  'hazel',
  'fir',
  'fir',
  'far',
  'far-fir',
  'twig',
] as const;
/** The tile a leafy spray shows once its leaves have fallen. */
export const BARE_SPRAY = SPRAY_SHEET.indexOf('twig');
/** A tile's side (texels). */
export const SPRAY_TILE = 256;

const UP = Math.PI / 2;
/** A round leaf with a short point. */
const ROUND = profile((t) =>
  t < 0.1 ? 0.025 : 0.47 * pow(Math.max(0, sin(Math.PI * pow((t - 0.1) / 0.9, 0.78))), 0.62),
);

interface Twig {
  /** Pairs of leaves along it, the leaves' length (of the tile) at its foot and its tip. */
  pairs: number;
  length: readonly [number, number];
  shape: Float32Array;
  /** How far a leaf stands off the twig (rad), at its foot and its tip. */
  open: readonly [number, number];
  /** Where its first leaves and its last stand (of the tile's height). */
  from: number;
  to: number;
  slim?: number;
  /** How far it sways from side to side. */
  sway?: number;
}

/** A twig and its leaves, each seen: left and right by turns, larger below, the last at its tip. */
export function twig(o: Twig): (t: Tile, r: () => number) => void {
  return (t, r) => {
    const lean = (r() - 0.5) * 2 * (o.sway ?? 0.04);
    const x = (y: number) => 0.5 + lean * sin(y * 3.3) + 0.25 * lean * y;
    stem(t, x, o.to + 0.02, 0.014, 0.66);
    const leaves = o.pairs * 2;
    for (let i = 0; i < leaves; i++) {
      const at = i / (leaves - 1);
      const side = i % 2 ? 1 : -1;
      const y = o.from + (o.to - o.from) * (at + (r() - 0.5) * 0.02);
      const length = (o.length[0] + (o.length[1] - o.length[0]) * at) * (0.88 + 0.24 * r());
      const turn = UP - side * (o.open[0] + (o.open[1] - o.open[0]) * at) * (0.86 + 0.28 * r());
      const tone = (0.84 + 0.22 * at) * (0.9 + 0.22 * r());
      leaf(t, x(y), y, turn, length, o.shape, (o.slim ?? 0.95) * (0.9 + 0.2 * r()), tone, r);
    }
    leaf(t, x(o.to), o.to, UP + (r() - 0.5) * 0.3, o.length[1] * 1.12, o.shape, 1, 1.12, r);
  };
}

/** A leaf from its foot, shortened where it would leave the tile. */
export function leaf(
  t: Tile,
  x: number,
  y: number,
  turn: number,
  length: number,
  shape: Float32Array,
  slim: number,
  tone: number,
  r: () => number,
  rib = 1,
): void {
  let len = length;
  for (let k = 0; k < 12; k++) {
    const [ex, ey] = [x + cos(turn) * len, y + sin(turn) * len];
    if (ex > 0.025 && ex < 0.975 && ey > 0.02 && ey < 0.975) break;
    len *= 0.93;
  }
  t.leaf(x, y, turn, len, shape, slim, tone, (r() - 0.5) * 0.5, rib);
}

/** A stem up the tile from its foot, along `x`, thinner as it goes. */
export function stem(
  t: Tile,
  x: (y: number) => number,
  to: number,
  wide: number,
  tone: number,
): void {
  const parts = 9;
  for (let i = 0; i < parts; i++) {
    const [y0, y1] = [(to * i) / parts, (to * (i + 1)) / parts];
    const [dx, dy] = [x(y1) - x(y0), y1 - y0];
    const len = Math.sqrt(dx * dx + dy * dy);
    const w = Math.max(wide * (1 - (0.7 * i) / parts), 0.0078);
    // The angle from straight up is small: its sine will do.
    t.leaf(x(y0), y0, UP - dx / len, len * 1.25, PROFILE.needle, w / len, tone, 0, 0);
  }
}

/** A young fir's bough: a stem and its twigs, every one a brush of needles that is seen singly. */
function bough(rows: number, wide: number, needle: number): (t: Tile, r: () => number) => void {
  return (t, r) => {
    const sway = (r() - 0.5) * 0.05;
    const x = (y: number) => 0.5 + sway * sin(y * 4);
    /** Needles along a twig, close, leaning forward: short strokes of their own. */
    const brush = (px: number, py: number, turn: number, len: number, tone: number) => {
      const n = Math.max(4, Math.round(len / 0.021));
      for (let i = 0; i < n; i++) {
        const s = i / n;
        const [qx, qy] = [px + cos(turn) * len * s, py + sin(turn) * len * s];
        const size = needle * (1 - 0.45 * s) * (0.85 + 0.3 * r());
        for (const side of [-1, 1])
          leaf(
            t,
            qx,
            qy,
            turn + side * (0.72 - 0.28 * s) * (0.85 + 0.3 * r()),
            size,
            PROFILE.needle,
            0.0125 / size,
            tone * (0.74 + 0.62 * s) * (0.9 + 0.2 * r()),
            r,
            0,
          );
      }
      const end = [px + cos(turn) * len, py + sin(turn) * len] as const;
      leaf(
        t,
        end[0],
        end[1],
        turn,
        needle * 0.62,
        PROFILE.needle,
        0.018 / needle,
        tone * 1.5,
        r,
        0,
      );
      leaf(t, px, py, turn, len, PROFILE.needle, 0.011 / len, tone * 0.62, r, 0);
    };
    stem(t, x, 0.86, 0.02, 0.5);
    for (let i = 0; i < rows; i++) {
      const at = i / (rows - 1);
      const y = 0.09 + 0.68 * at;
      // Widest a third of the way out, pointed at the tip.
      const reach = wide * pow(Math.max(0, sin(Math.PI * pow(0.14 + 0.8 * at, 0.7))), 0.8) + 0.05;
      for (const side of [-1, 1])
        brush(
          x(y),
          y + side * 0.018,
          UP - side * (0.98 - 0.3 * at) * (0.92 + 0.16 * r()),
          reach * (0.84 + 0.3 * r()),
          (0.56 + 0.2 * at) * (0.9 + 0.2 * r()),
        );
    }
    brush(x(0.06), 0.05, UP, 0.8, 0.72);
  };
}

/** A whole branch of small leaves, for the far form: twigs left and right of a stem. */
function branch(t: Tile, r: () => number): void {
  const x = (y: number) => 0.5 + 0.02 * sin(y * 5);
  stem(t, x, 0.8, 0.014, 0.6);
  const side = (px: number, py: number, turn: number, len: number, tone: number) => {
    const n = Math.max(3, Math.round(len / 0.05));
    for (let i = 0; i <= n; i++) {
      const s = i / n;
      for (const q of i === n ? [0] : [-1, 1])
        leaf(
          t,
          px + cos(turn) * len * s,
          py + sin(turn) * len * s,
          turn + q * (0.95 - 0.25 * s) * (0.8 + 0.4 * r()),
          0.15 * (1 - 0.25 * s) * (0.85 + 0.3 * r()),
          PROFILE.broad,
          0.95,
          tone * (0.86 + 0.2 * s) * (0.88 + 0.26 * r()),
          r,
        );
    }
  };
  const rows = 5;
  for (let i = 0; i < rows; i++) {
    const at = i / (rows - 1);
    for (const q of [-1, 1])
      side(
        x(0.14 + 0.5 * at),
        0.14 + 0.5 * at + q * 0.03,
        UP - q * (1.05 - 0.35 * at),
        0.33 * (1 - 0.45 * at) * (0.85 + 0.3 * r()),
        0.84 + 0.16 * at,
      );
  }
  side(x(0.1), 0.2, UP, 0.62, 1);
}

/** The same twig in winter: a stem, its side twigs and their buds. */
export function bare(t: Tile, r: () => number): void {
  const x = (y: number) => 0.5 + 0.03 * sin(y * 4.1);
  stem(t, x, 0.94, 0.02, 0.95);
  const thin = (px: number, py: number, turn: number, len: number, deep: number) => {
    const parts = 3;
    let [qx, qy, a] = [px, py, turn];
    for (let i = 0; i < parts; i++) {
      const l = len / parts;
      const w = Math.max((deep ? 0.0085 : 0.0125) * (1 - 0.18 * i), 0.0078);
      leaf(t, qx, qy, a, l * 1.25, PROFILE.needle, w / l, 0.86 + 0.28 * r(), r, 0);
      qx += cos(a) * l;
      qy += sin(a) * l;
      a += (UP - a) * 0.16 + (r() - 0.5) * 0.3;
      if (!deep && i < 2) thin(qx, qy, a + (i % 2 ? 1 : -1) * 0.75, len * 0.42, 1);
    }
  };
  for (let i = 0; i < 7; i++) {
    const at = i / 6;
    const q = i % 2 ? 1 : -1;
    thin(x(0.14 + 0.66 * at), 0.14 + 0.66 * at, UP - q * (0.86 - 0.24 * at), 0.4 - 0.2 * at, 0);
  }
}

const broad: Twig = {
  pairs: 4,
  length: [0.33, 0.27],
  shape: PROFILE.broad,
  open: [1.18, 0.62],
  from: 0.13,
  to: 0.69,
};

const PAINT: Record<(typeof SPRAY_SHEET)[number], readonly ((t: Tile, r: () => number) => void)[]> =
  {
    broad: [twig(broad), twig({ ...broad, pairs: 5, length: [0.29, 0.23], to: 0.73, sway: 0.07 })],
    birch: [
      twig({
        pairs: 6,
        length: [0.27, 0.2],
        shape: PROFILE.birch,
        open: [1.15, 0.65],
        from: 0.1,
        to: 0.77,
        sway: 0.07,
        slim: 0.92,
      }),
    ],
    hazel: [
      twig({
        pairs: 3,
        length: [0.38, 0.33],
        shape: ROUND,
        open: [1.15, 0.6],
        from: 0.17,
        to: 0.63,
        slim: 0.92,
      }),
    ],
    fir: [bough(7, 0.34, 0.085), bough(6, 0.4, 0.092)],
    far: [branch],
    'far-fir': [bough(9, 0.4, 0.1)],
    twig: [bare],
  };

/** The undergrowth's one atlas. `tile` below `SPRAY_TILE` is for tests. */
export function sprayAtlas(tile = SPRAY_TILE): LeafAtlas {
  return paintSheet(
    SPRAY_SHEET.map((kind, k) => {
      const list = PAINT[kind];
      return list[(k - SPRAY_SHEET.indexOf(kind)) % list.length]!;
    }),
    tile,
  );
}
