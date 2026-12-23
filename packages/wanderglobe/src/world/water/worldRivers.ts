/**
 * The rivers a world is opened with: the water plan's index, or without it (`?water=0`, `WATER=0`
 * in the tools) the index of before the water stage.
 */
import type { GlobalWorld } from '../globalPipeline';
import type { PlanetParams } from '../params';
import { RiverIndex } from '../riverIndex';
import type { TileWater } from './tileWater';
import { WATER_VERSION } from './types';
import { waterIndexOf } from './waterIndex';

export interface WorldRivers {
  index: RiverIndex;
  /** The plan's reaches for the tile kernel (`TileSynthesizer`'s `water`); absent without a plan. */
  tiles?: TileWater;
  /** What a stored record made against these rivers holds for: `WATER_VERSION`, 0 without a plan. */
  version: number;
}

export function worldRivers(
  global: GlobalWorld,
  params: Pick<PlanetParams, 'seed' | 'radius'>,
  planned = true,
): WorldRivers {
  if (planned) {
    const index = waterIndexOf(global, params);
    return { index, tiles: index.tiles, version: WATER_VERSION };
  }
  const f = global.finish;
  const index = new RiverIndex(f.rivers, {
    height: global.height,
    radius: params.radius,
    lakeDepth: f.drainage.lakeDepth,
    channels: f.channels,
  });
  return { index, version: 0 };
}
