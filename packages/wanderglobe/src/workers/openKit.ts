/**
 * The painted fronds of the ferns and the sprays of the open land's bushes (WP-2.160a): one small atlas
 * by the trees' own leaf painter (`leafKit.ts`), beside the undergrowth's (`sprayKit.ts`), whose nine
 * tiles are taken.
 *
 * - **A frond** fills its tile from its foot, below, to its tip, above, its midrib up the middle. The
 *   tile is laid on a strip some four times as long as wide (`FROND`), so a leaflet is painted as much
 *   thicker across the tile as the strip is longer. Three: a shuttlecock's, which narrows to both
 *   ends, a loose fern's broad triangle with lobed leaflets, and a tall one's, long and even.
 * - **The bushes'** tiles: a twig of small leaves and the round cushion of them that stands for
 *   several far off; the same for dry country, two sprays of narrow little leaves on wiry twigs and a
 *   cushion with sky in it; and the bare twig of winter.
 * - The encoding and the levels are `leafKit.ts`'s.
 *
 * Deterministic (Rule 5): fixed salts, the exact sines. Pure: no DOM, no GPU.
 */
import { atan2, cos, pow, sin } from '../core/exact';
import { paintSheet, PROFILE, profile } from './leafKit';
import type { LeafAtlas, Tile } from './leafKit';
import { bare, leaf, stem } from './sprayKit';

/** What each tile shows, row by row; tools/treeKit/grow names the same places (ferns.py, under.py TILES). */
export const OPEN_SHEET = [
  'shuttle',
  'loose',
  'tall',
  'small',
  'cushion',
  'dry',
  'dry',
  'dry-cushion',
  'twig',
] as const;
/** The tile a leafy spray shows once its leaves have fallen. */
export const BARE_OPEN = OPEN_SHEET.indexOf('twig');
/** The tiles that hold fronds come first. */
export const FRONDS = 3;
/** A tile's side (texels). */
export const OPEN_TILE = 256;

const UP = Math.PI / 2;
/** A leaflet: broad where it sits on the midrib, drawn out to a soft point. */
const LEAFLET = profile((t) =>
  t < 0.05 ? 0.34 + 4 * t : 0.54 * pow(Math.max(0, 1 - pow((t - 0.05) / 0.95, 1.35)), 0.85),
);
/** A midrib: a wire that thins out to the tip. */
const RIB = profile((t) => 0.5 * (1 - 0.72 * t));
/** The same as a leaflet, with lobes along its sides. */
const LOBED = profile((t) => {
  const body = 0.6 * pow(Math.max(0, 1 - pow(t, 1.5)), 0.8);
  return body * (0.68 + 0.36 * pow(Math.abs(sin(Math.PI * 5.5 * t)), 0.6));
});
/** A small leaf with a round end. */
const SMALL = profile((t) =>
  t < 0.1 ? 0.03 : 0.4 * pow(Math.max(0, sin(Math.PI * pow((t - 0.1) / 0.9, 0.85))), 0.7),
);
/** A narrow gray one, widest near its tip. */
const NARROW = profile((t) =>
  t < 0.08 ? 0.03 : 0.2 * pow(Math.max(0, sin(Math.PI * pow((t - 0.08) / 0.92, 1.3))), 0.7),
);

interface Frond {
  /** Pairs of leaflets, and how many times longer than wide the strip is. */
  pairs: number;
  long: number;
  /** Where its first leaflets stand (of its length): the bare stalk below them. */
  from: number;
  /** How far the leaflets reach at a share of the way from the first to the tip (1: the tile's edge). */
  outline: (at: number) => number;
  /** How far forward they point (rad off straight out), at the foot and at the tip. */
  forward: readonly [number, number];
  /** A leaflet's thickness over the room it has. */
  full: number;
  shape: Float32Array;
}

/** A frond's leaflets from its foot to its tip, left and right, each over the one below it. */
function frond(o: Frond): (t: Tile, r: () => number) => void {
  return (t, r) => {
    const pitch = (0.97 - o.from) / o.pairs;
    t.leaf(0.5, 0, UP, 0.97, RIB, 0.052, 0.92, 0, 0);
    for (let i = 0; i < o.pairs; i++) {
      const at = (i + 0.5) / o.pairs;
      // Toward the tip they stand closer.
      const y = o.from + (0.97 - o.from) * (at * (1.12 - 0.12 * at));
      const reach = 0.47 * o.outline(at);
      for (const side of [-1, 1]) {
        const own = reach * (0.95 + 0.1 * r());
        const ahead = (o.forward[0] + (o.forward[1] - o.forward[0]) * at) * (0.94 + 0.12 * r());
        // On the strip a leaflet points `ahead`; on the tile its rise is less, by how long the strip is.
        const [dx, dy] = [cos(ahead) * own, (sin(ahead) * own) / o.long];
        const length = Math.sqrt(dx * dx + dy * dy);
        // `LEAFLET` is half as wide as long: `wide` makes it as thick as its room.
        const wide = (pitch * o.full) / length;
        const tone = (0.9 + 0.14 * at) * (0.93 + 0.14 * r());
        leaf(t, 0.5, y + side * pitch * 0.12, atan2(dy, side * dx), length, o.shape, wide, tone, r);
      }
    }
    leaf(t, 0.5, 0.93, UP, 0.05, LEAFLET, 0.6, 1.08, r);
    // The midrib over the leaflets' feet.
    t.leaf(0.5, 0, UP, 0.93, RIB, 0.03, 1.14, 0, 0);
  };
}

