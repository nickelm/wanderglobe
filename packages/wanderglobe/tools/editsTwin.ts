/**
 * The drawn ground of a world for the edits' tools (WP-2.91): the CPU twin of the terrain's
 * tiles — the level-6 data tiles from the synthesizer, the render detail, the one height
 * function's edits — as the base surface (before the edits), the final surface (after them)
 * and the surface a level's mesh draws (its facets at morph 1, `facetSampler`).
 */
import { directionToCubeFace } from '../src/core/coords';
import type { CubeFaceUv } from '../src/core/coords';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import type { WorldSeed } from '../src/core/rng';
import { tileForDirection, tileKeyString, tileSampleIndex, TILE_TEXELS } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import type { TerrainEdits } from '../src/world/edits/terrainEdits';
import type { TileData, TileSynthesizer } from '../src/world/gpu/tileSynth';
import {
  dataTileFor,
  facetSampler,
  lakeSampler,
  surfaceSampler,
} from '../src/render/common/terrain/tileMesh';
import type { MeshOptions, SurfaceSampler } from '../src/render/common/terrain/tileMesh';
import type { EditSurfaces } from '../src/world/edits/checks';

/** The level whose surface the base and final samplers read: the finest, 3 m between vertices. */
export const TWIN_LEVEL = 12;

export class EditsTwin implements EditSurfaces {
  private readonly data = new Map<string, TileData>();
  private readonly bases = new Map<string, SurfaceSampler>();
  private readonly lakes = new Map<string, (sx: number, sy: number) => number>();
  private readonly facets = new Map<string, (d: Readonly<Vec3d>) => number>();
  private readonly opts: MeshOptions;
  private readonly plain: MeshOptions;
  private readonly uv: CubeFaceUv = { face: 0, u: 0, v: 0 };

  constructor(
    private readonly synth: TileSynthesizer,
    readonly edits: TerrainEdits,
    params: { seed: WorldSeed; radius: number; reliefScale: number },
  ) {
    const detail = new Noise3(rng(params.seed, 'render-detail'));
    this.opts = {
      radius: params.radius,
      reliefScale: params.reliefScale,
      mode: 'height',
      detail,
      edits,
    } as MeshOptions;
    this.plain = { ...this.opts, edits: undefined } as MeshOptions;
  }

  /** Synthesizes the data tiles under `dirs` that are not yet resident. */
  async load(dirs: readonly Readonly<Vec3d>[]): Promise<void> {
    const want = new Map<string, TileKey>();
    for (const d of dirs) {
      const k = dataTileFor(tileForDirection(d, TWIN_LEVEL));
      const s = tileKeyString(k);
      if (!this.data.has(s)) want.set(s, k);
    }
    const keys = [...want.values()];
    for (let i = 0; i < keys.length; i += 8) {
      const part = keys.slice(i, i + 8);
      const tiles = await this.synth.generate(part);
      tiles.forEach((t, j) => this.data.set(tileKeyString(part[j]!), t));
    }
    if (this.bases.size > 4096) this.bases.clear();
    if (this.facets.size > 4096) this.facets.clear();
    if (this.lakes.size > 4096) this.lakes.clear();
  }

  /** Data tiles held. */
  get tiles(): number {
    return this.data.size;
  }

  private dataFor(t: TileKey): TileData {
    const k = tileKeyString(dataTileFor(t));
    const d = this.data.get(k);
    if (!d) throw new Error(`data tile ${k} not loaded`);
    return d;
  }

  /** The base surface: the data and the render detail at the finest level, before the edits. */
  base(dir: Readonly<Vec3d>): number {
    const t = tileForDirection(dir, TWIN_LEVEL);
    const key = tileKeyString(t);
    let s = this.bases.get(key);
    if (!s) {
      s = surfaceSampler(t, TWIN_LEVEL, this.dataFor(t), this.plain);
      this.bases.set(key, s);
    }
    directionToCubeFace(dir, this.uv);
    const n = TILE_TEXELS * (1 << TWIN_LEVEL);
    const h = s(this.uv.u * n - t.x * TILE_TEXELS, this.uv.v * n - t.y * TILE_TEXELS, dir);
    this.lastHigh = s.high();
    return h;
  }

  /** The high band of the last base read (`base`), which the roads keep `κ` of (WP-2.102). */
  lastHigh = 0;

  /** The final surface: the base through the one height function's edits. */
  final(dir: Readonly<Vec3d>): number {
    const h = this.base(dir);
    return this.edits.apply(dir, h, this.lastHigh);
  }

  /** The river's level at the last `final` read; −Infinity where no channel holds water. */
  get river(): number {
    return this.edits.water;
  }

  /** The lake level at `dir` (NO_LAKE where none stands), as the finest tiles read it. */
  lake(dir: Readonly<Vec3d>): number {
    const t = tileForDirection(dir, TWIN_LEVEL);
    const key = tileKeyString(t);
    let s = this.lakes.get(key);
    if (!s) this.lakes.set(key, (s = lakeSampler(t, this.dataFor(t))));
    directionToCubeFace(dir, this.uv);
    const n = TILE_TEXELS * (1 << TWIN_LEVEL);
    return s(this.uv.u * n - t.x * TILE_TEXELS, this.uv.v * n - t.y * TILE_TEXELS);
  }

  /** The packed material of the data sample nearest `dir` (tileSynth.ts): its cover and forest. */
  material(dir: Readonly<Vec3d>): number {
    const d = this.dataFor(tileForDirection(dir, TWIN_LEVEL));
    directionToCubeFace(dir, this.uv);
    const n = TILE_TEXELS * (1 << d.key.level);
    const x = Math.round(this.uv.u * n - d.key.x * TILE_TEXELS);
    const y = Math.round(this.uv.v * n - d.key.y * TILE_TEXELS);
    return d.material[tileSampleIndex(x, y)]!;
  }

  /** The surface level `level`'s mesh draws at morph 1, with the edits (physical m; sea at 0). */
  drawn(dir: Readonly<Vec3d>, level: number): number {
    const t = tileForDirection(dir, level);
    const key = tileKeyString(t);
    let f = this.facets.get(key);
    if (!f) {
      f = facetSampler(t, this.dataFor(t), this.opts);
      this.facets.set(key, f);
    }
    return f(dir);
  }
}

/** Points of a square of `half` m round `c` every `step` m, for `EditsTwin.load`. */
export function squareAround(
  c: Readonly<Vec3d>,
  half: number,
  radius: number,
  step = 100,
): Vec3d[] {
  const out: Vec3d[] = [];
  const up = new Vec3d(c.x, c.y, c.z);
  const e = new Vec3d(0, 1, 0).cross(up).normalize();
  const n = up.clone().cross(e);
  for (let y = -half; y <= half + 1e-9; y += Math.min(step, 2 * half))
    for (let x = -half; x <= half + 1e-9; x += Math.min(step, 2 * half))
      out.push(
        up
          .clone()
          .addScaled(e, x / radius)
          .addScaled(n, y / radius)
          .normalize(),
      );
  return out;
}
