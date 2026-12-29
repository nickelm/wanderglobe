/**
 * Layered rock in the tile kernel (P-040, WP-2.71): the stratigraphic remap, which reshapes the
 * ground's existing relief into benches and scarps where its beds differ in hardness, and the
 * rock function on the GPU that it reads.
 *
 * **The remap.** At a sample of the ground at height h the rock function gives the bed plane P
 * through the column's top (datum, structure, dip and folds) and so the depth z = P − h below the
 * column's top; the column's units lie at fixed depths. The remap lowers the ground by L(z), a
 * function of the depth alone, and never raises it:
 *
 *   h' = h − k · L(P − h)        with 0 ≤ L and dL/dh ≤ `footSlope` < 1,
 *
 * so h' is a monotone function of h at every direction: it moves no ground above where it was,
 * makes no new summit, and keeps the order of heights (no overhangs, D-406). Where the ground
 * crosses a hard unit over a softer one (a cap) the cap's height range is lowered from 0 at its
 * top to `capL` at its foot, so the ground through it steepens by 1 + capL / t (a riser), and the
 * soft unit below pays for it: its lowering rises from 0 at its own foot, at almost the ground's
 * own rate at first (a bench: the soft rock stripped back onto the unit below) and slower toward
 * the cap (a concave footslope). Where a unit lies softer than the unit under it and no cap
 * stands above it, its lowest part is stripped onto the harder unit as a bench, the slope above
 * it a little steeper. Within a unit whose beds hold ledges (sandstone, limestone, basalt flows)
 * each bed is stepped the same way, a bench at its foot and a riser at its top. Every lowering is
 * zero at the contacts that bound it, so L is continuous in z.
 *
 * Which landform results follows from the dip of the beds and the relief that is there: on flat
 * beds a cap's riser runs round the hills it crowns (mesas, buttes, a plateau's rim), on gentle
 * dips it faces up-dip with the cap's top as the back (cuestas), on steep dips the hard bed
 * stands between two lowered soft bands (hogbacks). Nothing is added in chosen places (D-415).
 *
 * The lowering of each cap is bounded by the soft unit below it (`footShare` of its thickness),
 * by the steepest face the cap's rock holds (`gainMax` at P-040's face angle of 85°) and by
 * `maxLower`; it scales with the contrast in erodibility between the two units (K over the unit's
 * hardness, as the erosion reads it, D-402). The beds' own ledges stand only where the beds lie
 * nearly flat (`bedDip`); on steeper beds and in folds the contacts alone draw (hogbacks rather than
 * corduroy), and a riser's resolution reads its width in plan (its thickness over the bed plane's
 * slope). In the kernel the lowering is bounded by the relief that is there: at most `floorShare`
 * of the ground's height over the lowest of the global grid within `floorRadius`, so plains stay
 * plains; and in mountains (the kernel's uplift weight) the contacts are weaker by `alpine`, so
 * the ranges keep their own crests and gullies.
 *
 * **On the GPU.** `packLayeredRock` lays the record out as 32-bit words for the kernel (the
 * domains per coarse cell, the structure and covers, the domains' planes, the columns with the
 * remap's per-unit table, the intrusions), and `layeredRockWgsl` is the rock function's lookup
 * (the warped domain, the bed plane) and the remap in WGSL. Domain edges are faults where two
 * columns meet; the remap blends the domains of the four coarse cells round the warped point over
 * `faultBlend` m, so a fault is a short ramp rather than a step of the grid. The CPU twin
 * (`LayeredRock`) computes the same remap for tests and tools.
 */
import * as exact from '../../core/exact';
import { Noise3 } from '../../core/noise';
import { rng } from '../../core/rng';
import type { Vec3d } from '../../core/vec3d';
import { BASEMENT, GeoSetting, INTRUSION_SLOTS } from './record';
import type { GeologyRecord } from './record';
import { DOMAIN_WARP, RockFunction } from './rockAt';
import { ROCK_PROFILES, RockKind } from './rocks';

/**
 * The strata word's rock codes (tileSynth.ts, `encodeStrata`): 0 none, a domain + 1 below this,
 * and from here on an intrusion's rock (WP-2.74, D-429).
 */
export const STRATA_INTRUSION = 2016;

/** Floats per domain in `bedSlopeTable`: the anchor, the dip, the fold axis, amplitude, wavelength, phase. */
export const BED_SLOPE_FLOATS = 12;

/**
 * Per domain what the bed plane's slope at a point needs (WP-2.74): the anchor (unit vector),
 * the dip vector (the plane's height falls by R·dip·Δd), the fold axis, the fold's amplitude
 * (m), wavelength (m) and phase. The structure, smooth over coarse cells, is left out.
 */
