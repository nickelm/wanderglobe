/**
 * Where volcanic country keeps its small waters: crater lakes and hot-spring fields. The sites are
 * chosen once per world on the CPU, from hashes of the global cells and the plan's own rivers, so
 * the list and the ground the tile kernel shapes (`poolsWgsl.ts`) come from the same numbers.
 *
 * - **Volcanic ground** is young volcanic rock (basalt, ash and tuff) in the provinces that make
 *   it: the arcs, the hotspots, the rifts, and the basalt islands of the ocean floor.
 * - **A crater lake** is a maar (a pit blown into the plain, with a low ring of tuff round it) or
 *   the crater of a cinder cone. Its level is set under the lowest ground on its rim, so the
 *   water always lies in the ground that is there. Where the land falls away beside it, the rim
 *   is breached and a small valley leads the overflow out.
 * - **A hot-spring field** is an apron of sinter on a gentle slope with a few pools on it, each
 *   lower than the one above. Fields stand at the foot of a cone or a maar's ring where there is
 *   one near, elsewhere alone or in twos along a line.
 *
 * No site touches a river's valley, a lake, the shore or a settlement's fold. The small streams
 * whose whole catchment lies about a crater end in it (`StreamNetwork.drop`).
 */
import * as exact from '../../core/exact';
import { cubeFaceUvToDirection, directionToCubeFace } from '../../core/coords';
import type { CubeFace } from '../../core/coords';
import { Vec3d } from '../../core/vec3d';
import { Biome } from '../biomes';
import { eastNorth } from '../graph/landforms';
import { rockOf, Rock } from '../lithology';
import { Province } from '../provinces';
import { cellArea } from './fields';
import type { WaterFields } from './fields';
import { planGround } from './drawnGround';
import { hash3 } from './hash';
import type { WaterPlanInput } from './plan';
import type { SegmentPool } from './pool';
import type { SegmentBins } from './segmentBins';
import { segmentDistance } from './segmentBins';
import type { StreamNetwork } from './streams';
import { EX, EXTRA_FIELDS } from './types';
import { RIVER_SEGMENT_FIELDS } from '../riverIndex';

export const POOL_SITES = {
  /** Volcanic ground (km²) per crater lake and per hot-spring field. */
  craterArea: 450,
  springArea: 225,
  /** Least distance between two crater lakes that are no pair, and between two fields (m). */
  craterApart: 8500,
  springApart: 4200,
  /** Share of crater lakes with a smaller one beside them, and how far off (m). */
  pair: 0.22,
  pairAt: [1300, 2600] as [number, number],
  /** Share of crater lakes with a hot-spring field at their foot. */
  foot: 0.6,
  /** Share of the other fields with a second one along their line, and how far off (m). */
  line: 0.35,
  lineAt: [800, 1700] as [number, number],
  /** Places tried round a cell, and how far from its center (cells). */
  trials: 40,
  spread: 1.3,
  /** Water radius (m) of a crater lake: least, most, and the exponent of its skewed draw. */
  radius: [125, 450] as [number, number],
  skew: 0.5,
  /** Share of cones among the craters under `coneMax` m. */
  cones: 0.38,
  coneMax: 190,
  /** Slope of a crater's inner wall. */
  inner: [0.55, 0.8] as [number, number],
  /** The most the ground may rise across a maar, a cone and a spring field (m/m). */
  maarSlope: 0.13,
  coneSlope: 0.2,
  springSlope: [0.01, 0.055] as [number, number],
  /**
   * The most uplift and height (m) under a spring field: its apron needs ground without a range's
   * own relief, which the tile kernel grows with both.
   */
  springUplift: 1200,
  springHeight: 800,
  /** The most uplift and height (m) under a crater: above them the peaks' own relief hides it. */
  craterUplift: 2200,
  craterHeight: 1500,
  /** Least height over the sea of the ground a site stands on (m). */
  above: 12,
  /** The largest catchment (km²) of a stream a crater may take in. */
  catchment: 9,
  /** How far a stream may stray from the straight line between its nodes (m). */
  stray: 130,
  /**
   * Radius (m) of a hot-spring pool, and the dry ground kept between two of them: two of the
   * tiles' samples, so no drawn cell holds two levels.
   */
  springRadius: [38, 62] as [number, number],
  springGap: 98,
};

