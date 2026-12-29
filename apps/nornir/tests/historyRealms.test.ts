import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeSnapshot, simulateHistory, statsOf, Timeline } from '../src/history';
import {
  BASES,
  KINDS,
  kindsOf,
  PALETTE_OF,
  PEOPLES,
  raceName,
  wayOf,
} from '../src/history/record/kinds';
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

  it('have native races of their own, each with its way of life and one of them farmers', () => {
    for (const k of PEOPLES) expect(wayOf(k)).toBe(KINDS[k].way);
    const others = BASES.flatMap((b) => kindsOf(b).filter((k) => k !== 'humans'));
    expect(new Set(others).size).toBe(others.length);
    expect([...others, 'humans'].sort()).toEqual([...PEOPLES].sort());
    for (const base of BASES) {
      const ways = kindsOf(base).map(wayOf);
      expect(ways).toHaveLength(base === 'norse' ? 5 : 4);
      expect(ways[0]).toBe('field');
      expect(new Set(ways).size).toBe(ways.length);
    }
  });

  it('take in clans of other races, who learn the speech and keep their race (P-075)', () => {
    const { races } = statsOf(record, snapshot);
    for (const f of realms) {
      expect(races[f.id].native, f.base!).toBeGreaterThan(0.5);
      expect(Math.max(...Object.values(races[f.id].guests)), f.base!).toBeGreaterThan(0.01);
    }
    const rooted = record.cultures.filter((c) => c.base && !kindsOf(c.base).includes(c.people));
    expect(rooted.length).toBeGreaterThan(0);
    for (const c of rooted) {
      const parent = record.cultures[c.parent];
      expect(c.people).toBe(parent.people);
      expect(record.languages[c.language].palette).toBe(PALETTE_OF[c.base!]);
      expect(c.born).toBeGreaterThanOrEqual(240);
    }
  });

  it('have humans under a name of their own in each', () => {
    const names = [...BASES, null].map((b) => raceName('humans', b));
    expect(names).toEqual(['människor', 'celts', 'britons', 'humans']);
    for (const k of PEOPLES)
      if (k !== 'humans') expect(new Set(BASES.map((b) => raceName(k, b)))).toEqual(new Set([k]));
    // What a clan of them is called follows the realm it belongs to.
    for (const e of record.events) {
      const m = /^The \{culture\/(\d+)\}, a people of (\S+),/.exec(e.text);
      if (!m) continue;
      const c = record.cultures[+m[1]];
      expect(m[2]).toBe(raceName(c.people, c.base));
    }
  });

  it('never see a people turn into another race', () => {
    for (const c of record.cultures)
      if (c.parent >= 0) expect(c.people).toBe(record.cultures[c.parent].people);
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
    let others = 0;
    const north = /draug|lindorm|jätt|rimturs|bergres|gruvrå/i;
    for (const e of record.events) {
      if (!e.kind.startsWith('hall-')) continue;
      // Halls are told of as those who cut them tell it, whoever lives there since.
      const named = [...e.text.matchAll(/{settlement\/(\d+)}/g)].map((m) => +m[1]);
      const cut = named.map((id) => record.cultures[record.settlements[id].culture].base);
      if (cut.length === 0 || !cut.every((b) => b === 'english' || b === 'celtic')) continue;
      others++;
      expect(e.text).not.toMatch(north);
    }
    expect(others).toBeGreaterThan(0);
  });
});
