import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { HistoryRecord } from '../src/history';
import {
  causeText,
  checkRecord,
  Chronicle,
  decodeSnapshot,
  plain,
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

  it('empties the old places one by one, and for good', () => {
    const left = record.traces.filter((t) => t.kind === 'ruin').map((t) => t.left);
    for (let year = 0; year < record.endYear; year += 100)
      expect(left.filter((y) => y >= year && y < year + 100).length).toBeLessThan(
        left.length * 0.15,
      );
    const count = (kind: string): number => record.events.filter((e) => e.kind === kind).length;
    expect(count('settlement-refounded')).toBeLessThan(count('settlement-abandoned') * 0.1);
  });

  it('retells a cause in the names of its own year', () => {
    let told = 0;
    for (const e of record.events)
      for (const c of e.because) {
        if (!('event' in c) || record.events[c.event].name !== undefined) continue;
        const { text: was, year } = record.events[c.event];
        if (told++ % 40 > 0) continue;
        const said = plain(record, causeText(record, c), e.year).toLowerCase();
        expect(said).toContain(plain(record, was, year).toLowerCase());
      }
    expect(told).toBeGreaterThan(1000);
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

  it('lets a town decline by its own losses, and ends the decline', () => {
    const declines = record.events.filter((e) => e.kind === 'settlement-declines');
    expect(declines.length).toBeGreaterThan(30);
    const spans = record.settlements.flatMap((s) =>
      s.states.flatMap((x, k) =>
        x.state === 'declining' ? [(s.states[k + 1]?.year ?? record.endYear) - x.year] : [],
      ),
    );
    expect(Math.max(...spans)).toBeLessThan(500);
  });

  it('says of each monument and ruin what it was for and why it was left', () => {
    const works = record.traces.filter((t) => t.kind === 'monument');
    expect(works.length).toBeGreaterThan(50);
    for (const t of works)
      expect(t.text).toMatch(
        / had an? (temple to|arch for|pillar for|ring of standing stones for) /,
      );
    const reasons = new Set(
      record.traces.filter((t) => t.kind === 'ruin').map((t) => t.text.split('; ')[1]),
    );
    expect(reasons.size).toBeGreaterThan(20);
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

describe('a small land and a short time', () => {
  const whole = decodeSnapshot(text);

  /** The regions nearest one of them, with what lies on them, as a snapshot of its own. */
  function part(from: number, size: number): typeof whole {
    const { edges } = whole;
    const kept = [from];
    for (let k = 0; k < kept.length; k++)
      for (let e = 0; e < edges.count; e++)
        for (const [x, y] of [
          [edges.a[e], edges.b[e]],
          [edges.b[e], edges.a[e]],
        ])
          if (x === kept[k] && !kept.includes(y) && kept.length < size) kept.push(y);
    const at = new Map(kept.map((r, i) => [r, i]));
    /** The rows of a struct of arrays, with its columns of regions numbered anew. */
    const rows = <T extends { count: number }>(
      of: T,
      keep: number[],
      renumber: (keyof T)[] = [],
    ): T => {
      const out: Record<string, unknown> = { ...of, count: keep.length };
      for (const [key, column] of Object.entries(of)) {
        if (!ArrayBuffer.isView(column)) continue;
        const all = column as unknown as Float32Array;
        const wide = all.length / of.count;
        const values = keep.flatMap((r) => [...all.subarray(r * wide, (r + 1) * wide)]);
        out[key] = (all.constructor as Float32ArrayConstructor).from(
          renumber.includes(key as keyof T) ? values.map((r) => at.get(r)!) : values,
        );
      }
      return out as unknown as T;
    };
    const which = (count: number, test: (k: number) => boolean): number[] =>
      Array.from({ length: count }, (_, k) => k).filter(test);
    const links = <T extends { count: number; a: Int16Array; b: Int16Array }>(of: T): T =>
      rows(
        of,
        which(of.count, (k) => at.has(of.a[k]) && at.has(of.b[k])),
        ['a', 'b'],
      );
    const places = <T extends { count: number; region: Int16Array }>(of: T): T =>
      rows(
        of,
        which(of.count, (k) => at.has(of.region[k])),
        ['region'],
      );
    return {
      ...whole,
      regions: rows(whole.regions, kept),
      edges: links(whole.edges),
      crossings: links(whole.crossings),
      sites: places(whole.sites),
      oldSites: places(whole.oldSites),
      features: whole.features.map((f) => ({
        ...f,
        regions: f.regions.filter((r) => at.has(r)).map((r) => at.get(r)!),
      })),
    };
  }

  it.each([1, 3, 40])('runs on a land of %i regions', (size) => {
    const record = simulateHistory(part(300, size), { seed: 1 });
    expect(checkRecord(record)).toEqual([]);
    if (size < 40) return;
    expect(record.cultures.length).toBeGreaterThan(1);
    expect(record.shards.length).toBeGreaterThan(1);
  });

  it('runs on a land the engine settles nowhere', () => {
    const land = part(300, 40);
    land.regions.people.fill(0);
    const empty = { ...land, sites: { ...land.sites, count: 0 } };
    const record = simulateHistory(empty, { seed: 1 });
    expect(checkRecord(record)).toEqual([]);
    expect(record.regions.capacity.every((c) => c >= 0)).toBe(true);
  });

  it('ends sooner if asked, with the old places empty all the same', () => {
    const record = simulateHistory(whole, { seed: 1, years: 1500 });
    expect(checkRecord(record)).toEqual([]);
    const count = (kind: string): number => record.events.filter((e) => e.kind === kind).length;
    expect(count('settlement-refounded')).toBeLessThan(count('settlement-abandoned') * 0.1);
  }, 60_000);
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
