/**
 * Nornir's transitional surface (P-047, Section 2; D-679): the engine modules it imports by deep
 * path through `@nickelm/wanderglobe/internal/*` rather than a public entry. WP-2.114 recorded the count
 * (135); WP-2.115 moved the walker and the core's modules onto `@nickelm/wanderglobe/reference` and
 * `@nickelm/wanderglobe/core` (108); WP-2.116 moved the saves into Nornir and the world store, the
 * worldgen client, the planet's parameters and the scenes onto `@nickelm/wanderglobe/world` and
 * `@nickelm/wanderglobe/render` (100); follow-up packages move the shell onto the public entries until it
 * reaches zero and the internal entry goes. The count may fall (lower the ceiling with it),
 * never rise.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Distinct (Nornir file, engine module) pairs through `@nickelm/wanderglobe/internal/*` at WP-2.116. */
const CEILING = 100;

const ROOT = join(import.meta.dirname, '..');

function* sources(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* sources(p);
    else if (/\.(ts|mts|js|mjs)$/.test(name)) yield p;
  }
}

/** Every `@nickelm/wanderglobe/internal/…` specifier, once per file. */
function internalImports(): string[] {
  const pairs: string[] = [];
  for (const dir of ['src', 'tests']) {
    for (const file of sources(join(ROOT, dir))) {
      const text = readFileSync(file, 'utf8');
      const specs = new Set(
        [...text.matchAll(/(?:from|import)\s*\(?\s*'(@nickelm\/wanderglobe\/internal\/[^']+)'/g)].map(
          (m) => m[1]!,
        ),
      );
      for (const s of specs) pairs.push(`${relative(ROOT, file).replaceAll('\\', '/')}: ${s}`);
    }
  }
  return pairs;
}

describe("Nornir's internal imports of Wanderglobe", () => {
  it('stay at or under the recorded count', () => {
    const pairs = internalImports();
    expect(pairs.length, pairs.join('\n')).toBeLessThanOrEqual(CEILING);
    // A count far under the ceiling means the ceiling should come down with it.
    expect(pairs.length).toBeGreaterThan(0);
  });
});