export function bedSlopeTable(r: GeologyRecord): Float32Array {
  const out = new Float32Array(Math.max(1, r.domainCount) * BED_SLOPE_FLOATS);
  for (let k = 0; k < r.domainCount; k++) {
    const o = k * BED_SLOPE_FLOATS;
    for (let c = 0; c < 3; c++) {
      out[o + c] = r.domainAnchor[3 * k + c]!;
      out[o + 3 + c] = r.domainDip[3 * k + c]!;
      out[o + 6 + c] = r.domainFoldAxis[3 * k + c]!;
    }
    out[o + 9] = r.domainFoldAmp[k]!;
    out[o + 10] = Math.max(1, r.domainFoldWave[k]!);
    out[o + 11] = r.domainFoldPhase[k]!;
  }
  return out;
}

/**
 * The bed plane's slope (m per m) of domain `k` at direction `d` along the unit tangent `t`
 * (rockAt.ts, `planeAt`, differentiated), from `bedSlopeTable`. `bedSlopeWgsl` is its twin.
 */
export function bedSlopeAt(
  table: Float32Array,
  k: number,
  d: Readonly<Vec3d>,
  t: Readonly<Vec3d>,
  R: number,
): number {
  const o = k * BED_SLOPE_FLOATS;
  let g = -(t.x * table[o + 3]! + t.y * table[o + 4]! + t.z * table[o + 5]!);
  const amp = table[o + 9]!;
  if (amp > 0) {
    const ax = table[o + 6]!;
    const ay = table[o + 7]!;
    const az = table[o + 8]!;
    const kw = (2 * Math.PI) / table[o + 10]!;
    const ph =
      kw * R * ((d.x - table[o]!) * ax + (d.y - table[o + 1]!) * ay + (d.z - table[o + 2]!) * az) +
      table[o + 11]!;
    g += amp * kw * exact.cos(ph) * (t.x * ax + t.y * ay + t.z * az);
  }
  return g;
}

/** WGSL: `bedSlope(k, d, t)` as `bedSlopeAt`, reading `vec4f` entries of `buffer` from `at`. */
export function bedSlopeWgsl(buffer: string, at: string, R: number): string {
  return /* wgsl */ `
fn bedSlope(k: u32, d: vec3f, t: vec3f) -> f32 {
  let a = ${buffer}[${at} + 3u * k];
  let b = ${buffer}[${at} + 3u * k + 1u];
  let c = ${buffer}[${at} + 3u * k + 2u];
  var g = -dot(t, vec3f(a.w, b.x, b.y));
  if (c.y > 0.0) {
    let axis = vec3f(b.z, b.w, c.x);
    let kw = ${(2 * Math.PI).toFixed(9)} / c.z;
    let ph = kw * ${R.toFixed(3)} * dot(d - a.xyz, axis) + c.w;
    g += c.y * kw * cos(ph) * dot(t, axis);
  }
  return g;
}
`;
}

/** Tuning, chosen for look. Lengths in meters. */
export const LAYERED_ROCK = {
  /**
   * The contrast in erodibility (the softer unit's K over the harder's, each over its unit's
   * hardness) over which a contact goes from no landform to a full one.
   */
  contrast: [1.25, 2.5] as [number, number],
  /** A cap's riser at most this many times as steep as the ground, at a face angle of 85° (1 at 45°). */
  gainMax: 6,
  /** The face angles (deg) over which a cap's riser grows from none to `gainMax`. */
  faceDeg: [45, 85] as [number, number],
  /** A cap's lowering is at most this share of the soft unit below it. */
  footShare: 0.85,
  /** The steepest the lowering grows with height (m per m): the bench's slope is 1 − this. */
  footSlope: 0.95,
  /** A bench stripped onto a harder unit: at most this share of the softer unit, and these meters. */
  benchShare: 0.35,
  benchMax: 160,
  /** The rate (m per m) a bench's lowering rises at. */
  benchSlope: 0.9,
  /** Most a contact lowers the ground (m). */
  maxLower: 400,
  /** The basement's footslope reaches this deep under the last cap (m). */
  basementFoot: 800,
  /**
   * Beds within a unit: their ledges' strength by rock (bedded rock and basalt and tuff, with a
   * face angle over `bedFace`), the power of each bed's profile (bench at the foot, riser at the
   * top; the strata's of before, by hash), and the strength in humid climates.
   */
  bedFace: [55, 85] as [number, number],
  bedPower: [1.6, 3.5] as [number, number],
  /** Strength of the contacts and of the beds where the climate is humid (1 where it is dry). */
  contactHumid: 0.75,
  bedHumid: 0.3,
  /** A riser of thickness t is drawn in full where the samples are 1.2 t apart, none from 3 t. */
  resolve: [1.2, 3] as [number, number],
  /** A cover this thick (m) hides the beds, from none at the first value. */
  cover: [3, 12] as [number, number],
  /** The width (m) over which the remap passes from one domain to the next at a fault. */
  faultBlend: 1500,
  /**
   * The local floor: the lowest of the global grid within `floorRadius` m (six points on a
   * ring and the point itself); the remap lowers ground by at most `floorShare` of its height
   * over that floor (kernel only).
   */
  floorRadius: 3000,
  /**
   * The beds' ledges stand where the beds lie flat: full up to the first slope of the bed plane
   * (m per m, about 14°), none from the second (about 31°); steeper beds show their contacts only.
   */
  bedDip: [0.25, 0.6] as [number, number],
  /** In mountains (the tile kernel's uplift weight) the contacts keep this share less. */
  alpine: 0.6,
  floorShare: 0.6,
  /** The width (m) over which an intrusion's plan and roof fade the beds out. */
  intrusionBlend: 300,
};

