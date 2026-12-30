import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { HistoryRecord } from '../src/history';
import { BASES, kindsOf } from '../src/history/record/kinds';
import { PLACE_KINDS } from '../src/history/snapshot/format';
import {
  causeText,
  checkRecord,
  Chronicle,
  CRITERIA,
  decodeSnapshot,
  drift,
  driftOf,
  empireReport,
  empiresOf,
  judgeWorld,
  livesOf,
  plain,
  settlementPlan,
  schoolsOf,
  simulateHistory,
  snapshotDigest,
  statsOf,
  Timeline,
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
    const s = statsOf(record, snapshot);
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
    for (const kind of [
      'ruin',
      'battlefield',
      'tomb',
      'road',
      'monument',
      'hall',
      'dwelling',
      'cave',
      'mine',
    ] as const)
      expect(kinds.has(kind), kind).toBe(true);
  });

  it('meets every criterion of phase 3, as the soak judges a world', () => {
    const verdicts = judgeWorld(
      record,
      statsOf(record, snapshot),
      checkRecord(record),
      livesOf(record, snapshot.source.radius),
    );
    for (const c of CRITERIA) expect(verdicts[c].passes, `${c}: ${verdicts[c].found}`).toBe(true);
  });

  it('catches schools, homes and hybrids that are wrong', () => {
    const judge = (r: HistoryRecord): string[] => {
      const verdicts = judgeWorld(
        r,
        statsOf(r, snapshot),
        checkRecord(r),
        livesOf(r, snapshot.source.radius),
      );
      return CRITERIA.filter((c) => !verdicts[c].passes);
    };
    const { schools, factions } = record;
    // P-030's first rule: a school whole over its continent, which here is every school everywhere.
    const flat = schools.map((x) => ({ ...x, strength: x.strength.map(() => 255) }));
    expect(judge({ ...record, schools: flat })).toEqual(['schools']);
    // Magic that nowhere meets.
    expect(judge({ ...record, hybrids: [] })).toEqual(['hybrids']);
    const [first, ...rest] = factions;
    expect(judge({ ...record, factions: [{ ...first, starts: [] }, ...rest] })).toEqual(['homes']);
    expect(judge({ ...record, factions: [{ ...first, sanctuary: null }, ...rest] })).toEqual([
      'homes',
    ]);
    // Faults of the record itself.
    const foreign = { ...first, starts: rest[0].starts, sanctuary: rest[0].sanctuary };
    const faults = checkRecord({ ...record, factions: [foreign, ...rest] }).join('\n');
    expect(faults).toMatch(/a start of faction 0 is no village of theirs/);
    expect(faults).toMatch(/the sanctuary of faction 0 is no town of theirs/);
    const faint = schools.map((x) => ({ ...x, strength: x.strength.map((y) => y >> 1) }));
    expect(checkRecord({ ...record, schools: faint }).join()).toMatch(/not whole at its shard/);
    expect(checkRecord({ ...record, schools: faint }).join()).toMatch(/a parent is weak/);
  });

  it('gives its readers the fields its record holds', () => {
    schoolsOf(record, snapshot).forEach((f, k) => {
      expect(f.home).toEqual(record.schools[k].home);
      expect(Array.from(f.strength, (x) => Math.round(255 * x))).toEqual([
        ...record.schools[k].strength,
      ]);
    });
  });

  it('gives each faction a people of weight to lead it, which its patron has worked on', () => {
    const last = record.endYear;
    const culture = new Timeline(record).culture.at(last);
    const people = new Timeline(record).people(last);
    for (const [k, d] of driftOf(record).entries()) {
      const f = record.factions[k];
      expect(d.culture).toBe(f.culture);
      expect(d.by).toBeGreaterThan(0);
      const sum = new Map<number, number>();
      for (const r of f.regions)
        if (culture[r] >= 0) sum.set(culture[r], (sum.get(culture[r]) ?? 0) + people[r]);
      expect(sum.get(f.culture)! / Math.max(...sum.values())).toBeGreaterThan(0.49);
    }
  });

  it('weighs a plague by those who were alive to die of it', () => {
    const t = new Timeline(record);
    for (const e of record.events) {
      if (e.kind !== 'plague' || e.year > 1000) continue;
      const dead = Number(/killed about ([\d,]+)/.exec(e.text)?.[1].replace(',', '') ?? 0);
      const alive = t.people(e.year).reduce((a, b) => a + b, 0);
      // One in twenty of the world is an event of note in any age.
      if (dead > alive / 20) expect(e.weight, e.text).toBeGreaterThanOrEqual(0.5);
    }
  });

  it('tells the arc of each empire: rise, peak, end and houses', () => {
    const arcs = empiresOf(record);
    expect(arcs.length).toBe(
      new Set(
        record.events
          .filter((e) => e.kind === 'empire-proclaimed')
          .map((e) => e.who.find((w) => w.role === 'realm')!.ref),
      ).size,
    );
    expect(arcs.length).toBeGreaterThan(5);
    for (const a of arcs) {
      const realm = record.realms[a.realm];
      expect(a.born).toBeLessThanOrEqual(a.proclaimed.year);
      expect(a.peak.regions).toBe(Math.max(...realm.samples.map((s) => s.regions)));
      expect(a.houses.reduce((n, h) => n + h.rulers, 0)).toBe(realm.rulers.length);
    }
    const page = empireReport(record);
    expect(page).not.toMatch(/undefined|NaN|\{[a-z]+\/|\?/);
    expect(page.match(/^## /gm)?.length).toBe(arcs.length);
    expect(page.match(/^\*\*Houses/gm)?.length).toBe(arcs.length);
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

  it('leaves ruins of every age', () => {
    const left = record.traces.filter((t) => t.kind === 'ruin').map((t) => t.left);
    for (let year = 0; year < record.endYear; year += 100)
      expect(left.filter((y) => y >= year && y < year + 100).length).toBeLessThan(
        left.length * 0.25,
      );
    expect(left.filter((y) => y < 1500).length).toBeGreaterThan(left.length * 0.1);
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

  it('decides itself where the towns are, and hands the world’s builder a plan of them', () => {
    const { settlements, roads } = settlementPlan(record, snapshot);
    expect(settlements.length).toBeGreaterThan(2000);
    expect(settlements.length).toBeLessThan(0.85 * snapshot.places.count);
    const of = (least: number): number => settlements.filter((s) => s.people >= least).length;
    // Few cities, some towns and many villages, by the history's own doing.
    // D-067 asks for 40 to 80 towns, 4 to 8 cities and 1,500 to 3,000 villages.
    expect(of(6_000)).toBeGreaterThan(2);
    // Halls are counted apart: all who live in a mountain live in one of a few of them.
    const halls = settlements.filter((s) => s.kind === 'mountain hall' && s.people >= 1_000).length;
    expect(of(1_000) - halls).toBeGreaterThan(40);
    expect(of(1_000) - halls).toBeLessThan(140);
    expect(halls).toBeGreaterThan(10);
    expect(halls).toBeLessThan(140);
    // So are the villages under the ground: D-067 counts those a traveler sees.
    const villages = settlements.filter((s) => s.people >= 100);
    expect(villages.filter((s) => !s.under).length).toBeLessThan(3_000);
    expect(villages.filter((s) => s.under).length).toBeLessThan(1_200);
    expect(new Set(settlements.map((s) => s.kind))).toEqual(new Set(PLACE_KINDS));
    expect(settlements.every((s) => s.name !== '' && s.culture >= 0 && s.age >= 0)).toBe(true);
    // The capitals are among the large ones: a court feeds its town.
    const seats = settlements.filter((s) => s.capitalOf >= 0);
    expect(seats.length).toBe(record.realms.filter((x) => x.died < 0).length);
    const median = settlements[settlements.length >> 1].people;
    expect(seats.filter((s) => s.people > 2 * median).length).toBeGreaterThan(seats.length / 2);
    // The roads of today join standing towns, and every stretch of theirs is in the plan.
    expect(roads.length).toBeGreaterThan(10);
    const standing = new Set(settlements.map((x) => x.id));
    expect(roads.every((x) => x.ends.every((id) => standing.has(id)))).toBe(true);
    const stretches = (legs: number[][]): string[] =>
      legs.flatMap((l) =>
        Array.from({ length: l.length / 3 - 1 }, (_, k) =>
          [l.slice(3 * k, 3 * k + 3).join(), l.slice(3 * k + 3, 3 * k + 6).join()].sort().join(),
        ),
      );
    const planned = new Set(roads.flatMap((x) => stretches(x.legs)));
    for (const t of record.traces)
      if (t.edit.call === 'addRoad' && t.left < 0)
        expect(stretches(t.edit.kept).filter((x) => !planned.has(x))).toEqual([]);
  });

  it('places other towns on the same land from another seed', () => {
    const other = simulateHistory(snapshot, { seed: 'elsewhere' });
    const places = (r: HistoryRecord): Set<number> =>
      new Set(
        settlementPlan(r, snapshot)
          .settlements.slice(0, 100)
          .map((s) => r.settlements[s.id].place),
      );
    const [a, b] = [places(record), places(other)];
    expect([...a].filter((x) => b.has(x)).length).toBeLessThan(50);
  }, 60_000);

  it('has every kind of people of the three realms, and humans beside them', () => {
    const kinds = new Set(record.cultures.map((c) => c.people));
    for (const base of [...BASES, null])
      for (const kind of kindsOf(base)) expect(kinds.has(kind), kind).toBe(true);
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
    // The longest of a history lies between 415 and 640 years over ten seeds (WP-3.10).
    expect(Math.max(...spans)).toBeLessThan(700);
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

describe('drift toward an aspect', () => {
  const none = { zeal: 0, insularity: 0, martial: 0, trade: 0, piety: 0, openness: 0 };
  const moved = (now: Partial<typeof none>) => ({
    traitsAtBirth: none,
    traits: { ...none, ...now },
  });

  it('weighs the traits the aspect bends, each the way it bends them', () => {
    expect(drift(moved({ zeal: 0.5 }), 'fire')).toBeCloseTo(0.5);
    // Ice makes a people keep to itself and shut to new things.
    expect(drift(moved({ insularity: 0.3 }), 'ice')).toBeCloseTo((0.22 * 0.3) / 0.3);
    expect(drift(moved({ openness: 0.3 }), 'ice')).toBeCloseTo((-0.08 * 0.3) / 0.3);
    expect(drift(moved({ openness: 0.3 }), 'deep')).toBeLessThan(0);
    expect(drift(moved({ martial: 0.9 }), 'fire')).toBe(0);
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
    /** Caves are left out, and with them what a place says of its cave; so are necks and dams. */
    const none = <T extends { count: number }>(of: T): T => rows(of, []);
    const here = places(whole.places);
    return {
      ...whole,
      regions: rows(whole.regions, kept),
      edges: links(whole.edges),
      crossings: links(whole.crossings),
      places: { ...here, cave: here.cave.map(() => -1) },
      caves: none(whole.caves),
      necks: none(whole.necks),
      dams: none(whole.dams),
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

  it('runs on a land with no place to settle', () => {
    const land = part(300, 40);
    const empty = { ...land, places: { ...land.places, count: 0 } };
    const record = simulateHistory(empty, { seed: 1 });
    expect(checkRecord(record)).toEqual([]);
    expect(record.regions.capacity.every((c) => c >= 0)).toBe(true);
  });

  it('ends sooner if asked', () => {
    const record = simulateHistory(whole, { seed: 1, years: 1500 });
    expect(checkRecord(record)).toEqual([]);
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
