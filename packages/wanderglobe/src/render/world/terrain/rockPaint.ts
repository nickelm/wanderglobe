/**
 * Rock in the paint (P-040, WP-2.74, its follow-up): the color of bare rock from the geological
 * record, per pixel, banded along the beds where the rock stands bare in a face.
 *
 * Every vertex carries the strata word the tile kernel writes (tileSynth.ts, `encodeStrata`;
 * D-419): the stratigraphic coordinate s, the ground's height over the bed plane through its
 * column's top before the layered rock's remap, at the drawn surface, and the rock code (the
 * domain, whose column the table names, or an intrusion's rock). s is smooth along the ground
 * and the code flat per triangle, so a pixel finds its unit in its column (`RockPaint.table`) at
 * the depth z = −s, and within it its bed. The remap lowers the ground by a function of z alone,
 * so every surface of constant s is a plane parallel to the bed plane; between the samples a
 * vertex reads s by its height over the bed plane (tileMesh.ts, `strataAt`, D-436), so the bands
 * on a cliff follow the dip, bend round a fold and run on across a gully.
 *
 * **Colors** (`ROCK_SHADES`, P-040's table, muted; D-435 as amended by D-445): each rock three
 * shades and an accent; a unit's tint (0..3, `GeologyRecord.unitTint`) picks a variant within the
 * family. A column's units are pulled toward the column's mean over its upper part
 * (`ROCK_PAINT.unitKeep`), so a range reads as one family's color and its units differ by a few
 * percent; striking units (red beds, evaporite, basalt flows) keep more of their own color, and
 * only they stand out (D-446).
 *
 * **Bands** (D-446), only where the rock is a face (`face`, from the slope, D-447) and faded in
 * and out along strike (`lateral`, a noise of kilometers):
 *
 * - **packages**: runs of beds of irregular thickness (the coordinate warped by a noise along s),
 *   each a few percent toward one of the rock's three shades; a few prominent ones the whole way;
 *   their edges softened over `edge` m and moved along strike by the detail noise;
 * - **beds**: each bed a little lighter or darker, its foot a little darker, near the camera;
 * - **contacts** between units: blended over `edge` m or a pixel's change in s.
 *
 * Off the faces the rock is regolith: its unit's color mixed toward the column's mean, no bands.
 * Each band fades to its mean where it spans fewer than about two pixels (`fade`, by the screen
 * derivative of s), so nothing shimmers.
 *
 * **Domains** (D-448): the code names one domain per triangle, so where two domains meet the
 * colors would part along the triangles' edges, a straight line of the coarse grid. A small
 * texture of each domain's mean color by direction (`region`, baked from the rock function's
 * warped domains) is read through a noise-moved lookup, and each pixel's color is scaled by that
 * mean over its own column's: the two ranges' colors blend over a few kilometers along a ragged
 * line, and the units' own small differences are all that part at the edge.
 *
 * **Weathering** (P-040's weathered tint): humid rock duller and darker with a lichen tint; dry
 * rock takes its accent in patches (desert varnish on sandstone, rust on quartzite and basalt).
 *
 * The rock code 0 (the sea floor's domains, generator 17's kernel, no record) keeps the old gray.
 * `enabled` 0 (`OFF=rockPaint`) draws every rock that gray; `banding` 0 (`OFF=banding`) draws
 * each unit without its packages and beds.
 */
import { Color, DataTexture, FloatType, NearestFilter, RGBAFormat } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  Break,
  clamp,
  dot,
  float,
  floor,
  fract,
  If,
  int,
  ivec2,
  Loop,
  max,
  min,
  mix,
  select,
  smoothstep,
  step,
  textureLoad,
  uniform,
  vec3,
} from 'three/tsl';
import { cubeFaceUvToDirection } from '../../../core/coords';
import type { CubeFace } from '../../../core/coords';
import { Vec3d } from '../../../core/vec3d';
import { latticeHash, latticeHashNode } from '../../common/latticeHash';
import { cubeFaceUv } from '../../common/climateTexture';
import { BASEMENT } from '../../../world/geology/record';
import type { GeologyRecord } from '../../../world/geology/record';
import { RockFunction } from '../../../world/geology/rockAt';
import { BEDDED, ROCK_KIND_COUNT, RockKind } from '../../../world/geology/rocks';
import { STRATA_INTRUSION } from '../../../world/gpu/tileSynth';

type F = Node<'float'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

/** The region's texels per face edge (D-448). */
const ROCK_PAINT_REGION = 256;