const T = LAYERED_ROCK;
const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Rocks whose beds hold ledges: the bedded rocks, basalt flows and tuff. */
const LEDGES: ReadonlySet<number> = new Set([
  RockKind.Sandstone,
  RockKind.Limestone,
  RockKind.Dolomite,
  RockKind.Conglomerate,
  RockKind.Shale,
  RockKind.Evaporite,
  RockKind.Basalt,
  RockKind.Tuff,
]);

/** Words per unit in the remap's table. */
export const UNIT_WORDS = 8;

/**
 * The remap's table for every unit of the record, eight floats per unit (`UNIT_WORDS`):
 * its top's depth below the column's top, its thickness (the basement's `basementFoot`), the
 * cap's lowering at its foot, the rise's amplitude, the rise's shape (a footslope's exponent q > 0,
 * or minus a bench's apex), the thickness that resolves the rise, the beds' strength, the beds'
 * spacing.
 */
export function unitRemapTable(r: GeologyRecord): Float32Array {
  const out = new Float32Array(UNIT_WORDS * r.unitCount);
  const K = (u: number) => ROCK_PROFILES[r.unitRock[u]!]!.k / Math.max(0.1, r.unitHardness[u]!);
  const face = (u: number) => ROCK_PROFILES[r.unitRock[u]!]!.faceDeg;
  const thick = (u: number, foot: boolean) =>
    r.unitThickness[u]! >= BASEMENT ? (foot ? T.basementFoot : 0) : r.unitThickness[u]!;
  for (let c = 0; c < r.columnCount; c++) {
    const start = r.columnStart[c]!;
    const len = r.columnLength[c]!;
    const capL = new Float32Array(len);
    for (let q = 0; q + 1 < len; q++) {
      const u = start + q;
      const sigma = smoothstep(T.contrast[0], T.contrast[1], K(u + 1) / K(u));
      if (sigma <= 0) continue;
      const gain = 1 + (T.gainMax - 1) * smoothstep(T.faceDeg[0], T.faceDeg[1], face(u));
      capL[q] =
        sigma *
        Math.min(T.footShare * thick(u + 1, true), (gain - 1) * thick(u, false), T.maxLower);
    }
    let z = 0;
    for (let q = 0; q < len; q++) {
      const u = start + q;
      const t = thick(u, true);
      const w = UNIT_WORDS * u;
      out[w] = z;
      out[w + 1] = t;
      out[w + 2] = capL[q]!;
      if (q > 0 && capL[q - 1]! > 0) {
        // The footslope under the cap above: a bench at the foot, concave toward the cap.
        out[w + 3] = capL[q - 1]!;
        out[w + 4] = (T.footSlope * t) / capL[q - 1]!;
        out[w + 5] = thick(u - 1, false);
      } else if (q + 1 < len && r.unitThickness[u]! < BASEMENT) {
        // A bench stripped onto the harder unit below, where no cap stands above.
        const sigma = smoothstep(T.contrast[0], T.contrast[1], K(u) / K(u + 1));
        const b = sigma * Math.min(T.benchShare * t, T.benchMax);
        if (b > 0) {
          out[w + 3] = b;
          out[w + 4] = -b / (T.benchSlope * t);
          out[w + 5] = t;
        }
      }
      const rock = r.unitRock[u]!;
      out[w + 6] = LEDGES.has(rock) ? smoothstep(T.bedFace[0], T.bedFace[1], face(u)) : 0;
      // Whole beds per unit, so the beds' steps end at the unit's contacts.
      const bed = Math.max(1, r.unitBed[u]!);
      out[w + 7] = r.unitThickness[u]! >= BASEMENT ? bed : t / Math.max(1, Math.round(t / bed));
      z += r.unitThickness[u]! >= BASEMENT ? 0 : r.unitThickness[u]!;
    }
  }
  return out;
}

/** The hash the beds' profile powers are drawn with (as the kernel's `hash1`, on the CPU). */
function bedHash(k: number): number {
  // pcg3(vec3u(bitcast<u32>(i32(k)), 0x9e37, 0x79b9)).x & 0xffff / 65535, as the kernel.
  const v = new Uint32Array([k | 0, 0x9e37, 0x79b9]);
  const m = (a: number, b: number) => Math.imul(a, b) >>> 0;
  for (let i = 0; i < 3; i++) v[i] = (m(v[i]!, 1664525) + 1013904223) >>> 0;
  const mix = () => {
    v[0] = (v[0]! + m(v[1]!, v[2]!)) >>> 0;
    v[1] = (v[1]! + m(v[2]!, v[0]!)) >>> 0;
    v[2] = (v[2]! + m(v[0]!, v[1]!)) >>> 0;
  };
  mix();
  for (let i = 0; i < 3; i++) v[i] = (v[i]! ^ (v[i]! >>> 16)) >>> 0;
  mix();
  return (v[0]! & 0xffff) / 65535;
}

