/**
 * The checks of P-030's package 1, from the outside: games played by commands, and what a view may read
 * of them. Each starts games of its own; what the laws should give is reckoned here again, from the
 * counts, with functions of the judge's own.
 *
 * **What holds by construction** and says little: a tanh keeps resonance within ±30%, and a spell nobody
 * knows stands at the limit. So `year` works out every step again, and each check asks besides for
 * something that could be otherwise: that use settles where it should and from wherever it starts, that
 * the loop of use and strength damps the chance in it, that a recovered spell spreads at all.
 */
import { BANDS, CLASS_COUNT, CLASSES_OF, MAGIC } from '../../src/game/population';
import type { MagicTuning, Population, Region, SpellView } from '../../src/game/population';
import { apart, begin, good } from './checks';
import type { Setting, Verdict } from './checks';
import { CASTERS } from './judge';

/** The five of P-030's package 1, by what the soak tool calls them. */
export const MAGIC_CHECKS = [
  'steady',
  'rollCall',
  'convergence',
  'recovery',
  'forgetting',
] as const;
export type MagicCheck = (typeof MAGIC_CHECKS)[number];

const FORMS = Object.keys(CASTERS) as (keyof typeof CASTERS)[];
const total = (a: readonly number[]): number => a.reduce((x, y) => x + y, 0);
const mean = (a: readonly number[]): number => total(a) / a.length;
const isTaught = (s: SpellView): boolean => s.taught.some(Boolean);
const percent = (x: number): string => `${(100 * x).toFixed(1)}%`;

export interface Event {
  day: number;
  spell: string;
  what: 'recover' | 'forget';
}

/** A game that a judge keeps an eye on: the spells of every day, each step reckoned again. */
export class Watch {
  readonly p: Population;
  readonly days: SpellView[][];
  readonly wrong: string[] = [];
  readonly events: Event[] = [];

  constructor(readonly s: Setting) {
    this.p = begin(s);
    // To the first midnight, so that a day is a tick from now on.
    good(this.p.apply({ do: 'pass', hours: 24 - (this.p.hour % 24) }));
    this.days = [this.p.spells()];
  }
  get now(): SpellView[] {
    return this.days[this.days.length - 1];
  }
  private fault(what: string): void {
    if (this.wrong.length < 5) this.wrong.push(`day ${this.days.length - 1}: ${what}`);
  }

  run(days: number): this {
    const { tickHours } = this.p;
    for (let d = 0; d < days; d++) {
      for (let h = 0; h < 24; h += Math.min(24, tickHours)) {
        const before = this.p.spells();
        const { ticks } = good(this.p.apply({ do: 'pass', hours: Math.min(24, tickHours) }));
        if (ticks!.length === 1) this.step(before, this.p.spells());
      }
      this.days.push(this.p.spells());
    }
    return this;
  }
  /** One tick of the resonance, by P-030's formula and the counts after it. */
  private step(before: readonly SpellView[], after: readonly SpellView[]): void {
    for (const form of FORMS) {
      const pool = after.filter((s) => s.form === form && (isTaught(s) || total(s.users) > 0));
      const all = total(pool.map((s) => total(s.users)));
      if (all !== this.casters(form))
        this.fault(`${all} know a ${form}, and ${this.casters(form)} cast one`);
      after.forEach((s, k) => {
        if (s.form !== form) return;
        const share = total(s.users) / all;
        const goal = -0.3 * Math.tanh((this.s.magic?.beta ?? 0.8) * Math.log(pool.length * share));
        const want = before[k].resonance + (goal - before[k].resonance) / 4;
        if (Math.abs(s.resonance - want) > 1e-9)
          this.fault(`${s.id} shows ${percent(s.resonance)}, by the counts ${percent(want)}`);
        if (Math.abs(s.trend - (s.resonance - before[k].resonance)) > 1e-9)
          this.fault(`the trend of ${s.id} is not its last step`);
        if (Math.abs(s.resonance) > 0.3) this.fault(`${s.id} stands at ${percent(s.resonance)}`);
      });
    }
  }
  private casters(form: (typeof FORMS)[number]): number {
    const { free, held, strata } = this.p.census;
    let n = 0;
    for (let k = 0; k < free.length; k++) {
      const role = CLASSES_OF[Math.floor((k % strata) / BANDS) % CLASS_COUNT];
      if ((CASTERS[form] as readonly string[]).includes(role)) n += free[k] + held[k];
    }
    return n;
  }

