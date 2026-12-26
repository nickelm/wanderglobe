/**
 * Where the world queries read the ground (WP-2.118, D-703): a source its host passes in. A
 * source answers for one direction with the surface the world draws there, the ground under it
 * (the bed, under a lake or the sea), the standing water's level and the tile level it was read
 * at, or says that it does not know. It adds no height of its own (Rule 12):
 *
 * - `tileGround` reads data tiles (`TileData`) through the drawn ground's own function
 *   (`drawnBaseHeightAt`) and the terrain edits, headless. Over a tile of the finest baked level it
 *   answers with the facets the meshes draw, 3 m apart; over a coarser tile, with that tile's
 *   smooth height.
 * - The renderer's `drawnGround` (`src/render/world/terrain/drawnGround.ts`, on `/render`) reads the
 *   resident tiles through the meshes' own sampler, with what the vertex stage adds.
 * - `groundOf` wraps a plain height function: a test's slope, a game's proving ground.
 */
import * as exact from '../../core/exact';
import { cubeFaceUvToDirection, directionToCubeFace } from '../../core/coords';
import type { CubeFace, CubeFaceUv } from '../../core/coords';
import type { WorldSeed } from '../../core/rng';
import { MAX_TILE_LEVEL, TILE_BORDER, TILE_STRIDE, TILE_TEXELS, tileKey } from '../../core/tiles';
import type { TileKey } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import { highBandWeight } from '../edits/stack';
import type { EditFn, TerrainEdits } from '../edits/terrainEdits';
import { fineHigh } from '../fineRelief';
import type { FineRelief, GroundBand } from '../fineRelief';
import { capSpill } from '../gpu/tilePages';
import type { TileData } from '../gpu/tileSynth';
import { NO_LAKE_BELOW, PROFILE_GROUND_LEVEL, renderDetailNoise } from '../networks/fineGround';
import { dataGradient, dataHeight, drawnBaseHeightAt, drawnDetailOctaves } from '../tileSurface';

/** What a source reads at one direction (heights in m above sea level). */
export interface GroundRead {
  /** The surface the world draws: the ground, or a lake's or the sea's flat water. */
  surface: number;
  /** The ground itself: the surface where it is dry, the bed under standing water. */
  bed: number;
  /** The standing water's level, null where there is none over the ground. */
  water: number | null;
  /** The level of the tile it was read at; `MAX_TILE_LEVEL` for the drawn facets. */
  level: number;
}

/** The ground as the queries read it; the host passes one in, or several in order. */
export interface GroundSource {
  /** Reads the ground at unit direction `d` into `out`; false where it is not known. */
  read(d: Readonly<Vec3d>, out: GroundRead): boolean;
  /**
   * The packed material of the nearest data sample (`tileSynth.ts`: the biome's or cover's code
   * and the forest's density), null where it is not known. Absent, the source has none.
   */
  material?(d: Readonly<Vec3d>): number | null;
  /** Asks for the tile that `read` would need at `d`, where the host loads tiles. */
  request?(d: Readonly<Vec3d>): void;
  /**
   * The finest tile (x, y) of a face as it is drawn: its facets, and whether a lake is on it; null
   * where the source has no facets there.
   */
  facets?(face: CubeFace, x: number, y: number): { facets: FacetTile; lake: boolean } | null;
}

export const newGroundRead = (): GroundRead => ({ surface: 0, bed: 0, water: null, level: 0 });

/**
 * A source over a plain height function: `height` the ground (the bed, where there is water) and
 * `water` the water's level, null for dry; `height` null where it is not known. Its reads carry
 * `level`, the finest by default.
 */
export function groundOf(
  height: (d: Readonly<Vec3d>) => number | null,
  water: ((d: Readonly<Vec3d>) => number | null) | null = null,
  level = MAX_TILE_LEVEL,
): GroundSource {
  return {
    read(d, out) {
      const h = height(d);
      if (h === null) return false;
      const w = water ? water(d) : null;
      out.bed = h;
      out.water = w !== null && w > h ? w : null;
      out.surface = out.water ?? h;
      out.level = level;
      return true;
    },
  };
}

/** Facets per edge of a finest tile: the meshes' `TILE_SEGMENTS` (a test holds them equal). */
export const FACETS = 64;
const V = FACETS + 1;
/** Data-tile samples per facet edge at the tile's own level. */
const STEP = TILE_TEXELS / FACETS;

/** One vertex of the facets: the ground there and what is drawn there (m). */
export interface FacetVertex {
  bed: number;
  surface: number;
}

