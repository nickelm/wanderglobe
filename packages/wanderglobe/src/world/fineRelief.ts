/**
 * The fine relief (WP-2.145, D-867, D-869): the shapes of 6 to 50 m on the drawn ground, by kind
 * of ground. The level-6 data ends at 48 m and the render detail's octaves at 50 m, whose
 * amplitude is a smooth ground's; this band adds what a walker sees and climbs at walking height,
 * each kind its own shape, rounded and never plain noise:
 *
 * - **bedded rock**: ledges along the beds. The band steps the height over the bed plane (the
 *   strata word's s, tileSynth.ts), so a ledge follows the strata the rock paint draws; its
 *   thickness follows the slope, a ledge every 11 to 44 m on the ground, and it runs out along
 *   the strike;
 * - **massive rock** (and the intrusions): ribs down the fall line and rounded knobs;
 * - **scree**: lumps drawn out down the fall line, in patches between the rock;
 * - **moraine**: rounded hummocks, where the ice lay, on gentle ground;
 * - **moor, tundra and heath**: tussocks and peat hummocks;
 * - **limestone** (by solubility): rounded pits and clints on gentle ground;
 * - **sand** (and firn): ridges across the prevailing wind, their lee side the steeper;
 * - **soil**: terracettes along the contour on open slopes over about 13°, and a gentle swell
 *   that grows with the slope;
 * - **woods**: swells, humps and hollows, and the pits and mounds that fallen trees leave, wherever
 *   the trees stand; a wood by a village keeps them, since nobody plows it (WP-2.158);
 * - **calm ground**: floodplains, wetlands, lake shores, fields and settlements keep a few
 *   centimeters, and the band is none by a tunnel's mouth.
 *
 * The three layers of Rule 13 stay the sources: the rock and its beds from the strata word, the
 * climate's biome, glaciation and forest from the sample's material word, the soil's water from
 * its river and lake words. The band reads them and changes none.
 *
 * **One function.** `FineRelief.at` is the CPU twin and `fineReliefWgsl` the GPU's (the detail
 * kernel's), the same arithmetic on the same inputs: the data tile's samples round the point, the
 * ground's height and slope there, and the point's place on the planet. A pure function of
 * direction; tests/gpu/fineRelief.test.ts holds the two within a centimeter.
 *
 * **Smooth.** Each kind's weight is made at the data samples and blended between them with a
 * smoothed bilinear weight, so no kind starts at a line. Every shape has its gradient in closed
 * form, which the smooth normals take, so the band costs one evaluation per vertex.
 *
 * **Drawn to the vertices** (`fade`): a shape comes in where its period is `fade[0]` to `fade[1]`
 * vertex spacings, so nothing under 7.5 m draws at the finest level's 3 m and nothing at all
 * above level 10 (12 m). A level and its parent therefore differ by whole shapes, which the
 * geomorph blends in.
 *
 * Every amplitude below is a tuning value chosen for look.
 */
import * as exact from '../core/exact';
import { CUBE_FACES, cubeFaceUvToDirection, directionToCubeFace } from '../core/coords';
import type { CubeFace } from '../core/coords';
import { Noise3 } from '../core/noise';
import { rng } from '../core/rng';
import type { WorldSeed } from '../core/rng';
import { tileNumber } from '../core/tileNumber';
import { TILE_BORDER, TILE_STRIDE, TILE_TEXELS } from '../core/tiles';
import type { TileKey } from '../core/tiles';
import { Vec3d } from '../core/vec3d';
import { Biome, TileCover } from './biomes';
import { BEDDED, isCover, ROCK_KIND_COUNT, ROCK_PROFILES } from './geology/rocks';
import type { GeologyRecord } from './geology/record';
import { BASEMENT } from './geology/record';
import { VILLAGE_MIN_POPULATION } from './graph/graph';
import type { SettlementList } from './graph/graph';
import { builtUpRadius } from './graph/urban';
import { formsKeep } from './forms/formShape';
import { dataHeight } from './tileSurface';
import { decodeStrata, NO_LAKE, STRATA_INTRUSION } from './gpu/tileSynth';
import { bandUnder, FINE_STAMPS, FineStamps, noStamp, stampsAt } from './fineStamps';
import type { StampList, StampSample } from './fineStamps';

/** The band's tuning values: heights in m, slopes as tangents, periods and distances in m. */
export const FINE_RELIEF = {
  /** The coarsest level that carries the band (its shortest vertex spacing is 12 m). */
  minLevel: 10,
  /** A shape comes in over this many vertex spacings per period. */
  fade: [2.5, 4],
  /** The noise lattices (m). */
  lattice: [50, 25, 12.5],
  /** Bare rock comes out over these slopes on vegetated and on bare ground, `width` wide. */
  exposure: { soil: 0.5, bare: 0.34, width: 0.25 },
  /** Ledges: the share of the beds' step, the period (m on the ground) aimed at, the most (m) one rises either way. */
  ledge: { step: 0.82, period: 22, max: 2.2, warp: 0.45 },
  /** Massive rock: the ribs' height and period, the knobs of the 25 m and 12.5 m lattices. */
  massive: { rib: 1.1, knob: 2.2, bump: 0.8 },
  /** The period (m) of the ribs and of the scree's lumps. */
  downslope: 18,
  scree: { lump: 0.8, bump: 0.8 },
  moraine: { hummock: 2, knoll: 2.4 },
  moor: { tussock: 0.9, hummock: 1.2 },
  karst: { pit: 7, clint: 0.8 },
  sand: { ridge: 1.3, period: 20, lee: 0.28, swell: 1.2 },
  terracette: { height: 0.24, period: 13 },
  swell: { flat: 0.35, rise: 2 },
  /**
   * Under trees: the forest densities it comes in over, the noises' heights on the 50, 25 and
   * 12.5 m lattices (a height of 4 is about ±2 m), and what a steep slope leaves.
   */
  woods: { from: 0.25, full: 0.5, swell: 4, hump: 2.4, mound: 1.3, steep: 0.4 },
  /** What the fields leave of the gentle kinds. */
  field: 0.06,
  /** The share the edits keep `κ` of (the high band) levels off at this height (m). */
  high: 0.3,
  /** Calm margins (m): beyond a settlement's built-up ground, and round a tunnel's mouth. */
  town: { edge: 60, fade: 180 },
  portal: { inner: 60, outer: 160 },
  /** The fields' reach (m) round a village and a hamlet (`FIELD_BOUNDARY`), their outer share fading. */
  fields: { village: 1500, hamlet: 700, fade: 0.3 },
} as const;

/**
 * The kinds the band's scales name (WP-2.15a, D-895), the URL's and the panel's: the whole band,
 * then each kind apart.
 */
export const FINE_SCALE_KINDS = [
  'all',
  'ledges',
  'rock',
  'scree',
  'moraine',
  'moor',
  'limestone',
  'sand',
  'terracettes',
  'soil',
  'woods',
  'gullies',
  'fans',
] as const;
export type FineScaleKind = (typeof FINE_SCALE_KINDS)[number];
/** What each kind's heights are multiplied by, 0 to `FINE_SCALE_MAX`; `all` multiplies every one. */
export type FineScales = Readonly<Record<FineScaleKind, number>>;
export const FINE_SCALE_MAX = 3;
/** The band as tuned (`FINE_RELIEF`): every scale 1. */
export const FINE_SCALE_ONE = Object.fromEntries(
  FINE_SCALE_KINDS.map((k) => [k, 1]),
) as unknown as FineScales;

/**
 * Reads a scales switch (`?fineScale=`, FINE_SCALE): a number for the whole band, or a list of
 * `kind:number` (`limestone:2,scree:1.5`), each held within 0 to 3; the kinds it does not know
 * come back in `unknown`.
 */
export function parseFineScales(text: string | null | undefined): {
  scales: Partial<Record<FineScaleKind, number>>;
  unknown: string[];
} {
  const scales: Partial<Record<FineScaleKind, number>> = {};
  const unknown: string[] = [];
  for (const part of (text ?? '').split(',')) {
    const item = part.trim();
    if (item === '') continue;
    const [name, value] = item.includes(':') ? item.split(':') : ['all', item];
    const x = value!.trim() === '' ? NaN : Number(value);
    const kind = FINE_SCALE_KINDS.find((k) => k === name!.trim());
    if (kind && Number.isFinite(x)) scales[kind] = clampScale(x);
    else unknown.push(item);
  }
  return { scales, unknown };
}
const clampScale = (x: number) => Math.min(FINE_SCALE_MAX, Math.max(0, x));

/** The kinds' heights of `FINE_RELIEF` under a set of scales: the same numbers where they are 1. */
export function fineHeights(s: FineScales) {
  const t = FINE_RELIEF;
  const k = (kind: FineScaleKind, x: number) => x * (s.all * s[kind]);
  return {
    ledge: { step: k('ledges', t.ledge.step), max: k('ledges', t.ledge.max) },
    massive: {
      rib: k('rock', t.massive.rib),
      knob: k('rock', t.massive.knob),
      bump: k('rock', t.massive.bump),
    },
    scree: { lump: k('scree', t.scree.lump), bump: k('scree', t.scree.bump) },
    moraine: {
      hummock: k('moraine', t.moraine.hummock),
      knoll: k('moraine', t.moraine.knoll),
    },
    moor: { tussock: k('moor', t.moor.tussock), hummock: k('moor', t.moor.hummock) },
    karst: { pit: k('limestone', t.karst.pit), clint: k('limestone', t.karst.clint) },
    sand: { ridge: k('sand', t.sand.ridge), swell: k('sand', t.sand.swell) },
    terracette: { height: k('terracettes', t.terracette.height) },
    swell: { flat: k('soil', t.swell.flat), rise: k('soil', t.swell.rise) },
    woods: {
      swell: k('woods', t.woods.swell),
      hump: k('woods', t.woods.hump),
      mound: k('woods', t.woods.mound),
    },
    /** What the stamps' depth and thickness are multiplied by (fineStamps.ts). */
    stamps: { gully: k('gullies', 1), fan: k('fans', 1) },
  };
}
export type FineHeights = ReturnType<typeof fineHeights>;

