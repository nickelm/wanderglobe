/**
 * The seven checks of P-027's package 1 (section 14), each a run of commands under a `Judge`. The
 * soak tool runs them at the numbers the proposal gives on real regions; the unit tests run them on
 * the made-up one, and on populations with a planted fault, which each must catch (`faults.ts`).
 */
import { rng } from '@nickelm/wanderglobe/core';
import type { Rng } from '@nickelm/wanderglobe/core';
import {
  ACTIVITIES,
  BANDS,
  bandOf,
  CLASS_COUNT,
  CLASSES_OF,
  ORDERS,
  Population,
  POPULATION,
  RECORD_BYTES,
} from '../../src/game/population';
import type { HeroView, Options, PopulationSave, Query, Region, Result, TickReport } from '../../src/game/population'; // prettier-ignore
import { Judge } from './judge';

export interface Setting {
  region: Region;
  side?: number;
  tickHours?: number;
  magic?: Options['magic'];
  /** The class under test; `Population` itself but for planted faults. */
  Kind?: typeof Population;
}
export interface Verdict {
  /** Empty when the check passes. */
  wrong: string[];
  /** What was measured, in words. */
  found: string;
}

const optionsOf = (s: Setting): Options => ({
  side: s.side ?? 0,
  tickHours: s.tickHours,
  magic: s.magic,
});
export const begin = (s: Setting): Population => new (s.Kind ?? Population)(s.region, optionsOf(s));
const again = (s: Setting, saved: PopulationSave): Population =>
  new (s.Kind ?? Population)(s.region, saved, saved);
export const good = (r: Result): Extract<Result, { ok: true }> => {
  if (!r.ok) throw new Error(`refused: ${r.why}`);
  return r;
};

/** Raises the gate by the player's own hand: a new hero, played up to a level and left at the start. */
export function reachLevel(j: Judge, level: number, follow = false): void {
  good(j.apply({ do: 'create', role: 'tank' }));
  if (level > 1) good(j.apply({ do: 'gain', levels: level - 1 }));
  good(j.apply({ do: 'leave', order: 'adventure', follow }));
}

export function anyQuery(r: Rng, j: Judge): Query {
  const q: Query = {};
  if (r.chance(0.5)) {
    const low = 1 + r.int(50);
    q.levels = [low, Math.min(50, low + r.int(15))];
  }
  if (r.chance(0.3)) q.classes = CLASSES_OF.filter(() => r.chance(0.4));
  if (r.chance(0.2)) q.activities = ACTIVITIES.filter(() => r.chance(0.4));
  if (r.chance(0.2)) q.flag = r.int(j.flags.length);
  if (r.chance(0.1)) q.cells = j.p.region.cells.map((_, i) => i).filter(() => r.chance(0.2));
  if (r.chance(0.2)) q.limit = r.int(60);
  if (r.chance(0.03)) q.name = r.pick(['a', 'en', 'or']);
  return q;
}

const pick = <T>(r: Rng, set: ReadonlySet<T>): T | undefined =>
  set.size === 0 ? undefined : [...set][r.int(set.size)];

/**
 * Plays a hero at hand, takes them some way and leaves them: how a flag is planted. `travel` lets time
 * pass on the road.
 */
export function plantFlag(r: Rng, j: Judge, travel: number): void {
  const hero = r.chance(0.5) ? pick(r, j.roll) : pick(r, j.followed);
  if (!hero || !j.apply({ do: 'play', hero }).ok) return;
  if (r.chance(0.3)) j.apply({ do: 'gain', levels: 1 + r.int(3) });
  for (let k = 0; k < travel; k++) {
    const { ways } = j.p.region.cells[j.p.hero(hero)!.cell];
    j.apply({ do: 'travel', to: r.pick(ways).to });
    good(j.apply({ do: 'pass', hours: 8 }));
  }
  const follow = r.chance(0.5);
  good(j.apply({ do: 'leave', order: follow ? r.pick(ORDERS) : 'adventure', follow }));
}