  /** Says that a spell is taught, or no longer, by every side that may: all of them, or the player's. */
  event(what: Event['what'], spell: string, sides: readonly number[]): void {
    for (const side of sides) good(this.p.apply({ do: what, spell, side }));
    this.events.push({ day: this.days.length - 1, spell, what });
  }
  /** Of one spell, day by day. */
  series(spell: string, of: (s: SpellView) => number): number[] {
    const k = this.now.findIndex((s) => s.id === spell);
    return this.days.map((day) => of(day[k]));
  }
  /** Mean users of every spell of a form over the last days, all sides together. */
  use(form: string, days: number): number[] {
    const last = this.days.slice(-days);
    return this.now.flatMap((s, k) => (s.form === form ? [mean(last.map((d) => total(d[k].users)))] : [])); // prettier-ignore
  }
}

const sidesOf = (r: Region): number[] => r.sides.map((_, k) => k);

/** The swings of a series, one turn to the next, of those that turn by more than `least`. */
export function swings(x: readonly number[], least = 0.02): number[] {
  const turns: number[] = [];
  let [low, high, way] = [x[0], x[0], 0];
  for (const v of x) {
    low = Math.min(low, v);
    high = Math.max(high, v);
    if (way >= 0 && high - v >= least) {
      turns.push(high);
      [low, way] = [v, -1];
      high = v;
    } else if (way <= 0 && v - low >= least) {
      turns.push(low);
      [high, way] = [v, 1];
      low = v;
    }
  }
  return turns.slice(1).map((t, k) => Math.abs(t - turns[k]));
}

export interface Rest {
  /** The widest swing of any spell in use, from one turn to the next. */
  swing: number;
  /**
   * The spread beside chance: if nobody minded resonance and each day's users were a fresh draw, a
   * spell with u users would spread by 0.3·β/√u. Below 1 the loop of use and strength damps chance.
   */
  noise: number;
  /**
   * The deepest that the resonance is against itself some days later, the mean of all spells: its
   * autocorrelation at the lag, up to 60 days, where it is lowest. What rings has a period, and stands
   * near −1 half of it later; what only wanders stays near 0.
   */
  echo: number;
}
/** How restless a settled resonance is. */
export function restless(days: readonly SpellView[][], beta = 0.8): Rest {
  let swing = 0;
  const noise: number[] = [];
  const echoes = new Array<number>(60).fill(0);
  days[0].forEach((s, k) => {
    if (!isTaught(s)) return;
    const r = days.map((d) => d[k].resonance);
    const m = mean(r);
    const spread = Math.sqrt(mean(r.map((x) => (x - m) ** 2)));
    swing = Math.max(swing, ...swings(r));
    noise.push((spread * Math.sqrt(mean(days.map((d) => total(d[k].users))))) / (0.3 * beta));
    echoes.forEach((_, lag) => {
      const pairs = r.slice(lag + 1).map((x, i) => (x - m) * (r[i] - m));
      echoes[lag] += mean(pairs) / spread ** 2;
    });
  });
  return { swing, noise: Math.max(...noise), echo: Math.min(...echoes) / noise.length };
}

/** The widest swing of a settled resonance a player may see: a third of what a recovered spell falls through. */
export const SWING = 0.1;
/** The deepest echo: ringing that dies out so fast is not seen among the chance. */
export const ECHO = -0.4;

/**
 * How far apart two games' shares are, and the most that chance makes of it. Two draws of so many people
 * from one distribution differ by the sum below, and three spreads (as in the check of balance). A mean
 * of 60 days is better than one draw: a caster falls, stops or studies within some 18 days on average, so
 * that it is as good as three, and the loop halves what chance is left (`restless`): a third of the sum.
 */
const between = (a: readonly number[], b: readonly number[]): { by: number; most: number } => {
  const [x, y] = [total(a), total(b)];
  const n = (2 * x * y) / (x + y);
  const p = a.map((v, i) => (v + b[i]) / (x + y));
  const draw = total(p.map((q) => Math.sqrt((q * (1 - q)) / (Math.PI * n)))) + 3 / Math.sqrt(2 * n);
  return { by: apart(a, b), most: draw / 3 };
};
const correlation = (x: readonly number[], y: readonly number[]): number => {
  const [mx, my] = [mean(x), mean(y)];
  const by = (a: readonly number[], m: number): number => Math.sqrt(total(a.map((v) => (v - m) ** 2))); // prettier-ignore
  return total(x.map((v, i) => (v - mx) * (y[i] - my))) / (by(x, mx) * by(y, my));
};

