/**
 * The judge of the population's checks (P-027, section 14, package 1). It sits between whoever gives
 * commands and the population, keeps books of its own from the commands and their results alone, and
 * writes down everything that contradicts them. What it reads besides results is what a view may read:
 * the census, one hero by name (`hero`), the deeds, and the region's data. Distances are worked out here.
 *
 * It compares books after every command: the strata a command touches at once, the whole census every
 * `FULL` commands and at every tick.
 */
import { BANDS, bandOf, CLASS_COUNT, CLASSES_OF, POPULATION } from '../../src/game/population';
import type { Command, HeroView, Population, Region, Result, SpellView } from '../../src/game/population'; // prettier-ignore

type Good = Extract<Result, { ok: true }>;
export interface Seen {
  hour: number;
  level: number;
  cell: number;
  dir: HeroView['dir'];
  place: string;
  spell?: string;
}

/** Who casts what, by the class sheets as the judge reads them. */
export const CASTERS = { bolt: ['mage', 'summoner'], mend: ['priest'] } as const;
export const formOf = (role: string): keyof typeof CASTERS | undefined =>
  role === 'mage' || role === 'summoner' ? 'bolt' : role === 'priest' ? 'mend' : undefined;

const FULL = 200;
/** Great-circle distance (m), by the judge's own reckoning. */
export function metersApart(a: readonly number[], b: readonly number[], radius: number): number {
  const chord = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  return 2 * radius * Math.asin(Math.min(1, chord / 2));
}

/**
 * The farthest anyone gets in some hours: on foot all the while, and from one side of their settlement's
 * ground to the other, which they may cross within any hour.
 */
const travel = (hours: number): number =>
  1 + hours * 3600 * POPULATION.speed + 2 * POPULATION.round;

export class Judge {
  /** What went wrong, by kind, with the first few of each in words. */
  readonly faults = new Map<string, { count: number; first: string[] }>();
  /** Every sighting of every hero, oldest first, one an hour. */
  readonly sightings = new Map<string, Seen[]>();
  /** Hour of a death the judge has learned of. */
  readonly dead = new Map<string, number>();
  readonly followed = new Set<string>();
  readonly flags: (readonly number[])[] = [];
  roll = new Set<string>();
  view = new Set<string>();
  played = '';
  best = 1;
  hour: number;
  commands = 0;
  searches = 0;
  retiredNow = new Set<string>();
  /** The census as the books have it, by side, class, band and cell. */
  private free: Int32Array;
  private held: Int32Array;
  /** The spells as last read, and by side and spell the hour until which it was taught. */
  spells: SpellView[];
  private readonly lastTaught = new Map<string, number>();
  private readonly strata: number;
  private readonly region: Region;

  constructor(readonly p: Population) {
    this.region = p.region;
    this.hour = p.hour;
    this.strata = p.census.strata;
    this.free = p.census.free.slice();
    this.held = p.census.held.slice();
    this.best = p.best;
    for (const f of p.flags) this.flags.push(f.dir);
    this.spells = p.spells();
    this.teaching();
  }

  fault(kind: string, what: string): void {
    const f = this.faults.get(kind) ?? { count: 0, first: [] };
    f.count++;
    if (f.first.length < 3) f.first.push(`command ${this.commands}, hour ${this.hour}: ${what}`);
    this.faults.set(kind, f);
  }
  /** Faults of some kinds, in words. */
  found(...kinds: string[]): string[] {
    return [...this.faults]
      .filter(([k]) => kinds.length === 0 || kinds.includes(k))
      .map(([k, f]) => `${k} × ${f.count}: ${f.first.join(' | ')}`);
  }

  private at(v: Pick<HeroView, 'cell' | 'side' | 'role' | 'level'>): number {
    const role = CLASSES_OF.indexOf(v.role);
    return v.cell * this.strata + (v.side * CLASS_COUNT + role) * BANDS + bandOf(v.level);
  }
  isHeld(id: string): boolean {
    return this.roll.has(id) || this.view.has(id) || this.isKept(id);
  }
  private isKept(id: string): boolean {
    return id === this.played || (this.followed.has(id) && !this.retiredNow.has(id));
  }
  /** Moves a hero between the books' two columns. */
  private book(v: HeroView, free: number, held: number, touched: Set<number>): void {
    const at = this.at(v);
    this.free[at] += free;
    this.held[at] += held;
    touched.add(at);
    if (this.free[at] < 0)
      this.fault('past capacity', `${v.id} was taken from a stratum with nobody left in it`);
  }

