/**
 * The objects' painted kit (WP-2.55a, D-331, D-347): material textures for the built world and
 * the ground cover's rock and wood, baked once into one tiling texture array, so the shaders read
 * a material in one fetch (two or three for rock seen from every side) instead of computing noise
 * per pixel (`materialPaint.ts` reads it). As the forest's kit (`forestKit.ts`) bakes bark and
 * leaves.
 *
 * Each layer is a square tile `meters` m a side that wraps on both axes (every lattice repeats a
 * whole number of times over it), read in meters along a face: u across it, level, and v up it
 * (up the slope on a roof). RGB is a tone that multiplies the part's own color, scaled so that
 * its mean over the tile is exactly 1 in each channel: the mipmaps average a far face to 1, so the
 * texture fades to the part's color with distance by itself, as the ground's kit does.
 *
 * - **Plaster**: limewash over uneven render: broad clouds of lighter and darker, a fine grain,
 *   faint streaks run down by the rain.
 * - **Stone**: coursed rubble and ashlar: courses `course` m high, blocks of varied length
 *   staggered from course to course, each its own tone, recessed dark joints and worn arrises.
 * - **Timber**: boards `board` m high laid level, each its own tone, the grain along them, dark
 *   seams and butt joints staggered, a few knots.
 * - **Thatch**: reeds laid down the slope in courses `course` m deep, each course's lower edge in
 *   the shade of the one over it.
 * - **Tile**: roof tiles in rows `row` m deep down the slope, `width` m across, staggered, each
 *   rounded across and its own tone, a dark lip under each row.
 * - **Rock**: the cover's stones and the landform props (WP-2.54b's `rockTone`, D-354, baked):
 *   R the value (grain, speckle, cracks, a vein), G the mottle (0.5 none), B the lichen's patches,
 *   A the moss's; read on three planes in the object's frame.
 * - **End grain**: a log's cut face, one disk round the tile's center: rings, checks and a pale
 *   heart (`woodTone`, D-355), its tone not normalized (A the disk's radius, m over `meters`).
 * - **Gravel**: a floor's packed gravel: stones in a matrix, the interstices dark and low, grit
 *   between, each stone its own tone (WP-2.83, D-441).
 * - **Earth**: a floor's trampled earth: soil in broad clouds, fine grit, sparse pale pebbles.
 * - **Sett**: a paved apron: courses of dressed setts along the road, staggered, dark joints,
 *   worn crowns.
 * - **Shingle**: split wooden shakes in rows `row` m deep down the slope, of varied width and
 *   length, each its own weathered tone, the grain down it, dark gaps and a ragged dark lip
 *   (P-065).
 * - **Turf**: a sod roof's grass seen from outside: tufts leaning down the slope, dark between
 *   them, some gone to straw (P-065).
 *
 * Deterministic: pure hash noise from fixed salts, the same kit in every world. Pure: no DOM, no
 * GPU; it runs in `materialKit.worker.ts` in the browser and in process in Node.
 */

import * as exact from '../core/exact';

/** The materials and their layers in the kit's array; `NONE` a part that takes no texture. */
export const MATERIAL = {
  plaster: 0,
  stone: 1,
  timber: 2,
  thatch: 3,
  tile: 4,
  rock: 5,
  endgrain: 6,
  gravel: 7,
  earth: 8,
  sett: 9,
  shingle: 10,
  turf: 11,
  /** Not layers: the bore's own rock, which the tunnel's shader reads by kitRock alone (D-384), and none. */
  bore: 254,
  none: 255,
} as const;
export type MaterialName = Exclude<keyof typeof MATERIAL, 'none'>;

/** The kit: texels a side and each layer's side in meters (`MATERIAL` order). */
export const MATERIAL_KIT = {
  size: 256,
  layers: [
    { kind: 'plaster', meters: 2.4 },
    { kind: 'stone', meters: 2.4 },
    { kind: 'timber', meters: 2.4 },
    { kind: 'thatch', meters: 1.6 },
    { kind: 'tile', meters: 1.6 },
    { kind: 'rock', meters: 1.2 },
    { kind: 'endgrain', meters: 1.0 },
    { kind: 'gravel', meters: 0.8 },
    { kind: 'earth', meters: 1.6 },
    { kind: 'sett', meters: 1.2 },
    { kind: 'shingle', meters: 1.6 },
    { kind: 'turf', meters: 1.6 },
  ],
} as const;