/** Tuning, chosen for look. Lengths in meters. */
export const ROCK_PAINT = {
  /** Saturation's factor on P-040's shades (HSL), saturation added, and lightness's factor. */
  saturation: 1,
  chroma: 0,
  lightness: 0.8,
  /** The three shades' spread round their mean, times this. */
  contrast: 1,
  /**
   * A unit's own color kept against its column's mean (the rest is the mean): plain units, and
   * striking ones (red beds, evaporite, basalt flows), which alone stand out in a range.
   */
  unitKeep: [0.55, 0.9] as [number, number],
  /** The column's mean is over its units down to this depth (m): what ranges lay bare. */
  meanDepth: 1500,
  /** A package of beds, one shade: this many beds, at least and at most these meters. */
  packageBeds: 5,
  package: [12, 45] as [number, number],
  /** Packages' thickness varies: the coordinate warped by a noise of this amplitude (packages). */
  packageWarp: 0.6,
  /** The warp's noise has a cell of 1 / this packages (warp × freq × 3 < 1 keeps it monotone). */
  packageWarpFreq: 0.5,
  /** The share of packages that take the shade of the one above, merging into thicker ones. */
  merge: 0.35,
  /** The way from the unit's color toward a package's shade: plain packages, prominent ones. */
  packageShade: [0.4, 1] as [number, number],
  /** The share of packages that are prominent; striking units' plain packages go this far. */
  prominent: 0.08,
  strikingShade: 0.65,
  /** Band edges softened over this many meters; s moved along strike by the detail noise × this. */
  edge: 2.5,
  strike: 3,
  /** A bed's value by hash: ± this share; the share of a bed (from its foot) darker, and how much. */
  bedValue: 0.025,
  bedFoot: 0.18,
  footShade: 0.94,
  /** A band fades to its mean between these widths in pixels of s per band. */
  fade: [0.25, 0.5] as [number, number],
  /** Off the faces (regolith): the unit's color this share toward the column's mean. */
  regolith: 0.35,
  /**
   * Dry land (aridity 0.35 to 0.8, D-446): this share of the pull toward the column's mean undone
   * (units keep more of their own colors), and the bands at least `lateral` of their strength.
   */
  arid: { share: 0.6, lateral: 0.8 },
  /** Bands fade along strike: from `from` to `to` of a noise of `cell` m; never below `floor`. */
  lateral: { cell: 2048, from: -0.5, to: 0.3, floor: 0.2 },
  /**
   * The domains' mean colors by direction (D-448): texels per face edge, and the lookup moved by
   * a noise of `cell` m by up to `jitter` m, so the blend between two domains runs along a ragged line;
   * `strength` of the way, so a domain near an edge keeps some of its own color.
   */
  region: { size: ROCK_PAINT_REGION, cell: 1536, jitter: 800, strength: 0.7 },
  /** Humid rock: how much duller, darker and lichen-tinted at full moisture, its bands this strong. */
  humid: {
    dull: 0.3,
    dark: 0.88,
    lichen: [0.95, 1.0, 0.93] as [number, number, number],
    bands: 0.6,
  },
  /** The accent in patches: its share in a wet climate and in a dry one (varnish, rust). */
  accent: [0.06, 0.2] as [number, number],
  /** The old gray of rock without a record (`LandShading.rockColor` before WP-2.74). */
  plain: [0.13, 0.12, 0.105] as [number, number, number],
};

/**
 * P-040's shades per rock (sRGB): three shades and an accent each, by `RockKind`. Sandstone's
 * and conglomerate's tints 1 and 3 take the red row (`RED_SHADES`); covers, which no column
 * holds, keep a plain earth so the table is whole.
 */
export const ROCK_SHADES: readonly (readonly [number, number, number, number])[] = [
  [0x605a52, 0x4f4a44, 0x6f6960, 0x504840], // none
  [0xb4ada3, 0x9c958c, 0xc9c2b6, 0xc7a595], // granite: pink feldspar
  [0x8f8a84, 0x6f6a66, 0xa9a39a, 0xc4beb4], // gneiss: pale bands
  [0x7c7f72, 0x646859, 0x8e8f80, 0xa7a99a], // schist: sheen
  [0x4f5660, 0x3e444d, 0x626a73, 0x343a42], // slate: blue-black
  [0xd2d7dc, 0xbcc3ca, 0xe4e8eb, 0xb07a52], // quartzite, cooler than P-040's (D-435): rust
  [0xece9e2, 0xd9d4ca, 0xf5f2ec, 0x9a968e], // marble: gray veins
  [0xc9a77a, 0xb48c5e, 0xd9be93, 0x6b4a36], // sandstone, buff: desert varnish
  [0x7a6e62, 0x5f564d, 0x8d8072, 0xa06a48], // shale: red shale
  [0xd8d2c2, 0xc4bdaa, 0xe6e1d3, 0xa9a69c], // limestone: rain streaks
  [0xe4ddcc, 0xd3c9b2, 0xefe9da, 0xe8c9b0], // dolomite: warm pink
  [0xe8d0c8, 0xd6b6aa, 0xf2e2dc, 0xc99a8e], // evaporite, pinker than P-040's (D-435): salt pink
  [0x3a3634, 0x2e2b2b, 0x4a3f3a, 0x6a4a3a], // basalt: rust flow tops
  [0xc9b68a, 0xb59e6e, 0xd9c9a2, 0xc99e8a], // tuff: pink ignimbrite
  [0x5f6e57, 0x4c5a47, 0x7b8564, 0x9a6a3e], // serpentine: rust
  [0xa8927a, 0x8e7a64, 0xbba68e, 0x7a5a44], // conglomerate: cobbles
  [0x8c7a5e, 0x7a6a50, 0x9c8a6c, 0x6a5a44], // alluvium
  [0xc8b07a, 0xb49c68, 0xd6c08e, 0x9a8458], // loess
  [0x8a8070, 0x766e60, 0x9a9282, 0x6a6458], // till
  [0x9a9488, 0x847e74, 0xaaa498, 0x6e6860], // ash fall
  [0xd8b87a, 0xc6a466, 0xe4c890, 0xb08850], // dune sand
];
/** Red sandstone (P-040) and a red conglomerate: tints 1 and 3 of those rocks. */
const RED_SHADES = {
  [RockKind.Sandstone]: [0xb06a3a, 0xc4925c, 0x965532, 0xd6bc8e],
  [RockKind.Conglomerate]: [0x9a5a3c, 0xae7a58, 0x804630, 0xc8a888],
} as Record<number, readonly number[]>;

/**
 * Entries (vec4) per rock and tint in the table: the three shades as ratios to the rock's mean
 * (packages scale the unit's color by them), the accent, and the mean itself (intrusions).
 */
