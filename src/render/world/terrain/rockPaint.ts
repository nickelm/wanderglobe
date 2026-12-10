/**
 * Rock in the paint (P-040, WP-2.74): the color of bare rock from the geological record, per
 * pixel, banded along the beds.
 *
 * Every vertex carries the strata word the tile kernel writes (tileSynth.ts, `encodeStrata`;
 * D-419): the stratigraphic coordinate s, the ground's height over the bed plane through its
 * column's top before the layered rock's remap, at the drawn surface, and the rock code (the
 * domain, whose column the table names, or an intrusion's rock). s is smooth along the ground
 * and the code flat per triangle, so a pixel finds its unit in its column (`RockPaint.table`) at
 * the depth z = −s, and within it its bed. The remap lowers the ground by a function of z alone,
 * so every surface of constant s is a plane parallel to the bed plane; between the samples a
 * vertex reads s by its height over the bed plane (tileMesh.ts, `strataAt`, D-436), so the bands
 * on a cliff follow the dip, bend round a fold and run on across a gully, and a hogback's flank
 * shows the stripes of the scarp across the valley (P-040's dip check).
 *
 * **Colors** (`ROCK_SHADES`, P-040's table): each rock three shades and an accent; a unit's
 * tint (0..3, `GeologyRecord.unitTint`) picks a variant within the family, buff to deep red for
 * sandstone and conglomerate, lighter, darker, warmer or cooler for the rest. Saturation is
 * raised by `ROCK_PAINT.saturation` (D-406: spectacular over realistic). Within a unit:
 *
 * - **packages**: runs of beds `ROCK_PAINT.package` thick take one of the unit's three shades by
 *   hash, the banding seen from kilometers off;
 * - **beds**: each bed a little lighter or darker by hash, its foot recessed and darker, the
 *   ledges' look near the camera;
 * - **contacts**: crisp, blended over a pixel's change in s.
 *
 * Each band fades to its mean where it spans fewer than about two pixels (`fade`, by the
 * screen derivative of s), so nothing shimmers and the paint's own fade (`PAINT_RANGE`) meets
 * no seam: the bands do not depend on it.
 *
 * **Weathering** (P-040's weathered tint): humid rock duller and darker with a lichen tint; dry
 * rock takes its accent in patches (desert varnish on sandstone, rust on quartzite and basalt).
 *
 * The rock code 0 (the sea floor's domains, generator 17's kernel, no record) keeps the old gray.
 * `enabled` 0 (`OFF=rockPaint`) draws every rock that gray; `banding` 0 (`OFF=banding`) draws
 * each unit in its first shade.
 */
import { Color, DataTexture, FloatType, NearestFilter, RGBAFormat } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  clamp,
  float,
  floor,
  fract,
  If,
  int,
  Loop,
  Break,
  max,
  min,
  mix,
  select,
  smoothstep,
  textureLoad,
  ivec2,
  uniform,
  vec3,
  dot,
} from 'three/tsl';
import { latticeHashNode } from '../../common/latticeHash';
import { BASEMENT } from '../../../world/geology/record';
import type { GeologyRecord } from '../../../world/geology/record';
import { BEDDED, ROCK_KIND_COUNT, RockKind } from '../../../world/geology/rocks';
import { STRATA_INTRUSION } from '../../../world/gpu/tileSynth';

type F = Node<'float'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