/**
 * What the band reads of a biome or tile cover, by its byte: sand, moor, soil and bare ground
 * (0..1), then the band's strength, what it keeps of the moraines, and how rocky it is on
 * gentle ground.
 */
const GROUND: Partial<Record<number, readonly number[]>> = {
  [Biome.IceSheet]: [0.5, 0, 0, 0, 1, 0.25, 0],
  [Biome.Tundra]: [0, 0.9, 0.3, 0.6, 1, 1, 0.1],
  [Biome.Taiga]: [0, 0.35, 0.7, 0, 1, 1, 0],
  [Biome.TemperateGrassland]: [0, 0, 1, 0, 1, 0.8, 0],
  [Biome.TemperateForest]: [0, 0, 1, 0, 1, 0.8, 0],
  [Biome.TemperateRainforest]: [0, 0.25, 1, 0, 1, 1, 0],
  [Biome.ColdDesert]: [0, 0, 0.4, 0.8, 1, 1, 0.25],
  [Biome.HotDesert]: [1, 0, 0, 0.6, 1, 0, 0],
  [Biome.Shrubland]: [0, 0.15, 0.8, 0.3, 1, 1, 0.15],
  [Biome.Savanna]: [0, 0.1, 1, 0.1, 1, 1, 0],
  [Biome.TropicalSeasonalForest]: [0, 0, 1, 0, 1, 1, 0],
  [Biome.TropicalRainforest]: [0, 0.15, 1, 0, 1, 1, 0],
  [Biome.Alpine]: [0, 0.3, 0.5, 0.9, 1, 1, 0.15],
  [Biome.CloudForest]: [0, 0.2, 1, 0, 1, 1, 0],
  [Biome.Mangrove]: [0, 0.3, 0, 0, 0.06, 0, 0],
  [Biome.RockyDesert]: [0, 0, 0.1, 1, 1, 1, 0.6],
  [Biome.RedRockDesert]: [0.2, 0, 0.1, 1, 1, 0, 0.7],
  [Biome.FogDesert]: [0.6, 0, 0.1, 0.7, 1, 0, 0.2],
  [Biome.Moorland]: [0, 1, 0.3, 0.2, 1, 1, 0],
  [Biome.Wetland]: [0, 0.5, 0, 0, 0.06, 0, 0],
  [TileCover.Beach]: [0.35, 0, 0, 0, 0.5, 0, 0],
  [TileCover.Marsh]: [0, 0.5, 0, 0, 0.05, 0, 0],
  [TileCover.Gravel]: [0, 0.4, 0, 0, 0.1, 0, 0],
};
const GROUND_CODES = 64;
/** Bins of a column's rocks by depth. */
const COLUMN_BINS = 64;

/** Ground kept calm: within `inner` m of a point nothing of the band, all of it beyond `outer`. */
export interface CalmSite {
  dir: Vec3d;
  inner: number;
  outer: number;
  /** The fields round it (m): the gentle kinds keep `FINE_RELIEF.field` within the first radius. */
  fieldInner: number;
  fieldOuter: number;
}

/** The settlements' calm ground: the built-up ground and the fields round it. */
export function settlementCalm(s: Pick<SettlementList, 'points' | 'population'>): CalmSite[] {
  const out: CalmSite[] = [];
  const f = FINE_RELIEF.fields;
  for (let i = 0; i < s.population.length; i++) {
    const built = builtUpRadius(s.population[i]!);
    const reach = Math.max(
      built,
      s.population[i]! >= VILLAGE_MIN_POPULATION ? f.village : f.hamlet,
    );
    out.push({
      dir: new Vec3d(s.points[i * 3]!, s.points[i * 3 + 1]!, s.points[i * 3 + 2]!),
      inner: built + FINE_RELIEF.town.edge,
      outer: built + FINE_RELIEF.town.fade,
      fieldInner: reach * (1 - f.fade),
      fieldOuter: reach,
    });
  }
  return out;
}

/** The calm round tunnel mouths, whose seams the drawn ground must meet (`traceSeam`). */
export function portalCalm(
  tunnels: readonly { points: Vec3d[]; s: number[]; portals: readonly [number, number] }[],
): CalmSite[] {
  const out: CalmSite[] = [];
  for (const t of tunnels)
    for (const at of t.portals) {
      let k = 0;
      while (k < t.s.length - 2 && t.s[k + 1]! < at) k++;
      const span = Math.max(1e-6, t.s[k + 1]! - t.s[k]!);
      const u = Math.min(1, Math.max(0, (at - t.s[k]!) / span));
      const dir = t.points[k]!.clone()
        .scale(1 - u)
        .addScaled(t.points[k + 1]!, u)
        .normalize();
      out.push({
        dir,
        inner: FINE_RELIEF.portal.inner,
        outer: FINE_RELIEF.portal.outer,
        fieldInner: 0,
        fieldOuter: 0,
      });
    }
  return out;
}

export interface FineReliefOptions {
  radius: number;
  /** The render detail's noise (seeded per world), read at offsets of its own. */
  noise: Noise3;
  /** The record whose columns the strata words name; without it the rock reads as massive. */
  geology?: GeologyRecord | null;
  /** The prevailing wind (east, north) per coarse cell, `n` a face edge. */
  wind?: { east: Float32Array; north: Float32Array; n: number } | null;
  calm?: readonly CalmSite[];
  /** The world's seed, by which the stamps are drawn (fineStamps.ts, WP-2.15a); none without. */
  seed?: WorldSeed;
}

/** A `FineRelief` as plain data for another thread (`FineRelief.plain`, `fineReliefFrom`). */
export interface PlainFineRelief {
  radius: number;
  /** The noise's permutation. */
  noise: Uint8Array;
  geology: GeologyRecord | null;
  wind: { east: Float32Array; north: Float32Array; n: number } | null;
  calm: CalmSite[];
  seed: WorldSeed | null;
}

/** The band of another thread's `plain`, equal to it in every value at scales of 1. */
export function fineReliefFrom(p: PlainFineRelief): FineRelief {
  return new FineRelief({
    radius: p.radius,
    noise: Noise3.of(p.noise),
    geology: p.geology,
    wind: p.wind,
    // A copy from another thread has lost its vectors' class.
    calm: p.calm.map((c) => ({ ...c, dir: new Vec3d(c.dir.x, c.dir.y, c.dir.z) })),
    seed: p.seed ?? undefined,
  });
}

/** The band at a point: its height (m) and rise per meter along the face's u and v, and the kinds. */
export interface FineSample {
  h: number;
  du: number;
  dv: number;
}
/** The band and the stamps at a point (`GroundBand`): the stamps' height and rise apart. */
export interface BandSample extends FineSample {
  low: number;
  lowU: number;
  lowV: number;
}

/** The kinds of ground the band tells apart, for the measurement and the tests. */
export const FINE_KINDS = [
  'bedded rock',
  'massive rock',
  'scree',
  'moraine',
  'moor',
  'limestone',
  'sand',
  'terracettes',
  'soil',
  'calm',
  'woods',
] as const;
export type FineKind = (typeof FINE_KINDS)[number];

/** Anchor lattice cells per face edge at whose corners the wind is held (the detail kernel's anchors). */
export const FINE_WIND_CELLS = 256;
/** Words per anchor in a job: the wind at its cell's four corners, its calm sites' first word and count. */
export const FINE_ANCHOR_WORDS = 14;
const ANCHOR_BLOCK = FINE_ANCHOR_WORDS;
const SITE_WORDS = 7;
/** Offsets (lattice cells) of the band's noises from the render detail's. */
const OFFSET = [
  [17.31, 41.17, 7.71],
  [63.19, 5.37, 29.83],
  [11.93, 83.41, 47.29],
] as const;

const step3 = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The band of one world: its tables, its calm sites and its height function. */
export class FineRelief {
  readonly radius: number;
  readonly noise: Noise3;
  /** vec4 words: the ground codes (two each), the rock kinds, the domains, the columns' bins. */
  readonly table: Float32Array;
  private readonly domains: number;
  private readonly wind: FineReliefOptions['wind'];
  private readonly calm: readonly CalmSite[];
  /** Calm sites by cell of a 128 per edge lattice (about 6 km), each listed where it reaches. */
  private readonly buckets = new Map<number, number[]>();
  private readonly far: number[] = [];
  /** The gullies and talus fans (WP-2.15a). */
  readonly stamps: FineStamps | null;
  private readonly geology: GeologyRecord | null;
  private readonly seed: WorldSeed | null;
  /**
   * `stampError`'s answers per data tile, by the tile's number, as the scales of `errorsAt`
   * (`version`) give them: the renderer's selection asks for every node of its cut in every frame.
   */
  private errors = new WeakMap<Float32Array, Map<number, number>>();
  private errorsAt = 0;
  private scaled: FineScales = FINE_SCALE_ONE;
  private tuned: FineHeights = fineHeights(FINE_SCALE_ONE);
  private changes = 0;

  constructor(o: FineReliefOptions) {
    this.radius = o.radius;
    this.noise = o.noise;
    this.wind = o.wind ?? null;
    this.calm = o.calm ?? [];
    const g = o.geology ?? null;
    this.geology = g;
    this.seed = o.seed ?? null;
    this.domains = g?.domainCount ?? 0;
    this.table = buildTable(g);
    this.stamps = o.seed === undefined ? null : new FineStamps(this, o.seed);
    this.calm.forEach((c, i) => {
      const reach = Math.max(c.outer, c.fieldOuter);
      if (reach > 3000) {
        this.far.push(i);
        return;
      }
      for (const key of new Set(this.cellsRound(c.dir, reach))) {
        const l = this.buckets.get(key);
        if (l) l.push(i);
        else this.buckets.set(key, [i]);
      }
    });
  }

  /** What the band is made of, for another thread; the wind only at the corners it is read at. */
  plain(): PlainFineRelief {
    return {
      radius: this.radius,
      noise: this.noise.permutation as Uint8Array,
      geology: this.geology && ownArrays(this.geology),
      wind: this.wind ? ownArrays(windAtCorners(this.wind)) : null,
      calm: [...this.calm],
      seed: this.seed,
    };
  }

