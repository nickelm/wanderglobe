/**
 * Every model spec in src/data/models/*.json, validated, by id. The specs come through the
 * generated index (`index.generated.ts`, written by scripts/indexes.mjs, WP-2.137), whose
 * static imports Vite, Node and every bundler read alike; in dev a changed spec hot-reloads
 * the modules that import this one.
 */
import { MODEL_FILES } from '../../../data/models/index.generated';
import { validateSpec } from './spec';
import type { ModelSpec } from './spec';

/** Specs with geometry; a spec without parts is left out. */
export const MODEL_SPECS: Record<string, ModelSpec> = Object.fromEntries(
  Object.entries(MODEL_FILES)
    .filter(([, json]) => {
      const parts = (json as { parts?: unknown }).parts;
      return Array.isArray(parts) && parts.length > 0;
    })
    .map(([id, json]) => [id, validateSpec(json, id)] as const)
    .sort((a, b) => a[0].localeCompare(b[0])),
);

export function modelSpec(id: string): ModelSpec {
  const s = MODEL_SPECS[id];
  if (!s) throw new Error(`no model spec "${id}"`);
  return s;
}