/** Tuning, chosen for look. Lengths in meters. */
export const ROCK_PAINT = {
  /** Saturation's factor on P-040's shades (HSV), for colored ranges (D-406). */
  saturation: 1.5,
  /** Saturation added on top (HSL), so near-gray rock takes its hue too, and lightness's factor. */
  chroma: 0.06,
  lightness: 0.84,
  /** The three shades' spread round their mean, times this (bolder bands than P-040's table). */
  contrast: 1.8,
  /** A package of beds, one shade: this many beds, at least and at most these meters. */
  packageBeds: 5,
  package: [12, 45] as [number, number],
  /** A bed's value by hash: ± this share. */
  bedValue: 0.09,
  /** The share of a bed (from its foot) recessed and darker, and how much darker. */
  bedFoot: 0.18,
  footShade: 0.8,
  /** A band fades to its mean between these widths in pixels of s per band. */
  fade: [0.25, 0.5] as [number, number],
  /** Humid rock: how much duller, darker and lichen-tinted at full moisture. */
  humid: { dull: 0.35, dark: 0.85, lichen: [0.93, 1.0, 0.9] as [number, number, number] },
  /** The accent in patches: its share in a wet climate and in a dry one (varnish, rust). */
  accent: [0.12, 0.32] as [number, number],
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

/** Entries (vec4) per rock and tint in the table: three shades and the accent. */
const SHADE_ENTRIES = 4;
const TINTS = 4;
/** Where the table's parts start, in vec4 entries. */
export const PALETTE_ENTRIES = ROCK_KIND_COUNT * TINTS * SHADE_ENTRIES;
/** Domains the table holds (the strata word's codes for domains end below this). */
export const MAX_DOMAINS = STRATA_INTRUSION - 1;
export const DOMAINS_AT = PALETTE_ENTRIES;
export const UNITS_AT = DOMAINS_AT + MAX_DOMAINS;
/** Units the table holds; columns past it draw plain. */
export const MAX_UNITS = 4096;
export const TABLE_ENTRIES = UNITS_AT + MAX_UNITS;
/** The table's texture width (texels); its rows hold `TABLE_ENTRIES` in all. */
const TABLE_WIDTH = 1024;
const TABLE_ROWS = Math.ceil(TABLE_ENTRIES / TABLE_WIDTH);
/** A column holds at most this many units (the shader's loop). */
export const MAX_COLUMN_UNITS = 16;

/** sRGB hex to linear, saturated by `ROCK_PAINT.saturation` and multiplied by `scale`. */
function shade(hex: number, scale: readonly [number, number, number]): [number, number, number] {
  const c = new Color().setHex(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(
    hsl.h,
    Math.min(1, hsl.s * ROCK_PAINT.saturation + ROCK_PAINT.chroma),
    hsl.l * ROCK_PAINT.lightness,
  );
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
 * The palette part of the table: per rock and tint, the three shades and the accent, linear,
 * with in `w` whether the rock is bedded (the paint's layered material) for the first entry.
 */
export function rockPalette(): Float32Array {
  const out = new Float32Array(PALETTE_ENTRIES * 4);
  for (let k = 0; k < ROCK_KIND_COUNT; k++) {
    const red = RED_SHADES[k];
    for (let t = 0; t < TINTS; t++) {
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
      const shades = [0, 1, 2].map((e) => shade(row[e]!, scale));
      const mean = [0, 1, 2].map((c) => (shades[0]![c]! + shades[1]![c]! + shades[2]![c]!) / 3);
      for (let e = 0; e < SHADE_ENTRIES; e++) {
        const o = ((k * TINTS + t) * SHADE_ENTRIES + e) * 4;
        if (e === 3) out.set(shade(row[3]!, [1, 1, 1]), o);
        else
          out.set(
            shades[e]!.map((v, c) => Math.max(0, mean[c]! + (v - mean[c]!) * ROCK_PAINT.contrast)),
            o,
          );
        out[o + 3] = e === 0 ? (layered(k) ? 1 : 0) : 0;
      }
    }
  }
  return out;
}

/** Rocks the paint draws with its layered material: the bedded rocks and the stacked flows. */
function layered(k: number): boolean {
  return BEDDED.has(k) || k === RockKind.Basalt || k === RockKind.Tuff;
}

/**
 * The table for a record (`TABLE_ENTRIES` vec4s): the palette, then per domain its column's
 * (start, count), then per unit (its top's depth below the column's top, its thickness, its bed
 * spacing, rock · 4 + tint). Domains past `MAX_DOMAINS` and columns whose units pass
 * `MAX_UNITS` are left out (their count 0: plain rock).
 */
export function rockTable(r: GeologyRecord | null): Float32Array {
  const out = new Float32Array(TABLE_WIDTH * TABLE_ROWS * 4);
  out.set(rockPalette(), 0);
  if (!r) return out;
  for (let k = 0; k < Math.min(r.domainCount, MAX_DOMAINS); k++) {
    const c = r.domainColumn[k]!;
    const len = Math.min(r.columnLength[c]!, MAX_COLUMN_UNITS);
    if (r.columnStart[c]! + len > MAX_UNITS) continue;
    out[(DOMAINS_AT + k) * 4] = r.columnStart[c]!;
    out[(DOMAINS_AT + k) * 4 + 1] = len;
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
      const w = (UNITS_AT + u) * 4;
      out[w] = z;
      out[w + 1] = basement ? 1e9 : t;
      out[w + 2] = Math.max(0.5, r.unitBed[u]!);
      out[w + 3] = r.unitRock[u]! * TINTS + (r.unitTint[u]! & 3);
      z += basement ? 0 : t;
    }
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
  /** The land's detail noise −1..1 (patches of the accent). */
  noise: F;
}

export class RockPaint {
  /** 1 paints rock by the record, 0 the old gray (`OFF=rockPaint`). */
  readonly enabled = uniform(1);
  /** 1 bands units into packages and beds, 0 one shade per unit (`OFF=banding`). */
  readonly banding = uniform(1);
  /**
   * The table (`rockTable`) as a float texture read by `textureLoad`: the ground's fragment stage
   * has its eight storage buffers in use.
   */
  readonly table: DataTexture;
  private readonly data: Float32Array;

  constructor() {
    this.data = rockTable(null);
    this.table = new DataTexture(this.data, TABLE_WIDTH, TABLE_ROWS, RGBAFormat, FloatType);
    this.table.magFilter = NearestFilter;
    this.table.minFilter = NearestFilter;
    this.table.generateMipmaps = false;
    this.table.needsUpdate = true;
  }

  /** Fills the table from a world's record (null: none, every rock plain). */
  setRecord(r: GeologyRecord | null): void {
    this.data.set(rockTable(r));
    this.table.needsUpdate = true;
  }

  dispose(): void {
    this.table.dispose();
  }

  /**
   * The rock's albedo (linear) at a pixel, whether it is layered (0..1: the paint's material),
   * and whether the record knows it (0 where the code is none; the caller keeps its own there).
   */
  sample(i: RockPaintInputs): { color: V3; layered: F; known: F } {
    const entry = (k: Node<'int'>) =>
      textureLoad(this.table, ivec2(k.mod(TABLE_WIDTH), k.div(TABLE_WIDTH))) as unknown as V4;
    const color = vec3(...ROCK_PAINT.plain).toVar();
    const layeredOut = float(0).toVar();
    const known = float(0).toVar();
    const code = floor(i.strata.y.add(0.5)).toVar();
    const z = i.strata.x.negate().toVar();
    const sw = max(i.sWidth, 1e-4).toVar();
    // The palette's entry of a rock · 4 + tint, shade e.
    const pal = (rt: F, e: number) => entry(int(rt).mul(SHADE_ENTRIES).add(e)) as unknown as V4;
    // A band of width w (m) fades to its mean below about two pixels.
    const vis = (w: F) =>
      smoothstep(ROCK_PAINT.fade[1], ROCK_PAINT.fade[0], sw.div(w)) as unknown as F;
    If(code.greaterThan(0.5).and(this.enabled.greaterThan(0.5)), () => {
      If(code.greaterThanEqual(STRATA_INTRUSION), () => {
        // An intrusion: its rock, massive, its first tint.
        const rt = code.sub(STRATA_INTRUSION).mul(TINTS);
        const p = pal(rt as F, 0);
        color.assign(p.xyz);
        layeredOut.assign(p.w);
        known.assign(1);
      }).Else(() => {
        const col = entry(int(code).sub(1).add(DOMAINS_AT)).toVar();
        const start = int(col.x).toVar();
        const count = int(col.y).toVar();
        If(count.greaterThan(0), () => {
          // The unit holding depth z (above the column's top: its first unit).
          const q = int(0).toVar();
          Loop(MAX_COLUMN_UNITS, ({ i: k }) => {
            If(int(k).greaterThanEqual(count.sub(1)), () => {
              Break();
            });
            const u = entry(start.add(k).add(UNITS_AT));
            If(z.lessThan(u.x.add(u.y)), () => {
              Break();
            });
            q.assign(int(k).add(1));
          });
          const u = entry(start.add(q).add(UNITS_AT)).toVar();
          const top = u.x;
          const thick = u.y;
          const bed = u.z;
          const rt = u.w as F;
          const within = max(z.sub(top), 0).toVar();
          const s1 = pal(rt, 0).toVar();
          const s2 = pal(rt, 1).xyz.toVar();
          const s3 = pal(rt, 2).xyz.toVar();
          const unitMean = s1.xyz.mul(0.5).add(s2.mul(0.2)).add(s3.mul(0.3)).toVar();
          // Packages: runs of beds in one of the three shades.
          const pk = clamp(
            bed.mul(ROCK_PAINT.packageBeds),
            ROCK_PAINT.package[0],
            ROCK_PAINT.package[1],
          ).toVar();
          const unitIndex = start.add(q);
          const hp = latticeHashNode(vec3(floor(within.div(pk)), float(unitIndex), 11) as V3);
          const pkShade = select(
            hp.lessThan(0.45),
            s1.xyz,
            select(hp.lessThan(0.75), s3, s2),
          ) as unknown as V3;
          const band = mix(unitMean, pkShade, vis(pk).mul(this.banding)).toVar();
          // Beds: a value by hash and a darker foot (z grows downward: the bed's foot at f → 1).
          const x = within.div(bed);
          const hb = latticeHashNode(vec3(floor(x), float(unitIndex), 29) as V3);
          const f = fract(x);
          const foot = smoothstep(1 - ROCK_PAINT.bedFoot, 1 - ROCK_PAINT.bedFoot * 0.5, f);
          const bedShade = hb
            .mul(2)
            .sub(1)
            .mul(ROCK_PAINT.bedValue)
            .add(1)
            .mul(mix(float(1), float(ROCK_PAINT.footShade), foot));
          band.mulAssign(mix(float(1), bedShade, vis(bed).mul(this.banding)));
          // The contact nearest, blended over the pixel's change in s with the unit beyond it.
          const toTop = within;
          const toFoot = top.add(thick).sub(z);
          const upward = toTop.lessThan(toFoot).and(q.greaterThan(0));
          const downward = toTop.greaterThanEqual(toFoot).and(q.lessThan(count.sub(1)));
          If(upward.or(downward), () => {
            const other = entry(
              start
                .add(q)
                .add(select(upward, int(-1), int(1)))
                .add(UNITS_AT),
            );
            const o = other.w as F;
            const otherMean = pal(o, 0)
              .xyz.mul(0.5)
              .add(pal(o, 1).xyz.mul(0.2))
              .add(pal(o, 2).xyz.mul(0.3));
            const d = min(toTop, toFoot);
            band.assign(mix(otherMean, band, smoothstep(0, sw.mul(1.5), d).mul(0.5).add(0.5)));
          });
          color.assign(band);
          layeredOut.assign(s1.w);
          known.assign(1);
          // The accent in patches: more in dry land (varnish, rust).
          const accent = pal(rt, 3).xyz;
          const share = mix(
            float(ROCK_PAINT.accent[0]),
            float(ROCK_PAINT.accent[1]),
            i.aridity,
          ).mul(smoothstep(0.1, 0.6, i.noise.mul(-1)));
          color.assign(mix(color, accent, share));
        });
      });
      // Weathering: humid rock duller, darker and lichen-tinted.
      const humid = smoothstep(0.35, 0.8, i.moisture).toVar();
      const gray = dot(color, vec3(0.2126, 0.7152, 0.0722));
      const H = ROCK_PAINT.humid;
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
