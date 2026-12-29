/**
 * The kits a style region may take, and which climate asks for which (WP-2.211, D-1265, P-069).
 * A kit that is not built yet has no pack: its regions wait for it, and until then each of their
 * settlements is drawn as its style and climate say (`earthenAt`, `packForStyle`). To build one is
 * to name its pack here.
 */
import { Biome } from '../biomes';
import { dryLand } from './grown/dryLands';

export interface RegionKit {
  id: string;
  /** Its pack (`PACKS`); null while it waits to be built. */
  pack: string | null;
}

export const REGION_KITS = [
  { id: 'medieval-north', pack: 'medieval-north' },
  { id: 'earthen-courts', pack: 'earthen-courts' },
  { id: 'raised-timber', pack: null },
] as const satisfies readonly RegionKit[];

const [NORTH, EARTH, RAISED] = [0, 1, 2];

const WET_TROPICS: ReadonlySet<number> = new Set([
  Biome.TropicalRainforest,
  Biome.TropicalSeasonalForest,
  Biome.CloudForest,
  Biome.Mangrove,
]);

/** The kit that suits a place's climate, by its index in `REGION_KITS`. */
export function kitForClimate(biome: number, moisture: number): number {
  if (WET_TROPICS.has(biome)) return RAISED;
  return dryLand(biome, moisture) ? EARTH : NORTH;
}
