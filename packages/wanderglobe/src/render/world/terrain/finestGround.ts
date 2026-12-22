/**
 * The drawn ground of the finest level at any direction, edits included, for what stands on it: the
 * bridges' footings and the obstacle records (WP-2.119). Null while a data tile under a
 * direction is still loading, which is asked for.
 */
import { directionToCubeFace } from '../../../core/coords';
import type { CubeFaceUv } from '../../../core/coords';
import { MAX_TILE_LEVEL, TILE_TEXELS, tileForDirection, tileKeyString } from '../../../core/tiles';
import type { Vec3d } from '../../../core/vec3d';
import { dataTileFor, lakeSampler, surfaceSampler } from '../../common/terrain/tileMesh';
import type { TerrainRenderer } from './terrainRenderer';

/** Tiles whose samplers are kept. */
const KEPT = 64;

export interface FinestGround {
  /** The ground (m), the lake level (m; `NO_LAKE` where none). */
  ground: (d: Readonly<Vec3d>) => number | null;
  lake: (d: Readonly<Vec3d>) => number | null;
}

/**
 * The samplers of one use. They keep the tiles they have read, since a tile's first reading takes a
 * millisecond or more: take them anew when the edits or the drawing of the ground change.
 */
export function finestGround(
  terrain: Pick<TerrainRenderer, 'meshOptions' | 'dataTile' | 'requestDataTile'>,
): FinestGround | null {
  const opts = terrain.meshOptions();
  if (!opts) return null;
  type Samplers = {
    ground: (sx: number, sy: number, d: Readonly<Vec3d>) => number;
    lake: (sx: number, sy: number) => number;
  };
  const samplers = new Map<string, Samplers>();
  const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
  const at = <T>(d: Readonly<Vec3d>, f: (s: Samplers, sx: number, sy: number) => T): T | null => {
    const t = tileForDirection(d, MAX_TILE_LEVEL);
    const key = tileKeyString(t);
    let s = samplers.get(key);
    if (s === undefined) {
      const data = terrain.dataTile(dataTileFor(t));
      if (!data) {
        terrain.requestDataTile(dataTileFor(t), 1);
        return null;
      }
      if (samplers.size >= KEPT) samplers.clear();
      s = { ground: surfaceSampler(t, t.level, data, opts), lake: lakeSampler(t, data) };
      samplers.set(key, s);
    }
    directionToCubeFace(d, uv);
    const size = TILE_TEXELS * (1 << t.level);
    return f(s, uv.u * size - t.x * TILE_TEXELS, uv.v * size - t.y * TILE_TEXELS);
  };
  return {
    ground: (d) => at(d, (s, sx, sy) => s.ground(sx, sy, d)),
    lake: (d) => at(d, (s, sx, sy) => s.lake(sx, sy)),
  };
}