/** Mean of a field over a side's people. */
const over = (r: Region, side: number, f: (cell: number) => number): number => {
  let sum = 0;
  r.cells.forEach((c, i) => (sum += c.side === side ? c.people * f(i) : 0));
  return sum / r.sides[side].people;
};
const strengthOf = (r: Region, s: SpellView, cell: number): number =>
  Math.min(...s.schools.map((a) => r.schools.find((x) => x.aspect === a)!.strength[cell]));

/**
 * 1. A year in which nothing is recovered or forgotten. Every step of the resonance is the formula's;
 * no swing is wider than `SWING`, and chance is damped; no spell takes the pool (three times its part at
 * most); each side's use of its schools is led by the one strongest over its people; and within a side
 * the spells that are stronger where its people live are the ones more use.
 */
export function steady(s: Setting, days = 365): Verdict & { watch: Watch } {
  const w = new Watch(s).run(days);
  const { region } = s;
  const { wrong } = w;
  const settled = w.days.slice(Math.floor(days / 6));
  const rest = restless(settled, s.magic?.beta);
  if (rest.swing > SWING) wrong.push(`a settled resonance swings by ${percent(rest.swing)}`);
  if (rest.noise > 1)
    wrong.push(`resonance is ${rest.noise.toFixed(2)} times as restless as chance`);
  if (rest.echo < ECHO) wrong.push(`resonance rings: it is against itself by ${rest.echo.toFixed(2)}`); // prettier-ignore
  let most = 0;
  for (const form of FORMS) {
    const use = w.use(form, settled.length).filter((u) => u > 0);
    most = Math.max(most, (Math.max(...use) * use.length) / total(use));
  }
  if (most > 3) wrong.push(`one spell has ${most.toFixed(1)} times its part of the use`);
  // Per side: by school, the hybrids half to each; and by spell, use against strength.
  const strong: number[] = [];
  const used: number[] = [];
  const leads = region.sides.map((side, k) => {
    const fields = region.schools.map((x) => over(region, k, (i) => x.strength[i]));
    const by = region.schools.map(() => 0);
    const users = w.now.map((_, j) => mean(settled.map((d) => d[j].users[k])));
    w.now.forEach((x, j) => {
      for (const a of x.schools)
        by[region.schools.findIndex((y) => y.aspect === a)] += users[j] / x.schools.length;
    });
    for (const form of FORMS) {
      const book = w.now.flatMap((x, j) => (x.form === form && x.taught[k] ? [j] : []));
      const all = total(book.map((j) => users[j]));
      for (const j of book) {
        const r = mean(settled.map((d) => d[j].resonance));
        strong.push(over(region, k, (i) => (0.85 + 0.3 * strengthOf(region, w.now[j], i)) * (1 + r)));
        used.push((users[j] * book.length) / all);
      }
    }
    const [f, u] = [fields.indexOf(Math.max(...fields)), by.indexOf(Math.max(...by))];
    if (f !== u) wrong.push(`${side.name} uses ${region.schools[u].aspect} most, its land is strongest in ${region.schools[f].aspect}`); // prettier-ignore
    return `${region.schools[u].aspect} ${percent(by[u] / total(by))}`;
  }); // prettier-ignore
  const follows = correlation(strong, used);
  if (!(follows > 0.6)) wrong.push(`use follows strength by ${follows.toFixed(2)} only`);
  return {
    wrong,
    watch: w,
    found: `widest swing ${percent(rest.swing)}, spread ${rest.noise.toFixed(2)} of chance's, echo ${rest.echo.toFixed(2)}; the most used has ${most.toFixed(2)} times its part; led by ${leads.join(' and ')}; use follows strength by ${follows.toFixed(2)}`,
  };
}

/**
 * 2. Everyone is looked at every ten days, cell after cell, and counted by the spell they know: the
 * counts must say the same to the last one. And a game in which nobody ever looks, with the same start,
 * must come to the same shares, within what two draws of so many people differ by.
 */
