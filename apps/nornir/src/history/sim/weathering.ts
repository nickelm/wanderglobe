/** What years and climate do to a work of stone and earth, for the record's traces and for the farms it only counts. */
import { ramp } from '../maths';
import type { TraceState } from '../record/types';
import { BIOMES } from '../snapshot/tables';
import type { BiomeName } from '../snapshot/tables';
import type { SnapshotRegions } from '../snapshot/format';

/** Biomes too dry for a cover of green. */
export const DRY: ReadonlySet<BiomeName> = new Set<BiomeName>([
  'cold desert',
  'hot desert',
  'rocky desert',
  'red rock desert',
  'fog desert',
]);

/** How fast things weather in a region: wet warmth covers and frost breaks; dry cold land keeps things. */
export const weatherSpeed = (s: SnapshotRegions, region: number): number =>
  0.7 + 0.7 * s.moisture[region] + 0.3 * ramp(s.temperature[region], 8, 24);

/** Whether earth covers what lies there long enough, and not wood and undergrowth. */
export const isBuried = (s: SnapshotRegions, region: number): boolean =>
  DRY.has(BIOMES[s.biome[region]]) || s.forest[region] < 0.15;

/** How a work looks that has felt so many years (`age` × `weatherSpeed`). What was `lost` burst or slid, and was broken from that day. */
export function weathered(felt: number, buried: boolean, lost = false): TraceState {
  if (!lost && felt < 120) return 'standing';
  if (!lost && felt < 420) return 'weathered';
  if (felt < 1000) return 'broken';
  return buried ? 'buried' : 'overgrown';
}