/** The tones' encoding: a byte b stands for b / 255 · MATERIAL_TONE_MAX. */
export const MATERIAL_TONE_MAX = 2;

/** The materials' look (m and tone spreads). */
export const MATERIAL_LOOK = {
  plaster: { cloud: 0.8, cloudSpread: 0.09, grain: 0.05, grainSpread: 0.05, streak: 0.025 },
  stone: {
    course: 0.3,
    blocks: [3, 5] as const,
    joint: 0.022,
    jointDark: 0.5,
    arris: 0.05,
    spread: 0.13,
    warm: 0.05,
  },
  timber: { board: 0.2, joint: 0.012, jointDark: 0.45, spread: 0.12, grain: 0.1, knots: 0.06 },
  thatch: { course: 0.32, reed: 0.012, spread: 0.18, shade: 0.6 },
  tile: { row: 0.2, width: 0.2, lip: 0.035, lipDark: 0.5, round: 0.14, spread: 0.12, gap: 0.6 },
  /** The rock's sizes as `ROCK_LOOK` (coverPaint.ts) has them. */
  rock: {
    grain: 0.07,
    grainSpread: 0.16,
    speck: 0.011,
    crack: 0.42,
    crackDark: 0.6,
    mottle: 0.6,
    mottleSpread: 0.22,
    lichen: 0.16,
  },
  endgrain: { ring: 0.022, checks: 5, heart: 0.12 },
  /** The tunnels' floors (WP-2.83, D-441). */
  gravel: { stone: 0.07, joint: 0.5, spread: 0.22, grit: 0.024, bind: 0.22, warm: 0.05 },
  earth: { cloud: 0.32, cloudSpread: 0.2, grain: 0.07, stone: 0.045, stones: 0.35, warm: 0.035 },
  sett: {
    course: 0.12,
    width: 0.2,
    joint: 0.025,
    jointDark: 0.6,
    spread: 0.18,
    warm: 0.06,
    dome: 0.05,
    wander: 0.008,
  },
  /** The grown settlements' roofs (P-065). */
  shingle: {
    row: 0.2,
    blocks: [10, 14] as const,
    gap: 0.007,
    gapDark: 0.45,
    lip: 0.03,
    lipDark: 0.5,
    ragged: 0.035,
    spread: 0.2,
    grain: 0.1,
    warm: 0.06,
  },
  turf: { tuft: 0.1, hollow: 0.42, blade: 0.014, bladeSpread: 0.2, straw: 0.3, cloud: 0.16 },
} as const;

/** The kit's level-0 data. */
export interface MaterialKit {
  size: number;
  layers: number;
  /** RGBA8 per texel, layer after layer. */
  data: Uint8Array;
  /** Each layer's mean tone per channel before it was scaled to 1 (tests). */
  means: [number, number, number][];
  /** Milliseconds the baking took. */
  ms: number;
}

const fract = (x: number) => x - Math.floor(x);
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const wrap = (i: number, n: number) => ((i % n) + n) % n;

/** An integer hash of a lattice point and a salt, as 32 bits. */
function hash2(x: number, y: number, salt: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ salt;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
const unit = (h: number) => h / 4294967296;

/**
 * Value noise in [−1, 1] at (x, y) on a lattice of `cx` × `cy` units, periodic over `px` × `py`
 * cells.
 */
function vnoise(
  x: number,
  y: number,
  cx: number,
  cy: number,
  px: number,
  py: number,
  salt: number,
) {
  const qx = x / cx;
  const qy = y / cy;
  const ix = Math.floor(qx);
  const iy = Math.floor(qy);
  const s = (t: number) => t * t * (3 - 2 * t);
  const tx = s(qx - ix);
  const ty = s(qy - iy);
  const at = (i: number, j: number) => unit(hash2(wrap(i, px), wrap(j, py), salt)) * 2 - 1;
  const a = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * tx;
  const b = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * tx;
  return a + (b - a) * ty;
}

/** Cells over a tile of `meters` m for features of about `size` m: a whole number. */
const cells = (meters: number, size: number) => Math.max(1, Math.round(meters / size));

/** Periodic value noise of feature `size` m (and `sizeY` up the tile) over a tile of `S` m. */
function tiled(u: number, v: number, S: number, size: number, salt: number, sizeY = size) {
  const nx = cells(S, size);
  const ny = cells(S, sizeY);
  return vnoise(u, v, S / nx, S / ny, nx, ny, salt);
}

/** Periodic fractal noise: `octaves` of `tiled`, each half the size and weight. */
function fbm(u: number, v: number, S: number, size: number, salt: number, octaves = 3) {
  let n = 0;
  let w = 1;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    n += w * tiled(u, v, S, size / exact.pow(2, o), salt + o * 977);
    total += w;
    w *= 0.5;
  }
  return n / total;
}

