/**
 * The naming system under load (P-053): some fifteen thousand names over fifteen languages and
 * twelve centuries, as a history asks for them. Prints the time, and per palette the share of
 * draws that pass, the length of the names and how many keep an old form.
 *
 *     npx vitest run --config apps/nornir/vitest.tools.config.ts tools/naming/soak.preview.ts
 *
 * Env: `SEED` (1983), `NAMES` (15000).
 */
import { it } from 'vitest';
import { createNaming } from '../../src/naming';
import { mixedHistory } from './mixedHistory';

const seed = process.env.SEED ?? '1983';
const count = Number(process.env.NAMES ?? 15000);

it('names a history', () => {
  createNaming('warm').found({ key: 'warm', palette: 'norse', ring: 0, year: 0 });
  const start = performance.now();
  const naming = mixedHistory(seed, count);
  const spent = performance.now() - start;
  console.log(
    `${naming.names.length} names, ${naming.languages.length} languages: ${spent.toFixed(0)} ms`,
  );
  const rows = new Map<string, { draws: number; refused: number; why: Record<string, number> }>();
  for (const l of naming.report().languages) {
    const palette = naming.languages[l.language].palette;
    const row = rows.get(palette) ?? { draws: 0, refused: 0, why: {} };
    row.draws += l.draws;
    for (const [k, v] of Object.entries(l.refused)) {
      row.why[k] = (row.why[k] ?? 0) + v;
      if (!k.includes('/') && k !== 'taken' && k !== 'taboo') row.refused += v;
    }
    rows.set(palette, row);
  }
  for (const [palette, { draws, refused, why }] of rows) {
    const names = naming.names.filter(
      (n) => naming.languages[n.language].palette === palette && n.pattern !== 'compose',
    );
    const length = names.reduce((s, n) => s + n.native.length, 0) / names.length;
    const list = Object.entries(why)
      .filter(([k]) => !k.startsWith('root/'))
      .map(([k, v]) => `${k} ${v}`);
    console.log(
      `${palette}: ${((100 * (draws - refused)) / draws).toFixed(0)}% pass, ${length.toFixed(1)} letters; ${list.join(', ')}`,
    );
  }
  const worst = naming.names.filter((n) => n.attempt >= 20).length;
  console.log(
    `${worst} names took twenty draws or more; the most ${Math.max(...naming.names.map((n) => n.attempt))}`,
  );
});
