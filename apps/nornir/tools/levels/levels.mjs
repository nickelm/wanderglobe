/**
 * The level maps of a list of seeds (P-089, WP-3.20): the history, the engine's zones, the map.
 *
 *   node apps/nornir/tools/levels/levels.mjs 1983 4 7
 *
 * A step whose file is there already is left out, but the last; FRESH=1 runs all. The zones want a GPU,
 * or lavapipe and some four minutes a world. Output: apps/nornir/tools/out/levels/<seed>.png and .levels.json
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../../../..');
const out = join(root, 'apps/nornir/tools/out/levels');
const run = (config, tool, env) => {
  const args = ['vitest', 'run', '--config', config, tool, '--disable-console-intercept'];
  const { status } = spawnSync('npx', args, {
    cwd: root,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: { ...process.env, ...env },
  });
  if (status !== 0) process.exit(status ?? 1);
};
for (const seed of process.argv.slice(2)) {
  const file = (kind) => join(out, `${seed}.${kind}`);
  const levels = (STEP) =>
    run('apps/nornir/vitest.tools.config.ts', 'tools/levels/levels.preview.ts', {
      SEED: seed,
      STEP,
    });
  const fresh = process.env.FRESH === '1';
  if (fresh || !existsSync(file('homes.v8'))) levels('ask');
  if (fresh || !existsSync(file('zones.v8')))
    run('vitest.tools.config.ts', 'tools/zones.preview.ts', {
      SEED: seed,
      GIVEN: file('given.v8'),
      STARTS: file('starts.json'),
      OUT: file('zones.v8'),
    });
  levels('map');
}
