/**
 * The drawn ground as the placement rules read it (`src/world/placement/ground.ts`, WP-2.119):
 * the CPU twin of the terrain's meshes (`tileMesh.ts`), so the trees, the cover and the obstacle
 * records stand on what is drawn. No GPU.
 */
import { MAX_TILE_LEVEL, tileForDirection, tileKeyString } from '../../../core/tiles';
import type { TileKey } from '../../../core/tiles';
import type { Vec3d } from '../../../core/vec3d';
import type { TileData } from '../../../world/gpu/tileSynth';
import type { CoverGround, PlacementGround } from '../../../world/placement/ground';
import {
  facetSampler,
  forestDensityAt,
  lakeSampler,
  mapSample,
  materialAt,
  organicMaterialAt,
  sampleWarp,
  surfaceSampler,
} from './tileMesh';
import type { MeshOptions } from './tileMesh';

/** Tile `t`'s ground over its data tile `data`. */
export function placementGround(t: TileKey, data: TileData, opts: MeshOptions): PlacementGround {
  const moved = sampleWarp(t, opts);
  return {
    tile: t,
    radius: opts.radius,
    reliefScale: opts.reliefScale,
    data,
    ground: surfaceSampler(t, MAX_TILE_LEVEL, data, opts),
    lake: lakeSampler(t, data),
    source: (sx, sy) => {
      if (!moved) return mapSample(t, data.key, sx, sy);
      const [mx, my] = moved(sx, sy);
      return mapSample(t, data.key, mx, my);
    },
    forest: (fx, fy) => forestDensityAt(data, fx, fy),
  };
}

/** The same with the tile's own mesh, the finest facets and the materials, for the cover. */
export function coverGround(t: TileKey, data: TileData, opts: MeshOptions): CoverGround {
  const facets = new Map<string, (dir: Readonly<Vec3d>) => number>();
  return {
    ...placementGround(t, data, opts),
    mesh: surfaceSampler(t, t.level, data, opts),
    facet: (dir) => {
      const ft = tileForDirection(dir, MAX_TILE_LEVEL);
      const key = tileKeyString(ft);
      let f = facets.get(key);
      if (!f) facets.set(key, (f = facetSampler(ft, data, opts)));
      return f(dir);
    },
    material: (fx, fy) => materialAt(data, fx, fy),
    drawnMaterial: (sx, sy, fx, fy) => organicMaterialAt(data, t, sx, sy, fx, fy),
  };
}
