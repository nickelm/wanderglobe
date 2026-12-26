/**
 * The ground under a tile's water cells, as the terrain's meshes of the tile's own level have it:
 * the render detail, the fine relief and the edits with the channels' sections included. The
 * lattice is `waterCells`'s, its margin with it, and is read a few rows at a time, so a tile can
 * be built over several frames.
 */
import { directionToCubeFace } from '../../../../core/coords';
import type { CubeFaceUv } from '../../../../core/coords';
import { TILE_TEXELS } from '../../../../core/tiles';
import type { TileKey } from '../../../../core/tiles';
import { Vec3d } from '../../../../core/vec3d';
import type { TileData } from '../../../../world/gpu/tileSynth';
import { cellDirection, NO_WATER, WATER_DATA } from '../../../../world/water/waterData';
import {
  dataTileFor,
  LAKE_DRY,
  lakeSampler,
  mapSample,
  surfaceSampler,
} from '../../../common/terrain/tileMesh';
import type { MeshOptions } from '../../../common/terrain/tileMesh';
import type { MeshGround } from './sheetMesh';
import { REACH } from './sheetReach';
import type { CoarseGround, SheetReach } from './sheetReach';

/** What the lattice reads of the terrain; `TerrainRenderer` is one. */
export interface SheetTerrain {
  meshOptions(world?: boolean): MeshOptions | null;
  dataTile(key: TileKey): TileData | undefined;
  requestDataTile(key: TileKey, priority: number): void;
}

/** The data tiles under tile `k`'s cells and their margin. */
export function dataTilesUnder(k: TileKey, n: number): TileKey[] {
  const { pad } = WATER_DATA;
  const out: TileKey[] = [];
  const seen = new Set<string>();
  const d = new Vec3d();
  for (const i of [-pad, n / 2, n + pad - 1])
    for (const j of [-pad, n / 2, n + pad - 1]) {
      const t = dataTileFor(tileAtLevel(cellDirection(k, n, i, j, d), k.level));
      const id = `${t.face}/${t.level}/${t.x}/${t.y}`;
      if (!seen.has(id)) out.push(t);
      seen.add(id);
    }
  return out;
}

/**
 * The tiles of `k`'s own level that its lattice may lie on: itself and the tiles round it. By a
 * cube face's edge, past which the lattice runs askew, they are looked for every few cells.
 */
export function tilesUnder(k: TileKey, n: number): TileKey[] {
  const last = 2 ** k.level - 1;
  if (Math.min(k.x, k.y) > 0 && Math.max(k.x, k.y) < last) {
    const out: TileKey[] = [];
    for (let y = -1; y <= 1; y++)
      for (let x = -1; x <= 1; x++)
        out.push({ face: k.face, level: k.level, x: k.x + x, y: k.y + y });
    return out;
  }
  const { pad } = WATER_DATA;
  const at = [-pad - 0.5, n + pad - 0.5];
  for (let i = -pad; i < n + pad; i += 4) at.push(i, i + 3);
  const out = new Map<string, TileKey>();
  const d = new Vec3d();
  for (const j of at)
    for (const i of at) {
      const t = tileAtLevel(cellDirection(k, n, i, j, d), k.level);
      out.set(`${t.face}/${t.x}/${t.y}`, t);
    }
  return [...out.values()];
}

const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };

function tileAtLevel(d: Readonly<Vec3d>, level: number): TileKey {
  directionToCubeFace(d, uv);
  const size = 1 << level;
  const cell = (x: number) => Math.min(size - 1, Math.max(0, Math.floor(x * size)));
  return { face: uv.face, level, x: cell(uv.u), y: cell(uv.v) };
}

interface Samplers {
  ground: ReturnType<typeof surfaceSampler>;
  coarse: (sx: number, sy: number) => number;
  lake: (sx: number, sy: number) => number;
}

/**
 * The ground is read at the vertices of the terrain's mesh of the tile's level, two cells apart,
 * and carried to the cells between them as the mesh carries it: the shoreline then lies where the
 * terrain draws it, and a tile takes a quarter of the readings.
 */