const SHADE_ENTRIES = 5;
const TINTS = 4;
/** The weights of the three shades in a rock's mean. */
const SHADE_WEIGHTS = [0.5, 0.2, 0.3] as const;
/** Where the table's parts start, in vec4 entries. */
export const PALETTE_ENTRIES = ROCK_KIND_COUNT * TINTS * SHADE_ENTRIES;
/** Domains the table holds (the strata word's codes for domains end below this). */
export const MAX_DOMAINS = STRATA_INTRUSION - 1;
export const DOMAINS_AT = PALETTE_ENTRIES;
/** Per domain its column's mean color. */
export const DOMAIN_MEANS_AT = DOMAINS_AT + MAX_DOMAINS;
/** Per unit two entries: (top, thickness, bed, rock · 4 + tint) and (color, striking). */
export const UNITS_AT = DOMAIN_MEANS_AT + MAX_DOMAINS;
export const UNIT_ENTRIES = 2;
/** Units the table holds; columns past it draw plain. */
export const MAX_UNITS = 4096;
export const TABLE_ENTRIES = UNITS_AT + MAX_UNITS * UNIT_ENTRIES;
/** The table's texture width (texels); its rows hold `TABLE_ENTRIES` in all, then the region. */
const TABLE_WIDTH = 1024;
const TABLE_ROWS = Math.ceil(TABLE_ENTRIES / TABLE_WIDTH);
/**
 * The domains' mean colors by direction (`regionTexels`) follow the table in the same texture,
 * since the ground's fragment stage has its sixteen sampled textures in use: texel (face, i, j)
 * at `REGION_AT` + (face · n + j) · n + i.
 */
export const REGION_AT = TABLE_ROWS * TABLE_WIDTH;
const REGION_ROWS = Math.ceil((6 * ROCK_PAINT_REGION ** 2) / TABLE_WIDTH);
/** A column holds at most this many units (the shader's loop). */
export const MAX_COLUMN_UNITS = 16;

/** The tuning the palette reads (the tools compare against WP-2.74's first values). */
export type PaletteTuning = Pick<
  typeof ROCK_PAINT,
  'saturation' | 'chroma' | 'lightness' | 'contrast'
>;

/** sRGB hex to linear, with the tuning's saturation and lightness, multiplied by `scale`. */
export function rockShade(
  hex: number,
  scale: readonly [number, number, number],
  p: PaletteTuning = ROCK_PAINT,
): [number, number, number] {
  const c = new Color().setHex(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, Math.min(1, hsl.s * p.saturation + p.chroma), hsl.l * p.lightness);
  return [c.r * scale[0], c.g * scale[1], c.b * scale[2]];
}

/** A tint's scale on the shades (value and a slight warm or cool cast) for rocks without a red row. */
const TINT_SCALE: readonly (readonly [number, number, number])[] = [
  [1, 1, 1],
  [1.02, 0.97, 0.9],
  [1.1, 1.1, 1.08],
  [0.86, 0.88, 0.92],
];

/**
 * A rock and tint's three shades (linear, spread by the tuning's contrast round their mean),
 * their weighted mean and the accent.
 */
export function rockShades(
  k: number,
  t: number,
  p: PaletteTuning = ROCK_PAINT,
): { shades: [number, number, number][]; mean: [number, number, number]; accent: number[] } {
  const red = RED_SHADES[k];
  const redRow = red !== undefined && (t === 1 || t === 3);
  const row = redRow ? red : ROCK_SHADES[k]!;
  // Red rows: tint 3 deeper; buff rows: tint 2 paler; others by TINT_SCALE.
  const scale = red
    ? t === 3
      ? ([0.82, 0.78, 0.76] as const)
      : t === 2
        ? ([1.08, 1.07, 1.06] as const)
        : ([1, 1, 1] as const)
    : TINT_SCALE[t]!;
  const raw = [0, 1, 2].map((e) => rockShade(row[e]!, scale, p));
  const avg = [0, 1, 2].map((c) => (raw[0]![c]! + raw[1]![c]! + raw[2]![c]!) / 3);
  const shades = raw.map(
    (v) =>
      v.map((x, c) => Math.max(0, avg[c]! + (x - avg[c]!) * p.contrast)) as [
        number,
        number,
        number,
      ],
  );
  const mean = [0, 1, 2].map((c) =>
    shades.reduce((s, sh, e) => s + sh[c]! * SHADE_WEIGHTS[e]!, 0),
  ) as [number, number, number];
  return { shades, mean, accent: rockShade(row[3]!, [1, 1, 1], p) };
}

/**
 * The palette part of the table: per rock and tint, the three shades as ratios to the rock's
 * mean, the accent and the mean (linear), with in the first entry's `w` whether the rock is
 * bedded (the paint's layered material).
 */
export function rockPalette(): Float32Array {
  const out = new Float32Array(PALETTE_ENTRIES * 4);
  for (let k = 0; k < ROCK_KIND_COUNT; k++)
    for (let t = 0; t < TINTS; t++) {
      const { shades, mean, accent } = rockShades(k, t);
      const o = (k * TINTS + t) * SHADE_ENTRIES * 4;
      for (let e = 0; e < 3; e++)
        out.set(
          shades[e]!.map((v, c) => v / Math.max(mean[c]!, 1e-4)),
          o + e * 4,
        );
      out.set(accent, o + 12);
      out.set(mean, o + 16);
      out[o + 3] = layered(k) ? 1 : 0;
    }
  return out;
}

/** Rocks the paint draws with its layered material: the bedded rocks and the stacked flows. */
function layered(k: number): boolean {
  return BEDDED.has(k) || k === RockKind.Basalt || k === RockKind.Tuff;
}

