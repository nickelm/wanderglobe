/**
 * Tells the history of a world and writes what it leaves standing, for the engine's preview tools
 * (`GIVEN=<file>`, `packages/wanderglobe/tools/previewWorld.ts`), so that they draw the world as
 * its history settled it (P-059).
 *
 *   SEED=1983 HISTORY=x npx vitest run --config apps/nornir/vitest.tools.config.ts tools/history/given.preview.ts
 *
 * Output: apps/nornir/tools/out/history/given-<seed>[-<history>].v8 (OUT names another file).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { serialize } from 'node:v8';
import { buildWorld, DEFAULT_PLANET_PARAMS } from '@nickelm/wanderglobe/contract';
import { it } from 'vitest';
import { historyKey, simulateHistory, worldGiven } from '../../src/history';
import { buildSnapshot } from '../../src/history/snapshot/build';

it('writes what the history of a world leaves standing', () => {
  const { SEED = '1983', HISTORY, OUT } = process.env;
  const name = `given-${SEED}${HISTORY ? `-${HISTORY}` : ''}.v8`;
  const file = OUT ?? join(import.meta.dirname, '../out/history', name);
  buildWorld(
    { ...DEFAULT_PLANET_PARAMS, seed: SEED },
    {
      given: (land) => {
        const snapshot = buildSnapshot(land);
        const given = worldGiven(simulateHistory(snapshot, { seed: HISTORY }), snapshot);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, serialize(given));
        console.log(
          `${file}: ${given.settlements.population.length} places; GIVEN_KEY=${historyKey(HISTORY)}`,
        );
        return given;
      },
    },
  );
}, 300_000);