  apply(c: Command): Result {
    this.commands++;
    const before = new Set([...this.roll, ...this.view]);
    const r = this.p.apply(c);
    if (!r.ok) {
      // A refusal changes nothing.
      this.compare(new Set());
      return r;
    }
    if (c.do === 'pass') this.time(c.hours, r);
    else this.settle(c, r, before);
    this.magic(c);
    return r;
  }

  private teaching(): void {
    for (const s of this.spells)
      s.taught.forEach((on, side) => on && this.lastTaught.set(`${side} ${s.id}`, this.hour));
  }
  /**
   * The spells after every command: as many know one of a form as the census has casters of it, side
   * by side; and only time, a hero made, one who comes back or gives up, or a spell recovered with a
   * hero in hand changes how many know it.
   */
  private magic(c: Command): void {
    const old = this.spells;
    this.spells = this.p.spells();
    this.teaching();
    const { free, held } = this.p.census;
    const casters = this.region.sides.map(() => ({ bolt: 0, mend: 0 }));
    for (let k = 0; k < free.length; k++) {
      const n = free[k] + held[k];
      if (n === 0) continue;
      const role = Math.floor(k / BANDS) % CLASS_COUNT;
      const form = formOf(CLASSES_OF[role]);
      if (form) casters[Math.floor((k % this.strata) / (CLASS_COUNT * BANDS))][form] += n;
    }
    casters.forEach((want, side) => {
      for (const form of ['bolt', 'mend'] as const) {
        const got = this.spells.reduce((n, s) => n + (s.form === form ? s.users[side] : 0), 0);
        if (got !== want[form])
          this.fault('spells', `side ${side} has ${want[form]} who cast a ${form}, and ${got} who know one`); // prettier-ignore
      }
    });
    const may = c.do === 'pass' || c.do === 'create' || c.do === 'unretire' || c.do === 'recover' || (c.do === 'leave' && c.order === 'retire'); // prettier-ignore
    this.spells.forEach((s, k) =>
      s.users.forEach((n, side) => {
        if (n < 0) this.fault('spells', `${n} of side ${side} know ${s.id}`);
        if (!may && n !== old[k].users[side])
          this.fault('spells', `${c.do} made ${old[k].users[side]} who know ${s.id} ${n}`);
      }),
    );
  }
  /** Of a hero's spell: a caster has one of their form, keeps it within the hour, and learns what is taught. */
  private seeSpell(v: HeroView, old?: Seen): void {
    const form = formOf(v.role);
    if (form ? !v.spell?.startsWith(`${form}.`) : v.spell !== undefined)
      this.fault('spells', `${v.id}, ${v.role}, knows ${String(v.spell)}`);
    if (!old || v.spell === old.spell) return;
    if (old.hour === v.hour)
      this.fault('spells', `${v.id} knows ${old.spell} and ${v.spell} in one hour`);
    if ((this.lastTaught.get(`${v.side} ${v.spell}`) ?? -Infinity) < old.hour)
      this.fault('spells', `${v.id} has learned ${v.spell}, which nobody taught`);
  }

