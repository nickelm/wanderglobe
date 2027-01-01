/**
 * The kits a style region may take, and which climate asks for which (WP-2.211, D-1265, P-069).
 * All three are built (raised timber since WP-2.229). One that is not has no pack here: its regions
 * wait for it, and until then each of their settlements is drawn as its style and climate say
 * (`earthenAt`, `packForStyle`).
 */
import { Biome } from '../biomes';
import { dryLand } from './grown/dryLands';
import { Style } from './types';

export interface RegionKit {
  id: string;
  /** Its pack (`PACKS`); null while it is not built. */
  pack: string | null;
}

export const REGION_KITS = [
  { id: 'medieval-north', pack: 'medieval-north' },
  { id: 'earthen-courts', pack: 'earthen-courts' },
  { id: 'raised-timber', pack: 'raised-timber' },
] as const satisfies readonly RegionKit[];

const [NORTH, EARTH, RAISED] = [0, 1, 2];

/** The kit a pack is of, by its index: the peoples' own packs are built of the northern kit. */
export function kitOfPack(pack: string): number {
  return Math.max(
    NORTH,
    REGION_KITS.findIndex((k) => k.pack === pack),
  );
}

/** The styles whose ways a kit's country has, the one of its own first. */
export const KIT_STYLES: readonly (readonly Style[])[] = [
  [Style.Western, Style.Nordic],
  [Style.Arid, Style.Mediterranean],
  [Style.Tropical],
];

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