/** How much of a riser of thickness `t` a tile of this sample spacing keeps. */
export function riserResolved(t: number, spacing: number): number {
  return smoothstep(T.resolve[1] * t, T.resolve[0] * t, spacing);
}

/**
 * The remap within one column: the lowering (m) of ground at depth `z` below the column's top
 * (z = P − h), with the beds at strength `kBed` and the contacts at `kContact` (0..1), on tiles
 * of sample spacing `spacing`. The first unit is `start`, the column has `len` units; `table` is
 * `unitRemapTable`'s. The CPU twin of the kernel's `columnLowering`.
 */
export function columnLowering(
  table: Float32Array,
  start: number,
  len: number,
  z: number,
  kBed: number,
  kContact: number,
  spacing: number,
): number {
  if (!(z > 0)) return 0;
  // The unit holding depth z.
  let q = 0;
  for (; q + 1 < len; q++) {
    const w = UNIT_WORDS * (start + q);
    if (z < table[w]! + table[w + 1]!) break;
  }
  if (q + 1 === len) {
    // The basement: below its footslope's reach nothing.
    const w = UNIT_WORDS * (start + q);
    if (z >= table[w]! + table[w + 1]!) return 0;
  }
  const w = UNIT_WORDS * (start + q);
  const top = table[w]!;
  const t = table[w + 1]!;
  // Beds: each a bench at its foot and a riser at its top, lowering only.
  let lowerBed = 0;
  const bedK = kBed * table[w + 6]! * riserResolved(table[w + 7]!, spacing);
  if (bedK > 0 && q + 1 < len) {
    const b = table[w + 7]!;
    const x = (z - top) / b;
    const k = Math.floor(x);
    const u = 1 - (x - k);
    const p = T.bedPower[0] + (T.bedPower[1] - T.bedPower[0]) * bedHash(k + 977 * q);
    lowerBed = bedK * b * (u - exact.pow(u, p));
  }
  // Contacts, at the depth the beds left.
  const z1 = z + lowerBed;
  const v = Math.min(1, Math.max(0, 1 - (z1 - top) / t));
  let lower = kContact * table[w + 2]! * (1 - v) * riserResolved(t, spacing);
  const amp = table[w + 3]!;
  if (amp > 0) {
    const shape = table[w + 4]!;
    const rise =
      shape > 0
        ? 1 - exact.pow(1 - v, shape)
        : Math.max(0, Math.min(v / -shape, (1 - v) / (1 + shape)));
    lower += kContact * amp * rise * riserResolved(table[w + 5]!, spacing);
  }
  return lowerBed + lower;
}

/**
 * The rock function's lookup and the remap on the CPU, as the kernel runs them: for tests and
 * tools. `lowering` blends the domains round a fault as the kernel does.
 */
export class LayeredRock {
  readonly rocks: RockFunction;
  readonly table: Float32Array;

  constructor(record: GeologyRecord) {
    this.rocks = new RockFunction(record);
    this.table = unitRemapTable(record);
  }

  /**
   * The lowering (m) of ground at `h` in domain `k` at direction `d` (no intrusion, no blend, and
   * without the kernel's bounds by the local floor and the mountains, which read its grids).
   */
  domainLowering(
    k: number,
    d: Readonly<Vec3d>,
    h: number,
    kBed: number,
    kContact: number,
    spacing: number,
  ): number {
    const r = this.rocks.record;
    if (r.domainSetting[k] === GeoSetting.Ocean) return 0;
    const col = r.domainColumn[k]!;
    const z = this.rocks.planeAt(k, d) - h;
    const g = this.gradient(k);
    return columnLowering(
      this.table,
      r.columnStart[col]!,
      r.columnLength[col]!,
      z,
      kBed * smoothstep(T.bedDip[1], T.bedDip[0], g),
      kContact,
      spacing * Math.max(1, g),
    );
  }

  /** The bound on domain `k`'s bed plane's slope (m per m): the dip and the folds' steepest. */
  gradient(k: number): number {
    const r = this.rocks.record;
    const dip = exact.hypot(r.domainDip[3 * k]!, r.domainDip[3 * k + 1]!, r.domainDip[3 * k + 2]!);
    const amp = r.domainFoldAmp[k]!;
    return dip + (amp > 0 ? (amp * 2 * Math.PI) / Math.max(1, r.domainFoldWave[k]!) : 0);
  }

  /** The domain at `d` (the rock function's). */
  domainAt(d: Readonly<Vec3d>): number {
    return this.rocks.domainAt(d);
  }
}