  /** The books after a command that takes no time. */
  private settle(c: Command, r: Good, before: ReadonlySet<string>): void {
    const touched = new Set<number>();
    const one = r.heroes?.[0];
    const list = r.heroes ?? [];
    const kept = (id: string): boolean => this.isKept(id);
    // Of the player's own first, so that a hero who changes hands is not let go in between.
    switch (c.do) {
      case 'search':
      case 'refine':
        this.searches++;
        this.gates(list, c.query.flag);
        this.roll = new Set(list.map((v) => v.id));
        break;
      case 'look':
        this.view = new Set(list.map((v) => v.id));
        break;
      case 'close':
        this.roll = new Set();
        break;
      case 'look away':
        this.view = new Set();
        break;
      case 'follow':
        this.followed.add(one!.id);
        this.roll.delete(one!.id);
        this.view.delete(one!.id);
        break;
      case 'unfollow':
        this.followed.delete(one!.id);
        break;
      case 'create':
      case 'play':
        this.played = one!.id;
        this.roll = new Set();
        this.view.delete(one!.id);
        break;
      case 'gain':
        this.best = Math.max(this.best, one!.level);
        break;
      case 'leave':
        this.played = '';
        this.flags.push(this.p.flags[r.flag!].dir);
        if (metersApart(this.flags[this.flags.length - 1], one!.dir, this.region.radius) > 1)
          this.fault('flags', 'the flag does not stand where the hero stood');
        if (c.follow) this.followed.add(one!.id);
        else this.followed.delete(one!.id);
        if (c.order === 'retire') this.retiredNow.add(one!.id);
        break;
      case 'unretire':
        this.followed.add(one!.id);
        this.retiredNow.delete(one!.id);
        break;
    }
    if (c.do === 'search' || c.do === 'refine' || c.do === 'look') {
      if (new Set(list.map((v) => v.id)).size !== list.length)
        this.fault('shown twice', 'a list shows a hero twice');
      for (const v of list) {
        if (v.status !== 'shown') this.fault('shown twice', `${v.id} is ${v.status} and in a list`);
        if (!before.has(v.id) && !kept(v.id)) this.book(v, -1, 1, touched);
      }
    }
    if (one && (c.do === 'create' || c.do === 'unretire')) this.book(one, 0, 1, touched);
    if (one && c.do === 'leave') {
      // They may have been sent on to a town, so they are taken from where they stood.
      this.book(this.last!, 0, -1, touched);
      if (c.order !== 'retire') this.book(one, c.follow ? 0 : 1, c.follow ? 1 : 0, touched);
    }
    if (one && c.do === 'unfollow' && !this.retiredNow.has(one.id) && one.id !== this.played)
      this.book(one, 1, -1, touched);
    if (one && c.do === 'unfollow') this.retiredNow.delete(one.id);
    // A move by the player's hand carries the hero between strata, so the books follow the views.
    if (one && (c.do === 'gain' || c.do === 'travel')) {
      const old = this.last!;
      this.book(old, 0, -1, touched);
      this.book(one, 0, 1, touched);
    }
    if (one && (c.do === 'play' || c.do === 'create' || c.do === 'gain' || c.do === 'travel')) this.last = one; // prettier-ignore
    for (const id of before) if (!this.isHeld(id)) this.book(this.p.hero(id)!, 1, -1, touched);
    for (const v of list) this.see(v);
    for (const v of r.followed ?? []) {
      if (!this.followed.has(v.id)) this.fault('gates', `${v.id} is listed as followed`);
      this.see(v);
    }
    this.compare(touched);
  }
  /** The played hero as last shown. */
  private last: HeroView | undefined;

  /** Side, level and reach of what a search returned, by the judge's own flags and best level. */
  private gates(list: readonly HeroView[], flag?: number): void {
    const { cells, radius } = this.region;
    for (const v of list) {
      if (v.side !== this.p.side) this.fault('gates', `${v.id} is of side ${v.side}`);
      if (v.level > this.best)
        this.fault('gates', `${v.id} is of level ${v.level}, over ${this.best}`);
      const far = flag === undefined ? this.toFlag(v.cell) : metersApart(this.flags[flag], cells[v.cell].dir, radius); // prettier-ignore
      if (far > 100_001)
        this.fault('gates', `${v.id} is ${Math.round(far / 1000)} km from every flag`);
    }
  }

  /** What a sighting says against those before it. */
  see(v: HeroView): void {
    const list = this.sightings.get(v.id);
    const now: Seen = {
      hour: v.hour,
      level: v.level,
      cell: v.cell,
      dir: v.dir,
      place: v.place,
      spell: v.spell,
    };
    const died = this.dead.get(v.id);
    if (died !== undefined && v.status !== 'dead')
      this.fault('back from the dead', `${v.id} fell in hour ${died}`);
    if (v.status === 'dead') return;
    this.seeSpell(v, list?.[list.length - 1]);
    if (!list) {
      this.sightings.set(v.id, [now]);
      return;
    }
    const old = list[list.length - 1];
    if (now.level < old.level)
      this.fault('level fell', `${v.id} went from ${old.level} to ${now.level}`);
    const far = metersApart(old.dir, now.dir, this.region.radius);
    const hours = now.hour - old.hour;
    if (hours === 0 && far > 1)
      this.fault('two places', `${v.id} is in two places ${Math.round(far)} m apart in one hour`);
    if (hours > 0 && far > travel(hours))
      this.fault('too fast', `${v.id} went ${Math.round(far / 1000)} km in ${hours} h`);
    if (hours > 0 || now.level !== old.level || now.spell !== old.spell) list.push(now);
  }

