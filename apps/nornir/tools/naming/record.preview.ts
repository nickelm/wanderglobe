/**
 * The headless twin of `names.html` (P-053, Section 6): the names of a simulated history as a page of
 * text, from the same model as the viewer's.
 *
 *     npx vitest run --config apps/nornir/vitest.tools.config.ts tools/naming/record.preview.ts
 *
 * Env: `SEED` (the world's own), `WORD` (river), `EACH` (50) names of a type.
 * Writes `tools/out/names/record-<seed>.md`.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import {
  follow,
  lettersOf,
  ownLaws,
  refusals,
  sampleOf,
  storyOf,
  treeOf,
  typesOf,
  wordNow,
} from '../../src/app/names/model';
import { decodeSnapshot, simulateHistory } from '../../src/history';
import type { ConceptId } from '../../src/naming';

const word = (process.env.WORD ?? 'river') as ConceptId;
const each = Number(process.env.EACH ?? 50);
const row = (...cells: readonly (string | number)[]): string =>
  `| ${cells.map((c) => String(c).replace(/\|/g, '/')).join(' | ')} |`;

it('writes the names of a history', { timeout: 300_000 }, () => {
  const root = join(import.meta.dirname, '../..');
  const record = simulateHistory(
    decodeSnapshot(readFileSync(join(root, 'assets/history/snapshot-1983.json'), 'utf8')),
    { seed: process.env.SEED },
  );
  const tree = treeOf(record);
  const out = [`# The names of history ${record.seed}`, '', '## The languages', ''];
  for (const { language: l, depth } of tree)
    out.push(
      `${'  '.repeat(depth)}- **${l.label}** (${l.palette}), ${l.born} to ${l.died < 0 ? 'today' : l.died}: ${
        ownLaws(l)
          .map((x) => `${x.year} ${x.text}`)
          .join('; ') || 'no law of its own'
      }`,
    );
  out.push('', `## One word: ${word}`, '', row('Language', 'Today', 'How it came there'), row('---', '---', '---')); // prettier-ignore
  for (const { language: l } of tree)
    out.push(row(l.label, wordNow(record, word, l.id),
      follow(record, word, l.id).map((s) => `${s.year} ${s.text}${s.law && ` (${s.law})`}`).join(', '))); // prettier-ignore
  for (const { language: l } of tree) {
    const x = record.lexicons[l.id];
    out.push('', `## ${l.label}`, '', x.note, '', `Letters: ${lettersOf(record, l.id).join(' ')}.`);
    for (const [type, total] of typesOf(record, l.id)) {
      out.push('', `### ${l.label}: ${type} (${total})`, '');
      for (const n of sampleOf(record, l.id, type, each))
        out.push(
          `- **${n.text}**. ${storyOf(record, n)
            .map(([k, v]) => `${k}: ${v}`)
            .join('. ')}.`,
        );
    }
  }
  const { why, total } = refusals(record);
  out.push('', '## What the filter refused', '', row('Language', 'draws', ...why), row('---', '---', ...why.map(() => '---'))); // prettier-ignore
  for (const { language: l } of tree)
    out.push(row(l.label, record.lexicons[l.id].draws, ...why.map((w) => record.lexicons[l.id].refused[w] ?? 0))); // prettier-ignore
  out.push(row('All', record.lexicons.reduce((s, x) => s + x.draws, 0), ...why.map((w) => total.get(w)!))); // prettier-ignore
  mkdirSync(join(root, 'tools/out/names'), { recursive: true });
  const text = out.join('\n') + '\n';
  writeFileSync(join(root, `tools/out/names/record-${record.seed}.md`), text);
  expect(text).not.toMatch(/undefined|\{[a-z]+\//);
});
