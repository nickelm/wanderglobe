/**
 * How the languages of ten worlds sound beside each other (P-053.3, WP-3.5; `sound.ts`).
 *
 *     npx vitest run --config apps/nornir/vitest.tools.config.ts tools/naming/sound.preview.ts
 *
 * Env: `SEEDS` (1,2,…,10). Writes `tools/out/names/sound.md`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { PALETTES_OF_RING } from '../../src/naming';
import { kinOf, soundOf } from './sound';

const seeds = (process.env.SEEDS ?? '1,2,3,4,5,6,7,8,9,10').split(',');
it('listens to the languages', { timeout: 600_000 }, () => {
  const rows = seeds.map((seed) => {
    const s = soundOf(seed);
    const kins = PALETTES_OF_RING.flat().map((p) => kinOf(seed, p));
    const n = (x: number): string => x.toFixed(2);
    return `| ${seed} | ${n(s.family)} | ${n(s.language)} | ${n(s.related)} | ${n(kins.reduce((a, b) => a + b, 0) / kins.length)} (${n(Math.min(...kins))}) | ${s.rings.map(n).join(', ')} | ${n(s.passes)} |`;
  });
  const out = join(import.meta.dirname, '../out/names');
  mkdirSync(out, { recursive: true });
  writeFileSync(
    join(out, 'sound.md'),
    [
      '| Seed | Right family (0.85) | Right language (0.70) | Kin closer than strangers | Kin by age, mean of ten families, least (0.6) | Unlike home, rings 1 to 3 | Least pass (0.7) |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      ...rows,
    ].join('\n') + '\n',
  );
});
