/**
 * The level-6 tiles the interest metric reads in the tools (P-039: "the detector runs on the
 * level-6 tiles"): a tile synthesizer set up as the app's, tiles generated round a set of
 * points, and the height, canopy and cover the metric's interfaces take
 * (src/world/graph/interest.ts). Outside the tiles the global grid answers.
 */
import { directionToCubeFace } from '../src/core/coords';
import type { TileKey } from '../src/core/tiles';
import {
  TILE_BORDER,
  TILE_STRIDE,
  TILE_TEXELS,
  tileForDirection,
  tileKeyString,
} from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { sitedWonders, tileWonders, wonderWet } from '../src/render/common/terrain/tileWonders';
import { globalMapSampler } from '../src/world/edits';
import type { GlobalWorld } from '../src/world/globalPipeline';
import type { TileData } from '../src/world/gpu/tileSynth';
import { TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import type { InterestCover, InterestGround } from '../src/world/graph/interest';
import { INTEREST } from '../src/world/graph/interest';
import type { PlanetParams } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import type { BuiltWorld } from '../src/world/worldBuild';
import type { World } from '../src/world/pipeline';
import { tileTuningFromEnv } from './tileTuning';

export const INTEREST_LEVEL = 6;

/** The synthesizer as tools/benchScene.ts sets it up (the app's tiles, wonders included). */
export function interestSynth(
  global: GlobalWorld,
  built: BuiltWorld,
  params: PlanetParams,
  /** The tectonic world, for its climate maps' prevailing wind (WP-2.108, D-559). */
  tectonic?: World,
) {
  const R = params.radius;
  const riverIndex = new RiverIndex(global.finish.rivers, {
    height: global.height,
    radius: R,
    lakeDepth: global.finish.drainage.lakeDepth,
    channels: global.finish.channels,
  });
  const wonders = sitedWonders(
    built.graph,
    R,
    globalMapSampler(global.height, global.n),
    wonderWet(global),
  );
  return new TileSynthesizer(global.grid, {
    seed: params.seed,
    reliefScale: params.reliefScale,
    radius: R,
    biome: global.finish.biome,
    lakeDepth: global.finish.drainage.lakeDepth,
    height: global.height,
    forest: global.finish.forest,
    treeline: global.finish.treeline,
    // The prevailing wind of the climate stage, for the tree line's lee shelter (WP-2.108, D-559).
    ...(tectonic
      ? { windEast: tectonic.maps.windEast, windNorth: tectonic.maps.windNorth }
      : {}),
    valleyFloor: global.finish.display.valleyFloor,
    lithology: global.finish.lithology,
    geology: global.geology,
    province: global.finish.province,
    basinCell: global.finish.drainage.basinCell,
    basinLevel: global.finish.drainage.basinLevel,
    index: riverIndex,
    wonders: tileWonders(wonders),
    settlements: tileSettlements(built.graph.settlements),
    tuning: tileTuningFromEnv(),
  });
}

/** Ground from a set of level-6 tiles, with the global grid where none is given. */
export class InterestTiles implements InterestGround, InterestCover {
  readonly tiles = new Map<string, TileData>();
  private readonly global: (d: Readonly<Vec3d>) => number;
  private readonly uv = { face: 0, u: 0, v: 0 } as ReturnType<typeof directionToCubeFace>;
  /** Lookups outside the tiles. */
  missing = 0;

  constructor(
    private readonly synth: TileSynthesizer,
    global: GlobalWorld,
    readonly level = INTEREST_LEVEL,
  ) {
    this.global = globalMapSampler(global.height, global.n);
  }

  /** Generates the tiles within `reach` m of each point (sampled every 2 km round it). */
  async cover(points: readonly Readonly<Vec3d>[], reach: number, radius: number): Promise<number> {
    const want = new Map<string, TileKey>();
    const q = new Vec3d();
    for (const p of points) {
      const east = new Vec3d(0, 1, 0).cross(p).normalize();
      const north = p.clone().cross(east);
      for (let y = -reach; y <= reach; y += 2000)
        for (let x = -reach; x <= reach; x += 2000) {
          q.copy(p)
            .addScaled(east, x / radius)
            .addScaled(north, y / radius)
            .normalize();
          const k = tileForDirection(q, this.level);
          const s = tileKeyString(k);
          if (!this.tiles.has(s)) want.set(s, k);
        }
    }
    const keys = [...want.values()];
    for (let i = 0; i < keys.length; i += 8)
      for (const t of await this.synth.generate(keys.slice(i, i + 8)))
        this.tiles.set(tileKeyString(t.key), t);
    return keys.length;
  }

  clear(): void {
    this.tiles.clear();
    this.missing = 0;
  }

  private locate(d: Readonly<Vec3d>) {
    const key = tileForDirection(d, this.level);
    const t = this.tiles.get(tileKeyString(key));
    if (!t) return null;
    const uv = directionToCubeFace(d, this.uv);
    const size = TILE_TEXELS * (1 << this.level);
    const fx =
      Math.min(TILE_TEXELS + 1, Math.max(-1, uv.u * size - key.x * TILE_TEXELS)) + TILE_BORDER;
    const fy =
      Math.min(TILE_TEXELS + 1, Math.max(-1, uv.v * size - key.y * TILE_TEXELS)) + TILE_BORDER;
    return { t, fx, fy };
  }

  height(d: Readonly<Vec3d>): number {
    const l = this.locate(d);
    if (!l) {
      this.missing++;
      return this.global(d);
    }
    const h = l.t.height;
    const x0 = Math.floor(l.fx);
    const y0 = Math.floor(l.fy);
    const tx = l.fx - x0;
    const ty = l.fy - y0;
    const i = y0 * TILE_STRIDE + x0;
    return (
      (h[i]! * (1 - tx) + h[i + 1]! * tx) * (1 - ty) +
      (h[i + TILE_STRIDE]! * (1 - tx) + h[i + TILE_STRIDE + 1]! * tx) * ty
    );
  }

  /** The packed material of the nearest sample (tileSynth.ts), or 0 outside the tiles. */
  material(d: Readonly<Vec3d>): number {
    const l = this.locate(d);
    if (!l) return 0;
    return l.t.material[Math.round(l.fy) * TILE_STRIDE + Math.round(l.fx)]!;
  }

  forest(d: Readonly<Vec3d>): number {
    return (this.material(d) >>> 24) / 255;
  }

  /**
   * Water: the global cell's lake or sea, or a sample under the tile's own lake level (a kettle
   * pond, WP-2.63; the app's bench reads water the same way, `TerrainRenderer.groundAt`).
   */
  water(d: Readonly<Vec3d>): boolean {
    const m = this.material(d);
    if (((m >>> 16) & 1) === 1 || (m & 0xff) <= 2) return true;
    const l = this.locate(d);
    if (!l) return false;
    const i = Math.round(l.fy) * TILE_STRIDE + Math.round(l.fx);
    return l.t.lake[i]! > l.t.height[i]!;
  }

  /** A river in the sample: its coverage (0..255) at least an eighth (the narrowest, 18 m, covers 0.4 of a 48 m sample). */
  river(d: Readonly<Vec3d>): boolean {
    return ((this.material(d) >>> 8) & 0xff) >= 32;
  }

  /** Glaciation 0..1 of the nearest sample. */
  glaciation(d: Readonly<Vec3d>): number {
    return ((this.material(d) >>> 21) & 7) / 7;
  }

  /** A canopy of `INTEREST.canopy` m where the forest is closed, none in the open. */
  canopy(d: Readonly<Vec3d>): number {
    const f = this.forest(d);
    return INTEREST.canopy * Math.min(1, Math.max(0, (f - 0.3) / 0.4));
  }
}