/** Periodic cellular noise: distance to the nearest site and the next (cell units), its hash. */
function cellular(u: number, v: number, S: number, size: number, salt: number) {
  const n = cells(S, size);
  const c = S / n;
  const qx = u / c;
  const qy = v / c;
  const ix = Math.floor(qx);
  const iy = Math.floor(qy);
  let d1 = 1e9;
  let d2 = 1e9;
  let id = 0;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const h = hash2(wrap(ix + i, n), wrap(iy + j, n), salt);
      const sx = ix + i + unit(h);
      const sy = iy + j + unit(hash2(h, 7, salt));
      const d = exact.hypot(qx - sx, qy - sy);
      if (d < d1) {
        d2 = d1;
        d1 = d;
        id = h;
      } else if (d < d2) d2 = d;
    }
  }
  return { d1, d2, id, s: d1 / Math.max((d1 + d2) / 2, 1e-6) };
}

type Texel = [number, number, number, number];

function plaster(u: number, v: number, S: number): Texel {
  const L = MATERIAL_LOOK.plaster;
  const cloud = fbm(u, v, S, L.cloud, 11) * L.cloudSpread;
  const grain =
    tiled(u, v, S, L.grain, 23) * L.grainSpread * 0.6 +
    unit(hash2(Math.floor(u / 0.006), Math.floor(v / 0.006), 29)) * 0.03;
  // Streaks run down the wall: long up it, narrow across it.
  const streak = tiled(u, v, S, 0.12, 31, 1.2) * L.streak;
  const t = 1 + cloud + grain + streak;
  const warm = tiled(u, v, S, 1.2, 37) * 0.025;
  return [t * (1 + warm), t, t * (1 - warm), 1];
}

/** A course's blocks: their start positions over [0, S), from the course's own hash. */
function blockStarts(course: number, S: number, min: number, max: number, salt: number): number[] {
  const n = min + (hash2(course, 1, salt) % (max - min + 1));
  const off = unit(hash2(course, 2, salt)) * S;
  const w: number[] = [];
  for (let k = 0; k < n; k++) w.push(0.6 + unit(hash2(course, 10 + k, salt)));
  const total = w.reduce((a, b) => a + b, 0);
  const starts: number[] = [];
  let at = off;
  for (let k = 0; k < n; k++) {
    starts.push(at % S);
    at += (w[k]! / total) * S;
  }
  return starts.sort((a, b) => a - b);
}

/** Where `u` lies among a course's blocks: its index and its distance to the nearest joint. */
function inBlock(u: number, starts: number[], S: number): { k: number; edge: number } {
  let k = starts.length - 1;
  for (let i = 0; i < starts.length; i++) if (u >= starts[i]!) k = i;
  const a = starts[k]!;
  const b = k + 1 < starts.length ? starts[k + 1]! : starts[0]! + S;
  const uu = u < a ? u + S : u;
  return { k, edge: Math.min(uu - a, b - uu) };
}