/** The first difference between two results, as JSON. */
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** 1. The same state and query give the same heroes in the same order, over and over and after a reload. */
export function determinism(s: Setting, times = 1000): Verdict {
  const wrong: string[] = [];
  const r = rng(s.region.seed, 'judge/determinism');
  const j = new Judge(begin(s));
  reachLevel(j, 25);
  for (let d = 0; d < 12; d++) {
    j.apply({ do: 'search', query: anyQuery(r, j) });
    const hero = pick(r, j.roll);
    if (hero) j.apply({ do: 'follow', hero });
    plantFlag(r, j, 1);
    j.apply({ do: 'pass', hours: 5 + r.int(20) });
  }
  const from = j.p.save();
  // A save is plain data: it must live through a copy as a database makes it.
  const copy = structuredClone(from);
  const queries: Query[] = [
    {},
    { levels: [8, 22] },
    { activities: ['resting', 'hunting'], levels: [1, 40] },
    { classes: ['priest', 'mage'], limit: 40 },
  ];
  const first = queries.map((query) => again(s, from).apply({ do: 'search', query }));
  if (!first.every((x) => x.ok && x.heroes!.length > 0)) wrong.push('a query found nobody');
  // In one going game: the same question within the hour, after the roll was closed.
  const going = queries.map((query) => {
    const p = again(s, from);
    p.apply({ do: 'search', query });
    return p;
  });
  for (let k = 0; k < times && wrong.length < 5; k++) {
    const q = k % queries.length;
    const query = queries[q];
    if (!same(again(s, copy).apply({ do: 'search', query }), first[q]))
      wrong.push(`repeat ${k}: another answer after a reload`);
    going[q].apply({ do: 'close' });
    if (!same(going[q].apply({ do: 'search', query }), first[q]))
      wrong.push(`repeat ${k}: another answer in the same hour`);
  }
  // And the game that was saved goes on as the reloaded one does, which is reloaded again and again.
  const a = j.p;
  const b = again(s, copy);
  const orders = rng(s.region.seed, 'judge/after');
  let c = b;
  for (let k = 0; k < 40 && wrong.length < 5; k++) {
    const query: Query =
      k < queries.length ? queries[k] : { levels: [1 + orders.int(10), 20 + orders.int(20)] };
    const hours = 1 + orders.int(24);
    if (!same(a.apply({ do: 'search', query }), c.apply({ do: 'search', query })))
      wrong.push(`step ${k}: a reloaded game answers otherwise`);
    if (!same(a.apply({ do: 'pass', hours }), c.apply({ do: 'pass', hours })))
      wrong.push(`step ${k}: a reloaded game goes on otherwise`);
    if (!same(a.spells(), c.spells())) wrong.push(`step ${k}: a reloaded game has other spells`);
    if (k % 10 === 9) c = again(s, structuredClone(c.save()));
  }
  return {
    wrong,
    found: `${times} repeats of ${queries.length} queries, reloaded and going; 40 steps after`,
  };
}