/** A small lake or a field of pools, as the world lists it. */
export interface PoolFeature {
  kind: 'crater-lake' | 'hot-spring' | 'kettle';
  /** Unit direction of the water's center; of a field, its highest pool's. */
  point: [number, number, number];
  /** The water's level (m) there; NaN where only the tile kernel knows it (kettles). */
  level: number;
  /** Radius of the water (m); of a field, of its whole apron. */
  radius: number;
  /** A crater's form. */
  form?: 'maar' | 'cone';
  /** Height of the rim's crest over the water (m), about. */
  rim?: number;
  /** Where the overflow leaves: its direction from the center (rad, east to north) and how far its valley runs (m). */
  outlet?: { heading: number; length: number };
  /** The pools of a hot-spring field, from the highest down. */
  pools?: { point: [number, number, number]; level: number; radius: number }[];
}

/** A site with what the kernel's record needs beyond the feature. */
export interface PoolSite {
  feature: PoolFeature;
  /** Farthest the site shapes the ground from its center (m). */
  reach: number;
  records: number[][];
}

/** Words of a kernel record, by kind. The first six are common to all. */
export const PR = {
  x: 0,
  y: 1,
  z: 2,
  /** Distance from the center past which the record does nothing (m). */
  reach: 3,
  kind: 4,
  /** A number in [0, 100) that sets its noise. */
  phase: 5,
  /** Water radius of the first lobe; the second's center (m, east and north) and radius. */
  r: 6,
  x2: 7,
  y2: 8,
  r2: 9,
  // Craters and spring pools: the level; kettles: the drop under the lowest ground round them.
  level: 10,
  depth: 11,
  // Kettles: the third lobe and the banks' steepness.
  x3: 12,
  y3: 13,
  r3: 14,
  bank: 15,
  // Craters.
  gap: 12,
  ring: 13,
  outer: 14,
  inner: 15,
  outX: 16,
  outY: 17,
  outHalf: 18,
  outLip: 19,
  outFlat: 20,
  outGrade: 21,
  /** A cone's top (m), or below −1e8 for a maar. */
  top: 22,
  /** Width past the crest over which the ground's own relief comes back (m). */
  apron: 23,
  // A spring field: its half-length and half-width, its heading, its plane (height, slopes).
  length: 6,
  width: 7,
  dirX: 8,
  dirY: 9,
  z0: 10,
  gx: 11,
  gy: 12,
} as const;
export const POOL_RECORD = 24;

export const PoolKind = {
  Pond: 0,
  DryHollow: 1,
  Bog: 2,
  Crater: 3,
  SpringField: 4,
  SpringPool: 5,
} as const;
export type PoolKind = (typeof PoolKind)[keyof typeof PoolKind];

/** Provinces of young volcanoes. */
const VOLCANIC: ReadonlySet<number> = new Set([
  Province.VolcanicArc,
  Province.Hotspot,
  Province.Rift,
]);
const DRY: ReadonlySet<number> = new Set([
  Biome.HotDesert,
  Biome.ColdDesert,
  Biome.RockyDesert,
  Biome.RedRockDesert,
  Biome.FogDesert,
]);

/** Whether a cell of this rock and province is young volcanic ground. */
export function isVolcanic(lithology: number, province: number): boolean {
  const rock = rockOf(lithology);
  if (VOLCANIC.has(province)) return rock === Rock.Basalt || rock === Rock.Ash;
  return province === Province.None && rock === Rock.Basalt;
}

/** Circles no site may touch: settlements with their built-up radius (m). */
export interface KeepOut {
  dir: readonly [number, number, number];
  radius: number;
  /** A hamlet, which the water index passes over. */
  hamlet?: true;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const lerp = (r: readonly [number, number], t: number) => r[0] + (r[1] - r[0]) * t;

/** A point `x` m east and `y` m north of unit direction `c` with its frame. */
function offset(
  c: Readonly<Vec3d>,
  e: Readonly<Vec3d>,
  n: Readonly<Vec3d>,
  x: number,
  y: number,
  R: number,
  out = new Vec3d(),
): Vec3d {
  return out
    .copy(c)
    .addScaled(e, x / R)
    .addScaled(n, y / R)
    .normalize();
}

/** The world's sites, and the volcanic ground (km²) their number is taken from. */
export interface PoolSites {
  readonly sites: readonly PoolSite[];
  readonly volcanicKm2: number;
}

export class PoolSiter implements PoolSites {
  readonly sites: PoolSite[] = [];
  /** Volcanic ground (km²) the counts are taken from. */
  volcanicKm2 = 0;
  private readonly ground: (d: Readonly<Vec3d>) => number;
  private readonly wet: Uint8Array;
  /** Streams already taken in by a crater. */
  private readonly dropped = new Set<number>();
  private readonly craters: { p: Vec3d; reach: number; ring: number }[] = [];
  private readonly springs: { p: Vec3d; reach: number }[] = [];