export function rollCall(s: Setting, days = 200): Verdict {
  const { region } = s;
  const [seen, unseen] = [new Watch(s), new Watch(s)];
  const { wrong } = seen;
  let people = 0;
  const spellOf = new Map<string, string>();
  for (let d = 0; d < days; d++) {
    if (d % 10 === 0) {
      const before = JSON.stringify(seen.p.spells());
      const count = new Map<string, number>();
      for (let cell = 0; cell < region.cells.length; cell++)
        for (const v of good(seen.p.apply({ do: 'look', cell })).heroes!) {
          if (!v.spell) continue;
          people++;
          spellOf.set(v.id, v.spell);
          const key = `${v.side} ${v.spell}`;
          count.set(key, (count.get(key) ?? 0) + 1);
        }
      seen.p.apply({ do: 'look away' });
      if (JSON.stringify(seen.p.spells()) !== before) wrong.push(`day ${d}: looking changed the counts`); // prettier-ignore
      for (const x of seen.p.spells())
        x.users.forEach((n, side) => {
          const got = count.get(`${side} ${x.id}`) ?? 0;
          if (got !== n && wrong.length < 5)
            wrong.push(`day ${d}: ${got} of side ${side} know ${x.id}, the count says ${n}`);
        });
    }
    seen.run(1);
    unseen.run(1);
  }
  const by = FORMS.map((form) => {
    const { by, most } = between(seen.use(form, 60), unseen.use(form, 60));
    if (by > most) wrong.push(`looking moves the shares of the ${form}s by ${by.toFixed(3)}, at most ${most.toFixed(3)}`); // prettier-ignore
    return `${by.toFixed(3)} (at most ${most.toFixed(3)})`;
  });
  return { wrong: [...wrong, ...unseen.wrong], found: `${people} asked for their spell; the shares differ from an unseen game's by ${by.join(' and ')}` }; // prettier-ignore
}

/**
 * 3. Two games of one world, one of which begins wrong: each side teaches one spell of a form alone for
 * 120 days, then all of its book again. After 240 days both must have the same shares.
 */
export function convergence(s: Setting, apartFor = 120, together = 240): Verdict {
  const { region } = s;
  const [plain, wry] = [new Watch(s), new Watch(s)];
  const left: { spell: string; side: number }[] = [];
  for (const side of sidesOf(region))
    for (const form of FORMS) {
      const book = wry.now.filter((x) => x.form === form && x.taught[side]);
      // The least liked is the one left.
      book.sort((a, b) => b.users[side] - a.users[side] || (a.id < b.id ? -1 : 1));
      for (const x of book.slice(0, -1)) left.push({ spell: x.id, side });
    }
  for (const x of left) good(wry.p.apply({ do: 'forget', ...x }));
  wry.run(apartFor);
  const start = FORMS.map((f) => between(wry.use(f, 1), plain.use(f, 1)).by);
  for (const x of left) good(wry.p.apply({ do: 'recover', ...x }));
  wry.run(together);
  plain.run(apartFor + together);
  const wrong = [...plain.wrong, ...wry.wrong];
  const by = FORMS.map((form, k) => {
    const { by, most } = between(wry.use(form, 60), plain.use(form, 60));
    if (by > most) wrong.push(`the shares of the ${form}s are still ${by.toFixed(3)} apart, at most ${most.toFixed(3)}`); // prettier-ignore
    if (start[k] < 3 * most) wrong.push(`the ${form}s were never far apart`);
    return `${form}s from ${start[k].toFixed(2)} to ${by.toFixed(3)} (at most ${most.toFixed(3)})`;
  });
  return { wrong, found: by.join('; ') };
}

/** Means of whole stretches of a series. */
const stretches = (x: readonly number[], of: number): number[] =>
  Array.from({ length: Math.floor(x.length / of) }, (_, k) => mean(x.slice(k * of, (k + 1) * of)));

/**
 * 4. Every lost spell is recovered by the player's side, each in a game of its own. It must stand near
 * +30% on that day and still a day after, be known by few at first and by more month after month until it
 * settles, and fall for it by a quarter of its height or more, never climbing back by more than a swing.
 */
export function recovery(s: Setting, days = 240): Verdict {
  const wrong: string[] = [];
  const found: string[] = [];
  const side = s.side ?? 0;
  const kinds = new Set<string>();
  for (const { id } of new Watch(s).now.filter((x) => !isTaught(x))) {
    // Two of one form and school fare alike.
    const kind = id.slice(0, id.lastIndexOf('.'));
    if (kinds.has(kind)) continue;
    kinds.add(kind);
    const w = new Watch(s);
    w.event('recover', id, [side]);
    w.run(days);
    const r = w.series(id, (x) => x.resonance);
    const users = w.series(id, (x) => total(x.users));
    const say = (what: string): number => wrong.push(`${id}: ${what}`);
    if (r[0] < 0.29 || r[1] < 0.28) say(`begins at ${percent(r[0])}, then ${percent(r[1])}`);
    if (users[0] !== 0) say(`${users[0]} knew it before it was found`);
    const [months, end] = [stretches(r.slice(1), 30), mean(r.slice(-60))];
    if (r[0] - end < 0.25 * r[0]) say(`falls from ${percent(r[0])} to ${percent(end)} only`);
    months.forEach((m, k) => {
      if (k > 0 && m > months[k - 1] + SWING / 2) say(`climbs in month ${k + 1}`);
    });
    const late = mean(users.slice(-60));
    if (!(users[10] > 0 && users[10] < late && late > 15)) say(`is known by ${users[10]} after ten days and ${late.toFixed(0)} at last`); // prettier-ignore
    const half = r.findIndex((x) => x < (r[0] + end) / 2);
    if (half < 5 || half > 90) say(`is halfway down after ${half} days`);
    found.push(`${id} ${percent(r[1])} to ${percent(end)}, half of it by day ${half}, ${late.toFixed(0)} users`); // prettier-ignore
    wrong.push(...w.wrong);
  }
  if (found.length < 2) wrong.push('there was nothing to recover');
  return { wrong, found: found.join('; ') };
}