  /** The kinds' heights under the scales, which the CPU's reader and the kernel's text take. */
  get heights(): FineHeights {
    return this.tuned;
  }
  /** What the kinds' heights are multiplied by (D-895); 1 each as tuned. */
  get scales(): FineScales {
    return this.scaled;
  }
  /** Raised by every change of `scales`: what keeps the band's heights compares it. */
  get version(): number {
    return this.changes;
  }
  /**
   * Scales kinds, 0 to 3, the others as they stand; false where nothing changed. The ground every
   * reader answers with follows at once; the meshes and their kernel are made again by
   * `WorldSceneSettings.fineScales`.
   */
  setScales(s: Partial<FineScales>): boolean {
    const next = { ...this.scaled };
    for (const k of FINE_SCALE_KINDS) if (s[k] !== undefined) next[k] = clampScale(s[k]);
    if (FINE_SCALE_KINDS.every((k) => next[k] === this.scaled[k])) return false;
    this.scaled = next;
    this.tuned = fineHeights(next);
    this.changes++;
    return true;
  }

  private cellOf(d: Readonly<Vec3d>): number {
    const uv = directionToCubeFace(d);
    const x = Math.min(127, Math.floor(uv.u * 128));
    const y = Math.min(127, Math.floor(uv.v * 128));
    return (uv.face * 128 + y) * 128 + x;
  }

  /** The lattice cells within `reach` m of `dir` (its square's points every 2 km at most). */
  private cellsRound(dir: Readonly<Vec3d>, reach: number): number[] {
    const e = Math.abs(dir.y) < 0.9 ? new Vec3d(0, 1, 0) : new Vec3d(1, 0, 0);
    const a = e.clone().addScaled(dir, -e.dot(dir)).normalize();
    const b = new Vec3d(dir.x, dir.y, dir.z).cross(a);
    const out: number[] = [];
    const k = Math.max(1, Math.ceil(reach / 2000));
    for (let j = -k; j <= k; j++)
      for (let i = -k; i <= k; i++)
        out.push(
          this.cellOf(
            (dir as Vec3d)
              .clone()
              .addScaled(a, (i / k) * (reach / this.radius))
              .addScaled(b, (j / k) * (reach / this.radius))
              .normalize(),
          ),
        );
    return out;
  }

  /** The calm sites that can reach within `reach` m of `dir`. */
  sitesNear(dir: Readonly<Vec3d>, reach: number): CalmSite[] {
    const found = new Set<number>(this.far);
    for (const c of reach > 0 ? this.cellsRound(dir, reach) : [this.cellOf(dir)])
      for (const i of this.buckets.get(c) ?? []) found.add(i);
    return [...found]
      .sort((a, b) => a - b)
      .map((i) => this.calm[i]!)
      .filter(
        (c) =>
          c.dir.distanceTo(dir as Vec3d) * this.radius < reach + Math.max(c.outer, c.fieldOuter),
      );
  }

  /** The wind (a tangent vector, m/s) at lattice corner (x, y) of FINE_WIND_CELLS on `face`. */
  windAtCorner(face: CubeFace, x: number, y: number, out = new Vec3d()): Vec3d {
    const w = this.wind;
    if (!w) return out.set(0, 0, 0);
    const d = cubeFaceUvToDirection(face, x / FINE_WIND_CELLS, y / FINE_WIND_CELLS);
    const i = Math.min(w.n - 1, Math.floor((x / FINE_WIND_CELLS) * w.n));
    const j = Math.min(w.n - 1, Math.floor((y / FINE_WIND_CELLS) * w.n));
    const c = (face * w.n + j) * w.n + i;
    // East is y × d, north completes the frame.
    const len = Math.max(1e-6, exact.hypot(d.x, d.z));
    const ex = d.z / len;
    const ez = -d.x / len;
    const e = w.east[c]!;
    const n = w.north[c]!;
    // north = d × east.
    return out.set(ex * e + d.y * ez * n, (d.z * ex - d.x * ez) * n, ez * e - d.y * ex * n);
  }

  /**
   * The job's block for the detail kernel (`H_FINE`): per anchor the wind at its cell's corners
   * and the calm sites (`sitesNear` the tile) from it; `base` is the block's first word.
   */
  jobBlock(
    anchors: readonly { face: number; cx: number; cy: number; dir: Vec3d }[],
    sites: readonly CalmSite[],
    base: number,
  ): Uint32Array {
    const words = new Uint32Array(anchors.length * (ANCHOR_BLOCK + sites.length * SITE_WORDS));
    const fl = new Float32Array(words.buffer);
    let at = anchors.length * ANCHOR_BLOCK;
    const v = new Vec3d();
    anchors.forEach((a, k) => {
      const o = k * ANCHOR_BLOCK;
      for (let c = 0; c < 4; c++) {
        this.windAtCorner(a.face as CubeFace, a.cx + (c & 1), a.cy + (c >> 1), v);
        fl.set([v.x, v.y, v.z], o + c * 3);
      }
      words[o + 12] = base + at;
      words[o + 13] = sites.length;
      for (const s of sites) {
        v.copy(s.dir).sub(a.dir).scale(this.radius);
        fl.set([v.x, v.y, v.z, s.inner, s.outer, s.fieldInner, s.fieldOuter], at);
        at += SITE_WORDS;
      }
    });
    return words;
  }

  /** The calm sites that reach tile `t`. */
  sitesOf(t: TileKey): CalmSite[] {
    const n = 1 << t.level;
    return this.sitesNear(
      cubeFaceUvToDirection(t.face, (t.x + 0.5) / n, (t.y + 0.5) / n),
      ((Math.PI / 2) * this.radius * 0.75) / n,
    );
  }

  /**
   * What the stamps' gates read of data sample `k` (0..1 each): its sand, how open the biome
   * leaves the ground to the band (none under the ice sheet), how hard its rock is and how dry
   * its climate.
   */
  groundOf(
    data: FineData,
    k: number,
    out = { sand: 0, open: 0, hard: 0, arid: 0 },
  ): { sand: number; open: number; hard: number; arid: number } {
    const m = data.material[k]!;
    const o = (m & 63) * 8;
    const st = data.strata ? data.strata[k]! : 0;
    const code = st >>> 21;
    let r = GROUND_CODES * 2;
    if (code >= STRATA_INTRUSION) r += code - STRATA_INTRUSION;
    else if (code > 0 && code <= this.domains) {
      const s = ((st << 11) >> 11) / 32;
      const q = (GROUND_CODES * 2 + ROCK_KIND_COUNT + code - 1) * 4;
      r =
        this.table[q]! +
        Math.min(COLUMN_BINS - 1, Math.max(0, Math.floor(-s * this.table[q + 1]!)));
    }
    out.sand = this.table[o]!;
    out.open = (m & 255) === Biome.IceSheet ? 0 : this.table[o + 4]!;
    out.hard = Math.min(1, this.table[r * 4]! + this.table[r * 4 + 1]!);
    out.arid = ((m >>> 17) & 15) / 15;
    return out;
  }

  /**
   * The ground's reader for tile `t`'s points at `level`'s vertices, `spacing` m apart, over data
   * tile `data`: the band from level 10 on and the stamps from 9; null where neither draws.
   */
  reader(data: FineData, t: TileKey, level: number, spacing: number): GroundBand | null {
    const band = level >= FINE_RELIEF.minLevel ? this.sampler(data, t) : null;
    const near =
      this.stamps && level >= FINE_STAMPS.minLevel ? this.stamps.near(data, t, spacing) : null;
    const list = near && near.gullies.length + near.fans.length > 0 ? near : null;
    // The big forms leave of it what they leave on the tile's own mesh, as the kernel has it.
    const mesh = level < t.level ? spacing / (1 << (t.level - level)) : spacing;
    return band || list ? new GroundBand(this, data, band, list, spacing, mesh) : null;
  }

  /** Does what the first `reader` of tile `t` would do at once, a few milliseconds a step. */
  *prepare(data: FineData, t: TileKey): Generator<void> {
    if (this.stamps) yield* this.stamps.prepare(data, t);
  }

  /** `FineStamps.error` of tile `t` at the scales asked, kept per data tile. */
  stampError(data: FineData, t: TileKey, spacing: number): number {
    if (!this.stamps || t.level < FINE_STAMPS.minLevel) return 0;
    // The errors of other scales are of no use.
    if (this.errorsAt !== this.changes) {
      this.errors = new WeakMap();
      this.errorsAt = this.changes;
    }
    let kept = this.errors.get(data.height);
    if (!kept) this.errors.set(data.height, (kept = new Map()));
    const key = tileNumber(t);
    let e = kept.get(key);
    if (e === undefined)
      kept.set(key, (e = this.stamps.error(data, t, spacing, this.heights.stamps)));
    return e;
  }

  /** A strata word's rock as a fan keeps it (`Fan.rock`): its code, and its column's unit 16 bits up. */
  rockOf(word: number): number {
    const { s, code } = decodeStrata(word);
    const g = this.geology;
    if (code === 0 || !g || code > g.domainCount || code >= STRATA_INTRUSION) return code;
    const c = g.domainColumn[code - 1]!;
    const start = g.columnStart[c]!;
    // The unit that holds the depth −s under the column's top, as the paint finds it (rockPaint.ts).
    let unit = 0;
    let base = g.unitThickness[start]!;
    while (unit < Math.min(g.columnLength[c]!, 16) - 1 && -s >= base)
      base += g.unitThickness[start + ++unit]!;
    return code | (unit << 16);
  }

  /** The stamps alone over tile `t` (`reader` without the band); null where there are none. */
  stampReader(data: FineData, t: TileKey, spacing: number): GroundBand | null {
    const l = this.stamps?.near(data, t, spacing);
    return l && l.gullies.length + l.fans.length > 0
      ? new GroundBand(this, data, null, l, spacing)
      : null;
  }

  /** The domains the table names (`fineReliefWgsl`). */
  get domainCount(): number {
    return this.domains;
  }