  constructor(
    private readonly input: WaterPlanInput,
    private readonly fields: WaterFields,
    private readonly pool: SegmentPool,
    private readonly rivers: SegmentBins,
    private readonly streams: StreamNetwork | null,
    private readonly keepOut: readonly KeepOut[],
    private readonly salt: number,
  ) {
    this.ground = planGround(input.height, input.n, input.drawn);
    this.wet = this.wetCells();
    if (input.lithology && input.province) this.place();
  }

  /** Cells within two of the sea or a lake. */
  private wetCells(): Uint8Array {
    const { n, height, drainage } = this.input;
    const count = 6 * n * n;
    let wet = new Uint8Array(count);
    for (let c = 0; c < count; c++) if (height[c]! <= 0 || drainage.lakeDepth[c]! > 0) wet[c] = 1;
    // Two passes along the rows and columns of each face; a face's edge counts as wet, for the
    // lattice ends there.
    for (let pass = 0; pass < 2; pass++) {
      const next = wet.slice();
      for (let f = 0; f < 6; f++)
        for (let j = 0; j < n; j++)
          for (let i = 0; i < n; i++) {
            const c = (f * n + j) * n + i;
            if (wet[c]) continue;
            if (i === 0 || j === 0 || i === n - 1 || j === n - 1) next[c] = 1;
            else
              for (const q of [
                c - 1,
                c + 1,
                c - n,
                c + n,
                c - n - 1,
                c - n + 1,
                c + n - 1,
                c + n + 1,
              ])
                if (wet[q]) {
                  next[c] = 1;
                  break;
                }
          }
      wet = next;
    }
    return wet;
  }

  private cellOf(d: Readonly<Vec3d>): number {
    const n = this.input.n;
    const q = directionToCubeFace(d);
    const i = clamp(Math.floor(q.u * n), 0, n - 1);
    const j = clamp(Math.floor(q.v * n), 0, n - 1);
    return (q.face * n + j) * n + i;
  }

  private volcanicAt(c: number): boolean {
    const { lithology, province, height, biome } = this.input;
    return (
      height[c]! > POOL_SITES.above &&
      biome[c] !== Biome.IceSheet &&
      isVolcanic(lithology![c]!, province![c]!)
    );
  }

