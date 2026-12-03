/**
 * The tile kernel's tuning a tool runs with, from TILE_TUNING: JSON overrides
 * (`{"floodplainMinWidth":1e9}`), or `generator10` (the hill country off, WP-2.41) or
 * `generator11` (the hill country of WP-2.41a and b) to draw an earlier generator's tiles bit
 * for bit with the code of today (WP-2.41c).
 */
import { HILL_COUNTRY_GENERATOR_11 } from '../src/world/gpu/tileSynth';
import type { TILE_SYNTH_TUNING } from '../src/world/gpu/tileSynth';

export function tileTuningFromEnv(
  value = process.env.TILE_TUNING,
): Partial<typeof TILE_SYNTH_TUNING> | undefined {
  if (!value) return undefined;
  if (value === 'generator10') return { hillRelief: 0 };
  if (value === 'generator11') return HILL_COUNTRY_GENERATOR_11;
  return JSON.parse(value) as Partial<typeof TILE_SYNTH_TUNING>;
}
