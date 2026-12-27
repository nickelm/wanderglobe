import { TILE_TEXELS } from '../../core/tiles';

/**
 * A part of a tile (`TileSynthesizer.freeboardParts`): the same ground as the tile `deeper` levels
 * below it.
 */
export const TILE_PART = {
  deeper: 4,
  /** The tile's sample intervals across the part, and its samples a side there, edges included. */
  texels: TILE_TEXELS / 16,
  samples: TILE_TEXELS / 16 + 1,
} as const;
