/**
 * The big forms (P-052, WP-2.155): where a world's mesa countries are and the forms that stand in
 * them. So far the mesas, buttes and fins of flat-lying layered rock in dry land.
 *
 * **The rock decides where** (D-960). A cell of the global grid can carry them where the climate
 * is dry, the beds lie flat, no intrusion or thick cover hides them, and the plain has been worn
 * down through a hard bed into the soft one under it, by `MESA_COUNTRY.worn` m: what still stands
 * is that hard bed, its foot at the height where the rock record has the contact. Nothing about
 * the record is changed for a form; its walls cut the beds that are there. A country is the
 * round of ground, 5 to 9 km in radius, where most cells can carry them on one contact.
 *
 * **Drama decides how large**: a country draws how much of the hard bed is left, the rim's height
 * over the contact, once, so every cap of the country stands at one level.
 *
 * **The layout follows the retreat.** The scarps wear back down the dip. The mesas stand on that
 * side; up the dip from each run its outliers, ever smaller, the last a butte or a spire; and
 * sets of fins stand along the joints beside a mesa.
 *
 * Placed after the graph and the water plan, from the ground before any water (`bare`, the same on
 * every GPU), from a stream of its own (`rng(seed, 'big-forms')`), in counts, never in time. A form
 * keeps clear of rivers, streams, lakes, the settlements and the graph's roads, or is left out.
 *
 * The records are the world's own for now: the contract with the game does not export them.
 */
import * as exact from '../../core/exact';
import {
  cubeFaceUvToDirection,
  directionToCubeFace as directionToCubeFaceInto,
} from '../../core/coords';
import type { CubeFace } from '../../core/coords';
import { rng } from '../../core/rng';
import type { Rng, WorldSeed } from '../../core/rng';
import { tileNumber } from '../../core/tileNumber';
import { TILE_BORDER, TILE_STRIDE, TILE_TEXELS, tileKey, tileKeyString } from '../../core/tiles';
import type { TileKey } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import { Biome } from '../biomes';
import type { GeologyRecord } from '../geology/record';
import { newRockSample, RockFunction } from '../geology/rockAt';
import { RockKind } from '../geology/rocks';
import type { SettlementList } from '../graph/graph';
import { cellCenterDirection } from '../rivers';
import { FORM_SHAPE, fallReach, formsWithin, packForms, rampFor, rampGround } from './formShape';
import type { FormShape } from './formShape';

/** Tuning, chosen for look. Lengths in meters. */
export const MESA_COUNTRY = {
  /** Countries per world, and forms per country, at most. */
  countries: 8,
  forms: 48,
  /**
   * Buttes by the roads and tracks over and above those (P-052's targets): at most so many, where
   * a stretch has no form within `bare` m of it.
   */
  wayside: 12,
  bare: 850,
  /** Centers of two countries at least this far apart. */
  spacing: 45_000,
  /** Sites compared by their washes: so many, so far apart; and what a meter of wash costs one. */
  looked: 60,
  lookedSpacing: 8000,
  wash: 0.05,
  /** A country's radius. */
  radius: [5000, 9000] as [number, number],
  /** The share of its cells that must carry forms. */
  share: 0.7,
  /** How far the plain lies under the contact of the hard bed and the soft one. */
  worn: [35, 185] as [number, number],
  /** The hard rock over the contact, at least. */
  cap: 120,
  /** The beds' dip at most (rad), the cover over them (m), the forest (0..255), the ground's range. */
  dip: 0.03,
  cover: 20,
  forest: 70,
  relief: 220,
  /** The rim over the contact, by drama. */
  rim: [150, 235] as [number, number],
  /** The bench over the contact, as a share of the rim. */
  bench: [0.42, 0.6] as [number, number],
  /** The share of a country's mesas with a sand ramp up to the cap (D-965). */
  ramps: 1 / 3,
  /** A ramp's sand ends at least this far (m) from the wall of another form. */
  rampClear: 40,
  /** Clear of channels, roads and settlements, beyond the skirt. */
  water: 60,
  road: 60,
  settlement: 500,
  /** Tiles under a wall draw finer (`BigForms.error`): per meter of spacing, this far out (m). */
  error: 5.3,
  wallMargin: 60,
};
const M = MESA_COUNTRY;

export type BigFormKind = 'mesa' | 'butte' | 'fin';

/** A country of forms: one rock, one contact, one level of caps. */
export interface FormCountry {
  /** Its middle (unit direction) and radius (m). */
  at: Vec3d;
  radius: number;
  /** The structural domain, and its column's unit whose top is the contact (the soft rock). */
  domain: number;
  unit: number;
  cap: RockKind;
  soft: RockKind;
  /** The contact at the middle (m over the sea), the rim and the bench over it (m). */
  contact: number;
  rim: number;
  bench: number;
  /** 0..1: how much of the hard bed is left. */
  drama: number;
  /** The direction the scarps wear back in, and the joints' (rad, on the face from u toward v). */
  retreat: number;
  joint: number;
}

export interface BigForm {
  kind: BigFormKind;
  /** Its country's index. */
  country: number;
  at: Vec3d;
  face: CubeFace;
  /** The contact's and the rim's altitude at its middle, and the ground's before it (m). */
  contact: number;
  top: number;
  ground: number;
  /** The mean and the longest reach of its cap's outline (m). */
  radius: number;
  extent: number;
  cap: RockKind;
  shape: FormShape;
}

/** The big forms of a world as plain data, as the world graph carries them (`WorldGraph.forms`). */
export interface WorldForms {
  countries: FormCountry[];
  /** `BigForm.country` counts in `countries`. */
  forms: BigForm[];
  /** The version of the rivers they keep clear of (`waterVersion`). */
  water: number;
}