function stone(u: number, v: number, S: number): Texel {
  const L = MATERIAL_LOOK.stone;
  const rows = cells(S, L.course);
  const h = S / rows;
  // The courses wander a little in height, so the joints are not ruled.
  const vv = v + tiled(u, v, S, 1.2, 41, 2.4) * 0.012;
  const row = wrap(Math.floor(vv / h), rows);
  const inRow = fract(vv / h) * h;
  const starts = blockStarts(row, S, L.blocks[0], L.blocks[1], 43);
  const { k, edge } = inBlock(u, starts, S);
  const id = hash2(row, k, 47);
  const tone = 1 + (unit(id) - 0.5) * 2 * L.spread;
  const warm = (unit(hash2(id, 3, 47)) - 0.5) * 2 * L.warm;
  const joint = Math.min(edge, inRow, h - inRow);
  const recess = 1 - (1 - L.jointDark) * smooth(L.joint, L.joint * 0.4, joint);
  const arris = 1 - 0.12 * smooth(L.arris, L.joint, joint);
  const grain =
    fbm(u, v, S, 0.12, 53, 2) * 0.07 +
    (unit(hash2(Math.floor(u / 0.008), Math.floor(v / 0.008), 59)) - 0.5) * 0.06;
  // The block's face is a little lighter toward its top, as weathered stone is.
  const top = 0.04 * (inRow / h - 0.5);
  const t = (tone + grain + top) * recess * arris;
  return [t * (1 + warm), t, t * (1 - warm * 1.4), 1];
}

function timber(u: number, v: number, S: number): Texel {
  const L = MATERIAL_LOOK.timber;
  const rows = cells(S, L.board);
  const h = S / rows;
  const row = wrap(Math.floor(v / h), rows);
  const inRow = fract(v / h) * h;
  // Butt joints: one or two per board over the tile, staggered.
  const starts = blockStarts(row, S, 1, 2, 61);
  const { k, edge } = inBlock(u, starts, S);
  const id = hash2(row, k, 67);
  const tone = 1 + (unit(id) - 0.5) * 2 * L.spread;
  const seam = Math.min(inRow, h - inRow, edge);
  const dark = 1 - (1 - L.jointDark) * smooth(L.joint, L.joint * 0.3, seam);
  // The grain along the board: long streaks, fine across.
  const grain =
    tiled(u + unit(id) * S, v, S, 0.5, 71, 0.008) * L.grain +
    tiled(u, v, S, 0.15, 73, 0.004) * 0.05;
  // Knots: a few dark eyes per board.
  const knot = cellular(u, v * 3, S, 0.6, 79);
  const eye = smooth(0.1, 0.04, knot.d1) * (unit(knot.id) < 0.25 ? 1 : 0);
  // Boards weather lighter toward their upper edge.
  const t = (tone + grain - eye * 0.35 + 0.03 * (inRow / h - 0.5)) * dark;
  return [t * 1.02, t, t * 0.97, 1];
}

function thatch(u: number, v: number, S: number): Texel {
  const L = MATERIAL_LOOK.thatch;
  const rows = cells(S, L.course);
  const h = S / rows;
  const vv = v + tiled(u, v, S, 0.4, 83) * 0.04;
  const inRow = fract(vv / h);
  // The reeds: fine streaks down the slope, each its own value.
  const reeds =
    tiled(u, v, S, L.reed, 89, 0.4) * L.spread + tiled(u, v, S, L.reed * 3, 97, 0.8) * 0.08;
  // Each course's lower edge lies in the shade of the next one up.
  const shade = 1 - (1 - L.shade) * smooth(0.25, 0.0, inRow);
  const clump = fbm(u, v, S, 0.5, 101, 2) * 0.08;
  const t = (1 + reeds + clump) * shade;
  return [t * 1.03, t, t * 0.94, 1];
}

function tile(u: number, v: number, S: number): Texel {
  const L = MATERIAL_LOOK.tile;
  const rows = cells(S, L.row);
  const h = S / rows;
  const row = wrap(Math.floor(v / h), rows);
  const inRow = fract(v / h);
  const across = cells(S, L.width);
  const w = S / across;
  const uu = u + (row % 2) * w * 0.5;
  const col = wrap(Math.floor(uu / w), across);
  const x = fract(uu / w);
  const id = hash2(row, col, 103);
  const tone = 1 + (unit(id) - 0.5) * 2 * L.spread;
  // Rounded across (a barrel tile): light in the middle, dark at its sides.
  const round = 1 + L.round * exact.cos((x - 0.5) * Math.PI) - L.round * 0.6;
  // The gap between two tiles, and the dark lip under the row above.
  const gap = 1 - (1 - L.gap) * smooth(0.06, 0.0, Math.min(x, 1 - x));
  const lip = 1 - (1 - L.lipDark) * smooth(L.lip / h, 0, 1 - inRow);
  const grain = tiled(u, v, S, 0.05, 107) * 0.05;
  const t = (tone + grain) * round * gap * lip;
  const warm = (unit(hash2(id, 5, 103)) - 0.5) * 0.08;
  return [t * (1 + warm), t, t * (1 - warm), 1];
}