  /** The band's reader over data tile `data` for points in tile `t`, its calm sites found once. */
  sampler(data: FineData, t: TileKey = data.key): FineSampler {
    return new FineSampler(this, data, t, this.domains);
  }
}

/** The band of a world from what it was built of; `tunnels` where its roads are aligned. */
export function fineReliefOf(o: {
  seed: WorldSeed;
  radius: number;
  geology: GeologyRecord | null | undefined;
  /** The coarse maps' prevailing wind and their cells per face edge. */
  maps: { windEast: Float32Array; windNorth: Float32Array };
  mapsN: number;
  settlements: Pick<SettlementList, 'points' | 'population'>;
  tunnels?: Parameters<typeof portalCalm>[0];
}): FineRelief {
  return new FineRelief({
    radius: o.radius,
    noise: new Noise3(rng(o.seed, 'render-detail')),
    geology: o.geology,
    wind: { east: o.maps.windEast, north: o.maps.windNorth, n: o.mapsN },
    calm: [...settlementCalm(o.settlements), ...portalCalm(o.tunnels ?? [])],
    seed: o.seed,
  });
}

/**
 * A record whose arrays each have a buffer of their own: one that is a view of a stored world's
 * buffer would take all of that along to another thread.
 */
function ownArrays<T extends object>(record: T): T {
  const own = (v: unknown) =>
    ArrayBuffer.isView(v) && v.byteLength < v.buffer.byteLength ? (v as Float32Array).slice() : v;
  return Object.fromEntries(Object.entries(record).map(([k, v]) => [k, own(v)])) as T;
}

/**
 * The cells of a wind that `windAtCorner` reads, as a wind of its own: on a grid of
 * `FINE_WIND_CELLS` + 1 per face edge the corner (x, y) reads cell (x, y).
 */
function windAtCorners(w: NonNullable<FineReliefOptions['wind']>): typeof w {
  const n = FINE_WIND_CELLS + 1;
  if (w.n <= n) return w;
  const at = Int32Array.from({ length: n }, (_, x) =>
    Math.min(w.n - 1, Math.floor((x / FINE_WIND_CELLS) * w.n)),
  );
  const east = new Float32Array(6 * n * n);
  const north = new Float32Array(6 * n * n);
  for (let face = 0, c = 0; face < 6; face++)
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++, c++) {
        const from = (face * w.n + at[y]!) * w.n + at[x]!;
        east[c] = w.east[from]!;
        north[c] = w.north[from]!;
      }
  return { east, north, n };
}

/** What the band reads of a data tile. */
export interface FineData {
  key: TileKey;
  height: Float32Array;
  material: Uint32Array;
  lake: Float32Array;
  strata?: Uint32Array;
  /** The big forms on the tile (WP-2.155), which draw their own small relief. */
  forms?: Float32Array;
}

function buildTable(g: GeologyRecord | null): Float32Array {
  const domains = g?.domainCount ?? 0;
  const columns = g?.columnCount ?? 0;
  const domainsAt = GROUND_CODES * 2 + ROCK_KIND_COUNT;
  const binsAt = domainsAt + domains;
  const t = new Float32Array((binsAt + columns * COLUMN_BINS) * 4);
  for (let b = 0; b < GROUND_CODES; b++) {
    const r = GROUND[b];
    if (r) t.set(r, b * 8);
  }
  // Rock: bedded, massive, soluble.
  const rock = (k: number): [number, number, number, number] => {
    if (k === 0) return [0, 0.6, 0, 0];
    if (isCover(k)) return [0, 0.25, 0, 0];
    const hard = Math.min(1, ROCK_PROFILES[k]!.talus / 1.3);
    return [
      BEDDED.has(k) ? hard : 0,
      BEDDED.has(k) ? 0 : hard,
      Math.min(1, ROCK_PROFILES[k]!.solubility),
      0,
    ];
  };
  for (let k = 0; k < ROCK_KIND_COUNT; k++) t.set(rock(k), (GROUND_CODES * 2 + k) * 4);
  if (!g) return t;
  const depth = new Float32Array(columns);
  for (let c = 0; c < columns; c++) {
    const u0 = g.columnStart[c]!;
    const n = g.columnLength[c]!;
    let d = 0;
    for (let u = u0; u < u0 + n; u++)
      if (g.unitThickness[u]! < BASEMENT / 2) d += g.unitThickness[u]!;
    // The last bin lies in the basement.
    depth[c] = Math.max(1, d * (COLUMN_BINS / (COLUMN_BINS - 1.5)));
    for (let k = 0; k < COLUMN_BINS; k++) {
      let z = ((k + 0.5) / COLUMN_BINS) * depth[c]!;
      let u = u0;
      while (u < u0 + n - 1 && z >= g.unitThickness[u]!) z -= g.unitThickness[u++]!;
      t.set(rock(g.unitRock[u]!), (binsAt + c * COLUMN_BINS + k) * 4);
    }
  }
  for (let d = 0; d < domains; d++) {
    const c = g.domainColumn[d]!;
    t.set([binsAt + c * COLUMN_BINS, COLUMN_BINS / depth[c]!, 0, 0], (domainsAt + d) * 4);
  }
  return t;
}

const TAU = Math.PI * 2;
/** The mean of the noise's square, taken off the mounds and pits so the band's mean is 0. */
const SQUARE = 0.0717;

/** Noise and its gradient (lattice units): the twin of `fNoise`. */
function noiseGrad(p: Readonly<Uint8Array>, x: number, y: number, z: number, out: Float64Array) {
  const fx = Math.floor(x);
  const fy = Math.floor(y);
  const fz = Math.floor(z);
  const X = fx & 255;
  const Y = fy & 255;
  const Z = fz & 255;
  x -= fx;
  y -= fy;
  z -= fz;
  const A = p[X]! + Y;
  const B = p[X + 1]! + Y;
  const c0 = p[A]! + Z;
  const c1 = p[B]! + Z;
  const c2 = p[A + 1]! + Z;
  const c3 = p[B + 1]! + Z;
  const u = x * x * x * (x * (x * 6 - 15) + 10);
  const v = y * y * y * (y * (y * 6 - 15) + 10);
  const w = z * z * z * (z * (z * 6 - 15) + 10);
  const du = 30 * x * x * (x * (x - 2) + 1);
  const dv = 30 * y * y * (y * (y - 2) + 1);
  const dw = 30 * z * z * (z * (z - 2) + 1);
  let s = 0;
  let gx = 0;
  let gy = 0;
  let gz = 0;
  for (let c = 0; c < 8; c++) {
    const i = c & 1;
    const j = (c >> 1) & 1;
    const k = c >> 2;
    const h = p[(j ? (i ? c3 : c2) : i ? c1 : c0) + k]! & 15;
    const su = h & 1 ? -1 : 1;
    const sv = h & 2 ? -1 : 1;
    // The gradient's two axes, as Noise3's `grad` picks them.
    let vx = 0;
    let vy = 0;
    let vz = 0;
    if (h < 8) vx += su;
    else vy += su;
    if (h < 4) vy += sv;
    else if (h === 12 || h === 14) vx += sv;
    else vz += sv;
    const val = vx * (x - i) + vy * (y - j) + vz * (z - k);
    const wx = i ? u : 1 - u;
    const wy = j ? v : 1 - v;
    const wz = k ? w : 1 - w;
    const q = wx * wy * wz;
    s += q * val;
    gx += q * vx + (i ? du : -du) * wy * wz * val;
    gy += q * vy + (j ? dv : -dv) * wx * wz * val;
    gz += q * vz + (k ? dw : -dw) * wx * wy * val;
  }
  out[0] = s;
  out[1] = gx;
  out[2] = gy;
  out[3] = gz;
}

/**
 * Waves of phase gradient (kx, ky, kz) radians per lattice unit: each corner of the lattice cell
 * holds a sine through it with a phase of its own, blended with the noise's weights, so crests
 * run a few cells and fork; `lee` adds the second harmonic that leans them. The twin of `fWave`.
 */
function wave(
  p: Readonly<Uint8Array>,
  x: number,
  y: number,
  z: number,
  kx: number,
  ky: number,
  kz: number,
  lee: number,
  out: Float64Array,
) {
  const fx = Math.floor(x);
  const fy = Math.floor(y);
  const fz = Math.floor(z);
  const X = fx & 255;
  const Y = fy & 255;
  const Z = fz & 255;
  x -= fx;
  y -= fy;
  z -= fz;
  const A = p[X]! + Y;
  const B = p[X + 1]! + Y;
  const c0 = p[A]! + Z;
  const c1 = p[B]! + Z;
  const c2 = p[A + 1]! + Z;
  const c3 = p[B + 1]! + Z;
  const u = x * x * x * (x * (x * 6 - 15) + 10);
  const v = y * y * y * (y * (y * 6 - 15) + 10);
  const w = z * z * z * (z * (z * 6 - 15) + 10);
  const du = 30 * x * x * (x * (x - 2) + 1);
  const dv = 30 * y * y * (y * (y - 2) + 1);
  const dw = 30 * z * z * (z * (z - 2) + 1);
  let s = 0;
  let gx = 0;
  let gy = 0;
  let gz = 0;
  let slope = 0;
  for (let c = 0; c < 8; c++) {
    const i = c & 1;
    const j = (c >> 1) & 1;
    const k = c >> 2;
    const h = p[(j ? (i ? c3 : c2) : i ? c1 : c0) + k]!;
    const a = kx * (x - i) + ky * (y - j) + kz * (z - k) + (h * TAU) / 256;
    const sn = exact.sin(a);
    const cs = exact.cos(a);
    // sin a + lee · sin 2a, and its derivative.
    const val = sn + 2 * lee * sn * cs;
    const der = cs + 2 * lee * (2 * cs * cs - 1);
    const wx = i ? u : 1 - u;
    const wy = j ? v : 1 - v;
    const wz = k ? w : 1 - w;
    s += wx * wy * wz * val;
    slope += wx * wy * wz * der;
    gx += (i ? du : -du) * wy * wz * val;
    gy += (j ? dv : -dv) * wx * wz * val;
    gz += (k ? dw : -dw) * wx * wy * val;
  }
  out[0] = s;
  out[1] = gx + slope * kx;
  out[2] = gy + slope * ky;
  out[3] = gz + slope * kz;
}