/** 2. A long random game keeps its accounts, and a narrow search returns all there are and no more. */
export function accounting(s: Setting, commands = 100_000): Verdict {
  const r = rng(s.region.seed, 'judge/accounting');
  const j = new Judge(begin(s));
  reachLevel(j, 30);
  let threes = 0;
  let narrow = 0;
  while (j.commands < commands) {
    const u = r.nextFloat();
    if (u < 0.22) j.apply({ do: 'search', query: anyQuery(r, j) });
    else if (u < 0.38) j.apply({ do: 'refine', query: anyQuery(r, j) });
    else if (u < 0.5) j.apply({ do: 'close' });
    else if (u < 0.6) {
      // One stratum of one cell, whole: as many as the census has free there.
      j.apply({ do: 'close' });
      const cell = r.int(s.region.cells.length);
      const role = r.int(CLASS_COUNT);
      const band = r.int(bandOf(j.best) + (j.best % 5 === 0 ? 1 : 0));
      const flag = j.flags.findIndex((_, k) => j.p.isWithin(cell, k));
      const levels = [band * 5 + 1, band * 5 + 5] as const;
      const free = j.atHand(cell, j.p.side, role, band);
      const got = j.apply({
        do: 'search',
        query: { cells: [cell], classes: [CLASSES_OF[role]], levels },
      });
      const n = got.ok ? got.heroes!.length : -1;
      const want = flag < 0 ? 0 : Math.min(POPULATION.roll, free);
      if (n !== want)
        j.fault(
          'past capacity',
          `a stratum of ${free} yields ${n}${flag < 0 ? ', out of reach' : ''}`,
        );
      narrow++;
      if (free === 3 && flag >= 0) threes++;
    } else if (u < 0.65) j.apply({ do: 'look', cell: r.int(s.region.cells.length) });
    else if (u < 0.67) j.apply({ do: 'look away' });
    else if (u < 0.75) {
      const hero = pick(r, r.chance(0.7) ? j.roll : j.view);
      if (hero && j.followed.size < 60) j.apply({ do: 'follow', hero });
    } else if (u < 0.83) {
      const hero = pick(r, j.followed);
      if (hero)
        j.apply({ do: j.retiredNow.has(hero) && r.chance(0.5) ? 'unretire' : 'unfollow', hero });
    } else if (u < 0.9) j.apply({ do: 'pass', hours: 1 + r.int(6) });
    else if (u < 0.92) j.apply({ do: 'pass', hours: j.p.tickHours });
    else if (u < 0.95) plantFlag(r, j, r.int(3));
    else j.apply({ do: 'return', flag: r.int(j.flags.length) });
  }
  if (threes === 0) j.fault('past capacity', 'no stratum of three was ever searched');
  return {
    wrong: j.found('accounts', 'past capacity', 'shown twice', 'balance', 'flags', 'spells'),
    found: `${j.commands} commands over ${Math.round(j.hour / 24)} days, ${j.sightings.size} heroes seen, ${narrow} narrow searches, ${threes} of strata of three`,
  };
}

/** Half the sum of differences between two distributions. */
export const apart = (a: readonly number[], b: readonly number[]): number => {
  const [x, y] = [a, b].map((l) => l.reduce((m, n) => m + n, 0));
  return a.reduce((sum, n, i) => sum + Math.abs(n / x - b[i] / y), 0) / 2;
};

export interface Day {
  hour: number;
  /** Per side: total, and by band and by class. */
  total: number[];
  bands: number[][];
  classes: number[][];
  /** Per side, summed over the cells: at each activity at noon. */
  noon: number[][];
  arrivals: number[];
  losses: number[];
  retirements: number[];
}

/**
 * 3. A year of the field: every change accounted for, the total within a tenth of its target, the
 * levels settled, and nothing that grows without end or dies out.
 *
 * *Settled*: the levels of days 246 to 305 and of 306 to 365 differ by no more than two draws of so
 * many people from one distribution would. The mean of 60 days counts as one draw, since a life lasts
 * about as long; half the summed difference of two draws of N has mean Σ√(p(1−p)/(πN)) and a spread
 * below 1/√(2N), and the tolerance is the mean and three times the spread.
 *
 * *No stratum*: over the region, for each side, a band or a class. A single stratum of a cell holds
 * 0.1 people on average here and is empty most of the time by nature; what is asked of the finest
 * strata (side, class, band) is that each is peopled some time in the last 120 days, and that none
 * holds more than five times its share.
 */