/** WP-2.54b's rock (`rockTone`), near patterns baked: value, mottle, lichen and moss masks. */
function rock(u: number, v: number, S: number): Texel {
  const L = MATERIAL_LOOK.rock;
  const grain = tiled(u, v, S, L.grain, 113) * L.grainSpread;
  const sc = unit(hash2(Math.floor(u / L.speck), Math.floor(v / L.speck), 127));
  const speck = smooth(0.9, 0.97, sc) * 0.38 - smooth(0.1, 0.03, sc) * 0.4;
  const c = cellular(u, v * 1.6, S, L.crack, 131);
  const wander = tiled(u, v, S, 0.3, 137);
  const crack = smooth(0.84, 0.97, c.s) * smooth(-0.15, 0.2, wander);
  const vein =
    smooth(0.04, 0, Math.abs(wander - 0.3)) * smooth(0.5, 0.7, unit(hash2(c.id, 3, 131)));
  const value = (1 + grain + speck) * (1 - crack * L.crackDark) * (1 - vein * 0.45);
  const mottle = tiled(u, v, S, L.mottle, 139) * L.mottleSpread;
  const lc = cellular(u, v, S, L.lichen, 149);
  const pick = unit(hash2(lc.id, 5, 149));
  const heart = smooth(0.72, 0.5, lc.s);
  const lichen = heart * smooth(0.35, 0.3, pick);
  const moss = smooth(0.9, 0.55, lc.s) * smooth(0.3, 0.35, pick);
  return [value, 0.5 + mottle, lichen, moss];
}

/** WP-2.54b's end grain (`woodTone`): one disk round the tile's center, `S` m across. */
function endgrain(u: number, v: number, S: number): Texel {
  const L = MATERIAL_LOOK.endgrain;
  const x = u - S / 2;
  const y = v - S / 2;
  const r = exact.hypot(x, y);
  const around = exact.atan2(y, x);
  // The wobble round the rings: a smooth noise of the angle, periodic round the disk.
  const wobble = vnoise(around / (2 * Math.PI), r * 3, 1 / 8, 1, 8, 1 << 20, 151);
  const ring = smooth(0.75, 0.95, fract(r / L.ring + wobble * 0.8));
  const check =
    smooth(0.93, 1.0, exact.cos(around * L.checks + wobble * 2.2)) * smooth(0.03, 0.12, r);
  const heart = smooth(L.heart, 0, r) * 0.12;
  const grain = 1.06 + heart;
  return [grain, ring, check, Math.min(1, r / S)];
}

/** A floor's packed gravel: stones in a matrix, the interstices dark and low, grit between. */
function gravel(u: number, v: number, S: number): Texel {
  const L = MATERIAL_LOOK.gravel;
  const c = cellular(u, v, S, L.stone, 181);
  const tone = 1 + (unit(c.id) - 0.5) * 2 * L.spread;
  const warm = (unit(hash2(c.id, 7, 181)) - 0.5) * 2 * L.warm;
  // The matrix between the stones sits dark; a stone wears lightest at its crown.
  const recess = 1 - L.joint * smooth(0.55, 0.92, c.s);
  const crown = 1 + 0.12 * smooth(L.stone * 0.45, L.stone * 0.05, c.d1);
  const grit = cellular(u, v, S, L.grit, 191);
  const bind = 1 - L.bind * smooth(0.6, 0.95, grit.s);
  const grain = fbm(u, v, S, 0.12, 193, 2) * 0.06;
  const t = (tone + grain) * recess * bind * crown;
  return [t * (1 + warm), t, t * (1 - warm), 1];
}

/** A floor's trampled earth: soil in broad clouds, fine grit, sparse pale pebbles. */
function earth(u: number, v: number, S: number): Texel {
  const L = MATERIAL_LOOK.earth;
  const cloud = fbm(u, v, S, L.cloud, 197) * L.cloudSpread;
  const grain =
    tiled(u, v, S, 0.05, 199) * L.grain +
    unit(hash2(Math.floor(u / 0.006), Math.floor(v / 0.006), 211)) * 0.02;
  const c = cellular(u, v, S, L.stone, 223);
  const pebble = smooth(0.3, 0.1, c.d1) * (unit(hash2(c.id, 1, 223)) < L.stones ? 1 : 0);
  const warm = tiled(u, v, S, 0.9, 227) * L.warm * (1 - pebble);
  const t = 1 + cloud + grain + pebble * 0.22;
  return [t * (1 + warm), t, t * (1 - warm), 1];
}

