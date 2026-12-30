import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { HallFall, HistoryRecord } from '../src/history';
import {
  checkRecord,
  Chronicle,
  decodeSnapshot,
  settlementPlan,
  simulateHistory,
  statsOf,
} from '../src/history';
import { Land } from '../src/history/sim/land';
import { WorkedLand } from '../src/history/sim/workedLand';
import type { HistorySnapshot } from '../src/history';
import { PLACE_KINDS, UNDER_KINDS } from '../src/history/snapshot/format';
import { settlementStateAt } from '../src/history/record/timeline';

const snapshot = decodeSnapshot(
  readFileSync(join(import.meta.dirname, '../assets/history/snapshot-1983.json'), 'utf8'),
);

/** The rows of a table that are kept, every column of it. */
function rows<T extends { count: number }>(table: T, keep: readonly number[]): T {
  const out: Record<string, unknown> = { ...table, count: keep.length };
  for (const [key, column] of Object.entries(table)) {
    if (!ArrayBuffer.isView(column)) continue;
    const list = column as unknown as Float32Array;
    const wide = list.length / table.count;
    const kept = keep.flatMap((r) => [...list.subarray(r * wide, (r + 1) * wide)]);
    out[key] = (list.constructor as typeof Float32Array).from(kept);
  }
  return out as T;
}

/** The same land without a mountain hall, a low hill or a cave in it. */
function bare(s: HistorySnapshot): HistorySnapshot {
  const keep = Array.from({ length: s.places.count }, (_, i) => i).filter(
    (i) => !UNDER_KINDS.has(PLACE_KINDS[s.places.kind[i]]),
  );
  const places = rows(s.places, keep);
  places.cave = places.cave.map(() => -1);
  return { ...s, places, caves: rows(s.caves, []) };
}

const BELOW = /^(hall-|deep-road|tenancy-)/;

describe('a land without halls, hills or caves', () => {
  it('has nobody beneath it, and none of what befalls halls', () => {
    const record = simulateHistory(bare(snapshot), { seed: 'bare' });
    expect(checkRecord(record)).toEqual([]);
    expect(record.halls).toEqual([]);
    expect(record.deepRoads).toEqual([]);
    expect(record.tenancies).toEqual([]);
    expect(record.regions.below.culture.year.length).toBe(0);
    expect(record.events.filter((e) => BELOW.test(e.kind))).toEqual([]);
    expect(record.wars.filter((w) => w.over)).toEqual([]);
  }, 120_000);
});

describe('a deep road', () => {
  it('is a way like others until it is closed', () => {
    const land = new Land(snapshot);
    const ground = new WorkedLand(land);
    const a = 0;
    const b = land.count - 1;
    const before = [ground.ways[a].length, ground.ways[b].length];
    ground.by(500, 7).openRoad(3, a, b, 12);
    expect(ground.ways[a].at(-1)).toMatchObject({ to: b, cost: 12, bySea: false, road: 3 });
    expect(ground.ways[b].at(-1)).toMatchObject({ to: a, cost: 12, road: 3 });
    ground.by(600, 9).closeRoad(3);
    expect([ground.ways[a].length, ground.ways[b].length]).toEqual(before);
    expect(ground.changes.map((c) => [c.year, c.event, c.work, c.road])).toEqual([
      [500, 7, -1, 3],
      [600, 9, -1, 3],
    ]);
  });
});

