import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeSnapshot, simulateHistory, Timeline } from '../src/history';
import { BASES, KINDS, kindsOf, PALETTE_OF, PEOPLES, wayOf } from '../src/history/record/kinds';
import { beingsAt, inTalesOf } from '../src/history/sim/beings';

const snapshot = decodeSnapshot(
  readFileSync(join(import.meta.dirname, '../assets/history/snapshot-1983.json'), 'utf8'),
);
const record = simulateHistory(snapshot);
const realms = record.factions.filter((f) => f.base);
const ASPECTS = ['fire', 'ice', 'deep', 'storm', 'stone', 'bloom', 'sand'] as const;

describe('the three realms (P-073)', () => {
  it('are one of each base, and everyone else is neutral', () => {
    expect(realms.map((f) => f.base).sort()).toEqual([...BASES].sort());
    expect(record.factions.length - realms.length).toBeLessThanOrEqual(3);
  });

  it('hold a fifth to two fifths of the people each', () => {
    for (const f of realms) {
      expect(f.share, f.base!).toBeGreaterThanOrEqual(0.2);
      expect(f.share, f.base!).toBeLessThanOrEqual(0.4);
    }
  });

  it('are hostile to each other, and at war with nobody neutral', () => {
    for (const f of record.factions)
      for (const a of f.attitudes)
        expect(a.stance === 'hostile').toBe(!!f.base && !!record.factions[a.faction].base);
  });

  it('are led by a people of their own, whose language has the sound of the realm', () => {
    for (const f of realms) {
      const c = record.cultures[f.culture];
      expect(c.base).toBe(f.base);
      expect(record.languages[c.language].palette).toBe(PALETTE_OF[f.base!]);
    }
  });

  it('begin at year 0 far from each other, each with its own kinds', () => {
    const at = new Timeline(record).culture.at(0);
    for (const base of BASES) {
      const kinds = new Set<string>();
      for (const c of at) if (c >= 0 && record.cultures[c].base === base) kinds.add(record.cultures[c].people); // prettier-ignore
      expect([...kinds].sort()).toEqual([...kindsOf(base)].sort());
    }
  });

  it('have every way of life written down, and no name of a kind twice', () => {
    for (const k of PEOPLES) expect(wayOf(k)).toBe(KINDS[k].way);
    for (const base of BASES) {
      const ways = kindsOf(base).map(wayOf);
      expect(ways).toContain('field');
      expect(ways).toContain('hall');
      expect(new Set(ways).size).toBe(ways.length);
    }
  });

  it('meet beings of their own tales and of no other realm’s', () => {
    const met = (base: (typeof BASES)[number]): Set<string> =>
      new Set([null, ...ASPECTS].flatMap((a) => beingsAt(base, a, 0).map((b) => b.name)));
    // Wolves are beasts, and no tale's.
    const [norse, celtic, english] = BASES.map((b) => new Set([...met(b)].filter((x) => !/wolves/.test(x)))); // prettier-ignore
    for (const x of norse) expect(celtic.has(x) || english.has(x), x).toBe(false);
    for (const x of celtic) expect(english.has(x), x).toBe(false);
    for (const a of ASPECTS) for (const b of [...BASES, null]) for (const ring of [0, 1, 2, 3]) expect(beingsAt(b, a, ring).length).toBeGreaterThan(0); // prettier-ignore
  });

  it('tell of a fallen hall in their own words', () => {
    expect(inTalesOf('norse', 'draugar', 'the draugar came')).toBe('the draugar came');
    expect(inTalesOf('english', 'draugar', 'the draugar came')).toBe('the revenants came');
    expect(inTalesOf('english', 'gruvrå', 'she had kept it dry')).toBe(
      'the bluecap had kept it dry',
    );
    const north = /draug|lindorm|jätt|rimturs|bergres|gruvrå/i;
    for (const e of record.events) {
      if (!e.kind.startsWith('hall-') || e.settlement === undefined) continue;
      const { base } = record.cultures[record.settlements[e.settlement].culture];
      if (base === 'english' || base === 'celtic') expect(e.text).not.toMatch(north);
    }
  });
});
