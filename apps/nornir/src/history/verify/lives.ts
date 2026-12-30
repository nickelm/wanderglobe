/**
 * What WP-3.17 and WP-3.13 ask of a history, in figures: how much each town has to tell, how far
 * back the end of each ruin can be traced, how many ended in violence, how near the villas of an
 * empire lie to its capital, and how seldom two events in a row are told in the same words.
 */
import { lastAt } from '../record/timeline';
import type { HistoryEvent, HistoryRecord } from '../record/types';
import { apartKm } from '../sim/spots';
import { quantile } from './stats';

export interface Lives {
  /** Events of its own a settlement has: the median, and what nine of ten have. */
  events: { median: number; most: number };
  /** Share of all ruins whose end can be traced back three steps, cause by cause. */
  trails: number;
  /** Share of all ruins that an army made. */
  violent: number;
  /** Share of the villas within a day's ride of the capital their empire had then, and how many there are. */
  villas: { near: number; count: number };
  /** Different sentences, names and numbers aside, in a hundred events in a row: the median, and what nine of ten have. */
  sayings: { median: number; most: number };
}

/** A day's ride (km). */
const RIDE = 45;
const STEPS = 3;

/** A sentence without its names and numbers. */
const bare = (text: string): string =>
  text.replace(/\{([a-z]+)\/\d+\}/g, '<$1>').replace(/\d[\d,]*/g, '#');

export function livesOf(record: HistoryRecord, radius: number): Lives {
  const { events, settlements, traces, realms } = record;
  const rising = (a: number, b: number): number => a - b;
  const own = settlements.map((s) => new Set(s.events).size).sort(rising);
  // A ruler's coming to the throne explains who, not why, and is no step.
  const depth = new Int32Array(events.length);
  for (const e of events)
    for (const c of e.because)
      if ('event' in c)
        depth[e.id] = Math.max(
          depth[e.id],
          depth[c.event] + (events[c.event].kind === 'accession' ? 0 : 1),
        );
  const ruins = traces.filter((t) => t.kind === 'ruin');
  const share = (n: number, of: number): number => (of === 0 ? 1 : n / of);
  const byArms = (e: HistoryEvent): boolean =>
    e.kind === 'settlement-sacked' ||
    (e.kind === 'hall-falls' &&
      e.because.some((c) => 'event' in c && events[c.event].kind === 'siege'));
  const villas = traces.filter((t) => t.kind === 'villa');
  const near = villas.filter((t) => {
    const seat = lastAt(realms[t.realm].capitals, t.made);
    return seat && apartKm(settlements[seat.settlement].dir, t.dir, radius) <= RIDE;
  });
  // The first few thousand events are the peoples settling, all much alike in any world.
  const said: number[] = [];
  for (let i = 3000; i + 100 <= events.length; i += 100)
    said.push(new Set(events.slice(i, i + 100).map((e) => bare(e.text))).size);
  said.sort(rising);
  return {
    events: { median: quantile(own, 0.5), most: quantile(own, 0.1) },
    trails: share(ruins.filter((t) => depth[t.cause] >= STEPS).length, ruins.length),
    violent: share(ruins.filter((t) => byArms(events[t.cause])).length, ruins.length),
    villas: { near: share(near.length, villas.length), count: villas.length },
    sayings: { median: quantile(said, 0.5), most: quantile(said, 0.1) },
  };
}