describe('halls in histories of seed 1983', () => {
  const records = ['halls-1', 'halls-2'].map((seed) => simulateHistory(snapshot, { seed }));
  const each = (f: (r: HistoryRecord) => void): void => records.forEach(f);
  const falls = (r: HistoryRecord): [number, HallFall][] =>
    r.halls.flatMap((h) => h.falls.map((f): [number, HallFall] => [h.settlement, f]));

  it('break no rule', () => {
    each((r) => expect(checkRecord(r)).toEqual([]));
  });

  it('stand, fall, are held by something and are lived in again', () => {
    each((r) => {
      const s = statsOf(r, snapshot);
      expect(s.under.hall.settlements).toBeGreaterThan(5);
      expect(falls(r).length).toBeGreaterThan(2);
      expect(falls(r).some(([, f]) => f.holders.length > 0)).toBe(true);
    });
    expect(new Set(records.flatMap((r) => falls(r).map(([, f]) => f.cause))).size).toBeGreaterThan(3); // prettier-ignore
  });

  it('fall for one plain cause of their own time', () => {
    each((r) => {
      for (const [, f] of falls(r)) {
        const { because, text } = r.events[f.event];
        expect(because).toHaveLength(1);
        const [cause] = because;
        if (!('event' in cause)) throw new Error(`"${text}" has no event for a cause`);
        expect(f.year - r.events[cause.event].year).toBeLessThanOrEqual(125);
        const kinds = {
          water: 'hall-warned',
          collapse: 'hall-warned',
          greed: 'hall-warned',
          vein: 'hall-warned',
          siege: 'settlement-sacked',
          plague: 'plague',
        };
        expect(r.events[cause.event].kind).toBe(kinds[f.cause]);
      }
    });
  });

  it('are handed to the world’s builder floor by floor', () => {
    each((r) => {
      const { dungeons, deepRoads, settlements } = settlementPlan(r, snapshot);
      const lie = r.halls.filter((h) => h.falls.length > 0 && h.falls.at(-1)!.again < 0);
      expect(dungeons.map((d) => d.settlement)).toEqual(lie.map((h) => h.settlement));
      const standing = new Set(settlements.map((s) => s.id));
      for (const d of dungeons) {
        expect(standing.has(d.settlement)).toBe(false);
        expect(d.floors).toHaveLength(d.levels);
        expect(d.gates[0].kind).toBe('gate');
        expect(d.left.length).toBeGreaterThan(0);
        // Whoever lives there has dry floors to live on, or came before the water did.
        if (d.holder) expect(d.floors[d.holder.levels[0] - 1].state).not.toBe('drowned');
        // The far end of a deep road is walled up where it is.
        const gates = d.gates.filter((g) => g.kind !== 'deep road').map((g) => g.event);
        for (const e of [d.event, ...d.floors.map((f) => f.event), ...gates])
          if (e >= 0) expect(r.events[e].region).toBe(r.settlements[d.settlement].region);
        const { edit } = r.traces[d.trace];
        if (edit.call !== 'addUnderground') throw new Error('its trace is no hall');
        expect(edit.fell).toBe(d.fell);
        expect(edit.holder?.being).toBe(d.holder?.being);
      }
      for (const x of deepRoads) expect(x.ends.every((id) => standing.has(id))).toBe(true);
    });
  });

  it('are starved out only when their stores are gone', () => {
    const sieges = records.flatMap((r) => r.halls.flatMap((h) => h.sieges));
    expect(sieges.length).toBeGreaterThan(5);
    for (const x of sieges) if (x.outcome === 'hunger') expect(x.to - x.from).toBeGreaterThan(1);
  });

  it('are nobody’s home while something holds them', () => {
    each((r) => {
      for (const [id, f] of falls(r))
        for (const x of f.holders) {
          const until = x.to < 0 ? r.endYear : x.to - 1;
          for (let year = x.from; year <= until; year += 10)
            expect(settlementStateAt(r.settlements[id], year)).toBe('ruined');
        }
    });
  });

  it('tell the whole story of a fallen hall to whoever asks for it', () => {
    each((r) => {
      const c = new Chronicle(r);
      for (const h of r.halls) {
        const told = new Set(c.of(`settlement/${h.settlement}`).map((e) => e.id));
        for (const f of h.falls) {
          for (const e of [f.event, ...f.signs]) expect(told.has(e)).toBe(true);
          for (const x of f.holders)
            for (const e of [x.event, ...x.tries, ...(x.end < 0 ? [] : [x.end])])
              expect(told.has(e)).toBe(true);
        }
      }
    });
  });

  it('are missed where a record is changed by hand', () => {
    const r = structuredClone(records[0]);
    const h = r.halls.find((x) => x.falls.length > 0)!;
    h.floors.push({ year: r.endYear, event: h.falls[0].event, level: 99, state: 'drowned' });
    h.falls[0].again = h.falls[0].year - 1;
    const wrong = checkRecord(r).join('\n');
    expect(wrong).toMatch(/has no floor 99/);
    expect(wrong).toMatch(/falls twice|lived in again/);
  });
});