/** Units that stand out in a range (D-446): red beds, evaporite and basalt flows. */
export function striking(rock: number, tint: number): boolean {
  return (
    ((rock === RockKind.Sandstone || rock === RockKind.Conglomerate) && (tint & 1) === 1) ||
    rock === RockKind.Evaporite ||
    rock === RockKind.Basalt
  );
}

/**
 * Per column its mean color (linear: its units' rock means, weighted by how much of each lies
 * within `meanDepth` of the top) and per unit its color (pulled toward the mean by `unitKeep`).
 */
export function columnColors(r: GeologyRecord): {
  columnMean: Float32Array;
  unitColor: Float32Array;
} {
  const columnMean = new Float32Array(r.columnCount * 3);
  const unitColor = new Float32Array(r.unitRock.length * 3);
  const means = new Map<number, [number, number, number]>();
  const meanOf = (rock: number, tint: number) => {
    const key = rock * TINTS + (tint & 3);
    let m = means.get(key);
    if (!m) means.set(key, (m = rockShades(rock, tint & 3).mean));
    return m;
  };
  for (let c = 0; c < r.columnCount; c++) {
    const start = r.columnStart[c]!;
    const len = r.columnLength[c]!;
    let z = 0;
    let wSum = 0;
    const sum = [0, 0, 0];
    for (let q = 0; q < len && z < ROCK_PAINT.meanDepth; q++) {
      const u = start + q;
      const t = r.unitThickness[u]!;
      const last = t >= BASEMENT || q === len - 1;
      const w = last ? ROCK_PAINT.meanDepth - z : Math.min(t, ROCK_PAINT.meanDepth - z);
      const m = meanOf(r.unitRock[u]!, r.unitTint[u]!);
      for (let ch = 0; ch < 3; ch++) sum[ch]! += m[ch]! * w;
      wSum += w;
      z += last ? ROCK_PAINT.meanDepth : t;
    }
    for (let ch = 0; ch < 3; ch++) columnMean[c * 3 + ch] = wSum > 0 ? sum[ch]! / wSum : 0.1;
    for (let q = 0; q < len; q++) {
      const u = start + q;
      const m = meanOf(r.unitRock[u]!, r.unitTint[u]!);
      const keep = ROCK_PAINT.unitKeep[striking(r.unitRock[u]!, r.unitTint[u]!) ? 1 : 0];
      for (let ch = 0; ch < 3; ch++)
        unitColor[u * 3 + ch] = columnMean[c * 3 + ch]! + (m[ch]! - columnMean[c * 3 + ch]!) * keep;
    }
  }
  return { columnMean, unitColor };
}

/**
 * The table for a record (`TABLE_ENTRIES` vec4s): the palette; per domain its column's
 * (start, count) and its column's mean color; per unit (its top's depth below the column's top,
 * its thickness, its bed spacing, rock · 4 + tint) and (its color, 1 if striking). Domains past
 * `MAX_DOMAINS` and columns whose units pass `MAX_UNITS` are left out (count 0: plain rock).
 */
export function rockTable(r: GeologyRecord | null): Float32Array {
  const out = new Float32Array(TABLE_WIDTH * TABLE_ROWS * 4);
  out.set(rockPalette(), 0);
  if (!r) return out;
  const { columnMean, unitColor } = columnColors(r);
  for (let k = 0; k < Math.min(r.domainCount, MAX_DOMAINS); k++) {
    const c = r.domainColumn[k]!;
    const len = Math.min(r.columnLength[c]!, MAX_COLUMN_UNITS);
    if (r.columnStart[c]! + len > MAX_UNITS) continue;
    out[(DOMAINS_AT + k) * 4] = r.columnStart[c]!;
    out[(DOMAINS_AT + k) * 4 + 1] = len;
    out.set(columnMean.subarray(c * 3, c * 3 + 3), (DOMAIN_MEANS_AT + k) * 4);
  }
  for (let c = 0; c < r.columnCount; c++) {
    const start = r.columnStart[c]!;
    const len = Math.min(r.columnLength[c]!, MAX_COLUMN_UNITS);
    if (start + len > MAX_UNITS) continue;
    let z = 0;
    for (let q = 0; q < len; q++) {
      const u = start + q;
      const t = r.unitThickness[u]!;
      const basement = t >= BASEMENT || q === len - 1;
      const w = (UNITS_AT + u * UNIT_ENTRIES) * 4;
      out[w] = z;
      out[w + 1] = basement ? 1e9 : t;
      out[w + 2] = Math.max(0.5, r.unitBed[u]!);
      out[w + 3] = r.unitRock[u]! * TINTS + (r.unitTint[u]! & 3);
      out.set(unitColor.subarray(u * 3, u * 3 + 3), w + 4);
      out[w + 7] = striking(r.unitRock[u]!, r.unitTint[u]!) ? 1 : 0;
      z += basement ? 0 : t;
    }
  }
  return out;
}

/**
 * The domains' mean colors by direction (D-448): per texel of `size` per face edge, the mean
 * color of the column of the rock function's (warped) domain at its center (linear rgb and 1),
 * as `RockPaint` lays them after the table.
 */
export function regionTexels(r: GeologyRecord, size: number): Float32Array {
  const rocks = new RockFunction(r);
  const { columnMean } = columnColors(r);
  const out = new Float32Array(6 * size * size * 4);
  const d = new Vec3d();
  for (let f = 0; f < 6; f++)
    for (let j = 0; j < size; j++)
      for (let i = 0; i < size; i++) {
        cubeFaceUvToDirection(f as CubeFace, (i + 0.5) / size, (j + 0.5) / size, d);
        const k = rocks.domainAt(d);
        const c = r.domainColumn[k]!;
        const o = ((f * size + j) * size + i) * 4;
        out[o] = columnMean[c * 3]!;
        out[o + 1] = columnMean[c * 3 + 1]!;
        out[o + 2] = columnMean[c * 3 + 2]!;
        out[o + 3] = 1;
      }
  return out;
}