/** What the forms are placed from. */
interface Lines {
  count: number;
  offsets: ArrayLike<number>;
  points: ArrayLike<number>;
}
export interface BigFormsInput {
  seed: WorldSeed;
  radius: number;
  /** The global grid: cells per face edge, the eroded heights, the biomes, forest and lakes. */
  n: number;
  height: Float32Array;
  biome: Uint8Array;
  forest: Uint8Array;
  lakeDepth: Float32Array;
  geology: GeologyRecord;
  settlements: Pick<SettlementList, 'points'>;
  /** Built-up radius per settlement (m). */
  settlementRadius: (i: number) => number;
  roads: Lines;
  /** The tracks, which no form stands on. */
  tracks?: Lines;
  /** Exact heights of data tiles before any water (`TileSynthesizer.bare`). */
  bare: (keys: readonly TileKey[]) => Promise<{ key: TileKey; height: Float32Array }[]>;
  /** Pieces of channels within `reach` m of a point: two directions and a width (m) each. */
  channels: (at: Readonly<Vec3d>, reach: number) => ArrayLike<number>;
}

const DRY: ReadonlySet<number> = new Set([
  Biome.HotDesert,
  Biome.ColdDesert,
  Biome.RockyDesert,
  Biome.RedRockDesert,
  Biome.Shrubland,
]);
const HARD: ReadonlySet<number> = new Set([
  RockKind.Sandstone,
  RockKind.Limestone,
  RockKind.Dolomite,
  RockKind.Conglomerate,
]);
const SOFT: ReadonlySet<number> = new Set([RockKind.Shale, RockKind.Evaporite]);

const directionToCubeFace = (d: Readonly<Vec3d>) =>
  directionToCubeFaceInto(d, { face: 0, u: 0, v: 0 });

const length = (x: number, y: number) => Math.sqrt(x * x + y * y);

const LEVEL = 6;
const FACE_SAMPLES = TILE_TEXELS << LEVEL;

/** Whether the ground at `d` has the climate and the cover of a mesa country. */
function dry({ n, biome, forest, lakeDepth }: BigFormsInput, d: Readonly<Vec3d>): boolean {
  const q = directionToCubeFace(d);
  const cell = (v: number) => Math.min(n - 1, Math.floor(v * n));
  const c = (q.face * n + cell(q.v)) * n + cell(q.u);
  return DRY.has(biome[c]!) && forest[c]! <= M.forest && lakeDepth[c]! <= 0;
}

/** The cells that can carry a mesa country, each with its contact: the soft unit's index, or −1. */
function carriers(
  input: BigFormsInput,
  rocks: RockFunction,
): { unit: Int16Array; domain: Int32Array } {
  const { height, biome, forest, lakeDepth, geology: g, n } = input;
  const unit = new Int16Array(height.length).fill(-1);
  const domain = new Int32Array(height.length).fill(-1);
  const at = newRockSample();
  const d = new Vec3d();
  for (let c = 0; c < height.length; c++) {
    const h = height[c]!;
    if (h < 15 || !DRY.has(biome[c]!) || forest[c]! > M.forest || lakeDepth[c]! > 0) continue;
    cellCenterDirection(n, c, d);
    rocks.sample(d, h, at, h);
    if (at.intrusion >= 0 || at.dip > M.dip || at.coverDepth > M.cover) continue;
    const column = g.domainColumn[at.domain]!;
    const start = g.columnStart[column]!;
    const depth = -at.s;
    let top = 0;
    let hard = 0;
    for (let q = 0; q < g.columnLength[column]!; q++) {
      const rock = g.unitRock[start + q]!;
      const thick = g.unitThickness[start + q]!;
      if (SOFT.has(rock) && hard >= M.cap && depth < top + thick) {
        const worn = depth - top;
        if (worn >= M.worn[0] && worn <= M.worn[1]) {
          unit[c] = q;
          domain[c] = at.domain;
        }
      }
      if (depth < top) break;
      hard = HARD.has(rock) ? hard + thick : 0;
      top += thick;
    }
  }
  return { unit, domain };
}

/** The countries' middles (global cells) and radii, the best first. */
function siteCountries(
  input: BigFormsInput,
  cells: { unit: Int16Array; domain: Int32Array },
): { cell: number; radius: number }[] {
  const { n, height, radius: R } = input;
  const size = ((Math.PI / 2) * R) / n;
  const reach = Math.ceil(M.radius[1] / size);
  const edge = reach + 2;
  const found: { cell: number; radius: number; score: number }[] = [];
  for (let face = 0; face < 6; face++)
    for (let j = edge; j < n - edge; j++)
      for (let i = edge; i < n - edge; i++) {
        const cell = (face * n + j) * n + i;
        const u = cells.unit[cell]!;
        if (u < 0) continue;
        const k = cells.domain[cell]!;
        // The widest round that keeps its share, ring by ring.
        let kept = 0;
        let all = 0;
        let lo = Infinity;
        let hi = -Infinity;
        let wide = 0;
        for (let r = 0; r <= reach; r++) {
          for (let b = -r; b <= r; b++)
            for (let a = -r; a <= r; a++) {
              if (Math.max(Math.abs(a), Math.abs(b)) !== r || a * a + b * b > (r + 0.5) * (r + 0.5))
                continue;
              const c = cell + b * n + a;
              all++;
              if (cells.unit[c] === u && cells.domain[c] === k) kept++;
              lo = Math.min(lo, height[c]!);
              hi = Math.max(hi, height[c]!);
            }
          if (kept < M.share * all || hi - lo > M.relief) break;
          wide = r;
        }
        const radius = Math.min(M.radius[1], (wide + 0.5) * size);
        if (radius < M.radius[0]) continue;
        found.push({ cell, radius, score: radius * (kept / all) - 4 * (hi - lo) });
      }
  // The best of each neighborhood, then those by the room their washes leave.
  const apart = (count: number, spacing: number) => {
    found.sort((a, b) => b.score - a.score || a.cell - b.cell);
    const out: (typeof found)[number][] = [];
    const at: Vec3d[] = [];
    for (const f of found) {
      if (out.length >= count) break;
      const d = cellCenterDirection(n, f.cell);
      if (at.some((o) => o.distanceTo(d) * R < spacing)) continue;
      out.push(f);
      at.push(d);
    }
    return out;
  };
  const near = apart(M.looked, M.lookedSpacing);
  for (const f of near) {
    const c = input.channels(cellCenterDirection(n, f.cell), f.radius);
    let wash = 0;
    for (let k = 0; k + 6 < c.length; k += 7)
      wash +=
        R * new Vec3d(c[k], c[k + 1], c[k + 2]).distanceTo(new Vec3d(c[k + 3], c[k + 4], c[k + 5]));
    f.score -= M.wash * wash;
  }
  found.splice(0, found.length, ...near);
  return apart(M.countries, M.spacing);
}