/** A paved apron: courses of dressed setts along the road, staggered, dark joints, worn crowns. */
function sett(u: number, v: number, S: number): Texel {
  const L = MATERIAL_LOOK.sett;
  const rows = cells(S, L.course);
  const h = S / rows;
  // The courses wander a little, as laid paving does.
  const vv = v + tiled(u, v, S, 1.2, 157, 2.4) * L.wander;
  const row = wrap(Math.floor(vv / h), rows);
  const inRow = fract(vv / h) * h;
  const across = cells(S, L.width);
  const w = S / across;
  const uu = u + (row % 2) * w * 0.5;
  const col = wrap(Math.floor(uu / w), across);
  const x = fract(uu / w);
  const id = hash2(row, col, 163);
  const tone = 1 + (unit(id) - 0.5) * 2 * L.spread;
  const warm = (unit(hash2(id, 3, 163)) - 0.5) * 2 * L.warm;
  // Dark joints on all four sides of a sett; its crown worn lightest.
  const joint = Math.min(x * w, (1 - x) * w, inRow, h - inRow);
  const recess = 1 - (1 - L.jointDark) * smooth(L.joint, L.joint * 0.4, joint);
  const dome = 1 + L.dome * (1 - Math.abs(x - 0.5) * 2) * (1 - Math.abs(inRow / h - 0.5) * 2);
  const wear = fbm(u, v, S, 0.35, 167, 2) * 0.05;
  const grain =
    tiled(u, v, S, 0.09, 173, 0.012) * 0.05 +
    (unit(hash2(Math.floor(u / 0.008), Math.floor(v / 0.008), 179)) - 0.5) * 0.05;
  const t = (tone + grain + wear) * recess * dome;
  return [t * (1 + warm), t, t * (1 - warm * 1.3), 1];
}

/** Split shakes: rows down the slope, each shake its own width, tone and foot. */
function shingle(u: number, v: number, S: number): Texel {
  const L = MATERIAL_LOOK.shingle;
  const rows = cells(S, L.row);
  const h = S / rows;
  // A shake's foot hangs lower or higher than its row's: the row is found at the shake's own v.
  const starts = (row: number) => blockStarts(wrap(row, rows), S, L.blocks[0], L.blocks[1], 229);
  const near = Math.floor(v / h);
  let row = near;
  let hit = inBlock(u, starts(near), S);
  let id = hash2(wrap(near, rows), hit.k, 233);
  let foot = near * h + unit(hash2(id, 1, 233)) * L.ragged;
  if (v < foot) {
    // Under this shake's foot: the one a row below shows.
    row = near - 1;
    hit = inBlock(u, starts(row), S);
    id = hash2(wrap(row, rows), hit.k, 233);
    foot = row * h + unit(hash2(id, 1, 233)) * L.ragged;
  }
  // Where the next row's foot hangs over this one, for the shade under it.
  const over = inBlock(u, starts(row + 1), S);
  const overId = hash2(wrap(row + 1, rows), over.k, 233);
  const head = (row + 1) * h + unit(hash2(overId, 1, 233)) * L.ragged;
  const tone = 1 + (unit(hash2(id, 2, 233)) - 0.5) * 2 * L.spread;
  const warm = (unit(hash2(id, 3, 233)) - 0.5) * 2 * L.warm;
  const gap = 1 - (1 - L.gapDark) * smooth(L.gap, L.gap * 0.3, hit.edge);
  const lip = 1 - (1 - L.lipDark) * smooth(L.lip, 0, head - v);
  // The worn foot catches the light.
  const edge = 1 + 0.16 * smooth(0.03, 0, v - foot);
  const grain =
    tiled(u, v, S, 0.009, 239, 0.4) * L.grain + tiled(u, v, S, 0.05, 241, 0.8) * L.grain * 0.5;
  const t = (tone + grain) * gap * lip * edge;
  return [t * (1 + warm), t, t * (1 - warm), 1];
}