const T = FINE_RELIEF;

/** The share of the band the edits keep `κ` of: the band leveled off at `FINE_RELIEF.high` m. */
export function fineHigh(b: number): number {
  return b / Math.sqrt(1 + (b / T.high) * (b / T.high));
}

/** The band over one data tile (`FineRelief.sampler`): the CPU twin of `fineRelief` in WGSL. */
export class FineSampler {
  /** The weight of each kind at the last point read (`FINE_KINDS`), unordered by height. */
  readonly kinds = new Float64Array(FINE_KINDS.length);
  private readonly sites: CalmSite[];
  private readonly corners = new Map<number, Vec3d>();
  private readonly n0 = new Float64Array(4);
  private readonly n1 = new Float64Array(4);
  private readonly n2 = new Float64Array(4);
  private readonly wv = new Float64Array(4);
  private readonly tu = new Vec3d();
  private readonly tv = new Vec3d();
  private readonly face: (typeof CUBE_FACES)[number];

  constructor(
    private readonly world: FineRelief,
    private readonly data: FineData,
    k: TileKey,
    private readonly domains: number,
  ) {
    this.face = CUBE_FACES[data.key.face]!;
    this.sites = world.sitesOf(k);
  }

  private windAt(u: number, v: number, out: Vec3d): void {
    const N = FINE_WIND_CELLS;
    const x = Math.min(N - 1, Math.max(0, Math.floor(u * N)));
    const y = Math.min(N - 1, Math.max(0, Math.floor(v * N)));
    const tx = u * N - x;
    const ty = v * N - y;
    out.set(0, 0, 0);
    for (let c = 0; c < 4; c++) {
      const key = (y + (c >> 1)) * (N + 1) + x + (c & 1);
      let w = this.corners.get(key);
      if (!w)
        this.corners.set(
          key,
          (w = this.world.windAtCorner(this.data.key.face, x + (c & 1), y + (c >> 1))),
        );
      out.addScaled(w, (c & 1 ? tx : 1 - tx) * (c >> 1 ? ty : 1 - ty));
    }
  }

  /**
   * The band for a mesh of `spacing` m between vertices, at data coordinates (fx, fy) (where
   * layer 0 moved the ground from), unit direction `dir`, the data's height `h0` there and its
   * rise (sx, sy) per data sample; (u, v) the point's face coordinates.
   */
  at(
    fx: number,
    fy: number,
    dir: Readonly<Vec3d>,
    h0: number,
    sx: number,
    sy: number,
    u: number,
    v: number,
    spacing: number,
    out: FineSample,
  ): FineSample {
    out.h = out.du = out.dv = 0;
    const A = this.world.heights;
    const kinds = this.kinds.fill(0);
    if (h0 <= 0) return out;
    const d = this.data;
    const R = this.world.radius;
    // The face's edge: two samples in from it the band begins (the samples beyond it differ).
    const n = TILE_TEXELS * (1 << d.key.level);
    const gx = u * n;
    const gy = v * n;
    const rim = Math.min(gx, gy, n - gx, n - gy);
    const edge = step3(1, 4, rim);
    if (edge <= 0) return out;
    // The face's tangents and the meters of a data sample along them.
    const wu = exact.tan((Math.PI / 4) * (2 * u - 1));
    const wv = exact.tan((Math.PI / 4) * (2 * v - 1));
    const len = Math.sqrt(1 + wu * wu + wv * wv);
    const { tu, tv, face } = this;
    tu.copy(face.uAxis).addScaled(dir as Vec3d, -face.uAxis.dot(dir as Vec3d));
    tv.copy(face.vAxis).addScaled(dir as Vec3d, -face.vAxis.dot(dir as Vec3d));
    const lu = tu.length();
    const lv = tv.length();
    const mu = ((lu / len) * (Math.PI / 2) * (1 + wu * wu) * R) / n;
    const mv = ((lv / len) * (Math.PI / 2) * (1 + wv * wv) * R) / n;
    tu.scale(1 / lu);
    tv.scale(1 / lv);
    const gu = sx / mu;
    const gv = sy / mv;

    // The four samples round the point.
    const x = Math.min(TILE_TEXELS + TILE_BORDER, Math.max(-TILE_BORDER, fx));
    const y = Math.min(TILE_TEXELS + TILE_BORDER, Math.max(-TILE_BORDER, fy));
    const x0 = Math.min(TILE_TEXELS + TILE_BORDER - 1, Math.floor(x));
    const y0 = Math.min(TILE_TEXELS + TILE_BORDER - 1, Math.floor(y));
    const tx = x - x0;
    const ty = y - y0;
    const qx = tx * tx * (3 - 2 * tx);
    const qy = ty * ty * (3 - 2 * ty);
    let sand = 0;
    let moor = 0;
    let soil = 0;
    let bare = 0;
    let glac = 0;
    let rocky = 0;
    let forest = 0;
    let open = 0;
    let bedded = 0;
    let massive = 0;
    let soluble = 0;
    // The bed plane's height over the samples that name a domain, linear between them.
    let bw = 0;
    let bh = 0;
    let bwx = 0;
    let bhx = 0;
    let bwy = 0;
    let bhy = 0;
    const tb = this.world.table;
    for (let c = 0; c < 4; c++) {
      const i = c & 1;
      const j = c >> 1;
      const k = (y0 + j + TILE_BORDER) * TILE_STRIDE + x0 + i + TILE_BORDER;
      const m = d.material[k]!;
      const h = d.height[k]!;
      const l = d.lake[k]!;
      const st = d.strata ? d.strata[k]! : 0;
      const code = st >>> 21;
      const o = (m & 63) * 8;
      let w = (i ? qx : 1 - qx) * (j ? qy : 1 - qy);
      forest += w * ((m >>> 24) / 255);
      w *= tb[o + 4]! * (1 - step3(0, 0.15, ((m >>> 8) & 255) / 255));
      if (l > NO_LAKE / 2) w *= step3(0.5, 5, h - l);
      let r = GROUND_CODES * 2;
      if (code >= STRATA_INTRUSION) r += code - STRATA_INTRUSION;
      else if (code > 0 && code <= this.domains) {
        const s = ((st << 11) >> 11) / 32;
        const q = (GROUND_CODES * 2 + ROCK_KIND_COUNT + code - 1) * 4;
        r = tb[q]! + Math.min(COLUMN_BINS - 1, Math.max(0, Math.floor(-s * tb[q + 1]!)));
        const b = h - s - h0;
        const ax = i ? tx : 1 - tx;
        const ay = j ? ty : 1 - ty;
        const ex = i ? 1 : -1;
        const ey = j ? 1 : -1;
        bw += ax * ay;
        bh += ax * ay * b;
        bwx += ex * ay;
        bhx += ex * ay * b;
        bwy += ax * ey;
        bhy += ax * ey * b;
      }
      sand += w * tb[o]!;
      moor += w * tb[o + 1]!;
      soil += w * tb[o + 2]!;
      bare += w * tb[o + 3]!;
      glac += w * tb[o + 5]! * (((m >>> 21) & 7) / 7);
      rocky += w * tb[o + 6]!;
      open += w;
      bedded += w * tb[r * 4]!;
      massive += w * tb[r * 4 + 1]!;
      soluble += w * tb[r * 4 + 2]!;
    }

    // Calm ground: the settlements, their fields, the tunnels' mouths.
    let town = 0;
    let fields = 0;
    for (const s of this.sites) {
      const r = s.dir.distanceTo(dir as Vec3d) * R;
      town = Math.max(town, 1 - step3(s.inner, s.outer, r));
      if (s.fieldOuter > 0) fields = Math.max(fields, 1 - step3(s.fieldInner, s.fieldOuter, r));
    }
    // Nobody plows a wood: the fields' calm ends where the trees stand.
    const trees = step3(T.woods.from, T.woods.full, forest);
    fields *= 1 - trees;
    const whole = step3(0.5, 6, h0) * edge * (1 - town);
    kinds[9] = 1 - open * whole * (1 - fields * (1 - Math.max(bare, rocky)));
    if (whole <= 0) return out;
    const gentle = 1 - (1 - T.field) * fields;

    // The slope: the ground's true gradient on the face's oblique tangents.
    const cuv = tu.dot(tv);
    const inv = 1 / (1 - cuv * cuv);
    const ga = (gu - cuv * gv) * inv;
    const gb = (gv - cuv * gu) * inv;
    const Gx = tu.x * ga + tv.x * gb;
    const Gy = tu.y * ga + tv.y * gb;
    const Gz = tu.z * ga + tv.z * gb;
    const slope = Math.sqrt(Gx * Gx + Gy * Gy + Gz * Gz);

    const perm = this.world.noise.permutation;
    const { n0, n1, n2, wv: wa } = this;
    const [L0, L1, L2] = T.lattice;
    const at = (l: number, o: readonly number[], q: Float64Array) =>
      noiseGrad(perm, (dir.x * R) / l + o[0]!, (dir.y * R) / l + o[1]!, (dir.z * R) / l + o[2]!, q);
    const level = (period: number) => step3(T.fade[0], T.fade[1], period / spacing);
    at(L0, OFFSET[0], n0);
    const w1 = level(L1);
    const w2 = level(L2);
    if (w1 > 0) at(L1, OFFSET[1], n1);
    else n1.fill(0);
    if (w2 > 0) at(L2, OFFSET[2], n2);
    else n2.fill(0);

    // The kinds.
    const lo = T.exposure.soil + (T.exposure.bare - T.exposure.soil) * Math.min(1, bare);
    const patch = step3(-0.25, 0.3, n0[0]!);
    const scree =
      bare * (1 - forest) * step3(0.36, 0.48, slope) * (1 - step3(0.62, 0.8, slope)) * patch;
    const rock = Math.max(step3(lo, lo + T.exposure.width, slope), 0.6 * rocky) * (1 - 0.8 * scree);
    const crag = massive * rock;
    const flat = 1 - step3(0.25, 0.45, slope);
    const till = glac * flat * gentle;
    // A moraine's hummocks stand clear of the small shapes on them.
    const heath = moor * (1 - step3(0.4, 0.6, slope)) * gentle * (1 - 0.6 * till);
    const pits =
      soluble * (1 - step3(0.35, 0.55, slope)) * (1 - 0.7 * forest) * gentle * (1 - 0.6 * till);
    // Tussocks and clints gather in patches of the 50 m lattice, bare between them.
    const tuft = step3(-0.3, 0.3, n0[0]!) * 1.25 + 0.15;
    const dune = sand * (1 - step3(0.4, 0.6, slope));
    const tread =
      soil *
      (1 - forest) *
      (1 - forest) *
      step3(0.22, 0.32, slope) *
      (1 - step3(0.5, 0.7, slope)) *
      gentle;
    const turf = soil * gentle;
    const woods =
      trees *
      Math.min(1, soil + moor) *
      (1 - (1 - T.woods.steep) * step3(0.3, 0.7, slope)) *
      (1 - 0.6 * till);
    kinds[10] = woods;
    kinds[0] = bedded * rock;
    kinds[1] = crag;
    kinds[2] = scree;
    kinds[3] = till;
    kinds[4] = heath;
    kinds[5] = pits;
    kinds[6] = dune;
    kinds[7] = tread;
    kinds[8] = turf * 0.3;

    // Each lattice's noise n as a·n + b·n², a mound for b > 0; the pits dig c·max(n, 0)².
    const a0 =
      A.moraine.hummock * till + A.sand.swell * dune + A.swell.flat * turf + A.woods.swell * woods;
    const b0 = 0.9 * A.moraine.hummock * till;
    const a1 =
      A.massive.knob * crag +
      A.moraine.knoll * till +
      A.moor.hummock * heath +
      0.5 * A.sand.swell * dune +
      (A.swell.flat * 0.5 + A.swell.rise * Math.min(slope, 0.5)) * turf +
      A.woods.hump * woods;
    const b1 =
      0.5 * A.massive.knob * crag +
      0.8 * A.moraine.knoll * till +
      A.moor.hummock * heath +
      0.5 * A.woods.hump * woods;
    const c1 = A.karst.pit * pits;
    const a2 =
      A.massive.bump * crag +
      A.scree.bump * scree +
      tuft * (A.moor.tussock * heath + A.karst.clint * pits) +
      A.woods.mound * woods;
    const b2 = 1.2 * tuft * A.moor.tussock * heath + A.woods.mound * woods;
    let h = 0;
    let dx = 0;
    let dy = 0;
    let dz = 0;
    const add = (w: number, l: number, q: Float64Array, a: number, b: number, c: number) => {
      const m = Math.max(q[0]!, 0);
      h += w * (a * q[0]! + b * (q[0]! * q[0]! - SQUARE) - c * (m * m - SQUARE / 2));
      const s = (w * (a + 2 * b * q[0]! - 2 * c * m)) / l;
      dx += s * q[1]!;
      dy += s * q[2]!;
      dz += s * q[3]!;
    };
    add(level(L0), L0, n0, a0, b0, 0);
    if (w1 > 0) add(w1, L1, n1, a1, b1, c1);
    if (w2 > 0) add(w2, L2, n2, a2, b2, 0);
    let du = 0;
    let dv = 0;

    // The waves: amp·m(n₀)·wave along a unit tangent (ex, ey, ez) at `period` m.
    const ridge = (
      amp: number,
      period: number,
      ex: number,
      ey: number,
      ez: number,
      lee: number,
      base: number,
    ) => {
      const w = level(period) * amp;
      if (w <= 0.002) return;
      const l = L0;
      const o = OFFSET[1];
      const k = (TAU * l) / period;
      wave(
        perm,
        (dir.x * R) / l + o[0],
        (dir.y * R) / l + o[1],
        (dir.z * R) / l + o[2],
        ex * k,
        ey * k,
        ez * k,
        lee,
        wa,
      );
      const m0 = 0.5 + 1.4 * n0[0]!;
      const m = base + (1 - base) * Math.min(1, Math.max(0, m0));
      const dm = m0 > 0 && m0 < 1 ? (1 - base) * 1.4 : 0;
      h += w * m * wa[0]!;
      dx += (w * (m * wa[1]! + dm * n0[1]! * wa[0]!)) / l;
      dy += (w * (m * wa[2]! + dm * n0[2]! * wa[0]!)) / l;
      dz += (w * (m * wa[3]! + dm * n0[3]! * wa[0]!)) / l;
    };
    const steep = Math.max(slope, 1e-4);
    // Across the fall line: up × G.
    const ax = (dir.y * Gz - dir.z * Gy) / steep;
    const ay = (dir.z * Gx - dir.x * Gz) / steep;
    const az = (dir.x * Gy - dir.y * Gx) / steep;
    ridge(
      A.massive.rib * crag * step3(0.3, 0.5, slope) + A.scree.lump * scree,
      T.downslope,
      ax,
      ay,
      az,
      0,
      0.35,
    );
    ridge(
      A.terracette.height * tread,
      T.terracette.period,
      Gx / steep,
      Gy / steep,
      Gz / steep,
      0,
      0,
    );
    if (dune > 0) {
      const w = this.windV;
      this.windAt(u, v, w);
      const s = 1 / Math.max(1e-3, w.length());
      ridge(A.sand.ridge * dune, T.sand.period, w.x * s, w.y * s, w.z * s, -T.sand.lee, 0.15);
    }

    // The ledges: the height over the bed plane s stepped at thickness t: −k·t/2π·sin(2πs/t).
    const kl = bedded * rock;
    if (kl > 0 && bw > 1e-3) {
      const b = bh / bw;
      // The bed plane's rise per data sample along x and y, then s's per meter.
      const pu = gu - (bhx - b * bwx) / bw / mu;
      const pv = gv - (bhy - b * bwy) / bw / mv;
      const rate = Math.sqrt((pu * pu + pv * pv - 2 * cuv * pu * pv) * inv);
      const m0 = 0.6 + 1.6 * n0[0]!;
      const m = Math.min(1, Math.max(0, m0));
      const dm = m0 > 0 && m0 < 1 ? 1.6 : 0;
      // Thicknesses of 3 m · 2^k; two neighbors blend, so one is always near the period aimed at.
      const q = Math.min(5, Math.max(0, exact.log2(Math.max(rate * T.ledge.period, 1e-3) / 3)));
      const k0 = Math.floor(q);
      const f = step3(0, 1, q - k0);
      const t0 = 3 * exact.pow(2, k0);
      const n0u = (n0[1]! * tu.x + n0[2]! * tu.y + n0[3]! * tu.z) / L0;
      const n0v = (n0[1]! * tv.x + n0[2]! * tv.y + n0[3]! * tv.z) / L0;
      for (let e = 0; e < 2; e++) {
        const t = t0 * (e + 1);
        const amp =
          kl *
          (e === 0 ? 1 - f : f) *
          Math.min(A.ledge.max, (A.ledge.step * t) / TAU) *
          level(t / Math.max(rate, 1e-3));
        if (amp <= 0) continue;
        // −b is s at the point (b is taken over h0); each thickness breaks on a phase of its own.
        const a = TAU * (-b / t - Math.floor(-b / t) + T.ledge.warp * n0[0]! + 0.31 * (k0 + e));
        const sn = exact.sin(a);
        const cs = exact.cos(a) * TAU;
        h -= amp * m * sn;
        du -= amp * (m * cs * (pu / t + T.ledge.warp * n0u) + dm * n0u * sn);
        dv -= amp * (m * cs * (pv / t + T.ledge.warp * n0v) + dm * n0v * sn);
      }
    }
    out.h = whole * h;
    out.du = whole * (du + dx * tu.x + dy * tu.y + dz * tu.z);
    out.dv = whole * (dv + dx * tv.x + dy * tv.y + dz * tv.z);
    return out;
  }