export function balance(s: Setting, days = 365): Verdict & { days: Day[] } {
  const { region } = s;
  const p = begin(s);
  const j = new Judge(p);
  const sides = region.sides.length;
  // The target by the judge's own sum: 2% of those who live in the side's cells.
  const target = region.sides.map(
    (_, k) => 0.02 * region.cells.reduce((sum, c) => sum + (c.side === k ? c.people : 0), 0),
  );
  const out: Day[] = [];
  const fine: number[][] = [];
  const read = (t?: TickReport): void => {
    const { free, held, strata } = p.census;
    const zero = (n: number): number[][] => region.sides.map(() => new Array<number>(n).fill(0));
    const day: Day = {
      hour: p.hour,
      total: region.sides.map((_, k) => p.total(k)),
      bands: zero(BANDS),
      classes: zero(CLASS_COUNT),
      noon: zero(ACTIVITIES.length),
      arrivals: t?.arrivals ?? [],
      losses: t?.losses ?? [],
      retirements: t?.retirements ?? [],
    };
    const sum = new Array<number>(strata).fill(0);
    for (let k = 0; k < free.length; k++) {
      const n = free[k] + held[k];
      if (n === 0) continue;
      const stratum = k % strata;
      const side = Math.floor(stratum / (CLASS_COUNT * BANDS));
      day.bands[side][stratum % BANDS] += n;
      day.classes[side][Math.floor(stratum / BANDS) % CLASS_COUNT] += n;
      sum[stratum] += n;
    }
    fine.push(sum);
    out.push(day);
  };
  read();
  if (out[0].bands.some((b) => b.slice(bandOf(POPULATION.startLevel) + 1).some((n) => n > 0)))
    j.fault('start', 'someone is above level 30 when the game begins');
  const perDay = 24 / p.tickHours;
  for (let d = 0; d < days; d++) {
    // At noon, for the activities; then to the end of the day.
    const noon = 12 - (p.hour % 24);
    if (noon > 0) j.apply({ do: 'pass', hours: noon });
    const at = region.sides.map((_, side) => {
      const sum = new Array<number>(ACTIVITIES.length).fill(0);
      for (let c = 0; c < region.cells.length; c++)
        for (let b = 0; b < BANDS; b++) p.activities(c, side, b).forEach((n, k) => (sum[k] += n));
      return sum;
    });
    const r = good(j.apply({ do: 'pass', hours: 24 - (p.hour % 24) }));
    if (perDay === 1 && r.ticks!.length !== 1) j.fault('balance', 'a day without its tick');
    const t = r.ticks!.reduce((a, b) => ({
      ...b,
      arrivals: a.arrivals.map((x, k) => x + b.arrivals[k]),
      losses: a.losses.map((x, k) => x + b.losses[k]),
      retirements: a.retirements.map((x, k) => x + b.retirements[k]),
    }));
    read(t);
    const day = out[out.length - 1];
    day.noon = at;
    day.total.forEach((n, k) => {
      if (Math.abs(n - target[k]) > 0.1 * target[k])
        j.fault('target', `side ${k} has ${n} adventurers on day ${d + 1}, its target is ${Math.round(target[k])}`); // prettier-ignore
    });
  }
  const mean = (from: number, to: number, of: (d: Day) => number[]): number[] => {
    const part = out.slice(from, to).map(of);
    return part[0].map((_, i) => part.reduce((sum, x) => sum + x[i], 0) / part.length);
  };
  const settled: string[] = [];
  if (days >= 365) {
    for (let k = 0; k < sides; k++) {
      const a = mean(246, 306, (d) => d.bands[k]);
      const b = mean(306, 366, (d) => d.bands[k]);
      const n = b.reduce((x, y) => x + y, 0);
      const noise = b.reduce(
        (sum, x) => sum + Math.sqrt(((x / n) * (1 - x / n)) / (Math.PI * n)),
        0,
      );
      const most = noise + 3 / Math.sqrt(2 * n);
      const by = apart(a, b);
      settled.push(`${by.toFixed(3)} (at most ${most.toFixed(3)})`);
      if (by > most) j.fault('settles', `the levels of side ${k} moved by ${by.toFixed(3)}, at most ${most.toFixed(3)}`); // prettier-ignore
      // Bands and classes of the side, from day 120, by when every band has filled.
      for (const what of ['bands', 'classes'] as const) {
        const late = mean(120, 366, (d) => d[what][k]);
        for (const d of out.slice(120))
          d[what][k].forEach((x, i) => {
            if (x === 0)
              j.fault('strata', `side ${k} has nobody in ${what} ${i} at hour ${d.hour}`);
            if (x > 2.5 * late[i] + 5) j.fault('strata', `side ${k} has ${x} in ${what} ${i}, ${late[i].toFixed(0)} by rights`); // prettier-ignore
          });
      }
    }
    const last = fine.slice(-120);
    const total = last.reduce((sum, d) => sum + d.reduce((a, b) => a + b, 0), 0) / last.length;
    for (let k = 0; k < last[0].length; k++) {
      const most = Math.max(...last.map((d) => d[k]));
      if (most === 0) j.fault('strata', `stratum ${k} stood empty for 120 days`);
      if (most > (5 * 2 * total) / last[0].length)
        j.fault('strata', `stratum ${k} has grown to ${most}`);
    }
  }
  const off = out.map((d) => Math.max(...d.total.map((n, k) => Math.abs(n / target[k] - 1))));
  return {
    wrong: j.found(),
    found: `${days} days; at most ${(100 * Math.max(...off)).toFixed(1)}% off the target; levels moved by ${settled.join(' and ')}`,
    days: out,
  };
}

