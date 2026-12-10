/**
 * The tile kernel's tuning a tool runs with, from TILE_TUNING: JSON overrides
 * (`{"floodplainMinWidth":1e9}`), or `generator10` (the hill country off, WP-2.41) or
 * `generator11` (the hill country of WP-2.41a and b) to draw an earlier generator's tiles bit
 * for bit with the code of today (WP-2.41c), or `generator17` (the cuestas, buttes and 75 m strata
 * in place of WP-2.71's layered rock). `OFF` naming `snowline` builds the kernel's tree
 * line as before WP-2.80 (`treelineShape` 0).
 */
import { HILL_COUNTRY_GENERATOR_11, LAYERED_ROCK_GENERATOR_17 } from '../src/world/gpu/tileSynth';
import type { TILE_SYNTH_TUNING } from '../src/world/gpu/tileSynth';

export function tileTuningFromEnv(
  value = process.env.TILE_TUNING,
  off = process.env.OFF,
): Partial<typeof TILE_SYNTH_TUNING> | undefined {
  // OFF=snowline (WP-2.80): the tree line at its level contour, as before.
  const treeline = (off ?? '').split(',').some((n) => n.trim() === 'snowline')
    ? { treelineShape: 0 }
    : undefined;
  if (!value) return treeline;
  // Generators before 18 had no layered rock's remap (WP-2.71).
  if (value === 'generator10') return { hillRelief: 0, ...LAYERED_ROCK_GENERATOR_17, ...treeline };
  if (value === 'generator11')
    return { ...HILL_COUNTRY_GENERATOR_11, ...LAYERED_ROCK_GENERATOR_17, ...treeline };
  if (value === 'generator17') return { ...LAYERED_ROCK_GENERATOR_17, ...treeline };
  return { ...(JSON.parse(value) as Partial<typeof TILE_SYNTH_TUNING>), ...treeline };
}