  private readonly windV = new Vec3d();
}

/**
 * The band with the stamps over it (`FineRelief.reader`), as the detail kernel puts them
 * together: rubble and a gully hide the small shapes under them, and the stamps' height stays apart, since the
 * edits' high band takes the band's alone.
 */
export class GroundBand {
  private readonly tu = new Vec3d();
  private readonly tv = new Vec3d();
  private readonly G = new Vec3d();
  /** The stamps at the last point read. */
  readonly stamp: StampSample = noStamp();

  constructor(
    private readonly world: FineRelief,
    private readonly data: FineData,
    readonly band: FineSampler | null,
    readonly list: StampList | null,
    private readonly spacing: number,
    private readonly mesh = spacing,
  ) {}

  /** `FineSampler.at`'s arguments, for this reader's spacing. */
  at(
    fx: number,
    fy: number,
    dir: Readonly<Vec3d>,
    h0: number,
    sx: number,
    sy: number,
    u: number,
    v: number,
    out: BandSample,
  ): BandSample {
    out.low = out.lowU = out.lowV = 0;
    if (this.band) this.band.at(fx, fy, dir, h0, sx, sy, u, v, this.spacing, out);
    else out.h = out.du = out.dv = 0;
    const { forms } = this.data;
    const { mesh } = this;
    const own = forms && mesh !== this.spacing ? dataHeight(this.data, fx, fy, mesh) : h0;
    const keep = forms ? formsKeep(forms, own, fx, fy, mesh) : 1;
    if (keep < 1) {
      out.h *= keep;
      out.du *= keep;
      out.dv *= keep;
    }
    if (!this.list || h0 <= 0 || keep === 0) return out;
    // The face's tangents and the ground's gradient on them, as `FineSampler.at` has them.
    const R = this.world.radius;
    const n = TILE_TEXELS * (1 << this.data.key.level);
    const wu = exact.tan((Math.PI / 4) * (2 * u - 1));
    const wv = exact.tan((Math.PI / 4) * (2 * v - 1));
    const len = Math.sqrt(1 + wu * wu + wv * wv);
    const { tu, tv, G, stamp } = this;
    const face = CUBE_FACES[this.data.key.face]!;
    tu.copy(face.uAxis).addScaled(dir as Vec3d, -face.uAxis.dot(dir as Vec3d));
    tv.copy(face.vAxis).addScaled(dir as Vec3d, -face.vAxis.dot(dir as Vec3d));
    const lu = tu.length();
    const lv = tv.length();
    tu.scale(1 / lu);
    tv.scale(1 / lv);
    const gu = (sx * n * len) / (lu * (Math.PI / 2) * (1 + wu * wu) * R);
    const gv = (sy * n * len) / (lv * (Math.PI / 2) * (1 + wv * wv) * R);
    const cuv = tu.dot(tv);
    const inv = 1 / (1 - cuv * cuv);
    G.set(0, 0, 0)
      .addScaled(tu, (gu - cuv * gv) * inv)
      .addScaled(tv, (gv - cuv * gu) * inv);
    stampsAt(this.list, dir, R, h0, G, this.spacing, this.world.heights.stamps, stamp);
    if (stamp.laid + stamp.dug > 0) {
      const k = bandUnder(stamp.laid + stamp.dug);
      out.h *= k;
      out.du *= k;
      out.dv *= k;
    }
    out.low = keep * stamp.h;
    out.lowU = keep * stamp.g.dot(tu);
    out.lowV = keep * stamp.g.dot(tv);
    stamp.fan *= keep;
    stamp.hollow *= keep;
    return out;
  }
}

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));
const v3 = (c: readonly number[]) => `vec3f(${c.map(f).join(', ')})`;