  /** The books after time has passed: the sums must follow from what the ticks report. */
  private time(hours: number, r: Good): void {
    const { census } = this.p;
    this.hour += hours;
    if (this.p.hour !== this.hour) this.fault('balance', 'the clock is off');
    const sides = this.region.sides.length;
    const { strata } = this;
    const each = CLASS_COUNT * BANDS;
    const sum = (a: Int32Array, side: number): number => {
      let n = 0;
      for (let from = side * each; from < a.length; from += strata)
        for (let k = from; k < from + each; k++) n += a[k];
      return n;
    };
    const change = new Array<number>(sides).fill(0);
    for (const t of r.ticks ?? [])
      for (let s = 0; s < sides; s++) change[s] += t.arrivals[s] - t.losses[s] - t.retirements[s];
    for (const f of r.fates ?? []) {
      const v = this.p.hero(f.hero)!;
      if (f.what === 'fell') {
        this.dead.set(f.hero, f.hour);
        if (v.status !== 'dead')
          this.fault('back from the dead', `${f.hero} fell and is ${v.status}`);
        // The followed fall between the ticks, one by one.
        if (f.followed) change[v.side]--;
      }
      if (f.what === 'fell' || f.what === 'stopped') {
        this.roll.delete(f.hero);
        this.view.delete(f.hero);
        this.followed.delete(f.hero);
      }
    }
    for (let s = 0; s < sides; s++) {
      const old = sum(this.free, s) + sum(this.held, s);
      const now = sum(census.free, s) + sum(census.held, s);
      if (now - old !== change[s])
        this.fault('balance', `side ${s} changed by ${now - old}, the ticks say ${change[s]}`);
      if (this.p.total(s) !== now) this.fault('accounts', `the total of side ${s} is off`);
    }
    for (let k = 0; k < census.free.length; k++)
      if (census.free[k] < 0 || census.held[k] < 0)
        this.fault('accounts', `stratum ${k} is negative`);
    // Those out of the field are the judge's own list, each where they stand now.
    this.free = census.free.slice();
    this.held = new Int32Array(this.held.length);
    for (const id of this.kept()) this.held[this.at(this.p.hero(id)!)]++;
    if (this.played) this.last = this.p.hero(this.played);
    this.whole();
  }
  /** Everyone the books have out of the field. */
  kept(): Set<string> {
    const out = new Set([...this.roll, ...this.view]);
    for (const id of this.followed) if (!this.retiredNow.has(id)) out.add(id);
    if (this.played) out.add(this.played);
    return out;
  }

  private compare(touched: ReadonlySet<number>): void {
    if (this.commands % FULL === 0) return this.whole();
    const { free, held } = this.p.census;
    for (const k of touched)
      if (free[k] !== this.free[k] || held[k] !== this.held[k]) {
        this.fault('accounts', `stratum ${k}: ${free[k]} free and ${held[k]} held, by the books ${this.free[k]} and ${this.held[k]}`); // prettier-ignore
        this.free[k] = free[k];
        this.held[k] = held[k];
      }
  }
  private whole(): void {
    const { free, held } = this.p.census;
    for (let k = 0; k < free.length; k++)
      if (free[k] !== this.free[k] || held[k] !== this.held[k]) {
        this.fault('accounts', `stratum ${k}: ${free[k]} free and ${held[k]} held, by the books ${this.free[k]} and ${this.held[k]}`); // prettier-ignore
        this.free = free.slice();
        this.held = held.slice();
        return;
      }
  }
  /** The free of a stratum, and those of it in the player's view, whom a search may list as well. */
  atHand(cell: number, side: number, role: number, band: number): number {
    const at = cell * this.strata + (side * CLASS_COUNT + role) * BANDS + band;
    const view = [...this.view].filter(
      (id) => !this.roll.has(id) && this.at(this.p.hero(id)!) === at,
    );
    return this.free[at] + view.length;
  }
  private readonly nearest = new Map<number, { flags: number; far: number }>();
  /** Meters from the middle of a cell to the nearest of the judge's flags. */
  private toFlag(cell: number): number {
    const { cells, radius } = this.region;
    const n = this.nearest.get(cell) ?? { flags: 0, far: Infinity };
    for (; n.flags < this.flags.length; n.flags++)
      n.far = Math.min(n.far, metersApart(this.flags[n.flags], cells[cell].dir, radius));
    this.nearest.set(cell, n);
    return n.far;
  }

