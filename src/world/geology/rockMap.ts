/**
 * The rock map (P-040, WP-2.70): the rock function's parts that do not depend on height, per
 * cell of the global grid, so the erosion can ask which rock crops out at its current surface on
 * the GPU in every iteration (D-397's question: a domain map on the global grid, made from the
 * same warped lookup as the CPU's rock function, cell by cell, so the two agree exactly).
 *
 * Per cell: the domain's column, the bed plane's height through the column's top (datum,
 * structure, dip and folds at the cell's center), the cover and its thickness, whether the
 * domain is ocean floor, and the intrusions whose plan holds the center, in the rock function's
 * order. Given a surface height, `surfaceRockAt` (and its WGSL twin, `ROCK_MAP_WGSL`) returns the
 * rock the lithology byte would show there (`lithologyByte.ts`, D-395): a cover the byte knows
 * where it is at least `GEOLOGY_TUNING.byteCover` thick, else the bedrock under the cover.
 */
import { cubeFaceUvToDirection } from '../../core/coords';
import type { CubeFace } from '../../core/coords';
import { Vec3d } from '../../core/vec3d';
import { GEOLOGY_TUNING } from './geologyStage';
import { BASEMENT, GeoSetting } from './record';
import type { RockFunction } from './rockAt';
import { legacyCover, ROCK_KIND_COUNT, ROCK_PROFILES, RockKind } from './rocks';

/** Bits of a cell's `meta` word. */
const COLUMN_MASK = 0xffff;
const COVER_SHIFT = 16;
const OCEAN_BIT = 1 << 21;

export interface RockMap {
  /** Global grid cells per face edge. */
  n: number;
  /**
   * Four words per cell: the meta word (column in bits 0–15, cover rock in 16–20, ocean floor in
   * bit 21), the bed plane's height (m, f32 bits), the cover's thickness (m, f32 bits), and the
   * intrusions (index + 1 in bits 0–15 and 16–31; 0 for none).
   */
  cells: Uint32Array;
  /** Two floats per intrusion: its rock and its roof (m). */
  intrusions: Float32Array;
  /** Four floats per unit: its rock, thickness (m), hardness, and 0. */
  units: Float32Array;
  /** Two words per column: its first unit and its unit count. */
  columns: Uint32Array;
}

/** The rock map of an `n`-per-face global grid (cell centers at (i + ½) / n, as `lithologyMap`). */
export function buildRockMap(rocks: RockFunction, n: number): RockMap {
  const r = rocks.record;
  if (r.columnCount > COLUMN_MASK) throw new RangeError('Too many columns for the rock map');
  if (r.intrusionCount >= 0xffff) throw new RangeError('Too many intrusions for the rock map');
  const count = 6 * n * n;
  const cells = new Uint32Array(4 * count);
  const f = new Float32Array(cells.buffer);
  const d = new Vec3d();
  const nn = n * n;
  for (let c = 0; c < count; c++) {
    const face = Math.floor(c / nn) as CubeFace;
    const rem = c - face * nn;
    const j = Math.floor(rem / n);
    const i = rem - j * n;
    cubeFaceUvToDirection(face, (i + 0.5) / n, (j + 0.5) / n, d);
    const wc = rocks.warpedCell(d);
    const k = r.domain[wc]!;
    const coverRock = r.cover[wc]!;
    const depth = coverRock ? Math.max(0, rocks.coverDepthAt(d)) : 0;
    let meta = r.domainColumn[k]! | (coverRock << COVER_SHIFT);
    if (r.domainSetting[k] === GeoSetting.Ocean) meta |= OCEAN_BIT;
    cells[4 * c] = meta;
    f[4 * c + 1] = rocks.planeAt(k, d);
    f[4 * c + 2] = depth;
    const intr = rocks.intrusionsAt(d);
    cells[4 * c + 3] =
      (intr.length > 0 ? intr[0]! + 1 : 0) | ((intr.length > 1 ? intr[1]! + 1 : 0) << 16);
  }
  const intrusions = new Float32Array(2 * r.intrusionCount);
  for (let q = 0; q < r.intrusionCount; q++) {
    intrusions[2 * q] = r.intrusionRock[q]!;
    intrusions[2 * q + 1] = r.intrusionRoof[q]!;
  }
  const units = new Float32Array(4 * r.unitCount);
  for (let u = 0; u < r.unitCount; u++) {
    units[4 * u] = r.unitRock[u]!;
    units[4 * u + 1] = r.unitThickness[u]!;
    units[4 * u + 2] = r.unitHardness[u]!;
  }
  const columns = new Uint32Array(2 * r.columnCount);
  for (let q = 0; q < r.columnCount; q++) {
    columns[2 * q] = r.columnStart[q]!;
    columns[2 * q + 1] = r.columnLength[q]!;
  }
  return { n, cells, intrusions, units, columns };
}