/** What `RockPaint.sample` reads at a pixel. */
export interface RockPaintInputs {
  /** The stratigraphic coordinate (m) and the rock code (flat). */
  strata: Node<'vec2'>;
  /** The pixel's change in s (m): its screen derivative's width, or a footprint off the fragment stage. */
  sWidth: F;
  /** The climate's moisture 0..1 and the landform's aridity 0..1. */
  moisture: F;
  aridity: F;
  /** The land's detail noise −1..1 (patches of the accent, the bands' wander along strike). */
  noise: F;
  /** How much of a face the rock is, 0..1 (bands only there; regolith elsewhere). */
  face: F;
  /** The pixel's point (planet-centered, m; float32 is fine at the noise's kilometers). */
  point: V3;
  /**
   * Where two rock codes meet (WP-2.88, D-450): the code across the contact and how far (0..1)
   * the color goes to the two codes' mean (`contactShare`); none away from a contact.
   */
  contact?: { other: F; share: F };
}

/** Value noise in [−1, 1] of cells `cell` m at `p` (not periodic; for kilometer scales). */
function valueNoise(p: V3, cell: number, offset: number): F {
  return smoothNoise(p.div(cell).add(offset) as V3);
}
/** Value noise of cell 1, −1 to 1. */
export function smoothNoise(q: V3): F {
  const i = floor(q);
  const f = fract(q);
  const u = f.mul(f).mul(f.mul(-2).add(3));
  const at = (dx: number, dy: number, dz: number) => latticeHashNode(i.add(vec3(dx, dy, dz)) as V3);
  const x0 = mix(mix(at(0, 0, 0), at(1, 0, 0), u.x), mix(at(0, 1, 0), at(1, 1, 0), u.x), u.y);
  const x1 = mix(mix(at(0, 0, 1), at(1, 0, 1), u.x), mix(at(0, 1, 1), at(1, 1, 1), u.x), u.y);
  return mix(x0, x1, u.z).mul(2).sub(1) as F;
}

/**
 * The band factor's CPU twin (the tools' banded-share measure, tests): the color a unit's bands
 * give at depth `within` below its top (meters, along s), relative to the unit's color, for the
 * band amplitude `amp` (face × lateral), without the pixel fade (a fine pixel), the strike noise
 * or the contacts. `ratios` are the rock's three shade ratios (palette entries 0..2).
 */
export function bandFactorCpu(
  within: number,
  bed: number,
  unitIndex: number,
  strikingUnit: boolean,
  ratios: readonly (readonly number[])[],
  amp: number,
): [number, number, number] {
  const P = ROCK_PAINT;
  const { pk, xw } = packageAt(within, bed, unitIndex);
  const i0 = Math.floor(xw);
  const fr = xw - i0;
  const factor = (pkIndex: number) => {
    const key = packageKey(pkIndex, unitIndex);
    const h = latticeHash(key, unitIndex, 11);
    const e = h < 0.45 ? 0 : h < 0.75 ? 2 : 1;
    const prom = latticeHash(key, unitIndex, 13) < P.prominent;
    const amount = prom ? P.packageShade[1] : strikingUnit ? P.strikingShade : P.packageShade[0];
    return ratios[e]!.map((r) => 1 + (r - 1) * amount);
  };
  const a = factor(i0);
  const b = factor(i0 + 1);
  const ew = Math.min(1, P.edge / pk);
  const t = smooth(1 - ew, 1, fr);
  const hb = latticeHash(Math.floor(within / bed), unitIndex, 29);
  const f = within / bed - Math.floor(within / bed);
  const foot = smooth(1 - P.bedFoot, 1 - P.bedFoot * 0.5, f);
  const bedShade = (1 + (hb * 2 - 1) * P.bedValue) * (1 + (P.footShade - 1) * foot);
  return [0, 1, 2].map((c) => {
    const pkF = a[c]! + (b[c]! - a[c]!) * t;
    return (1 + (pkF - 1) * amp) * (1 + (bedShade - 1) * amp);
  }) as [number, number, number];
}

/**
 * Where a depth falls among its unit's packages (CPU): the package's nominal thickness and the
 * warped coordinate, whose whole part numbers the package (`bandFactorCpu`, the shader alike).
 */
export function packageAt(
  within: number,
  bed: number,
  unitIndex: number,
): { pk: number; xw: number } {
  const P = ROCK_PAINT;
  const pk = Math.min(P.package[1], Math.max(P.package[0], bed * P.packageBeds));
  const x = within / pk;
  return { pk, xw: x + P.packageWarp * vn1(x * P.packageWarpFreq, unitIndex) };
}

/** The package whose shade a package takes: a share `merge` take the one above's (CPU). */
export function packageKey(pkIndex: number, unitIndex: number): number {
  return pkIndex - (latticeHash(pkIndex, unitIndex, 5) < ROCK_PAINT.merge ? 1 : 0);
}

/** One-dimensional value noise in [−1, 1] along x for a unit (the packages' warp). */
function vn1(x: number, unit: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  const a = latticeHash(i, unit, 7);
  const b = latticeHash(i + 1, unit, 7);
  return (a + (b - a) * u) * 2 - 1;
}