/** 4 and 6. Many searches over a year, with everything a player does in between. */
export function consistency(
  s: Setting,
  searches = 10_000,
  days = 365,
  best = 12,
): Verdict & { judge: Judge; gates: string[] } {
  const r = rng(s.region.seed, 'judge/consistency');
  const j = new Judge(begin(s));
  reachLevel(j, best, true);
  const end = 24 * days;
  let flagged = false;
  while (j.hour < end) {
    // As many searches in the time that is left as are still to come.
    const due = (searches - j.searches) / (end - j.hour);
    const n = Math.floor(due) + (r.chance(due % 1) ? 1 : 0);
    for (let k = 0; k < n; k++) {
      j.apply({ do: r.chance(0.7) ? 'search' : 'refine', query: anyQuery(r, j) });
      if (r.chance(0.08)) j.apply({ do: 'look', cell: r.int(s.region.cells.length) });
      if (r.chance(0.1)) {
        const hero = pick(r, j.roll);
        if (hero && j.followed.size < 40) j.apply({ do: 'follow', hero });
      }
      if (r.chance(0.08)) {
        const hero = pick(r, j.followed);
        if (hero) j.apply({ do: 'unfollow', hero });
      }
      if (r.chance(0.3)) j.apply({ do: r.chance(0.5) ? 'close' : 'look away' });
    }
    if (r.chance(0.012)) plantFlag(r, j, 1 + r.int(3));
    if (!flagged && j.hour > end / 3) flagged = foreignFlag(j);
    if (j.hour % 24 === 0) j.poll();
    if (j.hour < end) j.apply({ do: 'pass', hours: 1 });
  }
  while (j.searches < searches) j.apply({ do: 'search', query: anyQuery(r, j) });
  j.poll();
  j.deeds();
  const several = [...j.sightings.values()].filter((x) => x.length > 1).length;
  const claims = j.p.deeds().reduce((sum, d) => sum + d.claimants.length, 0);
  return {
    wrong: j.found('level fell', 'back from the dead', 'two places', 'too fast', 'shown twice', 'deed overfull', 'deeds overlap', 'spells'), // prettier-ignore
    gates: j.found('gates', 'flags', 'accounts', 'balance', 'past capacity'),
    found: `${j.searches} searches over ${Math.round(j.hour / 24)} days; ${j.sightings.size} heroes, ${several} seen in more than one hour, ${j.dead.size} fell; ${claims} claims`,
    judge: j,
  };
}

/** Leaves a hero in the land of another side, by way of the nearest cells, if one gets there alive. */
function foreignFlag(j: Judge): boolean {
  const { region, side } = j.p;
  const hero = [...j.roll].find((id) => {
    const v = j.p.hero(id)!;
    return region.cells[v.cell].ways.some((w) => region.cells[w.to].side >= 0 && region.cells[w.to].side !== side); // prettier-ignore
  });
  if (!hero || !j.apply({ do: 'play', hero }).ok) return false;
  const { cell } = j.p.hero(hero)!;
  const to = region.cells[cell].ways.find((w) => region.cells[w.to].side >= 0 && region.cells[w.to].side !== side)!.to; // prettier-ignore
  const went = j.apply({ do: 'travel', to }).ok;
  j.apply({ do: 'pass', hours: 24 });
  const flag = good(j.apply({ do: 'leave', order: 'adventure', follow: false })).flag!;
  j.apply({ do: 'search', query: { flag } });
  return went;
}