/** The rock map's typed arrays, e.g. for a transfer list. */
export function rockMapBuffers(m: RockMap): ArrayBuffer[] {
  return [m.cells, m.intrusions, m.units, m.columns].map((a) => a.buffer as ArrayBuffer);
}

/**
 * The band limit (WP-2.70 review): the erosion sees no unit whose outcrop band the bed plane's
 * pattern (folds, dip) would make narrower than `ROCK_BAND_CELLS` cells of the global grid. Where
 * the plane changes by `g` meters from a cell to its neighbor, a unit thinner than
 * `ROCK_BAND_CELLS · g` is unresolved and gives way to the nearest resolved unit of the column;
 * contacts between resolved units stay where they are. The surface's own slope does not count: it
 * changes cell by cell, and a limit that followed it would itself flicker at the grid's scale
 * (tried: one-cell bands 2.8% of layered land against 1.6%, and the edge check at 0.3 fell from
 * 26% to 4% on seed 1983).
 */
export const ROCK_BAND_CELLS = 3;

export interface SurfaceRock {
  rock: RockKind;
  /** The unit's hardness factor (1 for a cover or an intrusion). */
  hardness: number;
  /** The unit's index in the record's unit arrays; −1 for a cover, an intrusion or the sea floor. */
  unit: number;
}

/** The column of cell `c` (cells of one column share a bed plane), or −1 for the sea floor. */
export function rockColumnOf(m: RockMap, c: number): number {
  const meta = m.cells[4 * c]!;
  return meta & OCEAN_BIT ? -1 : meta & COLUMN_MASK;
}

/**
 * The bed plane's step `g` (m per cell) for the band limit at cell `c`: its largest change to an
 * edge neighbor on land (`surfaces` > 0) in the same column; `neighbors` are the four edge
 * neighbors (−1 for none). The CPU twin of the band step in the erosion's WGSL.
 */
export function rockBandStep(
  m: RockMap,
  c: number,
  neighbors: readonly number[],
  surfaces: readonly number[],
): number {
  const col = rockColumnOf(m, c);
  if (col < 0) return 0;
  const f = new Float32Array(m.cells.buffer, m.cells.byteOffset, m.cells.length);
  const b = f[4 * c + 1]!;
  let g = 0;
  for (let k = 0; k < neighbors.length; k++) {
    const nb = neighbors[k]!;
    if (nb < 0 || surfaces[k]! <= 0 || rockColumnOf(m, nb) !== col) continue;
    g = Math.max(g, Math.abs(f[4 * nb + 1]! - b));
  }
  return g;
}

/**
 * The rock at the surface of global cell `c` standing at height `surface` (m): the rock the
 * lithology byte maps (D-395). The CPU twin of `ROCK_MAP_WGSL`'s `surfaceRock`. With a bed step
 * `g` > 0 (`rockBandStep`), units thinner than `ROCK_BAND_CELLS · g` give way to the nearest
 * thicker unit of the column: the band-limited rock the erosion sees.
 */
export function surfaceRockAt(
  m: RockMap,
  c: number,
  surface: number,
  out: SurfaceRock = { rock: RockKind.None, hardness: 1, unit: -1 },
  g = 0,
): SurfaceRock {
  const cells = m.cells;
  const f = new Float32Array(cells.buffer, cells.byteOffset + 16 * c, 4);
  const meta = cells[4 * c]!;
  out.hardness = 1;
  out.unit = -1;
  if (meta & OCEAN_BIT) {
    out.rock = surface > 0 ? RockKind.Basalt : RockKind.None;
    return out;
  }
  let h = surface;
  const coverRock = (meta >>> COVER_SHIFT) & 31;
  const depth = f[2]!;
  if (coverRock && depth > 0) {
    if (legacyCover(coverRock) && depth >= GEOLOGY_TUNING.byteCover) {
      out.rock = coverRock as RockKind;
      return out;
    }
    h = Math.fround(surface - depth);
  }
  const slots = cells[4 * c + 3]!;
  for (const s of [slots & 0xffff, slots >>> 16]) {
    if (s && h < m.intrusions[2 * (s - 1) + 1]!) {
      out.rock = m.intrusions[2 * (s - 1)]! as RockKind;
      return out;
    }
  }
  const col = meta & COLUMN_MASK;
  const start = m.columns[2 * col]!;
  const len = m.columns[2 * col + 1]!;
  const below = Math.max(0, f[1]! - h);
  let top = 0;
  let u = start;
  let q = 0;
  for (; q < len; q++) {
    u = start + q;
    const t = m.units[4 * u + 1]!;
    if (below < top + t || t >= BASEMENT || q === len - 1) break;
    top += t;
  }
  const thin = Math.fround(ROCK_BAND_CELLS * g);
  const t0 = m.units[4 * u + 1]!;
  if (g > 0 && t0 < thin && t0 < BASEMENT && q < len - 1) {
    // Unresolved: the nearest unit of the column at least `thin` thick (the last never ends).
    let best = Infinity;
    let s = 0;
    for (let p = 0; p < len; p++) {
      const v = start + p;
      const t = m.units[4 * v + 1]!;
      const last = t >= BASEMENT || p === len - 1;
      if (t >= thin || last) {
        const d = Math.max(s - below, last ? 0 : Math.fround(below - Math.fround(s + t)), 0);
        if (d < best) {
          best = d;
          u = v;
        }
      }
      if (last) break;
      s = Math.fround(s + t);
    }
  }
  out.rock = m.units[4 * u]! as RockKind;
  out.hardness = m.units[4 * u + 2]!;
  out.unit = u;
  return out;
}