/** The face's frame at a direction: samples of level 6 and meters along u, and across it. */
class Frame {
  readonly face: CubeFace;
  readonly u: number;
  readonly v: number;
  readonly ex: Vec3d;
  readonly ey: Vec3d;
  readonly jxx: number;
  readonly jxy: number;
  readonly jyy: number;

  constructor(
    readonly at: Vec3d,
    readonly radius: number,
  ) {
    const q = directionToCubeFace(at);
    this.face = q.face;
    this.u = q.u * FACE_SAMPLES;
    this.v = q.v * FACE_SAMPLES;
    const step = 1 / FACE_SAMPLES;
    const along = (du: number, dv: number) =>
      cubeFaceUvToDirection(q.face, q.u + du * step, q.v + dv * step)
        .sub(cubeFaceUvToDirection(q.face, q.u - du * step, q.v - dv * step))
        .scale(radius / 2);
    const tu = along(1, 0);
    const tv = along(0, 1);
    this.jxx = tu.length();
    this.ex = tu.clone().scale(1 / this.jxx);
    this.jxy = tv.dot(this.ex);
    this.ey = tv.clone().addScaled(this.ex, -this.jxy);
    this.jyy = this.ey.length();
    this.ey.scale(1 / this.jyy);
  }

  /** The direction (x, y) m from the middle. */
  point(x: number, y: number): Vec3d {
    return this.at
      .clone()
      .addScaled(this.ex, x / this.radius)
      .addScaled(this.ey, y / this.radius)
      .normalize();
  }
  /** Meters from the middle to a direction near it. */
  local(d: Readonly<Vec3d>): [number, number] {
    const v = d.clone().sub(this.at);
    return [v.dot(this.ex) * this.radius, v.dot(this.ey) * this.radius];
  }
}

/** A piece of something to keep clear of: a segment and how near it may come (m). */
type Keep = [ax: number, ay: number, bx: number, by: number, clear: number];
function toSegment(x: number, y: number, [ax, ay, bx, by]: Keep): number {
  const ex = bx - ax;
  const ey = by - ay;
  const l2 = ex * ex + ey * ey;
  const t = l2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * ex + (y - ay) * ey) / l2)) : 0;
  const dx = x - ax - t * ex;
  const dy = y - ay - t * ey;
  return Math.sqrt(dx * dx + dy * dy);
}

/** A mesa's or a butte's outline: lobes and cusped bays, a little longer along the joints. */
function roundOutline(r: Rng, radius: number, joint: number, bays: number): Float32Array {
  const n = Math.min(48, Math.max(14, Math.round((2 * Math.PI * radius) / 95)));
  const long = radius < 80 ? r.range(1.3, 2.2) : r.range(1.05, 1.6);
  const lobes = [2, 3].map((k) => ({ k, a: r.range(0.04, 0.11), p: r.range(0, 2 * Math.PI) }));
  // Bays: heads of canyons cut into the scarp, promontories between them.
  const cuts = Array.from({ length: bays }, (_, i) => ({
    at: ((i + r.range(-0.3, 0.3)) / Math.max(1, bays)) * 2 * Math.PI,
    deep: r.range(0.22, 0.5),
    wide: r.range(0.16, 0.3),
  }));
  const spin = r.range(0, 2 * Math.PI);
  const out = new Float32Array(2 * n);
  for (let k = 0; k < n; k++) {
    const a = ((k + r.range(-0.22, 0.22)) / n) * 2 * Math.PI;
    let s = 1 + r.range(-0.07, 0.07);
    for (const l of lobes) s += l.a * exact.sin(l.k * a + l.p);
    for (const b of cuts) {
      let w = a - b.at - spin;
      w -= 2 * Math.PI * Math.round(w / (2 * Math.PI));
      const t = w / b.wide;
      s *= 1 - b.deep / (1 + t * t * t * t);
    }
    const x = radius * s * Math.sqrt(long) * exact.cos(a);
    const y = (radius * s * exact.sin(a)) / Math.sqrt(long);
    out[2 * k] = x * exact.cos(joint) - y * exact.sin(joint);
    out[2 * k + 1] = x * exact.sin(joint) + y * exact.cos(joint);
  }
  return out;
}
/** A fin's: a blade along the joints, bent a little, of uneven width. */
function finOutline(r: Rng, half: number, width: number, joint: number): Float32Array {
  const n = 6;
  const bend = r.range(-0.05, 0.05);
  const side = (s: number) =>
    Array.from({ length: n }, (_, k): [number, number] => {
      const t = -1 + (2 * (k + 0.5)) / n;
      const w = width * (1 - 0.55 * t * t * t * t) * r.range(0.75, 1.2);
      return [t * half, s * w + bend * half * (t * t - 0.4)];
    });
  const points = [
    [-half, bend * half * 0.6] as [number, number],
    ...side(-1),
    [half, bend * half * 0.6] as [number, number],
    ...side(1).reverse(),
  ];
  const out = new Float32Array(2 * points.length);
  points.forEach(([x, y], k) => {
    out[2 * k] = x * exact.cos(joint) - y * exact.sin(joint);
    out[2 * k + 1] = x * exact.sin(joint) + y * exact.cos(joint);
  });
  return out;
}