  private place(): void {
    const t = POOL_SITES;
    const { n, radius } = this.input;
    const { salt } = this;
    const cells: number[] = [];
    let km2 = 0;
    for (let c = 0; c < 6 * n * n; c++) {
      if (!this.volcanicAt(c)) continue;
      km2 += cellArea(n, c % n, Math.floor((c % (n * n)) / n), radius) / 1e6;
      if (!this.wet[c] && this.fields.slope[c]! < 0.3) cells.push(c);
    }
    this.volcanicKm2 = km2;
    const ranked = (k: number) =>
      cells
        .map((c) => ({ c, u: hash3(c, k, salt) }))
        .sort((a, b) => a.u - b.u || a.c - b.c)
        .map((x) => x.c);
    // Crater lakes: the cells in the order of a hash, until their share of the ground is served.
    const craters = Math.round(km2 / t.craterArea);
    for (const c of ranked(41)) {
      if (this.craters.length >= craters) break;
      const p = this.around(c, 0);
      if (this.near(this.craters, p, t.craterApart - 2000)) continue;
      const made = this.search(c, (d, k) => this.crater(d, c * 64 + k, false, t.craterApart));
      if (!made || hash3(c, 42, salt) >= t.pair || this.craters.length >= craters) continue;
      // A smaller one beside it, on one of a few bearings.
      const e = new Vec3d();
      const no = new Vec3d();
      eastNorth(made, e, no);
      for (let k = 0; k < 12; k++) {
        const a = 2 * Math.PI * hash3(c, 200 + k, salt);
        const far = lerp(t.pairAt, hash3(c, 220 + k, salt));
        const d = offset(made, e, no, far * exact.cos(a), far * exact.sin(a), radius);
        if (this.crater(d, c * 64 + 48 + k, true, 0)) break;
      }
    }
    // Hot springs: first at the craters' feet, then anywhere on volcanic ground.
    const fields = Math.round(km2 / t.springArea);
    this.craters.slice().forEach((q, k) => {
      if (this.springs.length >= fields || hash3(k, 43, salt) >= t.foot) return;
      const e = new Vec3d();
      const no = new Vec3d();
      eastNorth(q.p, e, no);
      // The lowest of the bearings first: springs rise where the slope meets the plain.
      const tries = [...Array(14).keys()]
        .map((i) => {
          const a = 2 * Math.PI * ((i + hash3(k, 240 + i, salt)) / 14);
          const far = q.reach + 260 + 500 * hash3(k, 260 + i, salt);
          const d = offset(q.p, e, no, far * exact.cos(a), far * exact.sin(a), radius);
          return { d, i, h: this.ground(d) };
        })
        .sort((a, b) => a.h - b.h || a.i - b.i);
      for (const { d, i } of tries) if (this.spring(d, k * 64 + i + 7_000_000, 0)) break;
    });
    for (const c of ranked(44)) {
      if (this.springs.length >= fields) break;
      if (this.near(this.springs, this.around(c, 0), t.springApart - 2000)) continue;
      const made = this.search(c, (d, k) => this.spring(d, c * 64 + k + 8_000_000, t.springApart));
      if (!made || hash3(c, 45, salt) >= t.line || this.springs.length >= fields) continue;
      const e = new Vec3d();
      const no = new Vec3d();
      eastNorth(made, e, no);
      for (let k = 0; k < 10; k++) {
        const a = 2 * Math.PI * hash3(c, 280 + k, salt);
        const far = lerp(t.lineAt, hash3(c, 300 + k, salt));
        const d = offset(made, e, no, far * exact.cos(a), far * exact.sin(a), radius);
        if (this.spring(d, c * 64 + 48 + k + 8_000_000, 0)) break;
      }
    }
    if (this.streams) this.streams.drop([...this.dropped]);
  }

  /** The k-th place tried round cell `c`. */
  private around(c: number, k: number): Vec3d {
    const n = this.input.n;
    const s = k === 0 ? 0 : POOL_SITES.spread;
    const i = (c % n) + 0.5 + 2 * s * (hash3(c, 100 + k, this.salt) - 0.5);
    const j = (Math.floor(c / n) % n) + 0.5 + 2 * s * (hash3(c, 140 + k, this.salt) - 0.5);
    return cubeFaceUvToDirection(
      Math.floor(c / (n * n)) as CubeFace,
      clamp(i / n, 1e-6, 1 - 1e-6),
      clamp(j / n, 1e-6, 1 - 1e-6),
    );
  }

  private search(c: number, make: (d: Vec3d, k: number) => Vec3d | null): Vec3d | null {
    for (let k = 1; k <= POOL_SITES.trials; k++) {
      const made = make(this.around(c, k), k);
      if (made) return made;
    }
    return null;
  }

  private near(list: readonly { p: Vec3d }[], p: Readonly<Vec3d>, m: number): boolean {
    const cos = exact.cos(m / this.input.radius);
    return list.some((q) => q.p.dot(p) > cos);
  }

  /** Whether `reach` m round `p` stand clear of what else shapes the ground there. */
  private clear(p: Readonly<Vec3d>, reach: number): boolean {
    const R = this.input.radius;
    for (const s of this.keepOut) {
      const m = 1.6 * s.radius + 350 + reach + 150;
      if (p.x * s.dir[0] + p.y * s.dir[1] + p.z * s.dir[2] > exact.cos(m / R)) return false;
    }
    for (const list of [this.craters, this.springs])
      for (const q of list) if (q.p.dot(p) > exact.cos((reach + q.reach + 40) / R)) return false;
    // Rivers: past their valley's floor and the rise of its foot.
    const d = this.pool.all.data;
    const x = this.pool.extra;
    for (const s of this.rivers.nearPoint(p, reach + 1800)) {
      const o = s * EXTRA_FIELDS;
      const half =
        0.5 * Math.max(d[s * RIVER_SEGMENT_FIELDS + 6]!, d[s * RIVER_SEGMENT_FIELDS + 7]!);
      const floor = Math.max(x[o + EX.floorA]!, x[o + EX.floorB]!, x[o + EX.rightFloorA]!);
      if (segmentDistance(d, s, p, R) < reach + half + Math.min(1.34 * floor, 1500) + 120)
        return false;
    }
    return true;
  }

