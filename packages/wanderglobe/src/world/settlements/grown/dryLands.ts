/** Which settlements stand in the earthen pack: the rule by style and climate (WP-2.210, D-1309). */
import { Biome } from '../../biomes';
import { Style } from '../types';

/**
 * Whether settlements stand in their region's kit, earthen courts and raised timber included, where
 * no `?earthen` says otherwise; `?earthen=0` builds as before them (D-1438).
 */
export const EARTHEN_BY_DEFAULT = true;

/** Grass and scrub are dry land under this moisture (0..1, the coarse world's). */
const DRY = 0.25;

const DESERTS: ReadonlySet<number> = new Set([
  Biome.ColdDesert,
  Biome.HotDesert,
  Biome.RockyDesert,
  Biome.RedRockDesert,
  Biome.FogDesert,
]);

/** The desert a place lies in, for what its people keep round their houses; none elsewhere. */
export const desertAt = (biome: number): 'warm' | 'cold' | undefined =>
  DESERTS.has(biome) ? (biome === Biome.ColdDesert ? 'cold' : 'warm') : undefined;

/** Whether a place is dry land: desert, savanna, and grass and scrub where little rain falls. */
export function dryLand(biome: number, moisture: number): boolean {
  if (DESERTS.has(biome) || biome === Biome.Savanna) return true;
  return (biome === Biome.TemperateGrassland || biome === Biome.Shrubland) && moisture < DRY;
}

/**
 * Whether a settlement of a style builds in earth where it stands: the styles of the dry lands in
 * desert, savanna and dry grassland. It decides where a region's own kit is not built yet
 * (`regionKits.ts`, WP-2.211); one in a wet temperate place keeps its own.
 */
export function earthenAt(style: number, biome: number, moisture: number): boolean {
  if (style !== Style.Arid && style !== Style.Mediterranean) return false;
  return dryLand(biome, moisture);
}
