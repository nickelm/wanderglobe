/**
 * The ground a grown settlement is planned on (P-065, D-1172): the drawn ground round its center
 * — the level-6 data tiles, the render detail, the fine relief and the world's own edits (roads,
 * river channels), but no settlement's — read once into a regular grid (`GroundPatch`), which
 * crosses to the planner's worker as plain data.
 *
 * One function reads it for every host. The tools hold their tiles from the start; the renderer's
 * `SitePatchSampler` fills the same grid in slices between frames. The ground is the finest
 * level's surface at the point itself, not its 3 m facets, which costs one reading per node where
 * the facets cost three and differs from them by centimeters.
 *
 * Heights are rounded to 1/64 m, so the last bits a graphics driver or a slice's order could move
 * do not reach a plan. A tile height just at a rounding edge can still fall either way between two
 * drivers; the data tiles come from `exactKernel`, which gives every driver the same bits.
 */
import { directionToCubeFace } from '../../../core/coords';
import type { CubeFaceUv } from '../../../core/coords';
import * as exact from '../../../core/exact';
import type { WorldSeed } from '../../../core/rng';
import type { Noise3 } from '../../../core/noise';
import {
  MAX_TILE_LEVEL,
  TILE_TEXELS,
  tileForDirection,
  tileKey,
  tileKeyString,
} from '../../../core/tiles';
import type { TileKey } from '../../../core/tiles';
import { Vec3d } from '../../../core/vec3d';
import type { EditFn, TerrainEdits } from '../../edits/terrainEdits';
import type { FineRelief, GroundBand } from '../../fineRelief';
import { fineHigh } from '../../fineRelief';
import type { TileData } from '../../gpu/tileSynth';
import {
  planGroundTiles,
  PROFILE_GROUND_LEVEL,
  renderDetailNoise,
} from '../../networks/fineGround';
import { lakeAt, materialNear } from '../../query/ground';
import { NO_SURFACE, RIVER_SEGMENT_FIELDS } from '../../riverIndex';
import {
  dataGradient,
  dataHeight,
  drawnDetailOctaves,
  renderDetailBands,
  sampledHeight,
  smallRelief,
} from '../../tileSurface';
import type { DetailBands } from '../../tileSurface';
import { SettlementFrame } from '../frame';
import { Tier } from '../types';
import type { SettlementInput } from '../types';
import { onPiles, PILE_REACH } from './piles/sites';
import type { GroundPatch } from './types';

export const PATCH = {
  /** Spacing by tier (m): city, town, village, hamlet. */
  cell: { [Tier.City]: 10, [Tier.Town]: 6, [Tier.Village]: 4, [Tier.Hamlet]: 4 } as Record<
    Tier,
    number
  >,
  /** Ground read beyond the built-up outline (m). */
  margin: 150,
  /** The least water of a lake that a settlement which is no port has a harbor on (m²). */
  lake: 60_000,
  /** Heights are kept in steps of this (m). */
  step: 1 / 64,
  /** The level of the tiles whose edits one list serves (about 400 m across). */
  editLevel: 11,
};

/** Where a patch lies: its south-west node, spacing and nodes (`GroundPatch` without its data). */
export type PatchArea = Pick<
  GroundPatch,
  'x0' | 'y0' | 'cell' | 'nx' | 'ny' | 'highWater' | 'lakeLevel'
>;

/** The patch of a settlement of `tier` whose outline reaches `radius` m: a square about its center. */
export function patchArea(tier: Tier, radius: number): PatchArea {
  const cell = PATCH.cell[tier];
  const n = Math.ceil((radius + PATCH.margin) / cell);
  return { x0: -n * cell, y0: -n * cell, cell, nx: 2 * n + 1, ny: 2 * n + 1 };
}

/** The patch a settlement's input asks for; one on piles (P-068) reads on to its shore,
 * and a port's keeps the levels of its water. */
export function patchAreaOf(
  input: Pick<SettlementInput, 'tier' | 'outline'> &
    Partial<Pick<SettlementInput, 'port' | 'piles'>>,
): PatchArea {
  if (onPiles(input)) return { ...patchArea(input.tier, PILE_REACH - PATCH.margin), highWater: 0 };
  let r = 0;
  for (let i = 0; i < input.outline.length; i++) r = Math.max(r, input.outline[i]!);
  const area = patchArea(input.tier, r);
  // A port's harbor (WP-2.201) is built to the water's levels.
  return input.port ? { ...area, highWater: 0 } : area;
}

