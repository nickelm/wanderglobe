/**
 * A million names under a matcher that knows nothing of the filter (P-053.2, WP-3.5).
 *
 *     npx vitest run --config apps/nornir/vitest.tools.config.ts tools/naming/million.preview.ts
 *
 * Env: `FROM` (1) and `SEEDS` (4): which seeds; `NAMES` (25000) for each; `WORDS=file` writes every
 * different word. A million names are forty seeds, which two or three processes may share.
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { hits } from './matcher';
import { mixedHistory } from './mixedHistory';

const from = Number(process.env.FROM ?? 1);
const seeds = Number(process.env.SEEDS ?? 4);
const count = Number(process.env.NAMES ?? 25000);
/** The English words the game puts beside a native name: "Lake Garress", "the Garress Sea". */
const GENERIC = new Set(['the', 'lake', 'sea']);

it('holds under the independent matcher', { timeout: 3_600_000 }, () => {
  const seen = new Set<string>();
  const found = new Map<string, { n: number; examples: string[] }>();
  let names = 0;
  for (let s = from; s < from + seeds; s++) {
    for (const name of mixedHistory(`million-${s}`, count).names) {
      names++;
      if (name.pattern === 'compose') continue;
      // What the game shows may be English, whose words are on the lists as such; the older forms of
      // a name that leads with its own language are read too, without the article and the generic.
      const older = name.text.includes(name.native) ? name.forms.map((f) => f.text) : [];
      for (const form of [name.native, ...older])
        for (const word of form.toLowerCase().split(/[^a-z]+/)) {
          if (GENERIC.has(word)) continue;
          if (word.length < 3 || seen.has(word)) continue;
          seen.add(word);
          for (const h of hits(word)) {
            const key = `${h.list}/${h.how}`;
            const row = found.get(key) ?? { n: 0, examples: [] };
            row.n++;
            if (row.examples.length < 60) row.examples.push(`${word}~${h.word}`);
            found.set(key, row);
          }
        }
    }
  }
  const lines = [
    `seeds ${from} to ${from + seeds - 1}: ${names} names, ${seen.size} different words`,
    ...[...found].map(([key, { n, examples }]) => `${key}: ${n}; ${examples.join(' ')}`),
  ];
  const out = join(import.meta.dirname, '../out/names');
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, `million-${from}.txt`), lines.join('\n') + '\n');
  if (process.env.WORDS) appendFileSync(process.env.WORDS, [...seen].join('\n') + '\n');
  expect([...found.keys()]).toEqual([]);
});