/**
 * The facets of one finest tile as the meshes draw them: the vertices of `vertex` (asked once
 * each), split along the diagonal from (i, j) to (i + 1, j + 1).
 */
export class FacetTile {
  private readonly bed = new Float64Array(V * V).fill(NaN);
  private readonly surface = new Float64Array(V * V);
  private readonly d = new Vec3d();
  private readonly at: FacetVertex = { bed: 0, surface: 0 };

  constructor(
    readonly tile: TileKey,
    /** The vertex (i, j) at unit direction `d`; `sx`, `sy` its sample in the tile. */
    private readonly vertex: (d: Vec3d, sx: number, sy: number, out: FacetVertex) => void,
    /** A vertex's unit direction, by its place among the face's `n` facets per edge. */
    private readonly direction: (
      face: CubeFace,
      gx: number,
      gy: number,
      n: number,
      out: Vec3d,
    ) => Vec3d = (face, gx, gy, n, out) => cubeFaceUvToDirection(face, gx / n, gy / n, out),
  ) {}

  private index(i: number, j: number): number {
    const k = j * V + i;
    if (Number.isNaN(this.bed[k]!)) {
      const t = this.tile;
      const n = FACETS * (1 << t.level);
      this.direction(t.face, t.x * FACETS + i, t.y * FACETS + j, n, this.d);
      this.vertex(this.d, i * STEP, j * STEP, this.at);
      this.bed[k] = this.at.bed;
      this.surface[k] = this.at.surface;
    }
    return k;
  }

  /** The bed at a vertex. */
  vertexAt(i: number, j: number): number {
    return this.bed[this.index(i, j)]!;
  }

  /** The bed at a place of the tile, in facets from its corner. */
  bedAt(fx: number, fy: number): number {
    const i = Math.min(FACETS - 1, Math.max(0, Math.floor(fx)));
    const j = Math.min(FACETS - 1, Math.max(0, Math.floor(fy)));
    const a = fx - i;
    const b = fy - j;
    const p = this.bed[this.index(i, j)]!;
    const r = this.bed[this.index(i + 1, j + 1)]!;
    const q = this.bed[a >= b ? this.index(i + 1, j) : this.index(i, j + 1)]!;
    return (1 - Math.max(a, b)) * p + Math.abs(a - b) * q + Math.min(a, b) * r;
  }

  /** The bed and the drawn surface at a place of the tile's face, into `out`. */
  read(uv: Readonly<CubeFaceUv>, out: FacetVertex): void {
    const t = this.tile;
    const n = FACETS * (1 << t.level);
    const fx = uv.u * n - t.x * FACETS;
    const fy = uv.v * n - t.y * FACETS;
    const i = Math.min(FACETS - 1, Math.max(0, Math.floor(fx)));
    const j = Math.min(FACETS - 1, Math.max(0, Math.floor(fy)));
    const a = fx - i;
    const b = fy - j;
    const p = this.index(i, j);
    const r = this.index(i + 1, j + 1);
    const q = a >= b ? this.index(i + 1, j) : this.index(i, j + 1);
    const wp = 1 - Math.max(a, b);
    const wq = Math.abs(a - b);
    const wr = Math.min(a, b);
    out.bed = wp * this.bed[p]! + wq * this.bed[q]! + wr * this.bed[r]!;
    out.surface = wp * this.surface[p]! + wq * this.surface[q]! + wr * this.surface[r]!;
  }
}

/**
 * The finest tiles' facets round the places asked, kept while `valid`: the shared half of the
 * tile sources. `key` numbers a finest tile.
 */
export class FacetCache<T extends { facets: FacetTile }> {
  private readonly tiles = new Map<number, T>();
  constructor(readonly size = 64) {}

  static key(face: number, x: number, y: number): number {
    return (face * 4096 + x) * 4096 + y;
  }

  get(k: number, valid: (e: T) => boolean): T | null {
    const e = this.tiles.get(k);
    return e && valid(e) ? e : null;
  }

  set(k: number, e: T): T {
    // The oldest leaves: a line of queries crosses a few tiles at a time.
    if (this.tiles.size >= this.size && !this.tiles.has(k))
      this.tiles.delete(this.tiles.keys().next().value!);
    this.tiles.set(k, e);
    return e;
  }

  clear(): void {
    this.tiles.clear();
  }
}