/** A twig of small leaves all round it, or of dry country's narrow ones on wires. */
function small(dry: boolean): (t: Tile, r: () => number) => void {
  return (t, r) => {
    const sway = (r() - 0.5) * 0.08;
    const x = (y: number) => 0.5 + sway * sin(y * 4);
    const shape = dry ? NARROW : SMALL;
    const size = dry ? 0.125 : 0.135;
    stem(t, x, 0.84, 0.014, dry ? 0.95 : 0.7);
    const side = (px: number, py: number, turn: number, len: number, tone: number) => {
      const n = Math.max(3, Math.round(len / (dry ? 0.05 : 0.055)));
      leaf(t, px, py, turn, len, PROFILE.needle, 0.0085 / len, dry ? 0.95 : 0.7, r, 0);
      for (let i = 0; i <= n; i++) {
        const s = i / n;
        for (const q of i === n ? [0] : [-1, 1])
          leaf(
            t,
            px + cos(turn) * len * s,
            py + sin(turn) * len * s,
            turn + q * (1.0 - 0.3 * s) * (0.75 + 0.5 * r()),
            size * (1 - 0.2 * s) * (0.8 + 0.35 * r()),
            shape,
            0.9 + 0.2 * r(),
            tone * (0.84 + 0.24 * s) * (0.88 + 0.26 * r()),
            r,
            0.7,
          );
      }
    };
    const rows = dry ? 4 : 5;
    for (let i = 0; i < rows; i++) {
      const at = i / (rows - 1);
      for (const q of [-1, 1])
        side(
          x(0.12 + 0.52 * at),
          0.12 + 0.52 * at + q * 0.035,
          UP - q * (1.0 - 0.36 * at) * (0.9 + 0.2 * r()),
          0.34 * (1 - 0.42 * at) * (0.85 + 0.3 * r()),
          0.84 + 0.16 * at,
        );
    }
    side(x(0.1), 0.16, UP, 0.68, 1);
  };
}

/** A round of small leaves seen from outside, for a card that stands for several sprays. */
function cushion(dry: boolean): (t: Tile, r: () => number) => void {
  return (t, r) => {
    const count = dry ? 250 : 300;
    const waves = [3, 5, 8].map((n) => ({
      n,
      p: r() * 6.283,
      a: (dry ? 0.16 : 0.1) * (0.6 + r()),
    }));
    const shape = dry ? NARROW : SMALL;
    for (let i = 0; i < count; i++) {
      const front = i / count;
      const a = r() * 2 * Math.PI;
      const edge = 0.43 * (1 + waves.reduce((s, w) => s + w.a * sin(w.n * a + w.p), 0));
      const far = Math.min(0.455, Math.sqrt(r()) * edge * (1.05 - 0.25 * front));
      const len = (dry ? 0.115 : 0.1) * (0.8 + 0.45 * r());
      const turn = a + (r() - 0.5) * (far > 0.3 ? 2 : 5);
      const tone = (0.66 + 0.46 * front) * (0.86 + 0.28 * r());
      const [x, y] = [0.5 + far * cos(a), 0.5 + far * sin(a)];
      leaf(
        t,
        x - cos(turn) * len * 0.5,
        y - sin(turn) * len * 0.5,
        turn,
        len,
        shape,
        1,
        tone,
        r,
        0.7,
      );
    }
  };
}

const bow = (x: number) => Math.max(0, sin(Math.PI * Math.min(1, Math.max(0, x))));

const PAINT: readonly ((t: Tile, r: () => number) => void)[] = [
  // Narrow at its foot, widest past the middle, and quickly to a point.
  frond({
    pairs: 21,
    long: 3.6,
    from: 0.1,
    outline: (at) => pow(bow(0.07 + 0.9 * pow(at, 1.15)), 0.75),
    forward: [0.12, 0.62],
    full: 1.0,
    shape: LEAFLET,
  }),
  // A broad triangle over a bare stalk.
  frond({
    pairs: 12,
    long: 2.1,
    from: 0.18,
    outline: (at) => pow(Math.max(0, 1 - at), 0.72) * (0.8 + 0.2 * Math.min(1, at * 6)),
    forward: [0.2, 0.7],
    full: 1.2,
    shape: LOBED,
  }),
  // Even for most of its way.
  frond({
    pairs: 25,
    long: 4.2,
    from: 0.13,
    outline: (at) => Math.min(1, 0.45 + at * 3.4) * pow(Math.max(0, 1 - pow(at, 2.6)), 0.8),
    forward: [0.1, 0.7],
    full: 0.98,
    shape: LEAFLET,
  }),
  small(false),
  cushion(false),
  small(true),
  small(true),
  cushion(true),
  bare,
];

/** The ferns' and the open land's one atlas. `tile` below `OPEN_TILE` is for tests. */
export function openAtlas(tile = OPEN_TILE): LeafAtlas {
  return paintSheet(PAINT, tile);
}
