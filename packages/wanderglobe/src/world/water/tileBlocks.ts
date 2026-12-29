/**
 * What the tile kernel reads of the water plan for a tile (WP-2.175): the block of its reaches and
 * small streams (`TileWater.block`) and that of its ponds (`WaterPools.block`). Making them is all
 * the JavaScript of a data tile, 10 to 20 ms where the land is new, so a build that asks for
 * thousands has them made by workers (`workers/streamClient.ts`) and only loads them up itself.
 */
import type { TileKey } from '../../core/tiles';
import { TILE_WATER } from './tileWater';
import type { WaterIndex } from './waterIndex';

/** A tile's two blocks, the water's as it stands at word 0. */
export interface TileBlocks {
  water: Float32Array<ArrayBuffer>;
  pools: Float32Array<ArrayBuffer>;
}

/** Makes the blocks of tiles away from this thread, in the order asked; null where it cannot. */
export interface BlockMaker {
  /** Calls worth having under way at once. */
  readonly atOnce: number;
  make(keys: readonly TileKey[]): Promise<TileBlocks[] | null>;
}

export const tileBlocks = (index: WaterIndex, k: TileKey): TileBlocks => ({
  water: index.tiles.block(k, 0) as Float32Array<ArrayBuffer>,
  pools: (index.pools?.block(k) ?? new Float32Array(1)) as Float32Array<ArrayBuffer>,
});

/** Moves a water block made for word 0 to word `at`: its head's words name others (`TileWater.block`). */
export function moveBlock(block: Float32Array, at: number): Float32Array {
  const head = 2 + TILE_WATER.bins * TILE_WATER.bins;
  for (let i = 0; i < head; i++) block[i]! += at;
  return block;
}