export class SheetGround {
  /** Cells per side of the lattice. */
  readonly width: number;
  /** The ground (m) and the lakes' level (m) per cell, rows along v. */
  readonly ground: Float64Array;
  readonly lake: Float64Array;
  /** What the terrain's mesh shows there (m): the ground, or the water on it. */
  readonly shown: Float64Array;
  /** How deep the terrain paints a river there (m), 0 and less where it paints none. */
  readonly painted: Float64Array;
  private readonly corners: number;
  private readonly cornerGround: Float64Array;
  private readonly cornerPainted: Float64Array;
  private readonly cornerShown: Float64Array;
  /** The depth of any water over the ground at the mesh's vertices (m), less than 0 on land. */
  private readonly cornerWater: Float64Array;
  private row = 0;
  private filled = false;
  private readonly samplers = new Map<string, Samplers>();
  private readonly d = new Vec3d();

  constructor(
    readonly key: TileKey,
    readonly n: number,
    private readonly terrain: Pick<SheetTerrain, 'dataTile'>,
    /** How the terrain is read over a data tile. */
    private readonly opts: (data: TileKey) => MeshOptions,
    /** The blocks of cells read in full (`sheetReach`); all of them without. */
    private readonly reach: SheetReach | null = null,
  ) {
    this.width = n + 2 * WATER_DATA.pad;
    const count = this.width * this.width;
    this.ground = new Float64Array(count);
    this.lake = new Float64Array(count);
    this.shown = new Float64Array(count);
    this.painted = new Float64Array(count);
    this.corners = this.width / 2 + 1;
    this.cornerGround = new Float64Array(this.corners ** 2);
    this.cornerShown = new Float64Array(this.corners ** 2);
    this.cornerPainted = new Float64Array(this.corners ** 2);
    this.cornerWater = new Float64Array(this.corners ** 2);
  }

  /** The terrain's mesh over this square, for `buildSheet`; `off` is the first cell's place in it. */
  mesh(off: number): MeshGround {
    return { shown: this.cornerShown, water: this.cornerWater, corners: this.corners, off };
  }

  get done(): boolean {
    return this.filled;
  }

  /** Reads rows until `until` (ms, `performance.now`); false if a data tile is not resident. */
  read(until: number): boolean {
    while (this.row < this.corners) {
      for (let a = 0; a < this.corners; a++) if (!this.corner(a, this.row)) return false;
      this.row++;
      if (performance.now() >= until) return true;
    }
    return this.filled || this.fill();
  }

  /** Whether a corner touches a block that is read in full. */
  private near(a: number, b: number): boolean {
    const { reach, width } = this;
    if (!reach) return true;
    for (let j = 2 * b - 1; j <= 2 * b; j++)
      for (let i = 2 * a - 1; i <= 2 * a; i++) {
        if (i < 0 || j < 0 || i >= width || j >= width) continue;
        const block = Math.floor(j / REACH.block) * reach.blocks + Math.floor(i / REACH.block);
        if (reach.near[block] === 1) return true;
      }
    return false;
  }

  private corner(a: number, b: number): boolean {
    const { pad } = WATER_DATA;
    // Cell (i, j)'s middle is at i, j: its corners lie half a cell off.
    const d = cellDirection(this.key, this.n, 2 * a - pad - 0.5, 2 * b - pad - 0.5, this.d);
    const at = this.sampler(d);
    if (!at) return false;
    const { s, sx, sy } = at;
    const full = this.near(a, b);
    const c = b * this.corners + a;
    const g = (this.cornerGround[c] = full ? s.ground(sx, sy, d) : s.coarse(sx, sy));
    const river = full ? s.ground.river() : -Infinity;
    const water = Math.max(0, s.lake(sx, sy), river);
    this.cornerShown[c] = Math.max(g, water);
    this.cornerWater[c] = Math.max(-LAKE_DRY, water - g);
    this.cornerPainted[c] = Math.max(-LAKE_DRY, river - g);
    return true;
  }