/**
 * 5. The most used spell of each form is forgotten by all. Nobody may learn it any more: its users only
 * grow fewer. It must lose nine in ten within a year and stand above +25% at the end, higher month by month.
 */
export function forgetting(s: Setting, days = 365): Verdict {
  const wrong: string[] = [];
  const found: string[] = [];
  for (const form of FORMS) {
    const w = new Watch(s);
    const [{ id, taught }] = w.now.filter((x) => x.form === form).sort((a, b) => total(b.users) - total(a.users)); // prettier-ignore
    w.event('forget', id, sidesOf(s.region).filter((k) => taught[k])); // prettier-ignore
    w.run(days);
    const r = w.series(id, (x) => x.resonance);
    const users = w.series(id, (x) => total(x.users));
    const say = (what: string): number => wrong.push(`${id}: ${what}`);
    users.forEach((n, d) => {
      if (d > 0 && n > users[d - 1]) say(`gains users on day ${d}`);
    });
    if (users[days] > 0.1 * users[0]) say(`is still known by ${users[days]} of ${users[0]}`);
    if (r[days] < 0.25) say(`stands at ${percent(r[days])} at the end`);
    stretches(r.slice(1), 30).forEach((m, k, all) => {
      if (k > 0 && m < all[k - 1] - 0.01) say(`sinks in month ${k + 1}`);
    });
    const half = users.findIndex((n) => n < users[0] / 2);
    found.push(`${id} ${percent(r[0])} to ${percent(r[days])}, half its ${users[0]} users gone by day ${half}`); // prettier-ignore
    wrong.push(...w.wrong);
  }
  return { wrong, found: found.join('; ') };
}

export interface Trial extends Rest {
  what: string;
  /** The gain of the loop beside that at which a small push no longer dies out: from 1 on it rings for good. */
  edge: number;
}
/**
 * The laws pushed to where the resonance begins to swing by itself: the last 200 days of 300. Beside each
 * stands what the loop, taken as linear, foretells. Near equal shares a push x in the logarithm of a share
 * becomes x' = (1 − p)·x + p·taste·r a tick later, for a part p of the casters who study in a tick, and r
 * becomes (1 − q)·r − q·0.3·β·x'. Such a pair always dies out while p·q·(0.3·β·taste) < (2 − p)(2 − q);
 * past it each tick overshoots the last.
 */
export function sensitivity(s: Setting): Trial[] {
  const trial = (what: string, magic: Partial<MagicTuning>, tickHours = 24): Trial => {
    const { study, taste, beta, damping: q } = { ...MAGIC, ...magic };
    const p = 1 - Math.exp((-study * tickHours) / 24);
    const w = new Watch({ ...s, magic, tickHours }).run(300);
    const edge = (p * q * 0.3 * beta * taste) / ((2 - p) * (2 - q));
    return { what, edge, ...restless(w.days.slice(100), beta) };
  };
  const daily = 'to a trainer daily';
  return [
    trial('as built', {}),
    ...[0.4, 1.6, 3.2, 6.4, 12.8].map((beta) => trial(`β ${beta}`, { beta })),
    ...[1, 72].map((hours) => trial(`a tick of ${hours} h`, {}, hours)),
    trial('no damping', { damping: 1 }),
    ...[10, 3, 1].map((d) => trial(`to a trainer every ${d} days`, { study: 1 / d })),
    ...[6, 24, 48].map((taste) => trial(`taste ${taste}`, { taste })),
    ...[1.6, 3.2, 6.4].map((beta) => trial(`${daily}, β ${beta}`, { study: 1, beta })),
    ...[24, 48, 96].map((taste) => trial(`${daily}, taste ${taste}`, { study: 1, taste })),
    trial(`${daily}, a tick of 72 h`, { study: 1 }, 72),
    trial(`${daily}, no damping`, { study: 1, damping: 1 }),
  ];
}