/** The level-6 data tiles under a patch (a tile is about 12 km wide). */
export function patchTiles(
  center: readonly [number, number, number],
  area: PatchArea,
  radius: number,
): TileKey[] {
  const frame = new SettlementFrame(center, radius);
  const points: number[] = [];
  const out: [number, number, number] = [0, 0, 0];
  // One point a kilometer and the corners: no tile's corner slips between them unseen by more
  // than the patch itself, and the filler counts what it misses.
  const across = (area.nx - 1) * area.cell;
  const along = (area.ny - 1) * area.cell;
  const m = Math.max(1, Math.ceil(Math.max(across, along) / 250));
  for (let j = 0; j <= m; j++)
    for (let i = 0; i <= m; i++) {
      frame.toSphere(area.x0 + (across * i) / m, area.y0 + (along * j) / m, out);
      points.push(...out);
    }
  return planGroundTiles(Float64Array.from(points));
}

/** What a patch is read from. */
export interface PatchHost {
  /** The planet's radius (m) and the world's seed, whose render detail the ground carries. */
  radius: number;
  seed: WorldSeed;
  /** The level-6 data tile of a key; null or undefined where the host does not hold it. */
  tile(key: TileKey): TileData | null | undefined;
  /** The world's edits; the settlements' own operators are left out. */
  edits?: TerrainEdits | null;
  /** The world's fine relief (`fineReliefOf`); none within a settlement's built-up ground. */
  fineRelief?: FineRelief | null;
  /** High water there (m over the mean sea): the ground up to it counts as water; 0 without. */
  highWater?: number;
}

/** What the filler keeps of one tile of `PATCH.editLevel`. */
interface Local {
  data: TileData;
  grade: EditFn | null;
  band: GroundBand | null;
  /** The river channels near it: ax, ay, az, bx, by, bz (unit), widths at a and b (m). */
  rivers: number[];
}

/**
 * Fills one patch, a row's slice at a time. `fill(more)` goes on while `more()` says so (asked
 * every few nodes) and answers true when the patch is whole; the order and the slices change
 * nothing in it.
 */
export class PatchFiller {
  readonly patch: GroundPatch;
  /** Nodes whose data tile the host did not hold: they read as sea. 0 in a sound patch. */
  missing = 0;
  private next = 0;
  /** Nodes on each lake, by its level in centimeters. */
  private readonly lakes = new Map<number, number>();
  private readonly frame: SettlementFrame;
  private readonly noise: Noise3;
  private readonly octaves: number[];
  private readonly spacing: number;
  private readonly locals = new Map<string, Local | null>();
  private last: { x: number; y: number; face: number; local: Local | null } | null = null;
  private readonly uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
  private readonly from: CubeFaceUv = { face: 0, u: 0, v: 0 };
  private readonly dir = new Vec3d();
  private readonly source = new Vec3d();
  private readonly out: [number, number, number] = [0, 0, 0];
  private readonly rise = { x: 0, y: 0 };
  private readonly bands: DetailBands = { detail: 0, high: 0 };
  private readonly sample = { h: 0, du: 0, dv: 0, low: 0, lowU: 0, lowV: 0 };

  constructor(
    private readonly host: PatchHost,
    center: readonly [number, number, number],
    area: PatchArea,
  ) {
    const n = area.nx * area.ny;
    this.patch = { ...area, height: new Float32Array(n), water: new Uint8Array(n) };
    if (area.highWater !== undefined) this.patch.highWater = host.highWater ?? 0;
    this.frame = new SettlementFrame(center, host.radius);
    this.noise = renderDetailNoise(host.seed);
    this.octaves = drawnDetailOctaves(host.radius);
    this.spacing = ((Math.PI / 2) * host.radius) / ((1 << MAX_TILE_LEVEL) * 64);
  }

  get done(): boolean {
    return this.next >= this.patch.height.length;
  }

  /** 0 to 1. */
  get progress(): number {
    return this.next / this.patch.height.length;
  }

  fill(more: () => boolean = () => true): boolean {
    const p = this.patch;
    const n = p.height.length;
    while (this.next < n) {
      // A few nodes between the asks: reading the clock costs as much as a node does.
      const stop = Math.min(n, this.next + 16);
      for (; this.next < stop; this.next++) {
        const i = this.next % p.nx;
        const j = (this.next - i) / p.nx;
        this.node(this.next, p.x0 + i * p.cell, p.y0 + j * p.cell);
      }
      if (this.next < n && !more()) return false;
    }
    if (this.lakes.size) {
      const [largest] = [...this.lakes].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
      // Away from a port only a lake broad enough for a harbor counts, no pond (WP-2.237).
      if (p.highWater !== undefined || largest![1] * p.cell * p.cell >= PATCH.lake)
        p.lakeLevel = largest![0] / 100;
    }
    return true;
  }

