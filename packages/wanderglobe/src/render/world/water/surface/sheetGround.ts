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
  lakeSampler,
  mapSample,
  surfaceSampler,
} from '../../../common/terrain/tileMesh';
import type { MeshOptions } from '../../../common/terrain/tileMesh';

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

const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };

function tileAtLevel(d: Readonly<Vec3d>, level: number): TileKey {
  directionToCubeFace(d, uv);
  const size = 1 << level;
  const cell = (x: number) => Math.min(size - 1, Math.max(0, Math.floor(x * size)));
  return { face: uv.face, level, x: cell(uv.u), y: cell(uv.v) };
}

export class SheetGround {
  /** Cells per side of the lattice. */
  readonly width: number;
  /** The ground (m) and the lakes' level (m) per cell, rows along v. */
  readonly ground: Float64Array;
  readonly lake: Float64Array;
  /** What the terrain shows there (m): the highest of the ground, the water on it and the sea. */
  readonly shown: Float64Array;
  private row = 0;
  private readonly samplers = new Map<
    string,
    { ground: ReturnType<typeof surfaceSampler>; lake: (sx: number, sy: number) => number }
  >();
  private readonly d = new Vec3d();

  constructor(
    readonly key: TileKey,
    readonly n: number,
    private readonly terrain: SheetTerrain,
    private readonly opts: MeshOptions,
  ) {
    this.width = n + 2 * WATER_DATA.pad;
    const count = this.width * this.width;
    this.ground = new Float64Array(count);
    this.lake = new Float64Array(count);
    this.shown = new Float64Array(count);
  }

  get done(): boolean {
    return this.row >= this.width;
  }

  /** Reads rows until `until` (ms, `performance.now`); false if a data tile is not resident. */
  read(until: number): boolean {
    const { pad } = WATER_DATA;
    while (this.row < this.width) {
      for (let i = 0; i < this.width; i++)
        if (!this.cell(this.row * this.width + i, i - pad, this.row - pad)) return false;
      this.row++;
      if (performance.now() >= until) break;
    }
    return true;
  }

  private cell(c: number, i: number, j: number): boolean {
    const d = cellDirection(this.key, this.n, i, j, this.d);
    const t = tileAtLevel(d, this.key.level);
    const { u, v } = uv;
    const id = `${t.face}/${t.x}/${t.y}`;
    let s = this.samplers.get(id);
    if (!s) {
      const data = this.terrain.dataTile(dataTileFor(t));
      if (!data) return false;
      s = { ground: surfaceSampler(t, t.level, data, this.opts), lake: lakeSampler(t, data) };
      this.samplers.set(id, s);
    }
    const size = TILE_TEXELS * (1 << t.level);
    const sx = u * size - t.x * TILE_TEXELS;
    const sy = v * size - t.y * TILE_TEXELS;
    const g = (this.ground[c] = s.ground(sx, sy, d));
    const l = s.lake(sx, sy);
    this.lake[c] = l < -1e29 ? NO_WATER : l;
    this.shown[c] = Math.max(0, g, s.ground.river(), l);
    return true;
  }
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