/** 6 alone, for a planted fault or a made-up region: searches with a gate and flags that change. */
export function gates(s: Setting, searches = 2_000): Verdict {
  const { judge, gates: wrong } = consistency(s, searches, 30, 30);
  return {
    wrong,
    found: `${judge.searches} searches, ${judge.flags.length} flags, best level ${judge.best}`,
  };
}

export interface Rate {
  what: string;
  /** Of the heroes, and as many as the field's rate makes of their days. */
  got: number;
  expected: number;
  /** How far apart, in standard errors. */
  z: number;
}

/**
 * The most two rates may differ, in standard errors. If they are the same, one comparison in 2,150
 * passes 3.5; five seeds make some 120 comparisons.
 */
export const TOLERANCE = 3.5;

/**
 * Days over which nobody new is met, at the end of the agreement: whoever is still in the middle of a
 * band when the counting ends has days in it and no rise. Most of the last are gone by then.
 */
const TAIL = 120;

/**
 * 5. The heroes who were seen, against the strangers who were not. Each day the judge sees up to
 * a hundred people, keeps some of them followed, and looks up everyone it knows before and after the
 * tick. What the tick reports, less what became of those it knows, is the field's own; from it come the
 * field's rates by band and by borderland or heartland. The heroes' days in each, at those rates, say
 * how many of them should have fallen or risen a band. The standard error is that of two counts: the
 * heroes' own, and the field's scaled to their days.
 */
