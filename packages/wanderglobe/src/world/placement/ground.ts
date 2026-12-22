/**
 * The ground as the placement rules read it (WP-2.119): the samplers of one tile's surface, lakes
 * and data, given to the rules by their host. The renderer's host is
 * `src/render/common/terrain/placementGround.ts`, over the CPU twin of the drawn meshes, so what
 * the rules place stands on what is drawn; the rules themselves know no renderer.
 *
 * Sample coordinates are the placed tile's (`TILE_TEXELS` a side); data coordinates are those of
 * the data tile that holds its samples.
 */
import type { TileKey } from '../../core/tiles';
import type { Vec3d } from '../../core/vec3d';
import type { TileData } from '../gpu/tileSynth';

export interface PlacementGround {
  /** The placed tile. */
  readonly tile: TileKey;
  /** The planet's radius (m) and its relief scale. */
  readonly radius: number;
  readonly reliefScale: number;
  /** The baked data under the tile (level 6). */
  readonly data: TileData;
  /** The finest meshes' surface (m) at a sample and its direction, the edits included. */
  ground(sx: number, sy: number, d: Readonly<Vec3d>): number;
  /** The lake level (m) at a sample; `NO_LAKE` where none. */
  lake(sx: number, sy: number): number;
  /** The data coordinates a sample's ground came from: layer 0's move taken (D-646). */
  source(sx: number, sy: number): readonly [number, number];
  /** The forest's density (0..1) at data coordinates. */
  forest(fx: number, fy: number): number;
}

/** What the ground cover's rules read besides: the tile's own mesh and its materials. */
export interface CoverGround extends PlacementGround {
  /** The tile's own level's surface (m), whose quads carry the cover's slope and talus. */
  mesh(sx: number, sy: number, d: Readonly<Vec3d>): number;
  /** The finest meshes' facets (m) under a direction, which the items stand on. */
  facet(d: Readonly<Vec3d>): number;
  /** The material word nearest data coordinates. */
  material(fx: number, fy: number): number;
  /** The material word as the ground draws it at a sample whose data lies at (fx, fy). */
  drawnMaterial(sx: number, sy: number, fx: number, fy: number): number;
}