/** The lake's level the meshes draw at a sample place (m), null where none (`capSpill`). */
export function lakeAt(
  data: Pick<TileData, 'height' | 'lake'>,
  fx: number,
  fy: number,
): number | null {
  const lo = -TILE_BORDER;
  const hi = TILE_TEXELS + TILE_BORDER - 1;
  const x = Math.min(hi, Math.max(lo, Math.floor(fx)));
  const y = Math.min(hi, Math.max(lo, Math.floor(fy)));
  const l = capSpill(data, (y + TILE_BORDER) * TILE_STRIDE + x + TILE_BORDER);
  return l > NO_LAKE_BELOW ? l : null;
}

/** The packed material of the sample nearest a sample place. */
export function materialNear(data: Pick<TileData, 'material'>, fx: number, fy: number): number {
  const lim = TILE_TEXELS + TILE_BORDER - 1;
  const x = Math.min(lim, Math.max(-TILE_BORDER, Math.round(fx)));
  const y = Math.min(lim, Math.max(-TILE_BORDER, Math.round(fy)));
  return data.material[(y + TILE_BORDER) * TILE_STRIDE + x + TILE_BORDER]!;
}

/** Sets `out` from the ground, what is drawn and a lake's level: the sea at 0 under the ground's 0. */
export function setRead(
  out: GroundRead,
  bed: number,
  surface: number,
  lake: number | null,
  level: number,
): void {
  out.bed = bed;
  out.surface = surface;
  out.water = lake !== null && lake > bed ? Math.max(lake, 0) : bed <= 0 ? 0 : null;
  out.level = level;
}

/** What `tileGround` reads. */
export interface TileGroundOptions {
  /** The planet's radius (m) and the world's seed, whose render detail the ground carries. */
  radius: number;
  seed: WorldSeed;
  /** The data tile of a key where the host holds it (levels up to 6), else null. */
  tile(key: TileKey): TileData | null | undefined;
  /** The terrain's edits (roads, pads, mouths); none when absent. */
  edits?: TerrainEdits | null;
  /**
   * The fine relief by kind of ground (`fineReliefOf`, WP-2.145), which the world's ground holds
   * under every profile (D-869). Without it the answers lie up to about 2 m off the ground drawn.
   */
  fineRelief?: FineRelief | null;
  /** Asks the host for a tile (`GroundSource.request`). */
  request?(key: TileKey): void;
}

/**
 * The drawn ground from data tiles, headless: the finest baked tile's facets where the host
 * holds it, else the smooth height of the finest coarser tile it holds, else unknown. Never the
 * height service's 1.5 km grid.
 */