  private fill(): boolean {
    const { pad } = WATER_DATA;
    const { width: w, corners: m, cornerGround, cornerShown } = this;
    for (let j = 0, c = 0; j < w; j++)
      for (let i = 0; i < w; i++, c++) {
        const at = this.sampler(cellDirection(this.key, this.n, i - pad, j - pad, this.d));
        if (!at) return false;
        const l = at.s.lake(at.sx, at.sy);
        this.lake[c] = l < -1e29 ? NO_WATER : l;
        const o = (j >> 1) * m + (i >> 1);
        const fx = i & 1 ? 0.75 : 0.25;
        const fy = j & 1 ? 0.75 : 0.25;
        // The mesh's two triangles between four vertices part along (0, 0)–(1, 1).
        const [p, q, r] = fx >= fy ? [o + 1, 1 - fx, fx - fy] : [o + m, 1 - fy, fy - fx];
        const between = (f: Float64Array) => q * f[o]! + r * f[p]! + (1 - q - r) * f[o + m + 1]!;
        this.ground[c] = between(cornerGround);
        this.shown[c] = between(cornerShown);
        this.painted[c] = between(this.cornerPainted);
      }
    this.filled = true;
    return true;
  }

  /** The samplers of the tile a direction lies in, and its place there. */
  private sampler(d: Readonly<Vec3d>): { s: Samplers; sx: number; sy: number } | null {
    const t = tileAtLevel(d, this.key.level);
    const { u, v } = uv;
    const id = `${t.face}/${t.x}/${t.y}`;
    let s = this.samplers.get(id);
    if (!s) {
      const under = dataTileFor(t);
      const data = this.terrain.dataTile(under);
      if (!data) return null;
      s = {
        ground: surfaceSampler(t, t.level, data, this.opts(under)),
        coarse: coarseSampler(t, data),
        lake: lakeSampler(t, data),
      };
      this.samplers.set(id, s);
    }
    const size = TILE_TEXELS * (1 << t.level);
    return { s, sx: u * size - t.x * TILE_TEXELS, sy: v * size - t.y * TILE_TEXELS };
  }
}

/** The data's own height (m) at the sample nearest tile `t`'s (sx, sy). */
function coarseSampler(t: TileKey, data: TileData): (sx: number, sy: number) => number {
  const [ox, oy] = mapSample(t, data.key, 0, 0);
  const scale = 2 ** (data.key.level - t.level);
  const stride = Math.round(Math.sqrt(data.height.length));
  const border = (stride - TILE_TEXELS - 1) / 2;
  const at = (x: number) => Math.min(stride - 1, Math.max(0, Math.round(x) + border));
  return (sx, sy) => data.height[at(oy + sy * scale) * stride + at(ox + sx * scale)]!;
}

/** The terrain's data under tile `k`'s lattice, for `sheetReach`; 0 where it is not resident. */
export function coarseGround(k: TileKey, terrain: Pick<SheetTerrain, 'dataTile'>): CoarseGround {
  const samplers = new Map<
    string,
    [(x: number, y: number) => number, (x: number, y: number) => number]
  >();
  const read = (d: Readonly<Vec3d>, which: 0 | 1): number => {
    const t = tileAtLevel(d, k.level);
    const id = `${t.face}/${t.x}/${t.y}`;
    let s = samplers.get(id);
    if (!s) {
      const data = terrain.dataTile(dataTileFor(t));
      if (!data) return 0;
      samplers.set(id, (s = [coarseSampler(t, data), lakeSampler(t, data)]));
    }
    const size = TILE_TEXELS * (1 << t.level);
    return s[which](uv.u * size - t.x * TILE_TEXELS, uv.v * size - t.y * TILE_TEXELS);
  };
  return { height: (d) => read(d, 0), lake: (d) => read(d, 1) };
}

/** Whether the data under tile `k` holds a lake or ground the highest tide (`high` m) reaches. */
export function standingWaterUnder(k: TileKey, data: TileData, high: number): boolean {
  const at = (sx: number, sy: number) => mapSample(k, data.key, sx, sy);
  const [x0, y0] = at(0, 0);
  const [x1, y1] = at(TILE_TEXELS, TILE_TEXELS);
  const stride = Math.round(Math.sqrt(data.height.length));
  const border = (stride - TILE_TEXELS - 1) / 2;
  const lo = (x: number) => Math.max(0, Math.floor(x) - 1 + border);
  const hi = (x: number) => Math.min(stride - 1, Math.ceil(x) + 1 + border);
  for (let y = lo(y0); y <= hi(y1); y++)
    for (let x = lo(x0); x <= hi(x1); x++) {
      const q = y * stride + x;
      if (data.height[q]! < high || data.lake[q]! > data.height[q]!) return true;
    }
  return false;
}
