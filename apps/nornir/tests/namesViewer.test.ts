/** The names' viewer reads the record right (P-053, Section 6; WP-3.5). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  findNames,
  follow,
  ownLaws,
  sampleOf,
  storyOf,
  treeOf,
  typesOf,
  wordNow,
} from '../src/app/names/model';
import { decodeSnapshot, simulateHistory } from '../src/history';

const record = simulateHistory(
  decodeSnapshot(
    readFileSync(join(import.meta.dirname, '../assets/history/snapshot-1983.json'), 'utf8'),
  ),
);
const daughters = record.languages.filter((l) => l.parent >= 0);

describe('the languages', () => {
  it('stand once each in the tree, a daughter under her mother', () => {
    const tree = treeOf(record);
    expect(tree.map((x) => x.language.id).sort((a, b) => a - b)).toEqual(
      record.languages.map((l) => l.id),
    );
    const at = (id: number): number => tree.findIndex((x) => x.language.id === id);
    expect(daughters.length).toBeGreaterThan(0);
    for (const d of daughters) expect(at(d.id)).toBeGreaterThan(at(d.parent));
  });

  it('have words that change only in the years of their laws, and end as the samples say', () => {
    for (const l of record.languages) {
      const years = new Set([l.born, ...l.laws.map((x) => x.year)]);
      const { words } = record.lexicons[l.id];
      expect(words.length).toBeGreaterThan(150);
      for (const w of words) for (const f of w.forms) expect(years, w.concept).toContain(f.year);
      for (const [concept, form] of l.samples) expect(wordNow(record, concept, l.id)).toBe(form);
    }
  });

  it('let a word be followed from the ancestor to a daughter', () => {
    for (const d of daughters)
      for (const { concept } of record.lexicons[d.id].words) {
        const steps = follow(record, concept, d.id);
        expect(steps[0].year).toBeLessThanOrEqual(d.born);
        expect(steps[0].language).not.toBe(d.id);
        expect(steps.at(-1)!.text).toBe(wordNow(record, concept, d.id));
        const years = steps.map((s) => s.year);
        expect([...years].sort((a, b) => a - b)).toEqual(years);
        for (const s of steps.slice(1)) {
          const { forms } = record.lexicons[s.language].words.find((w) => w.concept === concept)!;
          const anew = forms.some((f) => f.year === s.year && f.anew);
          expect(s.law === '', `${concept} ${s.year}`).toBe(anew);
        }
      }
    expect(daughters.some((d) => ownLaws(d).length > 0)).toBe(true);
  });
});

describe('the names', () => {
  it('tell a whole story each, for every type of every language', () => {
    for (const l of record.languages)
      for (const [type, total] of typesOf(record, l.id)) {
        const some = sampleOf(record, l.id, type);
        expect(some.length).toBe(Math.min(50, total));
        for (const n of some) {
          const story = new Map(storyOf(record, n));
          for (const k of ['Means', 'In', 'Why']) expect(story.get(k), n.text).toBeTruthy();
          expect([...story.values()].join(' '), n.text).not.toMatch(/[{}]|undefined|\?/);
        }
      }
  });

  it('are found by how they begin, the whole name first', () => {
    const n = record.names.find((x) => x.type === 'settlement')!;
    expect(findNames(record, n.text.toUpperCase())[0].text.toLowerCase()).toBe(
      n.text.toLowerCase(),
    );
    expect(findNames(record, '  ')).toEqual([]);
    expect(findNames(record, 'zzzzqq')).toEqual([]);
  });
});
