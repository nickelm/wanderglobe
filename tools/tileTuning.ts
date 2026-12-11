/**
 * The tile kernel's tuning a tool runs with, from TILE_TUNING: JSON overrides
 * (`{"floodplainMinWidth":1e9}`), or `generator10` (the hill country off, WP-2.41) or
 * `generator11` (the hill country of WP-2.41a and b) to draw an earlier generator's tiles bit
 * for bit with the code of today (WP-2.41c), or `generator17` (the cuestas, buttes and 75 m strata
 * in place of WP-2.71's layered rock), or `generator20` (before WP-2.62's relief at 50 to
 * 500 m), or `generator21` (before WP-2.63's landform stamps). `OFF` naming `snowline` builds the kernel's tree line as before WP-2.80
 * (`treelineShape` 0), and naming `microRelief` the kernel without WP-2.62's band-pass gain and
 * hollows (`microRelief` 0), and naming `stamps` the kernel without WP-2.63's landform stamps
 * (`landformStamps` 0: the hill country's drumlins and knolls as generator 21 drew them).
 */
import {
  HILL_COUNTRY_GENERATOR_11,
  LAYERED_ROCK_GENERATOR_17,
  LANDFORM_STAMPS_GENERATOR_21,
  MICRO_RELIEF_GENERATOR_20,
} from '../src/world/gpu/tileSynth';
import type { TILE_SYNTH_TUNING } from '../src/world/gpu/tileSynth';

export function tileTuningFromEnv(
  value = process.env.TILE_TUNING,
  off = process.env.OFF,
): Partial<typeof TILE_SYNTH_TUNING> | undefined {
  const offs = (off ?? '').split(',').map((n) => n.trim());
  // OFF=snowline (WP-2.80): the tree line at its level contour, as before; OFF=microRelief
  // (WP-2.62): no band-pass gain and no hollows.
  // OFF=stamps (WP-2.63): no landform stamps.
  const treeline =
    offs.includes('snowline') || offs.includes('microRelief') || offs.includes('stamps')
      ? {
          ...(offs.includes('snowline') ? { treelineShape: 0 } : {}),
          ...(offs.includes('microRelief') ? MICRO_RELIEF_GENERATOR_20 : {}),
          ...(offs.includes('stamps') ? LANDFORM_STAMPS_GENERATOR_21 : {}),
        }
      : undefined;
  if (!value) return treeline;
  // Generators before 18 had no layered rock's remap (WP-2.71).
  if (value === 'generator10') return { hillRelief: 0, ...LAYERED_ROCK_GENERATOR_17, ...treeline };
  if (value === 'generator11')
    return { ...HILL_COUNTRY_GENERATOR_11, ...LAYERED_ROCK_GENERATOR_17, ...treeline };
  if (value === 'generator17') return { ...LAYERED_ROCK_GENERATOR_17, ...treeline };
  if (value === 'generator20') return { ...MICRO_RELIEF_GENERATOR_20, ...treeline };
  if (value === 'generator21') return { ...LANDFORM_STAMPS_GENERATOR_21, ...treeline };
  return { ...(JSON.parse(value) as Partial<typeof TILE_SYNTH_TUNING>), ...treeline };
}