/** Where each part of the packed record starts, in words after the kernel's base offset. */
export interface LayeredRockLayout {
  cells: number;
  domains: number;
  units: number;
  columns: number;
  intrusions: number;
  words: number;
}

const CELL_WORDS = 4;
const DOMAIN_WORDS = 16;
const INTRUSION_WORDS = 12;

/**
 * The record as 32-bit words for the kernel. Per coarse cell: the domain and the cover rock, the
 * structure (f32), the cover's thickness (f32) and the intrusion slots; per domain: the anchor,
 * the datum, the dip, the fold axis, the fold's amplitude, wavelength and phase, the column, and
 * whether it is ocean floor; per unit the remap's table; per column its first unit and count; per
 * intrusion its kind, two points, radius, minor axis, roof and rock.
 */
export function packLayeredRock(r: GeologyRecord): {
  words: Uint32Array;
  layout: LayeredRockLayout;
} {
  const cellCount = 6 * r.n * r.n;
  const layout: LayeredRockLayout = {
    cells: 0,
    domains: 0,
    units: 0,
    columns: 0,
    intrusions: 0,
    words: 0,
  };
  let at = 0;
  layout.cells = at;
  at += CELL_WORDS * cellCount;
  layout.domains = at;
  at += DOMAIN_WORDS * r.domainCount;
  layout.units = at;
  at += UNIT_WORDS * r.unitCount;
  layout.columns = at;
  at += 2 * r.columnCount;
  layout.intrusions = at;
  at += INTRUSION_WORDS * Math.max(1, r.intrusionCount);
  layout.words = at;
  const words = new Uint32Array(at);
  const f = new Float32Array(words.buffer);
  for (let c = 0; c < cellCount; c++) {
    const w = layout.cells + CELL_WORDS * c;
    words[w] = r.domain[c]! | (r.cover[c]! << 16);
    f[w + 1] = r.structure[c]!;
    f[w + 2] = r.coverDepth[c]!;
    words[w + 3] =
      r.cellIntrusion[c * INTRUSION_SLOTS]! | (r.cellIntrusion[c * INTRUSION_SLOTS + 1]! << 16);
  }
  for (let k = 0; k < r.domainCount; k++) {
    const w = layout.domains + DOMAIN_WORDS * k;
    for (let a = 0; a < 3; a++) {
      f[w + a] = r.domainAnchor[3 * k + a]!;
      f[w + 4 + a] = r.domainDip[3 * k + a]!;
      f[w + 8 + a] = r.domainFoldAxis[3 * k + a]!;
    }
    f[w + 3] = r.domainDatum[k]!;
    f[w + 7] = r.domainFoldAmp[k]!;
    f[w + 11] = r.domainFoldWave[k]!;
    f[w + 12] = r.domainFoldPhase[k]!;
    words[w + 13] = r.domainColumn[k]!;
    words[w + 14] = r.domainSetting[k] === GeoSetting.Ocean ? 1 : 0;
  }
  f.set(unitRemapTable(r), layout.units);
  for (let c = 0; c < r.columnCount; c++) {
    words[layout.columns + 2 * c] = r.columnStart[c]!;
    words[layout.columns + 2 * c + 1] = r.columnLength[c]!;
  }
  for (let i = 0; i < r.intrusionCount; i++) {
    const w = layout.intrusions + INTRUSION_WORDS * i;
    words[w] = r.intrusionKind[i]!;
    for (let a = 0; a < 3; a++) {
      f[w + 1 + a] = r.intrusionA[3 * i + a]!;
      f[w + 4 + a] = r.intrusionB[3 * i + a]!;
    }
    f[w + 7] = r.intrusionRadius[i]!;
    f[w + 8] = r.intrusionMinor[i]!;
    f[w + 9] = r.intrusionRoof[i]!;
    words[w + 10] = r.intrusionRock[i]!;
  }
  return { words, layout };
}

/** The noise the rock function warps its domain lookup with (`rockAt.ts`). */
export function layeredRockNoise(r: GeologyRecord): Noise3 {
  return new Noise3(rng(r.seed, 'geology').fork('warp'));
}

const fl = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));

/** Whether tiles of this sample spacing (m) draw any unit's beds. */
export function bedsResolved(r: GeologyRecord, spacing: number): boolean {
  const table = unitRemapTable(r);
  for (let w = 0; w < table.length; w += UNIT_WORDS)
    if (table[w + 6]! > 0 && 1.001 * T.resolve[1] * table[w + 7]! >= spacing) return true;
  return false;
}

/** What the kernel's text of the remap hangs on; the record itself is read from `perm`. */
export interface LayeredRockText {
  /** The record's cells per face edge, and the planet's radius (m). */
  n: number;
  radius: number;
  /** Where the packed record's parts start in `perm`, as WGSL. */
  at: Record<Exclude<keyof LayeredRockLayout, 'words'>, string>;
  /** Where the warp's permutation starts in `perm`. */
  noiseBase: number;
  /** The sample spacing (m) of the only tiles the kernel draws, or null for all. */
  spacing: number | null;
  /** Whether the text has the units' beds; to be true where a unit has some those tiles draw. */
  beds: boolean;
}