/**
 * Whether a wall of form `f` stands on the tile (x, y) of `size` level-6 samples, or within
 * `MESA_COUNTRY.wallMargin` of it: its outline, or the upper bed's rim set back from it. A cap's
 * middle has none.
 */
function wallOn(f: BigForm, x: number, y: number, size: number): boolean {
  const { u, v, jxx, jxy, jyy, outline, tier, setback } = f.shape;
  const margin = Math.max(M.wallMargin, tier > 0 ? 1.4 * setback : 0) / Math.min(jxx, jyy);
  const x0 = x * size - u - margin;
  const y0 = y * size - v - margin;
  const span = size + 2 * margin;
  const reach = (f.extent + M.wallMargin) / Math.min(jxx, jyy);
  if (x0 > reach || y0 > reach || x0 + span < -reach || y0 + span < -reach) return false;
  const n = outline.length / 2;
  const at = (k: number): [number, number] => {
    const dv = outline[2 * k + 1]! / jyy;
    return [(outline[2 * k]! - jxy * dv) / jxx - x0, dv - y0];
  };
  let [ax, ay] = at(n - 1);
  for (let k = 0; k < n; k++) {
    const [bx, by] = at(k);
    // The part of the edge inside the square 0..span.
    let from = 0;
    let to = 1;
    for (const [p, d] of [
      [ax, bx - ax],
      [ay, by - ay],
    ] as const) {
      if (d === 0) {
        if (p < 0 || p > span) to = -1;
        continue;
      }
      const [s, e] = [-p / d, (span - p) / d];
      from = Math.max(from, Math.min(s, e));
      to = Math.min(to, Math.max(s, e));
    }
    if (from <= to) return true;
    [ax, ay] = [bx, by];
  }
  return false;
}

/** The forms of a world, and what the tiles, the detail kernel and its twin read of them. */
export class BigForms {
  private readonly packed = new Map<string, Float32Array | null>();
  private readonly errors = new Map<number, number>();

  constructor(
    readonly countries: readonly FormCountry[],
    readonly forms: readonly BigForm[],
  ) {}

  /** The forms that can change the samples of a data tile, packed (`packForms`), or null. */
  forTile(k: TileKey): Float32Array | null {
    const key = tileKeyString(k);
    let words = this.packed.get(key);
    if (words === undefined) {
      if (this.packed.size > 20_000) this.packed.clear();
      this.packed.set(key, (words = this.pack(k)));
    }
    return words;
  }

  /**
   * What tile `t`'s vertices miss of the walls that stand on it, as the selection reads a tile's
   * error (`NodeError`, m): `MESA_COUNTRY.error` times their spacing; 0 where no wall stands.
   */
  error(t: TileKey): number {
    if (t.level < 3) return 0;
    const key = tileNumber(t);
    let e = this.errors.get(key);
    if (e === undefined) {
      if (this.errors.size > 50_000) this.errors.clear();
      const size = FACE_SAMPLES / (1 << t.level);
      const some = this.forms.some((f) => f.face === t.face && wallOn(f, t.x, t.y, size));
      const f = this.forms[0];
      e = some && f ? (M.error * size * f.shape.jxx) / 64 : 0;
      this.errors.set(key, e);
    }
    return e;
  }

  private pack(k: TileKey): Float32Array | null {
    const shapes = this.forms.filter((f) => f.face === k.face).map((f) => f.shape);
    if (shapes.length === 0) return null;
    // A coarser tile's samples are 2^(6 − level) apart: the same forms on its own samples.
    const up = 1 << (LEVEL - k.level);
    const own = shapes.map((s) => ({
      ...s,
      u: s.u / up,
      v: s.v / up,
      jxx: s.jxx * up,
      jxy: s.jxy * up,
      jyx: s.jyx * up,
      jyy: s.jyy * up,
    }));
    const pad = TILE_BORDER + 1;
    const words = packForms(own, k.x * TILE_TEXELS, k.y * TILE_TEXELS);
    return formsWithin(words, -pad, -pad, TILE_TEXELS + pad, TILE_TEXELS + pad);
  }
}

