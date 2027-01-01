/**
 * The hero's log book (WP-3.39, P-097; after Warhammer Online's Tome of Knowledge): what it did, evening by
 * evening. An evening is one stretch of play; a pause of some hours ends it. The record keeps what was
 * counted, and the pages (`page.ts`) say it in words.
 */
export const LOG_VERSION = 1;

/** A pause this long ends an evening (s, by the clock on the wall). */
export const PAUSE = 4 * 3600;

/** What the hero is at in a moment. */
export const DOINGS = ['fighting', 'walking', 'still'] as const;
export type Doing = (typeof DOINGS)[number];

export interface Foe {
  name: string;
  level: number;
  /** The hero's own level then. */
  own: number;
}

export interface Evening {
  /** When it began and was last kept: seconds since the Unix epoch. */
  began: number;
  last: number;
  /** Seconds of each. */
  spent: Record<Doing, number>;
  /** Seconds of play at each level. */
  levels: Record<string, number>;
  /** The longest time without a fight (s). */
  longest: number;
  /** How many fell, by the kind's id. */
  kills: Record<string, number>;
  /** The one that was highest over the hero, and fell. */
  hardest?: Foe;
  /** Before whom it fell itself. */
  falls: string[];
  /** The places it found, and the leaders it felled first. */
  places: string[];
  deeds: string[];
  /** The gear it found, by name. */
  gear: string[];
  coins: number;
}

export interface LogPart {
  v: 1;
  evenings: readonly Evening[];
}

const opened = (at: number): Evening => ({
  began: at,
  last: at,
  spent: { fighting: 0, walking: 0, still: 0 },
  levels: {},
  longest: 0,
  kills: {},
  falls: [],
  places: [],
  deeds: [],
  gear: [],
  coins: 0,
});

export class LogBook {
  private before: readonly Evening[] = [];
  private now: Evening | null = null;
  /** Seconds since the last fight. */
  private quiet = 0;

  /** `clock` is the one on the wall (s). */
  constructor(private readonly clock: () => number) {}

  /** Goes on from what a hero's book has: with the same evening if it was not long ago. */
  begin(from?: LogPart): void {
    const all = from?.evenings ?? [];
    const last = all.at(-1);
    const on = last && this.clock() - last.last < PAUSE;
    this.before = on ? all.slice(0, -1) : all;
    this.now = on ? structuredClone(last) : null;
    this.quiet = 0;
  }

  /** The evening that is now; opened by the first thing that happens in it. */
  private get evening(): Evening {
    const at = this.clock();
    if (this.now && at - this.now.last >= PAUSE) {
      this.before = [...this.before, this.now];
      this.now = null;
    }
    this.now ??= opened(at);
    this.now.last = at;
    return this.now;
  }

  get part(): LogPart {
    return {
      v: LOG_VERSION,
      evenings: this.now ? [...this.before, structuredClone(this.now)] : this.before,
    };
  }

  /** A stretch of play has passed (s). */
  pass(dt: number, doing: Doing, level: number): void {
    const e = this.evening;
    e.spent[doing] += dt;
    e.levels[level] = (e.levels[level] ?? 0) + dt;
    this.quiet = doing === 'fighting' ? 0 : this.quiet + dt;
    e.longest = Math.max(e.longest, this.quiet);
  }

  felled(kind: string, foe: Foe): void {
    const e = this.evening;
    e.kills[kind] = (e.kills[kind] ?? 0) + 1;
    const over = ({ level, own }: Foe) => level - own;
    const was = e.hardest;
    if (!was || over(foe) > over(was) || (over(foe) === over(was) && foe.level > was.level))
      e.hardest = { ...foe };
  }

  fell(before: string): void {
    this.evening.falls.push(before);
  }

  found(place: string): void {
    this.evening.places.push(place);
  }

  did(deed: string): void {
    this.evening.deeds.push(deed);
  }

  took(coins: number, gear: readonly string[]): void {
    const e = this.evening;
    e.coins += coins;
    e.gear.push(...gear);
  }
}

/** All of the evenings as one. */
export function altogether(evenings: readonly Evening[]): Evening | null {
  if (evenings.length === 0) return null;
  const sum = structuredClone(evenings[0]);
  for (const e of evenings.slice(1)) {
    sum.last = e.last;
    for (const d of DOINGS) sum.spent[d] += e.spent[d];
    for (const key of ['levels', 'kills'] as const)
      for (const [k, n] of Object.entries(e[key])) sum[key][k] = (sum[key][k] ?? 0) + n;
    sum.longest = Math.max(sum.longest, e.longest);
    const over = (f?: Foe) => (f ? f.level - f.own : -Infinity);
    if (over(e.hardest) > over(sum.hardest)) sum.hardest = { ...e.hardest! };
    for (const key of ['falls', 'places', 'deeds', 'gear'] as const) sum[key].push(...e[key]);
    sum.coins += e.coins;
  }
  return sum;
}

const isObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
const num = (x: unknown): number =>
  typeof x === 'number' && Number.isFinite(x) ? Math.max(0, x) : 0;
const words = (x: unknown): string[] =>
  Array.isArray(x) ? x.filter((w): w is string => typeof w === 'string') : [];
const counts = (x: unknown): Record<string, number> =>
  Object.fromEntries(Object.entries(isObject(x) ? x : {}).map(([k, n]) => [k, num(n)]));

export function readLog(raw: Record<string, unknown>): LogPart | null {
  if (raw.v !== 1 || !Array.isArray(raw.evenings)) return null;
  const evenings = raw.evenings.filter(isObject).map((e): Evening => {
    const spent = counts(e.spent);
    const h = e.hardest;
    return {
      began: num(e.began),
      last: num(e.last),
      spent: {
        fighting: spent.fighting ?? 0,
        walking: spent.walking ?? 0,
        still: spent.still ?? 0,
      },
      levels: counts(e.levels),
      longest: num(e.longest),
      kills: counts(e.kills),
      ...(isObject(h) && typeof h.name === 'string'
        ? { hardest: { name: h.name, level: num(h.level), own: num(h.own) } }
        : {}),
      falls: words(e.falls),
      places: words(e.places),
      deeds: words(e.deeds),
      gear: words(e.gear),
      coins: num(e.coins),
    };
  });
  return { v: LOG_VERSION, evenings };
}