  /** Heights of the ground on a ring of `r` m round `p`: a value per bearing. */
  private ring(p: Readonly<Vec3d>, e: Vec3d, n: Vec3d, r: number, count: number): number[] {
    const q = new Vec3d();
    return [...Array(count).keys()].map((i) => {
      const a = (2 * Math.PI * i) / count;
      return this.ground(offset(p, e, n, r * exact.cos(a), r * exact.sin(a), this.input.radius, q));
    });
  }

  /** Makes a crater lake at `p` if the ground takes one: its center, or null. */
  private crater(p: Vec3d, id: number, small: boolean, apart: number): Vec3d | null {
    const t = POOL_SITES;
    const { salt } = this;
    const R = this.input.radius;
    const u = (k: number) => hash3(id, k, salt);
    const c = this.cellOf(p);
    if (!this.volcanicAt(c) || this.wet[c]) return null;
    if ((this.input.uplift?.[c] ?? 0) > t.craterUplift) return null;
    if (this.input.height[c]! > t.craterHeight) return null;
    // Few in the deserts, whose craters stand dry.
    if (DRY.has(this.input.biome[c]!) && u(1) < 0.6) return null;
    if (apart > 0 && this.near(this.craters, p, apart)) return null;
    const r = small
      ? lerp([125, 175], u(2))
      : Math.min(t.radius[1], t.radius[0] * exact.pow(1 - u(2), -t.skew));
    const cone = r < t.coneMax && u(3) < t.cones;
    const inner = lerp(t.inner, u(4));
    const e = new Vec3d();
    const n = new Vec3d();
    eastNorth(p, e, n);
    // A second vent makes the water a figure of eight now and then.
    const twin = u(5) < 0.3 && !cone;
    const bearing = 2 * Math.PI * u(6);
    const r2 = twin ? r * (0.55 + 0.35 * u(7)) : 0;
    const off = twin ? 0.85 * r + 0.45 * r2 : 0;
    const width = 1.12 * Math.max(r, off + r2);
    let level: number;
    let gap: number;
    let ringH: number;
    let outer: number;
    let top = -1e9;
    let flank: number;
    let rim: number;
    if (cone) {
      const base = this.ring(p, e, n, r + 200, 16);
      const lo = Math.min(...base);
      const hi = Math.max(...base);
      if (lo < t.above || (hi - lo) / (2 * (r + 200)) > t.coneSlope) return null;
      const height = 70 + 110 * u(8);
      const sunk = 24 + 30 * u(9);
      top = hi + height;
      level = top - sunk;
      gap = sunk / inner;
      ringH = 0;
      outer = 0.4 + 0.12 * u(10);
      flank = (top - lo) / outer + 60;
      rim = sunk;
    } else {
      const ring0 = 8 + 18 * u(8) * u(9) * 2;
      const drop = 5 + 11 * u(10) + 0.012 * r;
      // The level lies under the lowest ground of the rim, found where the wall meets it.
      gap = 60;
      const base = this.ring(p, e, n, width + gap, 24);
      const lo = Math.min(...base);
      const hi = Math.max(...base);
      if (lo - drop < t.above || (hi - lo) / (2 * (width + gap)) > t.maarSlope) return null;
      const mean = base.reduce((a, b) => a + b, 0) / base.length;
      level = lo - drop;
      ringH = ring0;
      gap = clamp((mean - level + ring0) / inner, 40, 120);
      outer = 0.09 + 0.09 * u(11);
      flank = ring0 / outer + 80;
      rim = mean - level + ring0;
    }
    const crest = width + gap;
    const apron = clamp(0.6 * crest + flank, 220, 700);
    const reach = crest + Math.max(flank, apron) + 40;
    if (!this.clear(p, crest + 0.6 * flank)) return null;
    // Streams: those whose whole catchment lies about the crater end in it; no other may pass.
    const taken: number[] = [];
    if (this.streams)
      for (const s of this.streams.linksAt(p, crest + t.stray)) {
        if (this.dropped.has(s.cell)) continue;
        if (this.fields.area[s.cell]! > t.catchment) return null;
        const up = this.streams.upstream(s.cell, 12);
        if (!up) return null;
        taken.push(...up);
      }
    // The outlet: the bearing on which a valley of an even fall reaches daylight soonest.
    let outlet: { heading: number; length: number } | null = null;
    const lip = 0.9 + 1.4 * u(12);
    let flat = 60;
    let grade = 0;
    if (cone) {
      const low = this.ring(p, e, n, crest + 0.7 * flank, 16);
      let k = 0;
      low.forEach((h, i) => {
        if (h < low[k]!) k = i;
      });
      const heading = (2 * Math.PI * k) / 16 + 0.35 * (u(13) - 0.5);
      outlet = { heading, length: flank };
      flat = gap + 20;
      grade = 0.74 * outer;
    } else {
      const q = new Vec3d();
      let best = 900;
      for (let i = 0; i < 24; i++) {
        const a = (2 * Math.PI * i) / 24;
        for (let far = 90; far < best; far += 30) {
          const h = this.ground(
            offset(p, e, n, (width + far) * exact.cos(a), (width + far) * exact.sin(a), R, q),
          );
          if (h > level + lip - 0.008 * (far - 60)) continue;
          best = far;
          outlet = { heading: a, length: far };
          break;
        }
      }
      if (outlet) grade = 0.008;
    }
    const heading = outlet?.heading ?? 0;
    const rec = new Array<number>(POOL_RECORD).fill(0);
    rec[PR.x] = p.x;
    rec[PR.y] = p.y;
    rec[PR.z] = p.z;
    rec[PR.reach] = Math.max(reach, outlet ? crest + outlet.length + 160 : 0);
    rec[PR.kind] = PoolKind.Crater;
    rec[PR.phase] = 100 * u(14);
    rec[PR.r] = r;
    rec[PR.x2] = off * exact.cos(bearing);
    rec[PR.y2] = off * exact.sin(bearing);
    rec[PR.r2] = r2;
    rec[PR.level] = level;
    rec[PR.depth] = 14 + 0.12 * r + 18 * u(15);
    rec[PR.gap] = gap;
    rec[PR.ring] = ringH;
    rec[PR.outer] = outer;
    rec[PR.inner] = inner;
    rec[PR.outX] = outlet ? exact.cos(heading) : 0;
    rec[PR.outY] = outlet ? exact.sin(heading) : 0;
    rec[PR.outHalf] = 26 + 14 * u(16);
    rec[PR.outLip] = lip;
    rec[PR.outFlat] = flat;
    rec[PR.outGrade] = grade;
    rec[PR.top] = top;
    rec[PR.apron] = apron;
    for (const s of taken) this.dropped.add(s);
    this.craters.push({ p, reach: crest + flank, ring: crest });
    this.sites.push({
      feature: {
        kind: 'crater-lake',
        point: [p.x, p.y, p.z],
        level,
        radius: r,
        form: cone ? 'cone' : 'maar',
        rim,
        ...(outlet ? { outlet } : {}),
      },
      reach: rec[PR.reach],
      records: [rec],
    });
    return p;
  }