/**
 * WGSL for the rock function's lookup and the remap. The including kernel provides `perm`
 * (`array<u32>`) holding the warp's permutation at `noiseBase` and the packed record's parts at `at`
 * (`packLayeredRock`), `noise3`, `dirFace`, `projectToFace`, `hash1` and `R`. It defines
 * `layeredRemap(d, h, base, kBed, kContact, spacing)`, which returns (the lowering, the
 * stratigraphic coordinate s = h − P of the dominant domain, its column + 1, or 0 for none and
 * 0xffff inside an intrusion, as f32).
 *
 * With a `spacing` it wants the lowering alone: the text leaves out the coordinate.
 */
export function layeredRockWgsl({
  n,
  radius,
  at,
  noiseBase,
  spacing,
  beds,
}: LayeredRockText): string {
  const heights = spacing !== null;
  return /* wgsl */ `
const GEO_N: i32 = ${n};
const GEO_WARP_FREQ: f32 = ${fl(radius / DOMAIN_WARP.wavelength)};
const GEO_WARP_AMP: f32 = ${fl(DOMAIN_WARP.amplitude / radius)};
// The rock of the intrusion geoIntrusion found strongest (its last call).
var<private> geoIntrusionRock: u32 = 0u;

fn geoU(i: u32) -> u32 { return perm[i]; }
fn geoF(i: u32) -> f32 { return bitcast<f32>(perm[i]); }

// The rock function's warp of a direction (rockAt.ts, warpedCell), before the face lookup.
fn geoWarp(d: vec3f) -> vec3f {
  let q = d * GEO_WARP_FREQ;
  let a = GEO_WARP_AMP;
  var w = vec3f(0.0);
  // In a loop: a compiler lays every call out anew (WP-2.175).
  for (var k = 0; k < 3; k++) {
    let near = select(select(vec3f(q.x, q.y + 47.3, q.z), vec3f(q.x + 31.7, q.y, q.z), k == 1), q, k == 0);
    let fine = vec3f(
      select(2.0 * q.x, 2.0 * q.x + 5.2, k == 0),
      select(2.0 * q.y, 2.0 * q.y + 9.1, k == 1),
      select(2.0 * q.z, 2.0 * q.z + 3.3, k == 2));
    var n = 0.0;
    for (var o = 0; o < 2; o++) {
      let v = noise3(select(near, fine, o == 1), ${noiseBase}u);
      if (o == 0) { n = v; } else { n += 0.5 * v; }
    }
    w[k] = a * n;
  }
  return vec3f(d.x + w.x, d.y + w.y, d.z + w.z);
}

fn geoCell(face: i32, i: i32, j: i32) -> u32 {
  return u32((face * GEO_N + clamp(j, 0, GEO_N - 1)) * GEO_N + clamp(i, 0, GEO_N - 1));
}

// A per-coarse-cell float (word o of the cell's four) at d: bilinear within the face, edges clamped.
fn geoBilinear(d: vec3f, o: u32) -> f32 {
  let face = dirFace(d);
  let uv = projectToFace(d, face);
  let x = clamp(uv.x * f32(GEO_N) - 0.5, 0.0, f32(GEO_N - 1));
  let y = clamp(uv.y * f32(GEO_N) - 0.5, 0.0, f32(GEO_N - 1));
  let i0 = i32(floor(x));
  let j0 = i32(floor(y));
  let tx = x - f32(i0);
  let ty = y - f32(j0);
  let a = geoF(${at.cells} + 4u * geoCell(face, i0, j0) + o);
  let b = geoF(${at.cells} + 4u * geoCell(face, i0 + 1, j0) + o);
  let c = geoF(${at.cells} + 4u * geoCell(face, i0, j0 + 1) + o);
  let e = geoF(${at.cells} + 4u * geoCell(face, i0 + 1, j0 + 1) + o);
  return (a + (b - a) * tx) * (1.0 - ty) + (c + (e - c) * tx) * ty;
}

// The bed plane's height through domain k's column top at d (rockAt.ts, planeAt).
fn geoPlane(k: u32, d: vec3f, structure: f32) -> f32 {
  let w = ${at.domains} + ${DOMAIN_WORDS}u * k;
  let dd = d - vec3f(geoF(w), geoF(w + 1u), geoF(w + 2u));
  var plane = geoF(w + 3u) + structure - R * dot(dd, vec3f(geoF(w + 4u), geoF(w + 5u), geoF(w + 6u)));
  let amp = geoF(w + 7u);
  if (amp > 0.0) {
    let kw = TWO_PI / geoF(w + 11u);
    plane += amp * sin(kw * R * dot(dd, vec3f(geoF(w + 8u), geoF(w + 9u), geoF(w + 10u))) + geoF(w + 12u));
  }
  return plane;
}

// How far into intrusion i's plan d lies, 0 outside to 1 a blend width in.
fn geoIntrusionPlan(i: u32, d: vec3f) -> f32 {
  let w = ${at.intrusions} + ${INTRUSION_WORDS}u * i;
  let kind = geoU(w);
  let a = vec3f(geoF(w + 1u), geoF(w + 2u), geoF(w + 3u));
  let b = vec3f(geoF(w + 4u), geoF(w + 5u), geoF(w + 6u));
  let rad = geoF(w + 7u);
  let dd = d - a;
  var inside = 0.0;
  if (kind == 0u) {
    let m = cross(a, b);
    let u = dot(dd, b) * R / rad;
    let v = dot(dd, m) * R / geoF(w + 8u);
    // The ellipse's edge, in meters along its smaller axis.
    inside = (1.0 - sqrt(u * u + v * v)) * min(rad, geoF(w + 8u));
  } else if (kind == 1u) {
    let e = b - a;
    let l2 = dot(e, e);
    let t = select(0.0, clamp(dot(dd, e) / l2, 0.0, 1.0), l2 > 0.0);
    inside = rad - length(dd - t * e) * R;
  } else {
    inside = rad - length(dd) * R;
  }
  return smoothstep(0.0, ${fl(T.intrusionBlend)}, inside);
}

// The share of d's beds an intrusion holds, read at the smooth ground's height (so the remap stays
// monotone in h): its plan, below its roof.
fn geoIntrusion(d: vec3f, ground: f32) -> f32 {
  let face = dirFace(d);
  let uv = projectToFace(d, face);
  let c = geoCell(face, i32(floor(uv.x * f32(GEO_N))), i32(floor(uv.y * f32(GEO_N))));
  let slots = geoU(${at.cells} + 4u * c + 3u);
  var m = 0.0;
  for (var s = 0u; s < 2u; s++) {
    let i1 = (slots >> (16u * s)) & 0xffffu;
    if (i1 == 0u) { continue; }
    let roof = geoF(${at.intrusions} + ${INTRUSION_WORDS}u * (i1 - 1u) + 9u);
    // Those without a top carry 3e38, where roof + 300 and roof - 300 are one number and WGSL leaves
    // the ramp between them open; their beds are drawn through them.
    if (roof > 1.0e30) { continue; }
    let below = smoothstep(roof + ${fl(T.intrusionBlend)}, roof - ${fl(T.intrusionBlend)}, ground);
    if (below > 0.0) {
      let share = below * geoIntrusionPlan(i1 - 1u, d);
      if (share > m) {
        m = share;${
          heights
            ? ''
            : `
        geoIntrusionRock = geoU(${at.intrusions} + ${INTRUSION_WORDS}u * (i1 - 1u) + 10u);`
        }
      }
    }
  }
  return m;
}

// The lowering (m) of ground at depth z below a column's top (layeredRock.ts, columnLowering).
fn columnLowering(col: u32, z: f32, kBed: f32, kContact: f32, spacing: f32) -> f32 {
  if (!(z > 0.0)) { return 0.0; }
  let start = geoU(${at.columns} + 2u * col);
  let len = geoU(${at.columns} + 2u * col + 1u);
  var q = 0u;
  for (; q + 1u < len; q++) {
    let w = ${at.units} + ${UNIT_WORDS}u * (start + q);
    if (z < geoF(w) + geoF(w + 1u)) { break; }
  }
  let w = ${at.units} + ${UNIT_WORDS}u * (start + q);
  let top = geoF(w);
  let t = geoF(w + 1u);
  if (q + 1u == len && z >= top + t) { return 0.0; }
  ${beds ? 'var' : 'let'} lowerBed = 0.0;${
    beds
      ? `
  let bed = geoF(w + 7u);
  let bedK = kBed * geoF(w + 6u) * smoothstep(${fl(T.resolve[1])} * bed, ${fl(T.resolve[0])} * bed, spacing);
  if (bedK > 0.0 && q + 1u < len) {
    let x = (z - top) / bed;
    let k = floor(x);
    let u = 1.0 - (x - k);
    let p = ${fl(T.bedPower[0])} + ${fl(T.bedPower[1] - T.bedPower[0])} * hash1(k + 977.0 * f32(q));
    lowerBed = bedK * bed * (u - pow(u, p));
  }`
      : ''
  }
  let z1 = z + lowerBed;
  let v = clamp(1.0 - (z1 - top) / t, 0.0, 1.0);
  var lower = kContact * geoF(w + 2u) * (1.0 - v) * smoothstep(${fl(T.resolve[1])} * t, ${fl(T.resolve[0])} * t, spacing);
  let amp = geoF(w + 3u);
  if (amp > 0.0) {
    let shape = geoF(w + 4u);
    var rise = 0.0;
    if (shape > 0.0) { rise = 1.0 - pow(1.0 - v, shape); }
    else { rise = max(0.0, min(v / -shape, (1.0 - v) / (1.0 + shape))); }
    let rt = geoF(w + 5u);
    lower += kContact * amp * rise * smoothstep(${fl(T.resolve[1])} * rt, ${fl(T.resolve[0])} * rt, spacing);
  }
  return lowerBed + lower;
}

// The remap at d for ground at h: (lowering, s of the dominant domain, its rock code: the domain
// + 1, 0 for the sea floor's domains and domains past the code's range, STRATA_INTRUSION plus
// the rock inside an intrusion (tileSynth.ts, encodeStrata). ground is the smooth global height there,
// which decides intrusions. kBed and kContact scale the beds and the contacts (0..1).
fn layeredRemap(d: vec3f, h: f32, ground: f32, kBed: f32, kContact: f32, spacing: f32) -> vec3f {
  let wd = geoWarp(d);
  let face = dirFace(wd);
  let uv = projectToFace(wd, face);
  let fi = uv.x * f32(GEO_N) - 0.5;
  let fj = uv.y * f32(GEO_N) - 0.5;
  let i0 = i32(floor(fi));
  let j0 = i32(floor(fj));
  // The fault's blend: within faultBlend of a cell edge between two domains.
  let e = ${fl(0.5 * T.faultBlend)} * f32(GEO_N) / (R * 2.0 * QUARTER_PI);
  let sx = smoothstep(0.5 - e, 0.5 + e, fi - f32(i0));
  let sy = smoothstep(0.5 - e, 0.5 + e, fj - f32(j0));
  var dom = array<u32, 4>(0u, 0u, 0u, 0u);
  var wt = array<f32, 4>((1.0 - sx) * (1.0 - sy), sx * (1.0 - sy), (1.0 - sx) * sy, sx * sy);
  for (var c = 0; c < 4; c++) {
    dom[c] = geoU(${at.cells} + 4u * geoCell(face, i0 + c % 2, j0 + c / 2)) & 0xffffu;
  }
  // Merge corners of one domain.
  for (var c = 1; c < 4; c++) {
    for (var b = 0; b < c; b++) {
      if (wt[b] > 0.0 && dom[b] == dom[c]) { wt[b] += wt[c]; wt[c] = 0.0; break; }
    }
  }
  let structure = geoBilinear(d, 1u);
  let intr = geoIntrusion(d, ground);
  var lower = 0.0;
${
  heights
    ? ''
    : `  var best = -1.0;
`
}  ${heights ? 'let' : 'var'} s = 0.0;
  ${heights ? 'let' : 'var'} col = 0.0;
  for (var c = 0; c < 4; c++) {
    if (wt[c] <= 0.0) { continue; }
    let k = dom[c];
    let wdm = ${at.domains} + ${DOMAIN_WORDS}u * k;
    let plane = geoPlane(k, d, structure);
    let ocean = geoU(wdm + 14u) != 0u;
    let column = geoU(wdm + 13u);
    if (!ocean && intr < 1.0) {
      // A riser's width in plan shrinks with the beds' slope: steep beds draw as finer risers.
      let gradP = length(vec3f(geoF(wdm + 4u), geoF(wdm + 5u), geoF(wdm + 6u)))
        + geoF(wdm + 7u) * TWO_PI / max(geoF(wdm + 11u), 1.0);
      lower += wt[c] * (1.0 - intr)
        * columnLowering(column, plane - h, ${beds ? `kBed * smoothstep(${fl(T.bedDip[1])}, ${fl(T.bedDip[0])}, gradP)` : '0.0'},
          kContact, spacing * max(1.0, gradP));
    }${
      heights
        ? ''
        : `
    if (wt[c] > best) {
      best = wt[c];
      s = h - plane;
      let code = select(k + 1u, 0u, k + 1u >= ${STRATA_INTRUSION}u);
      col = select(select(f32(code), f32(${STRATA_INTRUSION}u + geoIntrusionRock), intr > 0.5), 0.0, ocean);
    }`
    }
  }
  // The local floor: no more than floorShare of the ground's height over the lowest of the global
  // grid round it, so the beds reshape relief that is there and do not dig into plains.
  if (lower > 0.0) {
    let t1 = normalize(select(cross(d, vec3f(0.0, 1.0, 0.0)), cross(d, vec3f(1.0, 0.0, 0.0)), abs(d.y) > 0.9));
    let t2 = cross(d, t1);
    let rr = ${fl(T.floorRadius)} / R;
    var floorH = ground;
    for (var a = 0; a < 6; a++) {
      let th = f32(a) * ${fl(Math.PI / 3)};
      floorH = min(floorH, heightAt(normalize(d + rr * (cos(th) * t1 + sin(th) * t2))));
    }
    lower = min(lower, ${fl(T.floorShare)} * max(0.0, h - floorH));
  }
  return vec3f(lower, s, col);
}
`;
}
