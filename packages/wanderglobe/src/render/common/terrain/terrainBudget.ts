/**
 * Tile memory for the world view's terrain: sizes of a
 * cached data tile and mesh, the default budget, and the working set of a
 * selection. Pure TypeScript, so tests can check the budget against the
 * bounded radius.
 */
import { parentTile, tileKeyString, TILE_STRIDE } from '../../../core/tiles';
import type { TileKey } from '../../../core/tiles';
import { MAX_BAKED_LEVEL } from '../../../world/gpu/tileSynth';
import { dataTileFor, TILE_VERTEX_COUNT } from './tileMesh';
import type { LodSelection } from './quadtree';
import { GROUND_PROFILE } from '../../../profiles/ground';

/** CPU tile data: heights and materials, eight bytes per sample. */
export const DATA_TILE_BYTES = TILE_STRIDE * TILE_STRIDE * 8;
/**
 * base, up, parentBase, parentDisp, slope, color, landform (vec3) + surface (vec4)
 * interleaved with canopyEdge, float32.
 */
export const MESH_TILE_BYTES = TILE_VERTEX_COUNT * (7 * 3 + 5) * 4;
/**
 * Share of the tile memory budget for CPU tile data; the rest holds meshes.
 * Low views draw about 400 meshes plus their fallback parents, against about
 * 200 data tiles (deeper meshes share a level-6 data tile).
 */
export const DATA_SHARE = 0.45;
/**
 * Default tile memory (MiB; GUI → View → Terrain tiles → Tile memory): the ground profile's
 * (WP-2.138).
 */
export const DEFAULT_TILE_MEMORY_MIB = GROUND_PROFILE.budgets.tileMemoryMiB;

/** The most `fitSelection` raises the screen-space error by. */
export const FIT_MOST = 16;

/**
 * The factor on the selection's screen-space error that keeps the cut within its pool (WP-2.153,
 * `MemoryBudget.terrainYields`): raised a twentieth a frame while the tiles `needed` (the cut's,
 * those that wait to join it and those still to build) outgrow the `room`, let down slowly once
 * they leave a quarter of it, never under 1. A pool smaller than the cut without it built the
 * same eight tiles every frame and dropped them again before their siblings came, in a view that
 * stood still.
 */
export function fitSelection(factor: number, needed: number, room: number): number {
  if (needed > room) return Math.min(FIT_MOST, factor * 1.05);
  if (needed < 0.75 * room) return Math.max(1, factor / 1.01);
  return factor;
}

export interface WorkingSet {
  meshes: number;
  data: number;
  bytes: number;
}

/**
 * Meshes and data tiles a selection holds: the drawn and kept meshes, the data
 * each reads (itself or its level-6 ancestor) and the parent data its morph
 * target needs, plus any `extraData` (the prefetched bubble).
 */
export function workingSet(sel: LodSelection, extraData: readonly TileKey[] = []): WorkingSet {
  const meshes = new Set<string>();
  const data = new Set<string>();
  const add = (t: TileKey) => {
    meshes.add(tileKeyString(t));
    data.add(tileKeyString(dataTileFor(t)));
    if (t.level > 0 && t.level <= MAX_BAKED_LEVEL) data.add(tileKeyString(parentTile(t)!));
  };
  for (const d of sel.draw) add(d.tile);
  for (const k of sel.keep) add(k);
  for (const t of extraData) data.add(tileKeyString(t));
  return {
    meshes: meshes.size,
    data: data.size,
    bytes: meshes.size * MESH_TILE_BYTES + data.size * DATA_TILE_BYTES,
  };
}
