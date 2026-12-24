/**
 * Writes the historian's snapshot of a world (`src/history/snapshot/`):
 *
 *   npx vitest run --config apps/nornir/vitest.tools.config.ts tools/history/snapshot.preview.ts
 *
 * Env: `SEED` (1983), `OUT` (a file; `assets/history/snapshot-<seed>.json` otherwise). Run it again
 * after a change to the generator; nothing else needs the engine's world.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { buildWorld, DEFAULT_PLANET_PARAMS } from '@nickelm/wanderglobe/contract';
import { expect, it } from 'vitest';
import { buildSnapshot } from '../../src/history/snapshot/build';
import { decodeSnapshot, encodeSnapshot } from '../../src/history/snapshot/format';

const seed = process.env.SEED ?? '1983';
const file = resolve(process.env.OUT ?? `apps/nornir/assets/history/snapshot-${seed}.json`);

it(`writes the snapshot of seed ${seed}`, () => {
  const world = buildWorld({
    ...DEFAULT_PLANET_PARAMS,
    seed: /^\d+$/.test(seed) ? Number(seed) : seed,
  });
  const s = buildSnapshot(world);
  const text = encodeSnapshot(s);
  expect(decodeSnapshot(text).digest).toBe(s.digest);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  const area = s.regions.area.reduce((sum, a) => sum + a, 0);
  console.log(
    [
      `${file}: ${(text.length / 1e6).toFixed(2)} MB, digest ${s.digest}, generator ${s.source.generator}`,
      `${s.regions.count} regions of ${(area / s.regions.count).toFixed(0)} km² on average, ${s.edges.count} borders, ${s.crossings.count} sea crossings`,
      `${s.sites.count} settlements of today, ${s.oldSites.count} empty sites, ${s.features.length} features`,
    ].join('\n'),
  );
});
