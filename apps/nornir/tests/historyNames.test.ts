/** What the history lends the game's names, and that it lends the same twice (P-053, WP-3.5). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { rng } from '@nickelm/wanderglobe/core';
import { describe, expect, it } from 'vitest';
import { checkRecord, decodeSnapshot, nameAt, simulateHistory } from '../src/history';
import { itemName } from '../src/game/items';
import type { NamedPiece } from '../src/game/items';
import { ITEM_TYPES } from '../src/game/items';
import { historyNameSource } from '../src/game/items/historyNames';

const text = readFileSync(
  join(import.meta.dirname, '../assets/history/snapshot-1983.json'),
  'utf8',
);
const snapshot = decodeSnapshot(text);
const record = simulateHistory(snapshot);

describe('the names the history gives', () => {
  it('names each hybrid school and heirloom, in a tongue of the record, and holds', () => {
    expect(record.hybrids.length).toBeGreaterThan(3);
    expect(record.heirlooms.length).toBeGreaterThan(40);
    for (const h of record.hybrids) expect(record.names[h.name].type).toBe('magic');
    expect(checkRecord(record)).toEqual([]);
  });

  it('is caught when an heirloom was borne by somebody else or in another year', () => {
    const [h, other] = record.heirlooms;
    const wrong = {
      ...record,
      heirlooms: [
        { ...h, bearer: other.bearer },
        { ...other, name: h.name },
      ],
    };
    const faults = checkRecord(wrong).join('\n');
    expect(faults).toContain('heirloom 0 was at no event of its bearer');
    expect(faults).toContain('heirloom 1 was not named in the year of its event');
  });

  it('tells the same history again after it has been thrown away', () => {
    const again = simulateHistory(decodeSnapshot(text));
    expect(again.names).toEqual(record.names);
    expect(again.heirlooms).toEqual(record.heirlooms);
    expect(JSON.stringify(again.languages)).toBe(JSON.stringify(record.languages));
  });
});

describe('gear named from the history', () => {
  const towns = new Set(
    record.settlements.flatMap((s) => s.names.map((n) => nameAt(record, n.name, record.endYear))),
  );
  const persons = new Set(record.persons.map((p) => nameAt(record, p.name, record.endYear)));
  const heirlooms = new Set(record.heirlooms.map((h) => nameAt(record, h.name, record.endYear)));
  const type = ITEM_TYPES.find((t) => t.id === 'sword')!;
  const piece = (rarity: NamedPiece['rarity']): NamedPiece => ({
    type,
    rarity,
    materials: { primary: 'iron' } as never,
    wear: 0,
    trim: 'none' as never,
  });

  it.each(record.cultures.map((c) => c.id))('speaks of what was, for culture %i', (culture) => {
    const names = historyNameSource(record, culture);
    const line = new Set<number>();
    for (let c = culture; c >= 0; c = record.cultures[c].parent) line.add(c);
    const hasTown = record.settlements.some((s) => line.has(s.culture) && s.peak >= 1000);
    const seen = { rare: new Set<string>(), epic: new Set<string>(), legendary: new Set<string>() };
    for (let i = 0; i < 40; i++) {
      const r = rng(5, 'gear-test').fork(`${culture}/${i}`);
      const rare = itemName(r, piece('rare'), names);
      const epic = itemName(r, piece('epic'), names);
      const legendary = itemName(r, piece('legendary'), names);
      // A people that never had a town of any size names its blades after its great.
      const after = rare.split(' of ').slice(1).join(' of ');
      expect(towns.has(after) || (!hasTown && persons.has(after)), rare).toBe(true);
      expect(persons, epic).toContain(epic.split('’')[0]);
      expect(heirlooms, legendary).toContain(legendary.split(',')[0]);
      expect(rare + epic + legendary).not.toMatch(/[{}?]|undefined/);
      expect(itemName(r, piece('legendary'), names)).toBe(legendary);
      seen.rare.add(rare);
      seen.epic.add(epic);
      seen.legendary.add(legendary);
    }
    expect(seen.rare.size).toBeGreaterThan(8);
    expect(seen.epic.size).toBeGreaterThan(8);
    expect(seen.legendary.size).toBeGreaterThan(5);
  });
});