/** Where a sand ramp's head lies on a cap (m from the middle), and the way it runs out (unit). */
interface Recess {
  x: number;
  y: number;
  ax: number;
  ay: number;
}
/** The recesses of an outline, the deepest first: how far a corner lies in from a line across. */
function recesses(outline: Float32Array): Recess[] {
  const n = outline.length / 2;
  const at = (k: number): [number, number] => {
    const q = (k + n) % n;
    return [outline[2 * q]!, outline[2 * q + 1]!];
  };
  const out: (Recess & { depth: number })[] = [];
  for (let k = 0; k < n; k++) {
    const [x, y] = at(k);
    let best = { depth: 0, ax: 0, ay: 0 };
    for (let q = 2; q <= n / 5; q++) {
      const [a, b] = [at(k - q), at(k + q)];
      const [ex, ey] = [b[0] - a[0], b[1] - a[1]];
      const l = length(ex, ey);
      // Counterclockwise: outward is to the right of the line.
      const depth = ((a[0] + b[0] - 2 * x) * ey - (a[1] + b[1] - 2 * y) * ex) / (2 * l);
      if (depth > best.depth) best = { depth, ax: ey / l, ay: -ex / l };
    }
    // Its head a little in from the rim, where no joint cuts the cap.
    if (best.depth > 0) out.push({ ...best, x: x - 45 * best.ax, y: y - 45 * best.ay });
  }
  return out.sort((a, b) => b.depth - a.depth);
}

/** Places a world's big forms. */
export async function placeBigForms(input: BigFormsInput): Promise<BigForms> {
  const rocks = new RockFunction(input.geology);
  const sites = siteCountries(input, carriers(input, rocks));
  const root = rng(input.seed, 'big-forms');
  const countries: FormCountry[] = [];
  const forms: BigForm[] = [];
  for (const site of sites) {
    const made = await country(
      input,
      rocks,
      site,
      root.fork(`country-${site.cell}`),
      countries.length,
    );
    if (!made) continue;
    countries.push(made.country);
    forms.push(...made.forms);
  }
  return new BigForms(countries, forms);
}