export function agreement(s: Setting, days = 365): Verdict & { rates: Rate[] } {
  const r = rng(s.region.seed, 'judge/agreement');
  const j = new Judge(begin(s));
  // Played up to the last level, so that the gate hides nobody; and flags about, so that few are out of reach.
  reachLevel(j, 50);
  const K = 2 * BANDS;
  const zero = (): Float64Array => new Float64Array(K);
  const field = { days: zero(), fell: zero(), rose: zero() };
  const heroes = { days: zero(), fell: zero(), rose: zero() };
  const kept = { days: zero(), fell: zero(), rose: zero() };
  const kind = (v: HeroView): number =>
    bandOf(v.level) + (s.region.cells[v.cell].border ? BANDS : 0);
  const living = new Map<string, HeroView>();
  const { tickHours } = j.p;
  for (let d = 0; d < days + TAIL; d++) {
    // Strangers are preferred by looking in a few cells at a time, everywhere within reach.
    const cells = s.region.cells.map((_, i) => i).filter(() => d < days && r.chance(0.08));
    const familiar = new Set(j.sightings.keys());
    j.apply({ do: 'search', query: { cells } });
    const strangers = new Set([...j.roll].filter((id) => !familiar.has(id)));
    // Whom to follow is drawn without a look at them, for the roll is told by level and its first are
    // those about to rise; and from the day they are met, for whoever is taken up in the middle of a
    // band known to have begun is nearer its end than the field's people are on average.
    for (let k = 0; d < days && k < 6 && j.followed.size < 120; k++) {
      const hero = pick(r, strangers);
      if (hero && j.apply({ do: 'follow', hero }).ok) strangers.delete(hero);
    }
    j.apply({ do: 'close' });
    for (const id of j.sightings.keys())
      if (!j.dead.has(id) && !living.has(id)) {
        const v = j.p.hero(id)!;
        if (v.status !== 'dead' && v.status !== 'retired') living.set(id, v);
      }
    // To just before the tick, and over it.
    const wait = tickHours - (j.hour % tickHours);
    if (wait > 1) j.apply({ do: 'pass', hours: wait - 1 });
    const before = new Map([...living.keys()].map((id) => [id, j.p.hero(id)!]));
    const got = good(j.apply({ do: 'pass', hours: 1 }));
    const t = got.ticks![0];
    for (let k = 0; k < K; k++) {
      field.days[k] += t.people[k];
      field.fell[k] += t.lost[k];
      field.rose[k] += t.rose[k];
    }
    for (const [id, was] of before) {
      const now = j.p.hero(id)!;
      const start = living.get(id)!;
      const isGone = now.status === 'dead' || now.status === 'retired';
      if (start.status === 'followed' || was.status === 'followed') {
        // The followed live by the hour: their days run from one look to the next.
        const own = was.status !== 'dead' ? was : start;
        kept.days[kind(start)]++;
        if (now.status === 'dead') kept.fell[kind(own)]++;
        else if (bandOf(now.level) > bandOf(start.level)) kept.rose[kind(start)]++;
      } else {
        const k = kind(was);
        const fell = now.status === 'dead' ? 1 : 0;
        const rose = !isGone && bandOf(now.level) > bandOf(was.level) ? 1 : 0;
        heroes.days[k]++;
        heroes.fell[k] += fell;
        heroes.rose[k] += rose;
        field.days[k]--;
        field.fell[k] -= fell;
        field.rose[k] -= rose;
      }
      if (isGone) {
        living.delete(id);
        if (now.status === 'dead') j.dead.set(id, j.hour);
      } else living.set(id, now);
    }
  }
  const compare = (what: string, a: typeof heroes, of: 'fell' | 'rose', ks: number[]): Rate => {
    let got = 0;
    let expected = 0;
    let variance = 0;
    for (const k of ks) {
      if (field.days[k] <= 0) continue;
      const scale = a.days[k] / field.days[k];
      got += a[of][k];
      expected += field[of][k] * scale;
      // The field's count, and the heroes' at the rate both share.
      const rate = (field[of][k] + a[of][k]) / (field.days[k] + a.days[k]);
      variance += rate * a.days[k] + rate * field.days[k] * scale * scale;
    }
    return { what, got, expected, z: variance > 0 ? (got - expected) / Math.sqrt(variance) : 0 };
  };
  const all = Array.from({ length: K }, (_, k) => k);
  const rates = [
    compare('deaths of the seen', heroes, 'fell', all),
    compare('rises of the seen', heroes, 'rose', all),
    ...Array.from({ length: BANDS - 1 }, (_, b) =>
      compare(`rises from band ${b + 1}`, heroes, 'rose', [b, b + BANDS]),
    ),
    compare('deaths of the followed', kept, 'fell', all),
    compare('rises of the followed', kept, 'rose', all),
  ];
  const wrong = j.found();
  for (const x of rates)
    if (Math.abs(x.z) > TOLERANCE)
      wrong.push(`${x.what}: ${x.got}, by the field's rate ${x.expected.toFixed(0)}, ${x.z.toFixed(1)} standard errors apart`); // prettier-ignore
  // A tolerance in standard errors says little unless they are small.
  if (days >= 365 && rates[0].expected < 1000) wrong.push('too few deaths to compare');
  const say = (x: Rate): string =>
    `${x.what} ${x.got} to ${x.expected.toFixed(0)} (${x.z.toFixed(1)})`;
  const worst = [...rates].sort((a, b) => Math.abs(b.z) - Math.abs(a.z))[0];
  return { wrong, rates, found: `${[rates[0], rates[1], rates[11], rates[12]].map(say).join('; ')}; worst: ${say(worst)}` }; // prettier-ignore
}

export interface Budget {
  what: string;
  got: number;
  most: number;
  unit: string;
}

/**
 * 7. The budgets of section 12, for a region's share of a world of `WORLD_CELLS` cells. Times are the
 * median of many, as the machine is shared; the worst are told beside them. The followed must live a day
 * in 2% of a core at 256 times the clock.
 */