  /** The ground at one place, off the patch too; null where the host holds no tile for it. */
  read(at: Readonly<Vec3d>): { height: number; wet: boolean; forest: number } | null {
    const d = this.dir.set(at.x, at.y, at.z);
    const local = this.localAt(d);
    if (!local) return null;
    const { data } = local;
    const height = this.height(local, d);
    const { u, v } = directionToCubeFace(d, this.uv);
    const n = TILE_TEXELS << data.key.level;
    const m = materialNear(
      data,
      u * n - data.key.x * TILE_TEXELS,
      v * n - data.key.y * TILE_TEXELS,
    );
    return { height, wet: this.wet(local, d, height), forest: (m >>> 24) / 255 };
  }

  /** The data tile's own height at a place and whether the sea or a lake covers it; null without a tile. */
  land(at: Readonly<Vec3d>): { height: number; wet: boolean } | null {
    const data = this.host.tile(tileForDirection(at, PROFILE_GROUND_LEVEL));
    if (!data) return null;
    const { u, v } = directionToCubeFace(at, this.uv);
    const n = TILE_TEXELS << data.key.level;
    const [x, y] = [u * n - data.key.x * TILE_TEXELS, v * n - data.key.y * TILE_TEXELS];
    const height = dataHeight(data, x, y);
    const lake = lakeAt(data, x, y);
    return { height, wet: height <= 0 || (lake !== null && lake > height) };
  }

  /** Readies the ground round one place for `read`, in steps; what is ready takes none. */
  *prepare(at: Readonly<Vec3d>): Generator<void> {
    const uv = directionToCubeFace(at, this.uv);
    const size = 1 << PATCH.editLevel;
    const cell = (x: number): number => Math.min(size - 1, Math.max(0, Math.floor(x * size)));
    const t = tileKey(uv.face, PATCH.editLevel, cell(uv.u), cell(uv.v));
    const key = tileKeyString(t);
    if (this.locals.has(key)) return;
    const shift = t.level - PROFILE_GROUND_LEVEL;
    const data = this.host.tile(tileKey(t.face, PROFILE_GROUND_LEVEL, t.x >> shift, t.y >> shift));
    if (data && this.host.fineRelief) yield* this.host.fineRelief.prepare(data, t);
    this.locals.set(key, this.makeLocal(t));
    yield;
  }

  private node(k: number, x: number, y: number): void {
    this.frame.toSphere(x, y, this.out);
    const d = this.dir.set(this.out[0], this.out[1], this.out[2]);
    const local = this.localAt(d);
    if (!local) {
      this.missing++;
      this.patch.water[k] = 1;
      return;
    }
    const h = this.height(local, d);
    this.patch.height[k] = Math.round(h / PATCH.step) * PATCH.step;
    this.patch.water[k] = this.wet(local, d, h) ? 1 : 0;
  }

  /** The tile of `PATCH.editLevel` at `d` with its lists; null where the host has no data. */
  private localAt(d: Readonly<Vec3d>): Local | null {
    const uv = directionToCubeFace(d, this.uv);
    const size = 1 << PATCH.editLevel;
    const x = Math.min(size - 1, Math.max(0, Math.floor(uv.u * size)));
    const y = Math.min(size - 1, Math.max(0, Math.floor(uv.v * size)));
    const l = this.last;
    if (l && l.x === x && l.y === y && l.face === uv.face) return l.local;
    const t = tileKey(uv.face, PATCH.editLevel, x, y);
    const key = tileKeyString(t);
    let local = this.locals.get(key);
    if (local === undefined) this.locals.set(key, (local = this.makeLocal(t)));
    this.last = { x, y, face: uv.face, local };
    return local;
  }

  private makeLocal(t: TileKey): Local | null {
    const shift = t.level - PROFILE_GROUND_LEVEL;
    const data = this.host.tile(tileKey(t.face, PROFILE_GROUND_LEVEL, t.x >> shift, t.y >> shift));
    if (!data) return null;
    const edits = this.host.edits;
    return {
      data,
      grade: edits?.forTileBase(t) ?? null,
      band: this.host.fineRelief?.reader(data, t, MAX_TILE_LEVEL, this.spacing) ?? null,
      rivers: edits ? riversIn(edits, t) : [],
    };
  }