/**
 * The band in WGSL, the twin of `FineSampler.at` for a vertex and its parent at once. The host
 * kernel declares `perm` (the noise's permutation first), `job`, `tables` (vec4f), `sampleAt`,
 * `strataS`, `strataCode`, `TEXELS`, `BORDER` and `NO_LAKE`. `domains` is the record's count and
 * `tableAt` the first vec4 of `FineRelief.table` in `tables`, both as numbers or as WGSL; `A` the kinds' heights
 * (`FineRelief.heights`), written into the text, so a change of scale makes the kernel again.
 */
export function fineReliefWgsl(
  tableAt: number | string,
  domains: number | string,
  A: FineHeights = fineHeights(FINE_SCALE_ONE),
): string {
  const [L0, L1, L2] = T.lattice;
  const at = typeof tableAt === 'number' ? `${tableAt}u` : tableAt;
  const count = typeof domains === 'number' ? `${domains}u` : domains;
  return /* wgsl */ `
const FINE_ROCKS = ${GROUND_CODES * 2}u;
const FINE_DOMAINS = ${GROUND_CODES * 2 + ROCK_KIND_COUNT}u;
const FINE_TAU = 6.283185307179586;

fn fStep(a: f32, b: f32, x: f32) -> f32 {
  let t = clamp((x - a) / (b - a), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}
fn fLevel(period: f32, spacing: f32) -> f32 { return fStep(${f(T.fade[0])}, ${f(T.fade[1])}, period / spacing); }

struct FineCell { p: vec3f, u: vec3f, d: vec3f, c: vec4u, z: u32 }
fn fCell(q: vec3f) -> FineCell {
  let fl = floor(q);
  let X = u32(i32(fl.x) & 255);
  let Y = u32(i32(fl.y) & 255);
  let Z = u32(i32(fl.z) & 255);
  let p = q - fl;
  let A = perm[X] + Y;
  let B = perm[X + 1u] + Y;
  return FineCell(
    p,
    p * p * p * (p * (p * 6.0 - 15.0) + 10.0),
    30.0 * p * p * (p * (p - 2.0) + 1.0),
    vec4u(perm[A], perm[B], perm[A + 1u], perm[B + 1u]),
    Z,
  );
}
// Noise and its gradient per lattice unit (noiseGrad): (n, dn).
fn fNoise(q: vec3f) -> vec4f {
  let c = fCell(q);
  var s = 0.0;
  var g = vec3f(0.0);
  for (var k = 0u; k < 8u; k++) {
    let o = vec3u(k & 1u, (k >> 1u) & 1u, k >> 2u);
    let h = perm[c.c[k & 3u] + c.z + o.z] & 15u;
    let su = select(1.0, -1.0, (h & 1u) != 0u);
    let sv = select(1.0, -1.0, (h & 2u) != 0u);
    var v = select(vec3f(0.0, su, 0.0), vec3f(su, 0.0, 0.0), h < 8u);
    v += select(select(vec3f(0.0, 0.0, sv), vec3f(sv, 0.0, 0.0), h == 12u || h == 14u), vec3f(0.0, sv, 0.0), h < 4u);
    let val = dot(v, c.p - vec3f(o));
    let w = select(1.0 - c.u, c.u, o == vec3u(1u));
    let e = select(-c.d, c.d, o == vec3u(1u));
    let q3 = w.x * w.y * w.z;
    s += q3 * val;
    g += q3 * v + vec3f(e.x * w.y * w.z, e.y * w.x * w.z, e.z * w.x * w.y) * val;
  }
  return vec4f(s, g);
}
// Waves of phase gradient k (rad per lattice unit), each corner's of its own phase (wave).
fn fWave(q: vec3f, kv: vec3f, lee: f32) -> vec4f {
  let c = fCell(q);
  var s = 0.0;
  var slope = 0.0;
  var g = vec3f(0.0);
  for (var k = 0u; k < 8u; k++) {
    let o = vec3u(k & 1u, (k >> 1u) & 1u, k >> 2u);
    let h = perm[c.c[k & 3u] + c.z + o.z];
    let a = dot(kv, c.p - vec3f(o)) + f32(h) * (FINE_TAU / 256.0);
    let sn = sin(a);
    let cs = cos(a);
    let val = sn + 2.0 * lee * sn * cs;
    let der = cs + 2.0 * lee * (2.0 * cs * cs - 1.0);
    let w = select(1.0 - c.u, c.u, o == vec3u(1u));
    let e = select(-c.d, c.d, o == vec3u(1u));
    let q3 = w.x * w.y * w.z;
    s += q3 * val;
    slope += q3 * der;
    g += vec3f(e.x * w.y * w.z, e.y * w.x * w.z, e.z * w.x * w.y) * val;
  }
  return vec4f(s, g + slope * kv);
}

// The band's running sum for the vertex's own spacing and its parent's: height, then the 3D
// gradient; and the ledges' rise along u and v.
struct FineSum { own: vec4f, par: vec4f }
fn fRidge(sum: ptr<function, FineSum>, amp: f32, period: f32, spacing: f32, e: vec3f, lee: f32, base: f32, n0: vec4f, q: vec3f) {
  let wo = fLevel(period, spacing) * amp;
  if (wo <= 0.002) { return; }
  let wa = fWave(q, e * (FINE_TAU * ${f(L0)} / period), lee);
  let m0 = 0.5 + 1.4 * n0.x;
  let m = base + (1.0 - base) * clamp(m0, 0.0, 1.0);
  let dm = select(0.0, (1.0 - base) * 1.4, m0 > 0.0 && m0 < 1.0);
  let t = vec4f(m * wa.x, (m * wa.yzw + dm * wa.x * n0.yzw) / ${f(L0)});
  let wp = fLevel(period, 2.0 * spacing) * amp;
  (*sum).own += wo * t;
  if (wp > 0.002) { (*sum).par += wp * t; }
}
fn fTerm(l: f32, n: vec4f, a: f32, b: f32, c: f32) -> vec4f {
  let m = max(n.x, 0.0);
  return vec4f(a * n.x + b * (n.x * n.x - ${f(SQUARE)}) - c * (m * m - ${f(SQUARE / 2)}), (a + 2.0 * b * n.x - 2.0 * c * m) / l * n.yzw);
}
fn fineHigh(b: f32) -> f32 { return b / sqrt(1.0 + (b / ${f(T.high)}) * (b / ${f(T.high)})); }

struct Fine { own: vec3f, par: vec3f }
/**
 * The band at a vertex: its height and its rise per meter along tu and tv, for \`spacing\` m
 * between vertices and for the parent's twice that. \`q\` the data coordinates (where layer 0
 * moved the ground from), h0 the data's height there, g its rise per meter along tu and tv,
 * m the meters of a data sample along them; o0 the anchor's share of the 50 m lattice's
 * argument (o1, o2 the finer ones') and p the vertex's offset from the anchor; fa the anchor's
 * block in \`job\`, ft the vertex's place in the anchor's cell, rim its distance in data samples
 * from the face's edge.
 */
fn fineRelief(q: vec2f, h0: f32, g: vec2f, m: vec2f, tu: vec3f, tv: vec3f, up: vec3f, p: vec3f,
  o0: vec3f, o1: vec3f, o2: vec3f, fa: u32, ft: vec2f, rim: f32, spacing: f32) -> Fine {
  let none = Fine(vec3f(0.0), vec3f(0.0));
  let edge = fStep(1.0, 4.0, rim);
  if (h0 <= 0.0 || edge <= 0.0) { return none; }
  var town = 0.0;
  var fields = 0.0;
  let s0 = job[fa + 12u];
  for (var k = 0u; k < job[fa + 13u]; k++) {
    let o = s0 + k * ${SITE_WORDS}u;
    let r = length(p - vec3f(jf(o), jf(o + 1u), jf(o + 2u)));
    town = max(town, 1.0 - fStep(jf(o + 3u), jf(o + 4u), r));
    if (jf(o + 6u) > 0.0) { fields = max(fields, 1.0 - fStep(jf(o + 5u), jf(o + 6u), r)); }
  }
  let whole = fStep(0.5, 6.0, h0) * edge * (1.0 - town);
  if (whole <= 0.0) { return none; }

  // The four samples round the point.
  let xy = clamp(q, vec2f(f32(-BORDER)), vec2f(f32(TEXELS + BORDER)));
  let c0 = min(vec2f(f32(TEXELS + BORDER - 1)), floor(xy));
  let t = xy - c0;
  let s = t * t * (3.0 - 2.0 * t);
  var ga = vec4f(0.0); // sand, moor, soil, bare
  var gb = vec4f(0.0); // -, glaciation, rocky, forest
  var rk = vec4f(0.0); // bedded, massive, soluble
  var bw = vec3f(0.0); // the bed plane's weights and their rise along x and y
  var bh = vec3f(0.0);
  for (var k = 0; k < 4; k++) {
    let one = vec2<bool>((k & 1) == 1, (k >> 1u) == 1);
    let e = sampleAt(i32(c0.x) + (k & 1), i32(c0.y) + (k >> 1u));
    let w2 = select(1.0 - s, s, one);
    var w = w2.x * w2.y;
    let mat = e.z;
    gb.w += w * f32(mat >> 24u) * INV_255;
    let a1 = tables[${at} + (mat & 63u) * 2u];
    let a2 = tables[${at} + (mat & 63u) * 2u + 1u];
    w *= a2.x * (1.0 - fStep(0.0, 0.15, f32((mat >> 8u) & 255u) * INV_255));
    let h = bitcast<f32>(e.x);
    let l = bitcast<f32>(e.y);
    if (l > NO_LAKE * 0.5) { w *= fStep(0.5, 5.0, h - l); }
    let code = strataCode(e.w);
    var r = FINE_ROCKS;
    if (code >= ${STRATA_INTRUSION}u) { r += code - ${STRATA_INTRUSION}u; }
    else if (code > 0u && code <= ${count}) {
      let sv = strataS(e.w);
      let dm = tables[${at} + FINE_DOMAINS + code - 1u];
      r = u32(dm.x) + u32(clamp(floor(-sv * dm.y), 0.0, ${f(COLUMN_BINS - 1)}));
      let b = h - sv - h0;
      let av = select(1.0 - t, t, one);
      let ev = select(vec2f(-1.0), vec2f(1.0), one);
      let ww = vec3f(av.x * av.y, ev.x * av.y, av.x * ev.y);
      bw += ww;
      bh += ww * b;
    }
    ga += w * a1;
    gb.y += w * a2.y * f32((mat >> 21u) & 7u) / 7.0;
    gb.z += w * a2.z;
    rk += w * tables[${at} + r];
  }
  let sand = ga.x;
  let bare = ga.w;
  let forest = gb.w;
  let trees = fStep(${f(T.woods.from)}, ${f(T.woods.full)}, forest);
  let gentle = 1.0 - ${f(1 - T.field)} * fields * (1.0 - trees);

  // The slope: the ground's true gradient on the face's oblique tangents.
  let cuv = dot(tu, tv);
  let inv = 1.0 / (1.0 - cuv * cuv);
  let G = tu * ((g.x - cuv * g.y) * inv) + tv * ((g.y - cuv * g.x) * inv);
  let slope = length(G);

  let w0 = fLevel(${f(L0)}, spacing);
  let w1 = fLevel(${f(L1)}, spacing);
  let w2 = fLevel(${f(L2)}, spacing);
  let n0 = fNoise(o0 + p / ${f(L0)} + ${v3(OFFSET[0])});
  var n1 = vec4f(0.0);
  var n2 = vec4f(0.0);
  if (w1 > 0.0) { n1 = fNoise(o1 + p / ${f(L1)} + ${v3(OFFSET[1])}); }
  if (w2 > 0.0) { n2 = fNoise(o2 + p / ${f(L2)} + ${v3(OFFSET[2])}); }

  // The kinds.
  let lo = mix(${f(T.exposure.soil)}, ${f(T.exposure.bare)}, min(1.0, bare));
  let scree = bare * (1.0 - forest) * fStep(0.36, 0.48, slope) * (1.0 - fStep(0.62, 0.8, slope)) * fStep(-0.25, 0.3, n0.x);
  let rock = max(fStep(lo, lo + ${f(T.exposure.width)}, slope), 0.6 * gb.z) * (1.0 - 0.8 * scree);
  let crag = rk.y * rock;
  let till = gb.y * (1.0 - fStep(0.25, 0.45, slope)) * gentle;
  let heath = ga.y * (1.0 - fStep(0.4, 0.6, slope)) * gentle * (1.0 - 0.6 * till);
  let pits = rk.z * (1.0 - fStep(0.35, 0.55, slope)) * (1.0 - 0.7 * forest) * gentle * (1.0 - 0.6 * till);
  let tuft = fStep(-0.3, 0.3, n0.x) * 1.25 + 0.15;
  let dune = sand * (1.0 - fStep(0.4, 0.6, slope));
  let tread = ga.z * (1.0 - forest) * (1.0 - forest) * fStep(0.22, 0.32, slope) * (1.0 - fStep(0.5, 0.7, slope)) * gentle;
  let turf = ga.z * gentle;
  let woods = trees * min(1.0, ga.z + ga.y) * (1.0 - ${f(1 - T.woods.steep)} * fStep(0.3, 0.7, slope)) * (1.0 - 0.6 * till);

  // The lattices' mounds and pits.
  var sum = FineSum(vec4f(0.0), vec4f(0.0));
  let t0 = fTerm(${f(L0)}, n0, ${f(A.moraine.hummock)} * till + ${f(A.sand.swell)} * dune + ${f(A.swell.flat)} * turf + ${f(A.woods.swell)} * woods, ${f(0.9 * A.moraine.hummock)} * till, 0.0);
  sum.own += w0 * t0;
  sum.par += fLevel(${f(L0)}, 2.0 * spacing) * t0;
  if (w1 > 0.0) {
    let t1 = fTerm(${f(L1)}, n1,
      ${f(A.massive.knob)} * crag + ${f(A.moraine.knoll)} * till + ${f(A.moor.hummock)} * heath + ${f(0.5 * A.sand.swell)} * dune
        + (${f(A.swell.flat * 0.5)} + ${f(A.swell.rise)} * min(slope, 0.5)) * turf + ${f(A.woods.hump)} * woods,
      ${f(0.5 * A.massive.knob)} * crag + ${f(0.8 * A.moraine.knoll)} * till + ${f(A.moor.hummock)} * heath + ${f(0.5 * A.woods.hump)} * woods,
      ${f(A.karst.pit)} * pits);
    sum.own += w1 * t1;
    sum.par += fLevel(${f(L1)}, 2.0 * spacing) * t1;
  }
  if (w2 > 0.0) {
    let t2 = fTerm(${f(L2)}, n2,
      ${f(A.massive.bump)} * crag + ${f(A.scree.bump)} * scree + tuft * (${f(A.moor.tussock)} * heath + ${f(A.karst.clint)} * pits) + ${f(A.woods.mound)} * woods,
      ${f(1.2 * A.moor.tussock)} * tuft * heath + ${f(A.woods.mound)} * woods, 0.0);
    sum.own += w2 * t2;
    sum.par += fLevel(${f(L2)}, 2.0 * spacing) * t2;
  }

  // The waves: ribs and scree down the fall line, terracettes along the contour, sand by the wind.
  let steep = max(slope, 1e-4);
  let wq = o0 + p / ${f(L0)} + ${v3(OFFSET[1])};
  fRidge(&sum, ${f(A.massive.rib)} * crag * fStep(0.3, 0.5, slope) + ${f(A.scree.lump)} * scree, ${f(T.downslope)}, spacing, cross(up, G) / steep, 0.0, 0.35, n0, wq);
  fRidge(&sum, ${f(A.terracette.height)} * tread, ${f(T.terracette.period)}, spacing, G / steep, 0.0, 0.0, n0, wq);
  if (dune > 0.0) {
    var wind = vec3f(0.0);
    for (var k = 0u; k < 4u; k++) {
      let wo = fa + k * 3u;
      let fw = select(1.0 - ft, ft, vec2<bool>((k & 1u) == 1u, (k >> 1u) == 1u));
      wind += fw.x * fw.y * vec3f(jf(wo), jf(wo + 1u), jf(wo + 2u));
    }
    fRidge(&sum, ${f(A.sand.ridge)} * dune, ${f(T.sand.period)}, spacing, wind / max(1e-3, length(wind)), ${f(-T.sand.lee)}, 0.15, n0, wq);
  }
  var own = vec3f(sum.own.x, dot(sum.own.yzw, tu), dot(sum.own.yzw, tv));
  var par = vec3f(sum.par.x, dot(sum.par.yzw, tu), dot(sum.par.yzw, tv));

  // The ledges: the height over the bed plane stepped (FineSampler.at).
  let kl = rk.x * rock;
  if (kl > 0.0 && bw.x > 1e-3) {
    let b = bh.x / bw.x;
    let pr = g - (bh.yz - b * bw.yz) / bw.x / m;
    let rate = sqrt((dot(pr, pr) - 2.0 * cuv * pr.x * pr.y) * inv);
    let m0 = 0.6 + 1.6 * n0.x;
    let mk = clamp(m0, 0.0, 1.0);
    let dm = select(0.0, 1.6, m0 > 0.0 && m0 < 1.0);
    let lt = clamp(log2(max(rate * ${f(T.ledge.period)}, 1e-3) / 3.0), 0.0, 5.0);
    let k0 = floor(lt);
    let fr = fStep(0.0, 1.0, lt - k0);
    let dn = vec2f(dot(n0.yzw, tu), dot(n0.yzw, tv)) / ${f(L0)};
    var th = 3.0 * f32(1u << u32(k0));
    for (var e = 0; e < 2; e++) {
      let amp = kl * select(1.0 - fr, fr, e == 1) * min(${f(A.ledge.max)}, ${f(A.ledge.step)} * th / FINE_TAU);
      let period = th / max(rate, 1e-3);
      let wo = fLevel(period, spacing) * amp;
      if (wo > 0.0) {
        let turns = -b / th;
        let a = FINE_TAU * (turns - floor(turns) + ${f(T.ledge.warp)} * n0.x + 0.31 * (k0 + f32(e)));
        let sn = sin(a);
        let cs = cos(a) * FINE_TAU;
        let v = vec3f(mk * sn, mk * cs * (pr / th + ${f(T.ledge.warp)} * dn) + dm * sn * dn);
        own -= wo * v;
        par -= fLevel(period, 2.0 * spacing) * amp * v;
      }
      th *= 2.0;
    }
  }
  return Fine(whole * own, whole * par);
}
`;
}