export const WORLD_CELLS = 1500;
export function budgets(s: Setting, days = 120): Verdict & { budgets: Budget[] } {
  const clock = (f: () => void): number => {
    const t = performance.now();
    f();
    return performance.now() - t;
  };
  const middle = (list: number[]): number => [...list].sort((a, b) => a - b)[list.length >> 1];
  const part = s.region.cells.length / WORLD_CELLS;
  const warm = clock(() => begin(s));
  const j = new Judge(begin(s));
  reachLevel(j, 50);
  const { p } = j;
  // A hundred strangers, named and with their claims: each time in a game where nobody has been seen.
  for (let d = 0; d < 60; d++) p.apply({ do: 'pass', hours: 24 });
  const fresh = p.save();
  const strangers = Array.from({ length: 25 }, () => {
    const q = again(s, fresh);
    return clock(() => q.apply({ do: 'search', query: {} }));
  });
  const searches: number[] = [];
  const ticks: number[] = [];
  const r = rng(s.region.seed, 'judge/budgets');
  for (let d = 0; d < days; d++) {
    for (let k = 0; k < 8; k++)
      searches.push(clock(() => p.apply({ do: 'search', query: anyQuery(r, j) })));
    p.apply({ do: 'close' });
    p.apply({ do: 'pass', hours: 24 - (p.hour % 24) - 1 });
    ticks.push(clock(() => p.apply({ do: 'pass', hours: 1 })));
  }
  // Many followed heroes, living a day by the hour; and what it takes to follow one and let them go.
  const crowd = new Judge(again(s, fresh));
  for (let d = 0; d < 20 && crowd.followed.size < 500; d++) {
    crowd.apply({ do: 'search', query: {} });
    for (const hero of [...crowd.roll]) crowd.apply({ do: 'follow', hero });
    crowd.apply({ do: 'pass', hours: 1 });
  }
  const { size } = crowd.followed;
  const quiet = middle(ticks);
  const lived = middle(
    Array.from({ length: 5 }, () => clock(() => crowd.p.apply({ do: 'pass', hours: 24 }))),
  );
  crowd.p.apply({ do: 'search', query: {} });
  const taking = [...crowd.p.save().roll].map((i) => {
    const hero = crowd.p.heroes.id(i);
    return clock(() => {
      crowd.p.apply({ do: 'follow', hero });
      crowd.p.apply({ do: 'unfollow', hero });
    });
  });
  let saved = p.save();
  const saving = Array.from({ length: 15 }, () => clock(() => (saved = p.save())));
  const bytes = (o: Record<string, ArrayLike<number>>, like: RegExp): number =>
    Object.entries(o).reduce(
      (n, [k, a]) => n + (like.test(k) ? (a as Uint8Array).byteLength : 0),
      0,
    );
  const deeds = saved.ledger.playHour.length;
  const losses = saved.ledger.lossHour.length;
  const list: Budget[] = [
    { what: 'search: 100 strangers with names, pasts and claims', got: middle(strangers), most: 30, unit: 'ms' },
    { what: 'search: any, median', got: middle(searches), most: 30, unit: 'ms' },
    { what: 'tick, with everyone seen carried on, median', got: middle(ticks), most: 200 * part, unit: 'ms' },
    { what: 'warm-up of the region', got: warm, most: 10_000 * part, unit: 'ms' },
    { what: `a day of 1,000 followed heroes, from ${size}`, got: (Math.max(0, lived - quiet) * 1000) / size, most: (0.02 * 86_400_000) / 256, unit: 'ms' },
    { what: 'follow one and let them go', got: middle(taking), most: 1, unit: 'ms' },
    { what: 'save, blocking', got: middle(saving), most: 50 * part, unit: 'ms' },
    { what: 'field, per cell', got: (saved.free.byteLength + saved.held.byteLength) / s.region.cells.length / 1000, most: 3, unit: 'KB' },
    { what: 'spells, all that is kept', got: Object.values(saved.spells as object as Record<string, Uint8Array>).reduce((n, a) => n + a.byteLength, 0) / 1000, most: 8, unit: 'KB' },
    { what: 'record of a seen hero', got: RECORD_BYTES, most: 32, unit: 'B' },
    { what: 'deed, with its claims', got: bytes(saved.ledger, /^(play|claims)/) / deeds, most: 24, unit: 'B' },
    { what: 'loss, by tick and stratum', got: bytes(saved.ledger, /^loss/) / losses, most: 24, unit: 'B' },
  ]; // prettier-ignore
  const worst = `worst search ${Math.max(...strangers, ...searches).toFixed(1)} ms, worst tick ${Math.max(...ticks).toFixed(1)} ms`;
  return {
    wrong: list.filter((b) => b.got > b.most).map((b) => `${b.what}: ${b.got.toFixed(2)} ${b.unit}, at most ${b.most.toFixed(2)}`), // prettier-ignore
    found: `${p.heroes.count} seen; ${worst}`,
    budgets: list,
  };
}