const wgslArray = (values: readonly number[]): string =>
  `array<f32, ${values.length}>(${values.map((v) => (Number.isInteger(v) ? `${v}.0` : String(v))).join(', ')})`;

/**
 * WGSL for the rock at the surface. The including kernel binds
 *   rmCells: array<vec4u>, rmIntrusions: array<vec2f>, rmUnits: array<vec4f>, rmColumns: array<vec2u>
 * and calls `surfaceRock(cell, height, g)`, which returns (rock, hardness) (`g` the bed step of
 * the band limit, 0 for none); `rockPlane` and `rockColumn` serve the step; `ROCK_K`, `ROCK_TALUS`
 * and `ROCK_SOLUBILITY` are P-040's profiles by rock kind (`ROCK_PROFILES`).
 */
export const ROCK_MAP_WGSL = /* wgsl */ `
const ROCK_K = ${wgslArray(ROCK_PROFILES.map((p) => p.k))};
const ROCK_TALUS = ${wgslArray(ROCK_PROFILES.map((p) => p.talus))};
const ROCK_SOLUBILITY = ${wgslArray(ROCK_PROFILES.map((p) => p.solubility))};
const ROCK_KINDS: u32 = ${ROCK_KIND_COUNT}u;

fn legacyCoverKind(k: u32) -> bool {
  return k == ${RockKind.Loess}u || k == ${RockKind.Till}u || k == ${RockKind.AshFall}u;
}

const ROCK_BAND_CELLS: f32 = ${ROCK_BAND_CELLS}.0;

fn rockPlane(c: u32) -> f32 { return bitcast<f32>(rmCells[c].y); }
fn rockColumn(c: u32) -> i32 {
  let bits = rmCells[c].x;
  return select(i32(bits & ${COLUMN_MASK}u), -1, (bits & ${OCEAN_BIT}u) != 0u);
}

// The rock at the surface of a cell standing at height p (m), and its hardness; with a bed step
// g > 0 (m per cell), units thinner than ROCK_BAND_CELLS · g give way to the nearest thicker one.
fn surfaceRock(c: u32, p: f32, g: f32) -> vec2f {
  let cell = rmCells[c];
  let bits = cell.x;
  if ((bits & ${OCEAN_BIT}u) != 0u) { return vec2f(select(0.0, ${RockKind.Basalt}.0, p > 0.0), 1.0); }
  var h = p;
  let coverRock = (bits >> ${COVER_SHIFT}u) & 31u;
  let depth = bitcast<f32>(cell.z);
  if (coverRock != 0u && depth > 0.0) {
    if (legacyCoverKind(coverRock) && depth >= ${GEOLOGY_TUNING.byteCover}.0) { return vec2f(f32(coverRock), 1.0); }
    h = p - depth;
  }
  let s0 = cell.w & 0xffffu;
  if (s0 != 0u) {
    let q = rmIntrusions[s0 - 1u];
    if (h < q.y) { return vec2f(q.x, 1.0); }
  }
  let s1 = cell.w >> 16u;
  if (s1 != 0u) {
    let q = rmIntrusions[s1 - 1u];
    if (h < q.y) { return vec2f(q.x, 1.0); }
  }
  let col = rmColumns[bits & ${COLUMN_MASK}u];
  let below = max(0.0, bitcast<f32>(cell.y) - h);
  var top = 0.0;
  var u = col.x;
  var q = 0u;
  for (; q < col.y; q++) {
    u = col.x + q;
    let t = rmUnits[u].y;
    if (below < top + t || t >= ${BASEMENT}.0 || q + 1u == col.y) { break; }
    top += t;
  }
  let thin = ROCK_BAND_CELLS * g;
  let t0 = rmUnits[u].y;
  if (g > 0.0 && t0 < thin && t0 < ${BASEMENT}.0 && q + 1u < col.y) {
    var best = 3.4e38;
    var s = 0.0;
    for (var p2 = 0u; p2 < col.y; p2++) {
      let v = col.x + p2;
      let t = rmUnits[v].y;
      let last = t >= ${BASEMENT}.0 || p2 + 1u == col.y;
      if (t >= thin || last) {
        let d = max(max(s - below, select(below - (s + t), 0.0, last)), 0.0);
        if (d < best) { best = d; u = v; }
      }
      if (last) { break; }
      s += t;
    }
  }
  let unit = rmUnits[u];
  return vec2f(unit.x, unit.z);
}
`;