async function country(
  input: BigFormsInput,
  rocks: RockFunction,
  site: { cell: number; radius: number },
  r: Rng,
  id: number,
): Promise<{ country: FormCountry; forms: BigForm[] } | null> {
  const { geology: g, radius: R } = input;
  const at = cellCenterDirection(input.n, site.cell);
  const frame = new Frame(at, R);
  const rock = rocks.sample(at, input.height[site.cell]!, newRockSample());
  const column = g.domainColumn[rock.domain]!;
  const start = g.columnStart[column]!;
  // The contact: the top of the soft unit the plain lies in, and the hard rock over it.
  let unit = 0;
  let depth = 0;
  while (unit + 1 < g.columnLength[column]! && -rock.s >= depth + g.unitThickness[start + unit]!)
    depth += g.unitThickness[start + unit++]!;
  let room = 0;
  for (let q = unit - 1; q >= 0 && HARD.has(g.unitRock[start + q]!); q--)
    room += g.unitThickness[start + q]!;
  if (unit === 0 || !SOFT.has(g.unitRock[start + unit]!)) return null;
  const plane = (d: Readonly<Vec3d>) => rocks.planeAt(rock.domain, d) - depth;
  /** The contact's altitude and rise per meter at (x, y) of the frame. */
  const contactAt = (x: number, y: number) => {
    const h = 400;
    return {
      z: plane(frame.point(x, y)),
      gx: (plane(frame.point(x + h, y)) - plane(frame.point(x - h, y))) / (2 * h),
      gy: (plane(frame.point(x, y + h)) - plane(frame.point(x, y - h))) / (2 * h),
    };
  };
  const mid = contactAt(0, 0);
  const drama = r.range(0.5, 1);
  const rim = Math.min(room - 15, M.rim[0] + (M.rim[1] - M.rim[0]) * drama);
  if (rim < 90) return null;
  const bench = rim * r.range(M.bench[0], M.bench[1]);
  // Down the dip.
  const retreat = exact.atan2(-mid.gy, -mid.gx);
  const joint = retreat + r.range(-0.6, 0.6);

  // The ground of the country's data tiles, and what the forms keep clear of.
  const reach = site.radius + 2500;
  const tiles = new Map<string, Float32Array>();
  const span = Math.ceil(reach / Math.min(frame.jxx, frame.jyy) / TILE_TEXELS);
  const tx = Math.floor(frame.u / TILE_TEXELS);
  const ty = Math.floor(frame.v / TILE_TEXELS);
  const keys: TileKey[] = [];
  const last = (1 << LEVEL) - 1;
  for (let y = Math.max(0, ty - span); y <= Math.min(last, ty + span); y++)
    for (let x = Math.max(0, tx - span); x <= Math.min(last, tx + span); x++)
      keys.push(tileKey(frame.face, LEVEL, x, y));
  for (const t of await input.bare(keys)) tiles.set(tileKeyString(t.key), t.height);
  const ground = (x: number, y: number): number => {
    const q = directionToCubeFace(frame.point(x, y));
    const gx = Math.round(q.u * FACE_SAMPLES);
    const gy = Math.round(q.v * FACE_SAMPLES);
    const kx = Math.min(last, Math.floor(gx / TILE_TEXELS));
    const ky = Math.min(last, Math.floor(gy / TILE_TEXELS));
    const h = tiles.get(tileKeyString(tileKey(frame.face, LEVEL, kx, ky)));
    if (q.face !== frame.face || !h) return -Infinity;
    const i = gx - kx * TILE_TEXELS + TILE_BORDER;
    return h[(gy - ky * TILE_TEXELS + TILE_BORDER) * TILE_STRIDE + i]!;
  };
  const keep: Keep[] = [];
  const cos = 1 - (0.5 * reach * reach) / (R * R);
  const channels = input.channels(at, reach);
  for (let k = 0; k + 6 < channels.length; k += 7) {
    const a = frame.local(new Vec3d(channels[k], channels[k + 1], channels[k + 2]));
    const b = frame.local(new Vec3d(channels[k + 3], channels[k + 4], channels[k + 5]));
    keep.push([...a, ...b, M.water + channels[k + 6]! / 2]);
  }
  const near = (lines: Lines): Keep[] => {
    const out: Keep[] = [];
    for (let e = 0; e < lines.count; e++)
      for (let k = lines.offsets[e]!; k + 1 < lines.offsets[e + 1]!; k++) {
        const p = [0, 1].map((q) => {
          const o = 3 * (k + q);
          return new Vec3d(lines.points[o], lines.points[o + 1], lines.points[o + 2]);
        }) as [Vec3d, Vec3d];
        if (Math.max(p[0].dot(at), p[1].dot(at)) < cos - 1e-4) continue;
        out.push([...frame.local(p[0]), ...frame.local(p[1]), M.road]);
      }
    return out;
  };
  const { settlements } = input;
  const roads = near(input.roads);
  const tracks = input.tracks ? near(input.tracks) : [];
  keep.push(...roads);
  for (let k = 0; k < settlements.points.length / 3; k++) {
    const d = new Vec3d(
      settlements.points[3 * k],
      settlements.points[3 * k + 1],
      settlements.points[3 * k + 2],
    );
    if (d.dot(at) < cos - 1e-4) continue;
    const p = frame.local(d);
    keep.push([...p, ...p, M.settlement + input.settlementRadius(k)]);
  }

  const probe = newRockSample();
  let most = M.forms;
  const forms: (BigForm & { x: number; y: number; set: number })[] = [];
  /** Adds a form at (x, y) if the ground, the water, the roads and the other forms allow it. */
  const add = (
    kind: BigFormKind,
    x: number,
    y: number,
    outline: Float32Array,
    set: number,
    part: Pick<
      FormShape,
      'benchWidth' | 'run' | 'flute' | 'tier' | 'setback' | 'round' | 'crest'
    > & {
      /** The rim's height as a share of the country's. */
      height: number;
    },
  ): boolean => {
    if (forms.length >= most) return false;
    const n = outline.length / 2;
    let extent = 0;
    let mean = 0;
    for (let k = 0; k < n; k++) {
      const l = length(outline[2 * k]!, outline[2 * k + 1]!);
      extent = Math.max(extent, l);
      mean += l / n;
    }
    if (length(x, y) > site.radius - 0.4 * extent) return false;
    const contact = contactAt(x, y);
    const h = ground(x, y);
    // How far the plain lies under the contact round it: the skirt's height.
    let least = Infinity;
    let deepest = -Infinity;
    const drop0 = contact.z - h;
    for (let k = 0; k < n; k++)
      for (const out of [0.5, 1, 1 + (2 * Math.max(drop0, 40)) / mean]) {
        const px = outline[2 * k]! * out;
        const py = outline[2 * k + 1]! * out;
        const d = contact.z + contact.gx * px + contact.gy * py - ground(x + px, y + py);
        least = Math.min(least, d);
        deepest = Math.max(deepest, d);
      }
    // On the country's own rock alone: another domain's beds would show in the wall.
    for (let k = 0; k <= n; k++) {
      const [px, py] = k < n ? [outline[2 * k]!, outline[2 * k + 1]!] : [0, 0];
      if (rocks.sample(frame.point(x + px, y + py), h, probe).domain !== rock.domain) return false;
    }
    if (!(least > 18) || deepest > M.worn[1] + 45) return false;
    const drop = (drop0 + deepest) / 2;
    const slope = (0.6 * drop) / FORM_SHAPE.skirt;
    const tail = 0.62 * drop + 14;
    const wall = part.benchWidth * 2.6 + rim * FORM_SHAPE.lowerRun + 25;
    // Out to where the apron is a few meters thick.
    const foot = wall + fallReach(drop - 3, slope, tail);
    for (const k of keep)
      for (let q = 0; q < n; q++)
        if (toSegment(x + outline[2 * q]!, y + outline[2 * q + 1]!, k) < foot + k[4]) return false;
    for (const k of keep) if (toSegment(x, y, k) < foot + k[4]) return false;
    for (const o of forms) {
      if (o.set === set) continue;
      const gap = length(x - o.x, y - o.y) - extent - o.extent;
      if (gap < 90) return false;
    }
    const top = rim * part.height;
    const own = new Frame(frame.point(x, y), R);
    forms.push({
      kind,
      country: id,
      at: own.at,
      face: own.face,
      contact: contact.z,
      top: contact.z + top,
      ground: h,
      radius: mean,
      extent,
      cap: g.unitRock[start + unit - 1]! as RockKind,
      x,
      y,
      set,
      shape: {
        u: own.u,
        v: own.v,
        jxx: own.jxx,
        jxy: own.jxy,
        jyx: 0,
        jyy: own.jyy,
        reach: extent + wall + fallReach(deepest + FORM_SHAPE.blend + 6, slope, tail) + 25,
        seed: r.fork(`form-${forms.length}`).int(1 << 24),
        contact: contact.z,
        gx: contact.gx,
        gy: contact.gy,
        rim: top,
        bench: Math.min(bench, 0.8 * top),
        benchWidth: part.benchWidth,
        flute: part.flute,
        tier: part.tier,
        setback: part.setback,
        round: part.round,
        crest: part.crest,
        run: part.run,
        slope,
        tail,
        rampX: 0,
        rampY: 0,
        ramp: 0,
        rampAx: 1,
        rampAy: 0,
        bed: -depth,
        outline,
      },
    });
    return true;
  };

  // The mesas, on the side the scarps wear back to.
  const polar = (a: number, l: number): [number, number] => [l * exact.cos(a), l * exact.sin(a)];
  let sets = 0;
  const mesas: { x: number; y: number; r: number }[] = [];
  for (let t = 0; t < 60 && mesas.length < 4; t++) {
    const size = mesas.length < 2 ? r.range(650, 1150) : r.range(420, 700);
    const [ax, ay] = polar(retreat, r.range(-0.1, 0.75) * site.radius);
    const [bx, by] = polar(retreat + Math.PI / 2, r.range(-0.75, 0.75) * site.radius);
    const x = ax + bx;
    const y = ay + by;
    const outline = roundOutline(r, size, joint, 3 + r.int(4));
    const tier = r.nextFloat() < 0.7 ? r.range(16, 30) : 0;
    if (
      add('mesa', x, y, outline, sets++, {
        height: 1,
        benchWidth: r.range(9, 20),
        flute: 1.25,
        tier,
        setback: r.range(60, 130),
        round: 10,
        crest: 3,
        run: 1,
      })
    )
      mesas.push({ x, y, r: size });
  }
  // Fins: blades between close joints, in sets beside the mesas.
  let fins = 0;
  for (let t = 0; t < 30 && fins < 3 && mesas.length > 0; t++) {
    const m = mesas[t % mesas.length]!;
    const [dx, dy] = polar(r.range(0, 2 * Math.PI), m.r * 1.3 + r.range(650, 1100));
    const set = sets++;
    const count = 3 + r.int(4);
    const pitch = r.range(125, 185);
    let made = 0;
    for (let k = 0; k < count; k++) {
      const [ax, ay] = polar(joint + Math.PI / 2, (k - (count - 1) / 2) * pitch);
      const [bx, by] = polar(joint, r.range(-130, 130));
      const outline = finOutline(
        r,
        r.range(150, 330),
        r.range(15, 27),
        joint + r.range(-0.05, 0.05),
      );
      if (
        add('fin', m.x + dx + ax + bx, m.y + dy + ay + by, outline, set, {
          height: r.range(0.66, 0.92),
          benchWidth: 2,
          flute: 0.62,
          tier: 0,
          setback: 0,
          round: 15,
          crest: 20,
          run: 0.75,
        })
      )
        made++;
    }
    if (made > 0) fins++;
  }
  /** A butte or a spire at (x, y), at times with a pillar the joints have cut from its end. */
  const butte = (r: Rng, x: number, y: number, size: number): boolean => {
    const spire = size < 80;
    const set = sets++;
    const done = add('butte', x, y, roundOutline(r, size, joint, size > 110 ? 2 : 0), set, {
      height: spire ? r.range(0.78, 0.95) : r.range(0.93, 1),
      benchWidth: spire ? 6 : r.range(5, 13),
      flute: spire ? 0.55 : 0.9,
      tier: !spire && r.nextFloat() < 0.6 ? r.range(14, 34) : 0,
      setback: r.range(18, 40),
      round: spire ? 12 : 9,
      crest: spire ? 6 : 8,
      run: spire ? 0.65 : 0.85,
    });
    if (done && !spire && r.nextFloat() < 0.65) {
      const side = joint + (r.nextFloat() < 0.5 ? 0 : Math.PI) + r.range(-0.5, 0.5);
      const small = r.range(20, 38);
      const [px, py] = polar(side, size * 1.25 + small + r.range(45, 90));
      add('butte', x + px, y + py, roundOutline(r, small, joint, 0), set, {
        height: r.range(0.72, 0.97),
        benchWidth: 5,
        flute: 0.6,
        tier: 0,
        setback: 0,
        round: 12,
        crest: 6,
        run: 0.6,
      });
    }
    return done;
  };
  // Their outliers, up the dip, ever smaller.
  for (const m of mesas)
    for (let train = 0; train < 4; train++) {
      const heading = retreat + Math.PI + (train - 1.5) * r.range(0.35, 0.75) + r.range(-0.2, 0.2);
      let [x, y] = [m.x, m.y];
      let from = m.r * 1.25;
      let size = r.range(120, 290);
      for (let k = 0; k < 6; k++) {
        const step = from + size * 1.3 + r.range(150, 620) + (r.nextFloat() < 0.3 ? 600 : 0);
        const [dx, dy] = polar(heading + r.range(-0.6, 0.6), step);
        if (butte(r, x + dx, y + dy, size)) {
          x += dx;
          y += dy;
          from = size * 1.2;
        } else from += 250;
        size *= r.range(0.45, 1.05);
        if (size < 38) break;
      }
    }
  // In the country's beds, off the tracks, and off cells of a climate or a cover that carries no forms.
  const beside = (f: { x: number; y: number }, outline: Float32Array, k: Keep) => {
    let l = toSegment(f.x, f.y, k);
    for (let q = 0; q < outline.length; q += 2)
      l = Math.min(l, toSegment(f.x + outline[q]!, f.y + outline[q + 1]!, k));
    return l;
  };
  /** The wall in the hard bed and the skirt in the soft one all round: no granite come up there. */
  const inBeds = ({ x, y, shape }: (typeof forms)[number]) => {
    const { outline: o, contact, gx, gy, rim: top } = shape;
    for (let k = 0; k <= o.length; k += 2) {
      const [px, py] = k < o.length ? [o[k]!, o[k + 1]!] : [0, 0];
      const d = frame.point(x + px, y + py);
      const z = contact + gx * px + gy * py;
      if (
        !HARD.has(rocks.sample(d, z + 5, probe).rock) ||
        !HARD.has(rocks.sample(d, z + 0.95 * top, probe).rock) ||
        !SOFT.has(rocks.sample(d, z - 5, probe).rock)
      )
        return false;
      // Down to the skirt's foot: past the edge of the domain other beds would crop out on it.
      if (k === o.length) continue;
      const far = 1 + (shape.slope + FORM_SHAPE.lowerRun * shape.bench + 60) / length(px, py);
      const foot = frame.point(x + px * far, y + py * far);
      if (rocks.sample(foot, z - 5, probe).domain !== rock.domain) return false;
    }
    return true;
  };
  const clear = M.wallMargin + 80;
  const off = (f: (typeof forms)[number]) =>
    tracks.every((k) => beside(f, f.shape.outline, k) > clear);
  // A mesa beside a track moves off it, some hundred meters at most, where it finds room.
  for (const [i, f] of [...forms.entries()]) {
    if (f.kind !== 'mesa' || off(f)) continue;
    const { shape } = f;
    const [track, l] = tracks
      .map((k): [Keep, number] => [k, beside(f, shape.outline, k)])
      .sort((a, b) => a[1] - b[1])[0]!;
    const [ex, ey] = [track[2] - track[0], track[3] - track[1]];
    const side = ex * (f.y - track[1]) - ey * (f.x - track[0]) > 0 ? 1 : -1;
    const away = exact.atan2(side * ex, -side * ey);
    const height = shape.rim / rim;
    forms.splice(i, 1);
    let put = f;
    for (let t = 0; t < 70 && put === f; t++) {
      // Straight off the track first, then farther and to its sides, then a smaller one.
      const size = t < 35 ? 1 : 0.75;
      const turn = [0, 0.5, -0.5, 1, -1][t % 5]!;
      const go =
        (clear + 20 - l) / exact.cos(turn) + 80 * (Math.floor(t / 5) % 7) - (1 - size) * f.radius;
      const [dx, dy] = polar(away + turn, go);
      const outline = shape.outline.map((v) => v * size);
      if (!add('mesa', f.x + dx, f.y + dy, outline, f.set, { ...shape, height })) continue;
      const moved = forms.pop()!;
      moved.shape.seed = shape.seed;
      if (off(moved)) put = moved;
    }
    forms.splice(i, 0, put);
  }
  const stands = (f: (typeof forms)[number]) => dry(input, f.at) && inBeds(f) && off(f);
  forms.splice(0, forms.length, ...forms.filter(stands));
  // Buttes by the roads where a traveler would meet none.
  keep.push(...tracks);
  most = forms.length + M.wayside;
  const by = r.fork('wayside');
  for (const way of mesas.length > 0 ? [...roads, ...tracks] : []) {
    const [ax, ay, bx, by1] = way;
    const l = length(bx - ax, by1 - ay);
    for (let s = 200; s < l; s += 400) {
      const x = ax + ((bx - ax) * s) / l;
      const y = ay + ((by1 - ay) * s) / l;
      if (length(x, y) > 0.92 * site.radius) continue;
      const here: Keep = [x, y, x, y, 0];
      if (forms.some((f) => beside(f, f.shape.outline, here) < M.bare)) continue;
      const size = by.range(110, 230);
      const left = by.nextFloat() < 0.5 ? 1 : -1;
      const lean = by.range(-0.5, 0.5);
      const across = exact.atan2(by1 - ay, bx - ax) + Math.PI / 2;
      for (let t = 0; t < 14; t++) {
        const side = t % 2 === 0 ? left : -left;
        const [dx, dy] = polar(across + lean, side * (size + 330 + 60 * (t >> 1)));
        const at0 = new Frame(frame.point(x + dx, y + dy), R).at;
        if (dry(input, at0) && butte(by, x + dx, y + dy, size)) break;
      }
    }
  }
  forms.splice(0, forms.length, ...forms.filter(inBeds));
  // A way up some of the mesas: a ramp of sand in the deepest bay that has room for it.
  const wants = r.fork('ramps');
  const left = forms
    .filter((f) => f.kind === 'mesa')
    .map((f) => ({ f, by: wants.nextFloat() }))
    .sort((a, b) => a.by - b.by);
  let ramps = Math.floor(left.length * M.ramps + wants.nextFloat());
  for (const { f } of left) {
    if (ramps === 0) break;
    const { ramp, reach: out } = rampFor(f.shape.rim + f.contact - f.ground);
    const covered = rampGround(out);
    /** A ramp's ground from head `p`, in the country's frame, without its last meters. */
    const onto = (p: Recess): [number, number][] =>
      Array.from({ length: covered.length / 2 }, (_, k) => {
        const [a, b] = [covered[2 * k]!, covered[2 * k + 1]!];
        return [f.x + p.x + a * p.ax - b * p.ay, f.y + p.y + a * p.ay + b * p.ax];
      });
    const free = recesses(f.shape.outline).find((p) =>
      onto(p).every(
        ([x, y]) =>
          keep.every((k) => toSegment(x, y, k) > k[4]) &&
          forms.every((o) => o === f || length(o.x - x, o.y - y) > o.extent + M.rampClear),
      ),
    );
    if (!free) continue;
    Object.assign(f.shape, {
      rampX: free.x,
      rampY: free.y,
      rampAx: free.ax,
      rampAy: free.ay,
      ramp,
    });
    const far = Math.max(...onto(free).map(([x, y]) => length(x - f.x, y - f.y)));
    f.shape.reach = Math.max(f.shape.reach, far + 60);
    ramps--;
  }
  if (forms.length === 0) return null;
  return {
    country: {
      at,
      radius: site.radius,
      domain: rock.domain,
      unit,
      cap: g.unitRock[start + unit - 1]! as RockKind,
      soft: g.unitRock[start + unit]! as RockKind,
      contact: mid.z,
      rim,
      bench,
      drama,
      retreat,
      joint,
    },
    forms: forms.map(({ x: _x, y: _y, set: _set, ...form }) => form),
  };
}
