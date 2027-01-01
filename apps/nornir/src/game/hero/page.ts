/** A page of the hero's log book in words (WP-3.39): an evening's, or that of all of them. */
import { coinWords } from '../finds/goods';
import { foeKind, isFoeKind } from '../foes';
import { BEASTS, isBeast } from '../wolves';
import { altogether } from './log';
import type { Evening, LogPart } from './log';

export interface LogPage {
  title: string;
  rows: { what: string; said: string }[];
}

const minutes = (s: number): string => {
  const min = Math.round(s / 60);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
};
const some = (words: readonly string[], none: string): string =>
  words.length ? words.join(', ') : none;
/** The same thing said twice is said once, with how often. */
const told = (all: readonly string[]): string[] =>
  [...new Set(all)].map((w) => {
    const n = all.filter((x) => x === w).length;
    return n > 1 ? `${w} (${n} times)` : w;
  });

function kills(of: Evening['kills']): string {
  const named = Object.entries(of)
    .sort((a, b) => b[1] - a[1])
    .map(([kind, n]) => {
      if (isBeast(kind))
        return `${n} ${n === 1 ? BEASTS[kind].name.toLowerCase() : BEASTS[kind].plural}`;
      if (!isFoeKind(kind)) return `${n} ${kind}`;
      const { singular, plural } = foeKind(kind).name;
      return `${n} ${n === 1 ? singular : plural}`;
    });
  return some(named, 'none');
}

export function pageOf(e: Evening, title: string): LogPage {
  const { spent, hardest } = e;
  const all = spent.fighting + spent.walking + spent.still;
  const levels = Object.entries(e.levels).map(([l, s]) => `${minutes(s)} at level ${l}`);
  return {
    title,
    rows: [
      { what: 'Played', said: [minutes(all), ...(levels.length > 1 ? levels : [])].join(', ') },
      {
        what: 'Spent',
        said: `${minutes(spent.fighting)} fighting, ${minutes(spent.walking)} on the way, ${minutes(spent.still)} standing still`,
      },
      { what: 'Longest without a fight', said: minutes(e.longest) },
      { what: 'Felled', said: kills(e.kills) },
      ...(hardest
        ? [
            {
              what: 'Hardest foe',
              said: `${hardest.name} of level ${hardest.level}, at level ${hardest.own}`,
            },
          ]
        : []),
      { what: 'Fell', said: e.falls.length ? `before ${some(told(e.falls), '')}` : 'never' },
      { what: 'Places found', said: some(e.places, 'none') },
      ...(e.deeds.length ? [{ what: 'Deeds', said: some(e.deeds, '') }] : []),
      { what: 'Gear found', said: some(e.gear, 'none') },
      { what: 'Coins', said: coinWords(e.coins) },
    ],
  };
}

/** The book's first pages: the latest evening, and all of them where there are more. */
export function pagesOf({ evenings }: LogPart): LogPage[] {
  const last = evenings.at(-1);
  if (!last) return [];
  const day = new Date(last.began * 1000).toISOString().slice(0, 10);
  const all = evenings.length > 1 ? altogether(evenings) : null;
  return [
    pageOf(last, `The evening of ${day}`),
    ...(all ? [pageOf(all, `All ${evenings.length} evenings`)] : []),
  ];
}