  /**
   * Looks up everyone ever seen, to learn who has fallen since: the record of a hero says so (P-027,
   * section 1). Returns the views.
   */
  poll(ids: Iterable<string> = this.sightings.keys()): HeroView[] {
    const out: HeroView[] = [];
    const knowing = new Map<string, number>();
    for (const id of ids) {
      const v = this.p.hero(id);
      if (!v) {
        this.fault('back from the dead', `${id} is not known any more`);
        continue;
      }
      out.push(v);
      if (v.status === 'dead') {
        if (!this.dead.has(id)) this.dead.set(id, this.hour);
      } else if (this.dead.has(id)) this.fault('back from the dead', `${id} is ${v.status}`);
      if (v.spell && v.status !== 'dead' && v.status !== 'retired') {
        const what = `${v.side} ${v.spell}`;
        knowing.set(what, (knowing.get(what) ?? 0) + 1);
      }
    }
    // Those the judge knows are some of all.
    for (const s of this.p.spells())
      s.users.forEach((n, side) => {
        const mine = knowing.get(`${side} ${s.id}`) ?? 0;
        if (mine > n) this.fault('spells', `${mine} known heroes of side ${side} know ${s.id}, the count says ${n}`); // prettier-ignore
      });
    return out;
  }

  /** The deeds against the sightings and against each other. */
  deeds(): void {
    const { cells, radius } = this.region;
    // Everyone in a cell keeps near one of its settlements, so a deed was done round one of them.
    const between = (from: readonly (readonly number[])[], cell: number): number =>
      Math.min(...from.flatMap((a) => cells[cell].settlements.map((h) => metersApart(a, h.dir, radius)))); // prettier-ignore
    const isTooFar = (from: readonly (readonly number[])[], cell: number, hours: number): boolean =>
      between(from, cell) - POPULATION.round > travel(Math.abs(hours));
    const places = (cell: number): HeroView['dir'][] => cells[cell].settlements.map((h) => h.dir);
    const mine = new Map<string, { hour?: number; year?: number; cell: number; levels: readonly [number, number] }[]>(); // prettier-ignore
    this.p.deeds().forEach((d, n) => {
      if (d.claimants.length > d.room)
        this.fault(
          'deed overfull',
          `deed ${n} took ${d.room} and has ${d.claimants.length} claimants`,
        );
      if (new Set(d.claimants).size !== d.claimants.length)
        this.fault('deed overfull', `deed ${n} has a claimant twice`);
      for (const id of d.claimants) mine.set(id, [...(mine.get(id) ?? []), d]);
    });
    for (const [id, list] of mine) {
      const seen = this.sightings.get(id) ?? [];
      const died = this.dead.get(id);
      list.forEach((d, k) => {
        for (const e of list.slice(k + 1)) {
          if (d.year !== undefined && d.year === e.year && d.cell !== e.cell)
            this.fault('deeds overlap', `${id} did two deeds in ${d.year}`);
          if (
            d.hour !== undefined &&
            e.hour !== undefined &&
            isTooFar(places(d.cell), e.cell, d.hour - e.hour)
          )
            this.fault('deeds overlap', `${id} was at two deeds at hours ${d.hour} and ${e.hour}`);
        }
        if (d.hour === undefined) return;
        if (died !== undefined && d.hour > died)
          this.fault('back from the dead', `${id} did a deed after death`);
        for (const s of seen) {
          if (isTooFar([s.dir], d.cell, d.hour - s.hour))
            this.fault('deeds overlap', `${id} was seen in cell ${s.cell} at hour ${s.hour} and did a deed in ${d.cell} at ${d.hour}`); // prettier-ignore
          if (s.hour < d.hour ? s.level > d.levels[1] : s.level < d.levels[0])
            this.fault('deeds overlap', `${id} was of level ${s.level} at hour ${s.hour}, and the deed at ${d.hour} is of ${d.levels.join(' to ')}`); // prettier-ignore
        }
      });
    }
  }
}
