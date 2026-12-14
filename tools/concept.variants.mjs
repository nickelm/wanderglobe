/**
 * The paint-over variants of the biome reference shots (docs/art-references/gemini-prompts.md),
 * shared by tools/geminiPrompts.mjs, which writes the prompts, and tools/concept.import.mjs, which
 * files the results.
 *
 * - strict: every shot; surfaces, light, color and atmosphere only.
 * - dressed: the shots of implemented biomes; strict plus small ground details.
 * - biome: the shots of every biome with content listed under "missing" (the partial biomes and
 *   the implemented ones that still lack something); adds that content.
 * - scar-*: the three planned scars, painted over their proxy biome's shots.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const artDir = join(root, 'docs', 'art-references');

/** The scars and the biome whose shots each one paints over. */
export const SCAR_PROXY = {
  'scar-glassed-sand': 'hot-desert',
  'scar-frozen-forest': 'taiga',
  'scar-poisoned-marsh': 'wetland',
};

export const VARIANT_ORDER = ['strict', 'dressed', 'biome', ...Object.keys(SCAR_PROXY)];

export function loadShots() {
  return JSON.parse(readFileSync(join(artDir, 'biome-shots.json'), 'utf8'));
}

/** The variants that apply to a shot, in VARIANT_ORDER. */
export function variantsFor(shot, biomes) {
  const biome = biomes.find((b) => b.slug === shot.slug);
  const out = ['strict'];
  if (biome?.status === 'implemented') out.push('dressed');
  if (biome && biome.missing.length > 0) out.push('biome');
  for (const [scar, proxy] of Object.entries(SCAR_PROXY)) if (proxy === shot.slug) out.push(scar);
  return out;
}