  /** The drawn ground (m) with the world's edits, as the finest meshes' surface sampler has it. */
  private height(local: Local, d: Readonly<Vec3d>): number {
    const { data, band, grade } = local;
    const edits = this.host.edits;
    const s = edits?.deform ? edits.source(d, this.source) : d;
    let p = directionToCubeFace(s, this.from);
    // A point moved past the tile's face reads its own face's data.
    if (p.face !== data.key.face) p = directionToCubeFace(d, this.from);
    const n = TILE_TEXELS << data.key.level;
    const gx = p.u * n;
    const gy = p.v * n;
    const fx = gx - data.key.x * TILE_TEXELS;
    const fy = gy - data.key.y * TILE_TEXELS;
    const h0 = dataHeight(data, fx, fy);
    if (h0 <= 0) return grade ? grade(d, h0) : h0;
    const across = Math.abs(sampledHeight(data, fx + 1, fy) - sampledHeight(data, fx - 1, fy));
    const along = Math.abs(sampledHeight(data, fx, fy + 1) - sampledHeight(data, fx, fy - 1));
    const onU = gx === 0 || gx === n;
    const onV = gy === 0 || gy === n;
    const rise = onU && onV ? 0 : onU ? 2 * along : onV ? 2 * across : across + along;
    const relief = rise * smallRelief(data, fx, fy);
    renderDetailBands(s, relief, this.octaves, this.host.radius, this.noise, this.bands);
    let h = h0 + this.bands.detail;
    let high = this.bands.high;
    if (band && h > 0) {
      dataGradient(data, fx, fy, this.rise);
      const at = this.uv;
      const b = band.at(fx, fy, s, h0, this.rise.x, this.rise.y, at.u, at.v, this.sample);
      high += fineHigh(b.h);
      h += b.h + b.low;
    }
    return grade ? grade(d, h, high) : h;
  }

  private wet(local: Local, d: Readonly<Vec3d>, h: number): boolean {
    if (h <= (this.host.highWater ?? 0)) return true;
    const river = local.grade?.water ?? -Infinity;
    if (river > h) return true;
    const { data } = local;
    const n = TILE_TEXELS << data.key.level;
    const lake = lakeAt(
      data,
      this.uv.u * n - data.key.x * TILE_TEXELS,
      this.uv.v * n - data.key.y * TILE_TEXELS,
    );
    if (lake !== null && lake > h) {
      const cm = Math.round(lake * 100);
      this.lakes.set(cm, (this.lakes.get(cm) ?? 0) + 1);
      return true;
    }
    return inChannel(local.rivers, d, this.host.radius);
  }
}

/** The river channels (those with water, not the small streams) that reach tile `t`, as `Local.rivers`. */
function riversIn(edits: TerrainEdits, t: TileKey): number[] {
  const src = edits.stack.channels;
  if (!src) return [];
  const { data, fields } = src.segments;
  const F = fields ?? RIVER_SEGMENT_FIELDS;
  const out: number[] = [];
  for (const id of edits.stack.channelLister(t)()) {
    const o = id * F;
    if (F > 8 && data[o + 8]! > NO_SURFACE * 0.5) continue;
    for (let k = 0; k < 8; k++) out.push(data[o + k]!);
  }
  return out;
}

/** Whether `d` lies within a channel's half-width: its bars and its bed, wet or not. */
function inChannel(rivers: readonly number[], d: Readonly<Vec3d>, radius: number): boolean {
  for (let o = 0; o < rivers.length; o += 8) {
    const ax = rivers[o]!;
    const ay = rivers[o + 1]!;
    const az = rivers[o + 2]!;
    const bx = rivers[o + 3]! - ax;
    const by = rivers[o + 4]! - ay;
    const bz = rivers[o + 5]! - az;
    const px = d.x - ax;
    const py = d.y - ay;
    const pz = d.z - az;
    const len2 = bx * bx + by * by + bz * bz;
    const t = len2 > 1e-30 ? Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / len2)) : 0;
    const w = rivers[o + 6]! + (rivers[o + 7]! - rivers[o + 6]!) * t;
    if (exact.hypot(px - t * bx, py - t * by, pz - t * bz) * radius < 0.5 * w) return true;
  }
  return false;
}

/** The patch's height at a local point (m), bilinear between its nodes, clamped at its edges. */
export function patchHeight(p: GroundPatch, x: number, y: number): number {
  const fx = Math.min(p.nx - 1, Math.max(0, (x - p.x0) / p.cell));
  const fy = Math.min(p.ny - 1, Math.max(0, (y - p.y0) / p.cell));
  const i = Math.min(p.nx - 2, Math.floor(fx));
  const j = Math.min(p.ny - 2, Math.floor(fy));
  const u = fx - i;
  const v = fy - j;
  const o = j * p.nx + i;
  return (
    (p.height[o]! * (1 - u) + p.height[o + 1]! * u) * (1 - v) +
    (p.height[o + p.nx]! * (1 - u) + p.height[o + p.nx + 1]! * u) * v
  );
}

/** Whether the patch's nearest node to a local point is water; the nearest edge node outside it. */
export function patchWater(p: GroundPatch, x: number, y: number): boolean {
  const i = Math.min(p.nx - 1, Math.max(0, Math.round((x - p.x0) / p.cell)));
  const j = Math.min(p.ny - 1, Math.max(0, Math.round((y - p.y0) / p.cell)));
  return p.water[j * p.nx + i] === 1;
}

/** The tile of a level at a direction, its key string (the patch hosts' maps are keyed by it). */
export function dataTileKey(d: Readonly<Vec3d>): string {
  return tileKeyString(tileForDirection(d, PROFILE_GROUND_LEVEL));
}
