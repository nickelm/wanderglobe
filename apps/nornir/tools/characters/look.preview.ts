/**
 * Contact sheets of the characters (P-051), from the committed assets and their manifest alone:
 * needs no packs. Writes PNGs to `tools/out/characters/`.
 *
 * Env: SHEETS=outfits,garments for some of them; DRAFT=1 takes our own garments from the last run
 * of `garments.preview.ts`; SPEC=<file.json> draws sheets of your own instead (`lookDraw.ts`).
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { it } from 'vitest';
import { drawSheets, Look, OUT } from './lookDraw';
import type { Sheet } from './lookDraw';
import { namedSheets } from './lookSheets';

it('draws the sheets', async () => {
  const look = await Look.open(process.env.DRAFT === '1');
  const spec = process.env.SPEC;
  const all = spec
    ? (JSON.parse(readFileSync(spec, 'utf8')) as Record<string, Sheet>)
    : namedSheets(look);
  const only = process.env.SHEETS?.split(',');
  const unknown = only?.filter((n) => !all[n]) ?? [];
  if (unknown.length > 0)
    throw new Error(`no sheet ${unknown.join(', ')}; there are ${Object.keys(all).join(', ')}`);
  mkdirSync(OUT, { recursive: true });
  const some = Object.entries(all).filter(([n]) => !only || only.includes(n));
  await drawSheets(look, Object.fromEntries(some), OUT);
  console.log(some.map(([n]) => `${OUT}/${n}.png`).join('\n'));
});
