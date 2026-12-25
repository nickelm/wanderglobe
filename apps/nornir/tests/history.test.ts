import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { HistoryRecord } from '../src/history';
import {
  checkRecord,
  Chronicle,
  decodeSnapshot,
  simulateHistory,
  snapshotDigest,
  statsOf,
} from '../src/history';

const src = join(import.meta.dirname, '../src');
const text = readFileSync(
  join(import.meta.dirname, '../assets/history/snapshot-1983.json'),
  'utf8',
);
const digest = (r: HistoryRecord): string =>
  createHash('sha256').update(JSON.stringify(r)).digest('hex');

describe('a history of seed 1983', () => {
  const snapshot = decodeSnapshot(text);
  let record: HistoryRecord;
  beforeAll(() => {
    record = simulateHistory(snapshot);
  }, 120_000);

  it('breaks none of its invariants', () => {
    expect(checkRecord(record)).toEqual([]);
  });

  it('leaves the snapshot as it was', () => {
    expect(snapshotDigest(snapshot)).toBe(decodeSnapshot(text).digest);
    expect(record.snapshot).toBe(snapshot.digest);
  });

  it('is the same for the same seed', () => {
    expect(digest(simulateHistory(decodeSnapshot(text)))).toBe(digest(record));
  }, 120_000);

  it('has something of every layer', () => {
    const s = statsOf(record);
    expect(s.flags).toEqual([]);
    expect(record.shards.length).toBeGreaterThanOrEqual(5);
    expect(s.livingCultures).toBeGreaterThanOrEqual(8);
    expect(s.factions.length).toBeGreaterThanOrEqual(3);
    expect(s.factions.length).toBeLessThanOrEqual(5);
    expect(s.hostilePairs).toBeGreaterThanOrEqual(1);
    for (const kind of ['plague', 'corruption', 'realm-falls', 'schism', 'usurpation'] as const)
      expect(
        record.events.some((e) => e.kind === kind),
        kind,
      ).toBe(true);
    const kinds = new Set(record.traces.map((t) => t.kind));
    for (const kind of ['ruin', 'battlefield', 'tomb', 'road', 'monument'] as const)
      expect(kinds.has(kind), kind).toBe(true);
  });

  it('traces every ruin back to a cause', () => {
    const c = new Chronicle(record);
    const ruins = record.traces.filter((t) => t.kind === 'ruin');
    expect(ruins.length).toBeGreaterThan(100);
    for (const t of ruins) {
      expect(record.events[t.cause].because.length).toBeGreaterThan(0);
      expect(c.isRooted(t.cause)).toBe(true);
    }
  });

  it('leaves every settlement of today but a few standing, and the old sites empty', () => {
    const there = record.settlements.filter(
      (s) => s.states[s.states.length - 1].state !== 'ruined',
    );
    expect(there.every((s) => s.engine >= 0)).toBe(true);
    const peopled = snapshot.sites.count;
    expect(there.length / peopled).toBeGreaterThan(0.95);
  });

  it('tells wars by their own reasons, and calls sworn allies to both sides', () => {
    const begin = record.events.filter((e) => e.kind === 'war-begins');
    const end = record.events.filter((e) => e.kind === 'war-ends');
    const hows = new Set(
      end.flatMap((e) => e.because.map((c) => ('how' in c ? c.how : c.fact).replace(/\d+/g, '#'))),
    );
    expect(hows.size).toBeGreaterThan(4);
    const lords = (x: number): number[] => record.realms[x].overlords.map((o) => o.realm);
    const ally = record.wars.some((w) =>
      w.attackers.slice(1).some((x) => !lords(x).includes(w.attackers[0])),
    );
    expect(ally).toBe(true);
    expect(begin.some((e) => e.because.some((c) => 'how' in c && /had sworn/.test(c.how)))).toBe(
      true,
    );
  });

  it('offers deeds nobody signed', () => {
    expect(record.deeds.length).toBeGreaterThan(200);
    for (const d of record.deeds) expect(record.events[d.event].kind).toBe('deed');
  });
});

describe('other seeds and other ground', () => {
  const snapshot = decodeSnapshot(text);

  it('tells another history for another seed', () => {
    const a = simulateHistory(snapshot, { seed: 'another' });
    expect(checkRecord(a)).toEqual([]);
    expect(a.seed).toBe('another');
  }, 120_000);

  it('runs on a snapshot whose rivers have moved', () => {
    // River carving changes under the historian: other discharges, other coasts of the same land.
    const moved = decodeSnapshot(text);
    const { river } = moved.regions;
    river.set(Array.from(river, (_, i) => river[(i * 7 + 3) % river.length]));
    const record = simulateHistory(moved, { seed: 'moved' });
    expect(checkRecord(record)).toEqual([]);
  }, 120_000);
});

describe('the source', () => {
  const files = (dir: string): string[] =>
    readdirSync(join(src, dir), { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.ts'))
      .map((f) => join(src, dir, f));

  it.each([...files('history'), ...files('naming')])('%s is the same in every engine', (file) => {
    const code = readFileSync(file, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    expect(code).not.toMatch(
      /Math\.(random|sin|cos|tan|asin|acos|atan2?|exp|expm1|log|log2|log10|log1p|pow|hypot|cbrt|sinh|cosh|tanh)\b/,
    );
    expect(code).not.toMatch(/[\w)\]] \*\*=? /);
    expect(code).not.toMatch(/\bDate\b|performance\.now|toLocale|localeCompare|Intl\./);
  });
});