/** A sod roof: grass hanging down the slope in locks, dark hollows between them, some straw. */
function turf(u: number, v: number, S: number): Texel {
  const L = MATERIAL_LOOK.turf;
  // The locks waver across the slope as they hang, so no blade runs straight down.
  const bend = tiled(u, v, S, 0.22, 251) * 0.035 + tiled(u, v, S, 0.09, 257) * 0.012;
  const w = u + bend;
  const locks = tiled(w, v, S, L.tuft, 263, L.tuft * 1.5);
  const strands = tiled(w, v, S, L.tuft * 0.36, 269, L.tuft * 1.1);
  const blades = tiled(w, v, S, L.blade, 277, 0.11);
  // Where locks and strands both fall back, one looks between them to the shaded sod.
  const depth = locks * 0.6 + strands * 0.4;
  const hollow = 1 - L.hollow * smooth(-0.05, -0.6, depth);
  const tip = 1 + 0.2 * smooth(0.15, 0.6, strands + blades * 0.3);
  const cloud = fbm(u, v, S, 0.8, 271, 2) * L.cloud;
  const straw = L.straw * smooth(0.25, 0.7, tiled(w, v, S, 0.05, 281, 0.2) + locks * 0.3);
  const t = (1 + blades * L.bladeSpread + cloud) * hollow * tip;
  return [t * (1 + straw * 1.4), t * (1 + straw * 0.5), t * (1 - straw * 0.2), 1];
}

const BAKERS: ((u: number, v: number, S: number) => Texel)[] = [
  plaster,
  stone,
  timber,
  thatch,
  tile,
  rock,
  endgrain,
  gravel,
  earth,
  sett,
  shingle,
  turf,
];

const byte = (x: number) => Math.min(255, Math.max(0, Math.round(x)));

/**
 * One layer's texels (RGBA8) and its mean tone. The built materials' and the floors' tone is scaled to a
 * mean of 1 and stored over MATERIAL_TONE_MAX; rock stores its value that way (G, B and A as
 * 0..1); end grain its own channels (R the tone over MATERIAL_TONE_MAX, G, B, A 0..1).
 */
export function bakeMaterial(layer: number, size: number = MATERIAL_KIT.size) {
  const S = MATERIAL_KIT.layers[layer]!.meters;
  const raw = new Float32Array(size * size * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const t = BAKERS[layer]!(((i + 0.5) / size) * S, ((j + 0.5) / size) * S, S);
      raw.set(t, (j * size + i) * 4);
    }
  }
  const means: [number, number, number] = [0, 0, 0];
  for (let k = 0; k < size * size; k++)
    for (let c = 0; c < 3; c++) means[c] += raw[k * 4 + c]! / (size * size);
  const data = new Uint8Array(size * size * 4);
  const normalized = layer <= MATERIAL.tile || layer >= MATERIAL.gravel;
  for (let k = 0; k < size * size; k++) {
    for (let c = 0; c < 4; c++) {
      const x = raw[k * 4 + c]!;
      const toned = normalized ? c < 3 : c === 0;
      const scaled =
        normalized && c < 3
          ? x / means[c]!
          : layer === MATERIAL.rock && c === 0
            ? x / means[0]!
            : x;
      data[k * 4 + c] = byte(toned ? (scaled / MATERIAL_TONE_MAX) * 255 : scaled * 255);
    }
  }
  return { data, means };
}

/** Bakes the kit: every layer of `MATERIAL_KIT`. */
export function materialKit(): MaterialKit {
  const t0 = performance.now();
  const { size } = MATERIAL_KIT;
  const layers = MATERIAL_KIT.layers.length;
  const data = new Uint8Array(size * size * 4 * layers);
  const means: [number, number, number][] = [];
  for (let k = 0; k < layers; k++) {
    const b = bakeMaterial(k);
    data.set(b.data, k * size * size * 4);
    means.push(b.means);
  }
  return { size, layers, data, means, ms: performance.now() - t0 };
}

/** The kit's GPU memory (bytes): the array with its mipmaps (4/3). */
export function materialKitBytes(): number {
  const { size, layers } = MATERIAL_KIT;
  return Math.round((size * size * layers.length * 4 * 4) / 3);
}