export function tileGround(opts: TileGroundOptions): GroundSource {
  const { radius: R } = opts;
  const edits = opts.edits ?? null;
  const noise = renderDetailNoise(opts.seed);
  const octaves = drawnDetailOctaves(R);
  const none: readonly number[] = [];
  // The octaves with a share above the edits' cutoff, each alone: what a road keeps of (WP-2.102).
  const high = octaves
    .filter((l) => highBandWeight(l) > 0)
    .map((l) => ({ weight: highBandWeight(l), octave: [l] }));
  const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
  const from: CubeFaceUv = { face: 0, u: 0, v: 0 };
  const source = new Vec3d();
  const cache = new FacetCache<{ data: TileData; facets: FacetTile; band: number }>();
  const at: FacetVertex = { bed: 0, surface: 0 };
  const relief = opts.fineRelief ?? null;
  const spacing = ((Math.PI / 2) * R) / ((1 << MAX_TILE_LEVEL) * FACETS);
  const place: CubeFaceUv = { face: 0, u: 0, v: 0 };
  const rise = { x: 0, y: 0 };
  const sample0 = { h: 0, du: 0, dv: 0, low: 0, lowU: 0, lowV: 0 };

  /** The unedited ground (layer 0's move taken) and the edits over it at `d`. */
  const height = (
    data: TileData,
    d: Readonly<Vec3d>,
    grade: EditFn | null,
    band: GroundBand | null = null,
  ): number => {
    edits?.source(d, source);
    const s = edits ? source : d;
    const p = directionToCubeFace(s, from);
    // A deformed point past the tile's face edge reads its own face's data.
    const own = p.face === data.key.face ? p : directionToCubeFace(d, from);
    const fine = data.key.level === PROFILE_GROUND_LEVEL;
    let h = drawnBaseHeightAt(data, own, s, R, fine ? octaves : none, noise);
    let b = 0;
    let low = 0;
    if (band && h > 0) {
      // The band as the meshes' sampler reads it: the data where layer 0 moved the ground from,
      // the calm and the wind at the place itself.
      const n = TILE_TEXELS << data.key.level;
      const fx = own.u * n - data.key.x * TILE_TEXELS;
      const fy = own.v * n - data.key.y * TILE_TEXELS;
      dataGradient(data, fx, fy, rise);
      directionToCubeFace(d, place);
      const h0 = dataHeight(data, fx, fy);
      b = band.at(fx, fy, s, h0, rise.x, rise.y, place.u, place.v, sample0).h;
      low = sample0.low;
    }
    h += b + low;
    if (!grade) return h;
    let hi = fineHigh(b);
    if (fine && h - b - low > 0 && high.length > 0) {
      const base = drawnBaseHeightAt(data, own, s, R, none, noise);
      for (const o of high)
        hi += o.weight * (drawnBaseHeightAt(data, own, s, R, o.octave, noise) - base);
    }
    return grade(d, h, hi);
  };
  const keyAt = (level: number): TileKey => {
    const size = 1 << level;
    return tileKey(
      uv.face,
      level,
      Math.min(size - 1, Math.max(0, Math.floor(uv.u * size))),
      Math.min(size - 1, Math.max(0, Math.floor(uv.v * size))),
    );
  };
  /** The finest tile the host holds over `uv`. */
  const held = (): TileData | null => {
    for (let level = PROFILE_GROUND_LEVEL; level >= 0; level--) {
      const t = opts.tile(keyAt(level));
      if (t) return t;
    }
    return null;
  };
  const sample = (data: TileData, axis: 'u' | 'v'): number =>
    uv[axis] * (TILE_TEXELS << data.key.level) -
    (axis === 'u' ? data.key.x : data.key.y) * TILE_TEXELS;
  const facetsOf = (data: TileData, t = keyAt(MAX_TILE_LEVEL)): FacetTile => {
    const k = FacetCache.key(t.face, t.x, t.y);
    // The band's scales may have changed since (D-895).
    const version = relief?.version ?? 0;
    const e = cache.get(k, (c) => c.data === data && c.band === version);
    if (e) return e.facets;
    const grade = edits?.forTile(t) ?? null;
    const scale = exact.pow(2, data.key.level - t.level);
    const ox = t.x * TILE_TEXELS * scale - data.key.x * TILE_TEXELS;
    const oy = t.y * TILE_TEXELS * scale - data.key.y * TILE_TEXELS;
    const band = relief?.reader(data, t, MAX_TILE_LEVEL, spacing) ?? null;
    const facets = new FacetTile(t, (d, sx, sy, out) => {
      out.bed = height(data, d, grade, band);
      out.surface = Math.max(0, out.bed, lakeAt(data, ox + sx * scale, oy + sy * scale) ?? 0);
    });
    return cache.set(k, { data, facets, band: version }).facets;
  };

  return {
    read(d, out) {
      directionToCubeFace(d, uv);
      const data = held();
      if (!data) return false;
      const lake = lakeAt(data, sample(data, 'u'), sample(data, 'v'));
      if (data.key.level === PROFILE_GROUND_LEVEL) {
        facetsOf(data).read(uv, at);
        setRead(out, at.bed, at.surface, lake, MAX_TILE_LEVEL);
      } else {
        const h = height(data, d, edits ? (q, z, hi) => edits.apply(q, z, hi) : null);
        setRead(out, h, Math.max(0, h, lake ?? 0), lake, data.key.level);
      }
      return true;
    },
    material(d) {
      directionToCubeFace(d, uv);
      const data = held();
      return data ? materialNear(data, sample(data, 'u'), sample(data, 'v')) : null;
    },
    facets(face, x, y) {
      const up = MAX_TILE_LEVEL - PROFILE_GROUND_LEVEL;
      const data = opts.tile(tileKey(face, PROFILE_GROUND_LEVEL, x >> up, y >> up));
      if (!data) return null;
      const t = tileKey(face, MAX_TILE_LEVEL, x, y);
      // The data samples that `lakeAt` reads on it.
      const n = TILE_TEXELS >> up;
      const x0 = (x - (data.key.x << up)) * n;
      const y0 = (y - (data.key.y << up)) * n;
      let lake = false;
      for (let j = 0; j <= n && !lake; j++)
        for (let i = 0; i <= n && !lake; i++) lake = lakeAt(data, x0 + i, y0 + j) !== null;
      return { facets: facetsOf(data, t), lake };
    },
    request(d) {
      if (!opts.request) return;
      directionToCubeFace(d, uv);
      opts.request(keyAt(PROFILE_GROUND_LEVEL));
    },
  };
}