  /** Makes a hot-spring field at `p` if the ground takes one: its center, or null. */
  private spring(p: Vec3d, id: number, apart: number): Vec3d | null {
    const t = POOL_SITES;
    const { salt } = this;
    const R = this.input.radius;
    const u = (k: number) => hash3(id, k, salt);
    const c = this.cellOf(p);
    if (!this.volcanicAt(c) || this.wet[c]) return null;
    if ((this.input.uplift?.[c] ?? 0) > t.springUplift) return null;
    if (this.input.height[c]! > t.springHeight) return null;
    if (apart > 0 && this.near(this.springs, p, apart)) return null;
    const e = new Vec3d();
    const n = new Vec3d();
    eastNorth(p, e, n);
    const g = this.ring(p, e, n, 220, 8);
    if (Math.min(...g) < t.above) return null;
    const gx = (g[0]! - g[4]!) / 440;
    const gy = (g[2]! - g[6]!) / 440;
    const slope = exact.hypot(gx, gy);
    if (slope < t.springSlope[0] || slope > t.springSlope[1]) return null;
    // Rows of pools down the slope: one or two to a row, two to four rows.
    const down = [-gx / slope, -gy / slope] as const;
    const across = [-down[1], down[0]] as const;
    const rows = 2 + Math.floor(2.4 * u(1));
    const pools: { a: number; b: number; r: number }[] = [];
    let a = 0;
    let was = 0;
    let half = 0;
    for (let i = 0; i < rows; i++) {
      const two = u(20 + i) < 0.42;
      const r1 = lerp(t.springRadius, u(30 + i));
      const r2 = lerp(t.springRadius, u(40 + i));
      const big = two ? Math.max(r1, r2) : r1;
      if (i > 0) a += was + big + t.springGap + 14;
      const sway = 110 * (u(50 + i) - 0.5);
      if (two) {
        const apartB = 0.5 * (r1 + r2 + t.springGap + 16 * u(60 + i));
        // One of the two stands a little farther down the slope.
        const lead = 50 * (u(65 + i) - 0.5);
        pools.push(
          { a: a - lead, b: sway - apartB, r: r1 },
          { a: a + lead, b: sway + apartB, r: r2 },
        );
        half = Math.max(half, apartB + big + 30);
      } else {
        pools.push({ a, b: sway, r: r1 });
        half = Math.max(half, r1 + 60);
      }
      was = big;
    }
    // The field's middle lies on `p`.
    const mid = a / 2;
    const length = a / 2 + 60 + 110;
    const width = half + 90;
    const own = 1.25 * Math.max(length, width);
    // The slope settles to the apron's plane from farther out, less where a valley passes.
    const reach = Math.max(length, width) + 330;
    if (!this.clear(p, own)) return null;
    if (
      this.streams &&
      this.streams.linksAt(p, own + t.stray).some((s) => !this.dropped.has(s.cell))
    )
      return null;
    const z0 = this.ground(p) + 1.2;
    const plane = (x: number, y: number) => z0 + gx * x + gy * y;
    const phase = 100 * u(2);
    const field = new Array<number>(POOL_RECORD).fill(0);
    field[PR.x] = p.x;
    field[PR.y] = p.y;
    field[PR.z] = p.z;
    field[PR.reach] = reach;
    field[PR.kind] = PoolKind.SpringField;
    field[PR.phase] = phase;
    field[PR.length] = length;
    field[PR.width] = width;
    field[PR.dirX] = down[0];
    field[PR.dirY] = down[1];
    field[PR.z0] = z0;
    field[PR.gx] = gx;
    field[PR.gy] = gy;
    const records = [field];
    const made: NonNullable<PoolFeature['pools']> = [];
    pools.forEach((q, i) => {
      const s = q.a - mid;
      const x = down[0] * s + across[0] * q.b;
      const y = down[1] * s + across[1] * q.b;
      const at = offset(p, e, n, x, y, R);
      // The water lies a little under the apron at the pool's middle: cut in above, dammed below.
      const level = plane(x, y) - 0.25 - 0.3 * u(70 + i);
      const rec = new Array<number>(POOL_RECORD).fill(0);
      rec[PR.x] = at.x;
      rec[PR.y] = at.y;
      rec[PR.z] = at.z;
      rec[PR.reach] = q.r + 150;
      rec[PR.kind] = PoolKind.SpringPool;
      rec[PR.phase] = (phase + 13.7 * (i + 1)) % 100;
      rec[PR.r] = q.r;
      rec[PR.level] = level;
      rec[PR.depth] = 0.8 + 1.2 * u(80 + i);
      records.push(rec);
      made.push({ point: [at.x, at.y, at.z], level, radius: q.r });
    });
    made.sort((a, b) => b.level - a.level);
    this.springs.push({ p, reach: own });
    this.sites.push({
      feature: {
        kind: 'hot-spring',
        point: made[0]!.point,
        level: made[0]!.level,
        radius: Math.max(length, width),
        pools: made,
      },
      reach: reach + 160,
      records,
    });
    return p;
  }
}