describe('what is told of halls, terms and works, against what the record holds', () => {
  const record = simulateHistory(snapshot, { seed: 'below-2' });
  /** What `checkRecord` says once a record has been changed by hand. */
  const after = (change: (r: HistoryRecord) => void): string => {
    const r = structuredClone(record);
    change(r);
    return checkRecord(r, 1e5).join('\n');
  };

  it('agrees in a record nobody touched', () => {
    expect(checkRecord(record)).toEqual([]);
  });

  it('misses people counted twice, and a gate that is broken in words only', () => {
    expect(
      after((r) => {
        const h = r.halls.find((x) => x.falls.length > 0)!;
        h.falls[0].fled += r.settlements[h.settlement].peak;
      }),
    ).toMatch(/never had more than/);
    expect(
      after((r) => {
        for (const h of r.halls) h.gates[0].states = h.gates[0].states.filter((x) => x.state !== 'broken'); // prettier-ignore
      }),
    ).toMatch(/is plundered in \d+ and its gate is open/);
  });

  it('misses a treasury that has moved, and a floor that was lost before', () => {
    expect(
      after((r) => {
        for (const f of r.halls.flatMap((h) => h.falls))
          for (const x of f.left) x.level = x.level === 1 ? 2 : x.level - 1;
      }),
    ).toMatch(/cut its treasury on floor/);
  });

  it('misses two terms over one district, and terms ended from elsewhere', () => {
    const long = record.tenancies.find((t) => t.to < 0)!;
    const { region } = long.regions.find((x) => x.to < 0)!;
    expect(after((r) => r.tenancies[long.id].regions.push({ region, from: r.endYear - 1, to: -1, end: -1 }))).toMatch(/has terms \d+ and \d+ at once/); // prettier-ignore
    expect(
      after((r) => {
        const t = r.tenancies.find((x) => x.end >= 0)!;
        t.end = t.event;
      }),
    ).toMatch(/ends by the event that began it/);
  });

  it('misses a deep road dug by nobody, and a plan of other towns', () => {
    expect(record.deepRoads.length).toBeGreaterThan(0);
    expect(after((r) => (r.deepRoads[0].begun = 1))).toMatch(/deep road 0 is begun in 1 /);
    expect(after((r) => (r.traces.find((t) => t.kind === 'hall')!.stone = 'cheese'))).toMatch(/is of cheese/); // prettier-ignore
  });

  it('misses a lost work that stands', () => {
    expect(
      after((r) => {
        const w = r.works.find((x) => x.fate === 'failed' && x.trace >= 0)!;
        r.traces[w.trace].state = 'standing';
      }),
    ).toMatch(/was lost in \d+ and stands/);
  });
});

describe('those beneath the fields of others', () => {
  const record = simulateHistory(snapshot, { seed: 'below-1' });

  it('are many of the folk of the banks', () => {
    const { below } = statsOf(record, snapshot);
    expect(below.bank).toBeGreaterThan(0.06);
    expect(below.districts).toBeGreaterThan(40);
  });

  it('agree with a lord of another kind, and part for a reason', () => {
    expect(record.tenancies.length).toBeGreaterThan(20);
    for (const t of record.tenancies) {
      const e = record.events[t.event];
      expect(e.text).toContain(t.pays);
      expect(record.cultures[record.realms[t.realm].culture].people).not.toBe(
        record.cultures[t.culture].people,
      );
      if (['doors shut', 'driven out', 'gone over'].includes(t.how)) {
        const end = record.events[t.end];
        expect(end.kind).toBe('tenancy-ends');
        expect(end.because.length).toBeGreaterThan(1);
      }
    }
    expect(new Set(record.tenancies.map((t) => t.pays)).size).toBeGreaterThan(4);
  });
});
