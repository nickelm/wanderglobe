/**
 * The generated index modules (WP-2.137, D-790) against their folders: the model specs of
 * `src/data/models/` and the benchmark's paths of `tools/bench/paths/`. Each index lists
 * exactly the folder's `.json` files and carries their contents; when one fails, run
 * `node packages/wanderglobe/scripts/indexes.mjs`.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MODEL_FILES } from '../src/data/models/index.generated';
import { BENCH_PATH_FILES } from '../src/dev/bench/paths.generated';

const pkg = join(__dirname, '..');

function folder(dir: string): Map<string, unknown> {
  const files = readdirSync(join(pkg, dir)).filter((f) => f.endsWith('.json'));
  return new Map(
    files.map((f) => [
      f.slice(0, -'.json'.length),
      JSON.parse(readFileSync(join(pkg, dir, f), 'utf8')),
    ]),
  );
}

describe('generated indexes', () => {
  it('the model index lists every spec file of src/data/models with its contents', () => {
    const files = folder('src/data/models');
    expect(Object.keys(MODEL_FILES).sort()).toEqual([...files.keys()].sort());
    for (const [id, json] of files) expect(MODEL_FILES[id], id).toEqual(json);
  });

  it('the bench index lists every path of tools/bench/paths and loads its contents', async () => {
    const files = folder('tools/bench/paths');
    expect(Object.keys(BENCH_PATH_FILES).sort()).toEqual([...files.keys()].sort());
    for (const [name, json] of files) expect(await BENCH_PATH_FILES[name]!(), name).toEqual(json);
  });

  it('the script finds both indexes current', () => {
    expect(() =>
      execFileSync(process.execPath, [join(pkg, 'scripts/indexes.mjs'), '--check'], {
        stdio: 'pipe',
      }),
    ).not.toThrow();
  });
});