function smooth(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

export class RockPaint {
  /** 1 paints rock by the record, 0 the old gray (`OFF=rockPaint`). */
  readonly enabled = uniform(1);
  /** 1 bands units into packages and beds, 0 the units' colors alone (`OFF=banding`). */
  readonly banding = uniform(1);
  /**
   * The table (`rockTable`) as a float texture read by `textureLoad`: the ground's fragment stage
   * has its eight storage buffers in use.
   */
  readonly table: DataTexture;
  /** 1 where a record fills the region (`regionTexels`, after the table). */
  private readonly hasRegion = uniform(0);
  private readonly data: Float32Array;

  constructor() {
    this.data = new Float32Array(TABLE_WIDTH * (TABLE_ROWS + REGION_ROWS) * 4);
    this.data.set(rockTable(null));
    this.table = new DataTexture(
      this.data,
      TABLE_WIDTH,
      TABLE_ROWS + REGION_ROWS,
      RGBAFormat,
      FloatType,
    );
    this.table.magFilter = NearestFilter;
    this.table.minFilter = NearestFilter;
    this.table.generateMipmaps = false;
    this.table.needsUpdate = true;
  }

  /** Fills the table and the region texture from a world's record (null: none, every rock plain). */
  setRecord(r: GeologyRecord | null): void {
    this.data.set(rockTable(r));
    this.hasRegion.value = r ? 1 : 0;
    if (r) this.data.set(regionTexels(r, ROCK_PAINT.region.size), REGION_AT * 4);
    this.table.needsUpdate = true;
  }

  dispose(): void {
    this.table.dispose();
  }

  /**
   * The rock kind (`RockKind`) at a pixel, as `sample` finds its unit (the column's unit at the
   * depth −s moved by the detail noise, or an intrusion's rock); −1 where the record knows none.
   * For the rock threshold by rock (WP-2.95b, D-591).
   */
  kindAt(strata: Node<'vec2'>, noise: F): F {
    const P = ROCK_PAINT;
    const entry = (k: Node<'int'>) =>
      textureLoad(this.table, ivec2(k.mod(TABLE_WIDTH), k.div(TABLE_WIDTH))) as unknown as V4;
    const kind = float(-1).toVar();
    const code = floor(strata.y.add(0.5)).toVar();
    If(code.greaterThan(0.5).and(this.enabled.greaterThan(0.5)), () => {
      If(code.greaterThanEqual(STRATA_INTRUSION), () => {
        kind.assign(code.sub(STRATA_INTRUSION));
      }).Else(() => {
        const domain = int(code).sub(1).toVar();
        const col = entry(domain.add(DOMAINS_AT)).toVar();
        const start = int(col.x).toVar();
        const count = int(col.y).toVar();
        If(count.greaterThan(0), () => {
          const z = strata.x.negate().add(noise.mul(P.strike)).toVar();
          const q = int(0).toVar();
          Loop(MAX_COLUMN_UNITS, ({ i: k }) => {
            If(int(k).greaterThanEqual(count.sub(1)), () => {
              Break();
            });
            const u = entry(start.add(k).mul(UNIT_ENTRIES).add(UNITS_AT));
            If(z.lessThan(u.x.add(u.y)), () => {
              Break();
            });
            q.assign(int(k).add(1));
          });
          const u = entry(start.add(q).mul(UNIT_ENTRIES).add(UNITS_AT));
          kind.assign(floor(u.w.div(TINTS)));
        });
      });
    });
    return kind as unknown as F;
  }

  /**
   * The rubble a wall sheds (WP-2.15a's talus fans), for the vertex stage: the color of unit `unit`
   * of code `code`'s column, unbanded and spread from the column's mean on dry land as the wall's
   * (`sample`), or an intrusion's rock; `plain` where the record knows none.
   */
  rubble(code: F, unit: F, aridity: F, plain: V3): V3 {
    const P = ROCK_PAINT;
    const entry = (k: Node<'int'>) =>
      textureLoad(this.table, ivec2(k.mod(TABLE_WIDTH), k.div(TABLE_WIDTH))) as unknown as V4;
    const c = floor(code.add(0.5));
    const domain = int(clamp(c, 1, MAX_DOMAINS)).sub(1);
    const column = entry(domain.add(DOMAINS_AT) as unknown as Node<'int'>);
    const mean = entry(domain.add(DOMAIN_MEANS_AT) as unknown as Node<'int'>).xyz;
    const look = entry(
      int(column.x.add(unit)).mul(UNIT_ENTRIES).add(UNITS_AT).add(1) as unknown as Node<'int'>,
    );
    const keep = mix(float(P.unitKeep[0]), float(P.unitKeep[1]), step(0.5, look.w));
    const dry = smoothstep(0.35, 0.8, aridity).mul(P.arid.share);
    const spread = keep.add(float(1).sub(keep).mul(dry)).div(keep);
    const bed = max(mean.add(look.xyz.sub(mean).mul(spread)), vec3(0));
    const massive = entry(
      int(max(c.sub(STRATA_INTRUSION), 0))
        .mul(TINTS * SHADE_ENTRIES)
        .add(4) as unknown as Node<'int'>,
    ).xyz;
    const intrusion = c.greaterThanEqual(STRATA_INTRUSION);
    const known = c
      .greaterThan(0.5)
      .and(this.enabled.greaterThan(0.5))
      .and(intrusion.or(column.y.greaterThan(0)));
    return select(known, select(intrusion, massive, bed), plain) as unknown as V3;
  }

  /**
   * The rock's albedo (linear) at a pixel, whether it is layered (0..1: the paint's material),
   * and whether the record knows it (0 where the code is none; the caller keeps its own there).
   */
  sample(i: RockPaintInputs): { color: V3; layered: F; known: F } {
    const P = ROCK_PAINT;
    const entry = (k: Node<'int'>) =>
      textureLoad(this.table, ivec2(k.mod(TABLE_WIDTH), k.div(TABLE_WIDTH))) as unknown as V4;
    const color = vec3(...P.plain).toVar();
    const layeredOut = float(0).toVar();
    const known = float(0).toVar();
    const code = floor(i.strata.y.add(0.5)).toVar();
    const sw = max(i.sWidth, 1e-4).toVar();
    // The palette's entry e of a rock · 4 + tint.
    const pal = (rt: F | Node<'int'>, e: number | Node<'int'>) =>
      entry(
        int(rt)
          .mul(SHADE_ENTRIES)
          .add(e as Node<'int'>),
      ) as unknown as V4;
    // A band of width w (m) fades to its mean below about two pixels.
    const vis = (w: F) => smoothstep(P.fade[1], P.fade[0], sw.div(w)) as unknown as F;
    If(code.greaterThan(0.5).and(this.enabled.greaterThan(0.5)), () => {
      If(code.greaterThanEqual(STRATA_INTRUSION), () => {
        // An intrusion: its rock, massive, its first tint.
        const p = pal(code.sub(STRATA_INTRUSION).mul(TINTS) as F, 4);
        color.assign(p.xyz);
        layeredOut.assign(pal(code.sub(STRATA_INTRUSION).mul(TINTS) as F, 0).w);
        known.assign(1);
      }).Else(() => {
        const domain = int(code).sub(1).toVar();
        const col = entry(domain.add(DOMAINS_AT)).toVar();
        const start = int(col.x).toVar();
        const count = int(col.y).toVar();
        If(count.greaterThan(0), () => {
          const colMean = entry(domain.add(DOMAIN_MEANS_AT)).xyz.toVar();
          // The bands' wander along strike: s moved by the detail noise.
          const z = i.strata.x.negate().add(i.noise.mul(P.strike)).toVar();
          // The unit holding depth z (above the column's top: its first unit).
          const q = int(0).toVar();
          Loop(MAX_COLUMN_UNITS, ({ i: k }) => {
            If(int(k).greaterThanEqual(count.sub(1)), () => {
              Break();
            });
            const u = entry(start.add(k).mul(UNIT_ENTRIES).add(UNITS_AT));
            If(z.lessThan(u.x.add(u.y)), () => {
              Break();
            });
            q.assign(int(k).add(1));
          });
          const unitIndex = start.add(q).toVar();
          const at = unitIndex.mul(UNIT_ENTRIES).add(UNITS_AT).toVar();
          const u = entry(at).toVar();
          const look = entry(at.add(1)).toVar();
          const top = u.x;
          const thick = u.y;
          const bed = u.z;
          const rt = u.w as F;
          const within = max(z.sub(top), 0).toVar();
          // The bands' strength: faces only, faded in and out along strike.
          const n1 = valueNoise(i.point, P.lateral.cell, 0).toVar();
          // Dry land: thin regolith and no lichen, its strata plain to see (D-446): the units keep
          // more of their own colors and the bands fade along strike less.
          const dry = smoothstep(0.35, 0.8, i.aridity).mul(P.arid.share).toVar();
          const lateral = max(
            max(
              smoothstep(P.lateral.from, P.lateral.to, n1.mul(0.7).add(i.noise.mul(0.3))),
              P.lateral.floor,
            ),
            dry.mul(P.arid.lateral),
          );
          // A unit's color spread from the column's mean by the dry land's share: its kept share
          // keep (striking or plain) becomes keep + (1 − keep) · dry.
          const spread = (c: V3, strikingUnit: F) => {
            const keep = select(
              strikingUnit.greaterThan(0.5),
              float(P.unitKeep[1]),
              float(P.unitKeep[0]),
            );
            return max(
              colMean.add(c.sub(colMean).mul(keep.add(float(1).sub(keep).mul(dry)).div(keep))),
              vec3(0),
            ) as unknown as V3;
          };
          const amp = i.face
            .mul(lateral)
            .mul(mix(float(1), float(P.humid.bands), smoothstep(0.35, 0.8, i.moisture)))
            .mul(this.banding)
            .toVar();
          // Packages: the coordinate warped by a noise along s, so their thickness varies.
          const pk = clamp(bed.mul(P.packageBeds), P.package[0], P.package[1]).toVar();
          const x = within.div(pk);
          const xi = floor(x.mul(P.packageWarpFreq));
          const xf = fract(x.mul(P.packageWarpFreq));
          const wv = mix(
            latticeHashNode(vec3(xi, float(unitIndex), 7) as V3),
            latticeHashNode(vec3(xi.add(1), float(unitIndex), 7) as V3),
            xf.mul(xf).mul(xf.mul(-2).add(3)),
          )
            .mul(2)
            .sub(1);
          const xw = x.add(wv.mul(P.packageWarp)).toVar();
          const i0 = floor(xw).toVar();
          const fr = fract(xw);
          const factor = (pkIndex: F) => {
            // A share of packages take the shade of the one above: thicker packages.
            const key = pkIndex.sub(
              select(
                latticeHashNode(vec3(pkIndex, float(unitIndex), 5) as V3).lessThan(P.merge),
                float(1),
                float(0),
              ),
            );
            const h = latticeHashNode(vec3(key, float(unitIndex), 11) as V3);
            const e = select(h.lessThan(0.45), int(0), select(h.lessThan(0.75), int(2), int(1)));
            const prom = latticeHashNode(vec3(key, float(unitIndex), 13) as V3).lessThan(
              P.prominent,
            );
            const amount = select(
              prom,
              float(P.packageShade[1]),
              select(look.w.greaterThan(0.5), float(P.strikingShade), float(P.packageShade[0])),
            );
            return mix(vec3(1), pal(rt, e).xyz, amount);
          };
          const ew = min(sw.mul(1.5).add(P.edge).div(pk), 1);
          const pkF = mix(
            factor(i0 as F),
            factor(i0.add(1) as F),
            smoothstep(float(1).sub(ew), 1, fr),
          );
          const band = look.xyz.mul(mix(vec3(1), pkF, vis(pk).mul(amp))).toVar();
          // Beds: a value by hash and a darker foot (z grows downward: the bed's foot at f → 1).
          const xb = within.div(bed);
          const hb = latticeHashNode(vec3(floor(xb), float(unitIndex), 29) as V3);
          const f = fract(xb);
          const foot = smoothstep(1 - P.bedFoot, 1 - P.bedFoot * 0.5, f);
          const bedShade = hb
            .mul(2)
            .sub(1)
            .mul(P.bedValue)
            .add(1)
            .mul(mix(float(1), float(P.footShade), foot));
          band.mulAssign(mix(float(1), bedShade, vis(bed).mul(amp)));
          // Off the faces, regolith: the unit's color toward the column's mean.
          band.assign(
            mix(colMean, spread(band, look.w), mix(float(1 - P.regolith), float(1), i.face)),
          );
          // The contact nearest, blended over a few meters or the pixel's change in s with the
          // unit beyond it.
          const toTop = within;
          const toFoot = top.add(thick).sub(z);
          const upward = toTop.lessThan(toFoot).and(q.greaterThan(0));
          const downward = toTop.greaterThanEqual(toFoot).and(q.lessThan(count.sub(1)));
          If(upward.or(downward), () => {
            const other = entry(
              at.add(select(upward, int(-UNIT_ENTRIES), int(UNIT_ENTRIES))).add(1),
            );
            const otherColor = mix(
              colMean,
              spread(other.xyz, other.w),
              mix(float(1 - P.regolith), float(1), i.face),
            );
            const d = min(toTop, toFoot);
            band.assign(
              mix(
                otherColor,
                band,
                smoothstep(0, max(sw.mul(1.5), P.edge), d)
                  .mul(0.5)
                  .add(0.5),
              ),
            );
          });
          // The domains' blend (D-448): this column's mean over the region's, read through a
          // lookup moved by noise, so two domains' colors meet along a ragged blend.
          If(this.hasRegion.greaterThan(0.5), () => {
            const n2 = valueNoise(i.point, P.region.cell, 17.3);
            const moved = i.point.add(vec3(n1, n2, n1.sub(n2).mul(0.7)).mul(P.region.jitter));
            const { face, uv } = cubeFaceUv(moved as V3);
            // Bilinear between texel centers, clamped at the face's edges (as `sampleFine`).
            const n = P.region.size;
            const xy = clamp(uv.mul(n).sub(0.5), 0, n - 1);
            const corner = clamp(floor(xy), 0, n - 2);
            const fxy = clamp(xy.sub(corner), 0, 1);
            const texel = (dx: number, dy: number) =>
              entry(
                int(face)
                  .mul(n)
                  .add(int(corner.y).add(dy))
                  .mul(n)
                  .add(int(corner.x).add(dx))
                  .add(REGION_AT),
              ).xyz;
            const region = mix(
              mix(texel(0, 0), texel(1, 0), fxy.x),
              mix(texel(0, 1), texel(1, 1), fxy.x),
              fxy.y,
            );
            const ratio = mix(
              vec3(1),
              clamp(region.div(max(colMean, vec3(1e-3))), 0.4, 2.5),
              P.region.strength,
            );
            band.mulAssign(ratio);
          });
          color.assign(band);
          layeredOut.assign(pal(rt, 0).w);
          known.assign(1);
          // The accent in patches: more in dry land (varnish, rust).
          const accent = pal(rt, 3).xyz;
          const share = mix(float(P.accent[0]), float(P.accent[1]), i.aridity).mul(
            smoothstep(0.1, 0.6, i.noise.mul(-1)),
          );
          color.assign(mix(color, accent, share));
        });
      });
      // A contact between two codes (WP-2.88, D-450): both sides go to the two columns' mean
      // color at the line, so the colors meet in a blend wherever the line runs.
      const contact = i.contact;
      if (contact) {
        If(contact.share.greaterThan(1e-3).and(known.greaterThan(0.5)), () => {
          const meanOf = (c: F) => {
            const m = vec3(...P.plain).toVar();
            If(c.greaterThanEqual(STRATA_INTRUSION), () => {
              m.assign(pal(c.sub(STRATA_INTRUSION).mul(TINTS) as F, 4).xyz);
            }).ElseIf(c.greaterThan(0.5), () => {
              m.assign(entry(int(c).sub(1).add(DOMAIN_MEANS_AT)).xyz);
            });
            return m;
          };
          const other = floor(contact.other.add(0.5)) as F;
          color.assign(
            mix(
              color,
              meanOf(code as F)
                .add(meanOf(other))
                .mul(0.5),
              contact.share.min(1),
            ),
          );
        });
      }
      // Weathering: humid rock duller, darker and lichen-tinted.
      const humid = smoothstep(0.35, 0.8, i.moisture).toVar();
      const gray = dot(color, vec3(0.2126, 0.7152, 0.0722));
      const H = P.humid;
      color.assign(
        mix(color, vec3(gray), humid.mul(H.dull))
          .mul(mix(float(1), float(H.dark), humid))
          .mul(mix(vec3(1), vec3(...H.lichen), humid)),
      );
    });
    return {
      color: color as unknown as V3,
      layered: layeredOut as unknown as F,
      known: known as unknown as F,
    };
  }
}
