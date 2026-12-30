import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkRecord, decodeSnapshot, livesOf, simulateHistory } from '../src/history';
import { eventLine, segments } from '../src/history/chronicle/prose';
import { DOOMS, SAVED, TALES } from '../src/history/sim/tales';

const snapshot = decodeSnapshot(
  readFileSync(join(import.meta.dirname, '../assets/history/snapshot-1983.json'), 'utf8'),
);
const record = simulateHistory(snapshot);
const { events } = record;

describe('the lives of towns (WP-3.17)', () => {
  const lives = livesOf(record, snapshot.source.radius);

  it('give every town something to tell, and its end a trail', () => {
    expect(lives.events.median).toBeGreaterThanOrEqual(6);
    expect(lives.events.most).toBeGreaterThanOrEqual(4);
    expect(lives.trails).toBeGreaterThanOrEqual(0.5);
    expect(lives.violent).toBeGreaterThanOrEqual(1 / 6);
  });

  it('are seldom told twice in the same words', () => {
    expect(lives.sayings.median).toBeGreaterThanOrEqual(80);
    expect(lives.sayings.most).toBeGreaterThanOrEqual(70);
  });

  it('leave no blank unfilled and no choice open', () => {
    const texts = events.flatMap((e) => [
      e.text,
      ...e.because.map((c) => ('fact' in c ? c.fact : c.how)),
    ]);
    const unfinished = texts.filter((t) => /undefined|NaN|\{[a-z]+\}|[[\]|#]/.test(t));
    expect(unfinished.slice(0, 5)).toEqual([]);
  });

  it('begin every sentence with a capital, whatever name it begins with', () => {
    const small = events.map((e) => eventLine(record, e)).filter((x) => !/^-?\d+: [^a-z]/.test(x));
    expect(small.slice(0, 5)).toEqual([]);
  });

  it('follow from tales that there are', () => {
    const keys = new Set(TALES.map((t) => t.key));
    expect(keys.size).toBe(TALES.length);
    const known = new Set([...keys, ...Object.keys(DOOMS), ...Object.keys(SAVED)]);
    for (const t of TALES)
      for (const after of Object.keys(t.after ?? {})) expect([...known], t.key).toContain(after);
  });
});

describe('treasures and riddles (WP-3.17)', () => {
  it('are sound, by the record’s own checks', () => {
    expect(checkRecord(record).filter((x) => /treasure|riddle/.test(x))).toEqual([]);
  });

  it('are found out when they are not', () => {
    const t = record.treasures.find((x) => x.places.length > 1)!;
    const r = record.riddles.find((x) => x.clues.length > 1)!;
    const broken = {
      ...record,
      treasures: record.treasures.map((x) =>
        x === t ? { ...x, places: [...x.places].reverse() } : x,
      ),
      riddles: record.riddles.map((x) => (x === r ? { ...x, clues: [...x.clues].reverse() } : x)),
    };
    const said = checkRecord(broken).join('\n');
    expect(said).toContain(`treasure ${t.id} (${t.kind})`);
    expect(said).toContain(`riddle ${r.id} (${r.kind})`);
  });

  it('are of every kind, and some of each are still open', () => {
    const kinds = new Set(record.riddles.map((r) => r.kind));
    expect([...kinds].sort()).toEqual(['copy', 'death', 'empty town', 'heir', 'treasure']);
    expect(record.riddles.some((r) => r.solved < 0)).toBe(true);
    expect(record.riddles.some((r) => r.solved >= 0)).toBe(true);
    const states = new Set(record.treasures.map((t) => t.places[t.places.length - 1].state));
    expect(states.has('kept') && states.has('lost')).toBe(true);
  });

  it('give nothing away: no clue names the place where a treasure lies hidden', () => {
    for (const r of record.riddles.filter((x) => x.kind === 'treasure')) {
      const clues = r.clues.map((c) => events[c].text);
      expect(clues).not.toContain(r.answer);
    }
  });

  it('can be read: every name in a question and its answer is a name', () => {
    for (const r of record.riddles)
      for (const text of [r.question, r.answer])
        for (const s of segments(record, text, record.endYear))
          if (typeof s !== 'string') expect(s.text, text).not.toBe('?');
  });
});

describe('country houses (WP-3.13)', () => {
  const villas = record.traces.filter((t) => t.kind === 'villa');

  it('were built by empires within a day’s ride of their capital', () => {
    expect(villas.length).toBeGreaterThan(50);
    expect(livesOf(record, snapshot.source.radius).villas.near).toBeGreaterThanOrEqual(0.9);
  });

  it('were left when the empire fell, if not before', () => {
    for (const t of villas) {
      const { died } = record.realms[t.realm];
      if (died >= 0) expect(t.left).toBeLessThanOrEqual(died);
    }
  });
});
