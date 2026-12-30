import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { GreatWork, HistoryRecord } from '../src/history';
import {
  causeText,
  checkRecord,
  Chronicle,
  decodeSnapshot,
  plain,
  settlementPlan,
  simulateHistory,
  WORK_KINDS,
} from '../src/history';
import { Land } from '../src/history/sim/land';
import { DAM_MOST, workSites } from '../src/history/sim/workSites';

const snapshot = decodeSnapshot(
  readFileSync(join(import.meta.dirname, '../assets/history/snapshot-1983.json'), 'utf8'),
);

describe('where the land would bear a work', () => {
  const sites = workSites(new Land(snapshot));

  it('plans no dam higher than the engine holds', () => {
    expect(sites.dams.length).toBeGreaterThan(20);
    for (const d of sites.dams) expect(d.height).toBeLessThanOrEqual(DAM_MOST);
  });

  it('knows each neck by its two waters', () => {
    expect(sites.necks).toHaveLength(snapshot.necks.count);
    for (const n of sites.necks) {
      expect(n.regions.length).toBeGreaterThan(0);
      expect(n.length).toBeGreaterThan(0);
      expect(n.coasts[0].length).toBeGreaterThan(0);
      expect(n.coasts[1].length).toBeGreaterThan(0);
    }
  });

  it('copes with a land that has none', () => {
    const { necks, dams } = snapshot;
    const none = <T extends object>(x: T): T =>
      Object.fromEntries(
        Object.entries(x).map(([k, v]) => [
          k,
          typeof v === 'number' ? 0 : (v as Int16Array).slice(0, 0),
        ]),
      ) as T;
    const bare = workSites(new Land({ ...snapshot, necks: none(necks), dams: none(dams) }));
    expect(bare.necks).toEqual([]);
    expect(bare.dams).toEqual([]);
  });
});

/** One with every kind of work, whose canals and causeways brought trade and war. */
const SEED = '1';

describe('the great works of a history', () => {
  let record: HistoryRecord;
  let chronicle: Chronicle;
  beforeAll(() => {
    record = simulateHistory(snapshot, { seed: SEED });
    chronicle = new Chronicle(record);
  }, 120_000);
  const said = (w: GreatWork): string =>
    chronicle
      .of(`work/${w.id}`)
      .map((e) => plain(record, e.text, e.year))
      .join('\n');

  it('are sound', () => {
    expect(checkRecord(record)).toEqual([]);
    expect(new Set(record.works.map((w) => w.kind)).size).toBeGreaterThanOrEqual(5);
    for (const w of record.works) expect(WORK_KINDS).toContain(w.kind);
  });

  it('say who, why and at what price', () => {
    for (const w of record.works) {
      const e = record.events[w.begunEvent];
      expect(e.who[0]).toEqual({ role: 'builder', ref: `person/${w.builders[0].person}` });
      const why = e.because.map((c) => plain(record, causeText(record, c), e.year));
      expect(why.length).toBeGreaterThan(0);
      for (const x of [...why, said(w)]) expect(x).not.toMatch(/undefined|NaN|\{|\?/);
      // A reason of a thousand years ago is none.
      const youngest = Math.max(...e.because.map((c) => ('event' in c ? record.events[c.event].year : -1))); // prettier-ignore
      expect(e.year - youngest).toBeLessThanOrEqual(120);
    }
  });

  it('open a way that something later follows', () => {
    const ways = record.works.filter(
      (w) => w.finished >= 0 && (w.kind === 'canal' || w.kind === 'causeway'),
    );
    const led = ways.flatMap((w) => record.events[w.finishedEvent].led);
    expect(led.some((e) => ['trade', 'plague', 'battle', 'conquest', 'settlement-founded', 'war-begins', 'settlement-grows'].includes(record.events[e].kind))).toBe(true); // prettier-ignore
  });

  it('reach the plan with what they ask of the ground', () => {
    const plan = settlementPlan(record, snapshot);
    const shown = record.works.filter((w) => !record.works.some((x) => x.after === w.id));
    expect(plan.works.map((w) => w.work)).toEqual(shown.map((w) => w.id));
    for (const w of plan.works) {
      expect(record.traces[w.trace].name).toBe(record.works[w.work].name);
      if (w.fate === 'standing') expect(w.built).toBe(1);
      if (w.kind === 'dam') expect(w.height).toBeLessThanOrEqual(DAM_MOST);
    }
  });

  // Each of these spoils the record in one way, and the check must see it.
  const spoiled = (change: (r: HistoryRecord) => void): string[] => {
    const copy = structuredClone(record);
    change(copy);
    return checkRecord(copy);
  };
  const first = (r: HistoryRecord, fits: (w: GreatWork) => boolean): GreatWork => {
    const w = r.works.find(fits);
    if (!w) throw new Error('no such work in this history');
    return w;
  };
  it.each<[string, (r: HistoryRecord) => void]>([
    ['a dam past the limit', (r) => (first(r, (w) => w.kind === 'dam').height = 61)],
    ['a work done without its labor', (r) => (first(r, (w) => w.finished >= 0).done -= 10)],
    ['a change nobody logged', (r) => r.regions.changes.splice(r.regions.changes.findIndex((c) => c.what === 'capacity'), 1)], // prettier-ignore
    ['a capacity that comes from nowhere', (r) => (r.regions.capacityNow[100] += 50)],
    [
      'a way of a lost work left open',
      (r) => {
        const w = first(
          r,
          (x) => x.fate === 'failed' && (x.kind === 'canal' || x.kind === 'causeway'),
        );
        r.regions.changes = r.regions.changes.filter((c) => !(c.work === w.id && c.event === w.endedEvent && c.what === 'way')); // prettier-ignore
      },
    ],
    ['a work on the land of another', (r) => (first(r, (w) => w.fate === 'standing').regions = [0, 1, 2])], // prettier-ignore
    [
      'a reason that is no event',
      (r) => {
        const e = r.events[r.works[0].begunEvent];
        e.because = e.because.filter((c) => 'fact' in c);
      },
    ],
  ])(
    'would not pass with %s',
    (_, change) => {
      expect(spoiled(change)).not.toEqual([]);
    },
    60_000,
  );
});
