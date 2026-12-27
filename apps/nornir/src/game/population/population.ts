/**
 * The population of a region (P-027; WP-3.3): the field, the people picked out of it, and the one
 * authority that changes either (section 11). Everything that happens is a `Command`, a plain value,
 * so a game can be logged and played again:
 *
 *   const p = new Population(region, { side: 0 });
 *   p.apply({ do: 'search', query: { levels: [10, 20], classes: ['priest'] } });
 *   p.apply({ do: 'follow', hero: '41.62.0' });
 *   p.apply({ do: 'pass', hours: 24 });
 *
 * **Where a person and a count could part ways**, and what is done about it:
 *
 * - *A stratum shrinks and grows again.* A tick draws strangers only, and slots are handed to those
 *   never seen (`heroes.ts`): nobody the player knows is dropped, replaced or met twice.
 * - *A person let go has no room when they come back.* They are let go into the count and stay one of
 *   it (`Field.known`). Each tick moves, levels and may kill them by the same law as the strangers,
 *   and the count goes with them. So P-027's projection runs a tick at a time instead of all at once
 *   at the next search, and costs what the living who were seen cost, of whom there are never more
 *   than adventurers. Run at the next search it would find the field moved on without them.
 * - *A held hero's stratum loses members.* The tick draws from the free alone. Someone held has a
 *   fate of their own by the same law, and falls, if they fall, with their name.
 * - *Two searches in one hour with a tick between.* A tick happens as the clock comes to a whole hour,
 *   and everyone's place is a matter of the hour, so there is no hour with a tick inside it.
 * - *Unfollowed far from where they were followed.* They are counted where they stand, at the level
 *   they have; their name and past stay those of the slot they were first met in.
 * - *A claim whose hero is let go and moves on.* It is written into the deed, under the hero's number.
 *   Only a first meeting looks into the past for claims; after it a hero gains a deed by being there.
 * - *A released hero outgrows the gate.* They live on and are met, but no search returns them until
 *   the player's best is as good. One the player has played can always be taken up again: else a
 *   hero left alone for a week could be lost to their own player.
 * - *A flag in another side's land.* It stands and reaches as any does, and finds those of the
 *   player's side who are there: near the border some, in a hostile heartland none.
 */
import { rng } from '@nickelm/wanderglobe/core';
import type { Rng } from '@nickelm/wanderglobe/core';
import type { ClassId } from '../classes';
import { FOR, Lots } from './draws';
import { Field } from './field';
import type { TickReport } from './field';
import {
  DEAD,
  FOLLOWED,
  FREE,
  Heroes,
  keyFromId,
  keyOf,
  KNOWN_HAND,
  MADE,
  NO_SPELL,
  PLAYED,
  RETIRED,
  SHOWN,
  sideOf,
  STAR,
  stratumOf,
} from './heroes';
import type { Status } from './heroes';
import { lawsOf, within } from './laws';
import type { Laws } from './laws';
import { campWords, Ledger } from './ledger';
import type { Deed, PlayDeed } from './ledger';
import { Lives, ORDERS, RETIRED_TRADES, TRADES } from './lives';
import type { Order } from './lives';
import {
  ACTIVITIES,
  bandOf,
  BANDS,
  CLASS_COUNT,
  CLASSES_OF,
  firstOf,
  POPULATION,
  RHYTHM,
} from './numbers';
import type { Activity } from './numbers';
import { Pasts } from './past';
import { Places, RESTING, TRAVELING } from './places';
import { metersBetween, waysFrom } from './region';
import { Magic, MAGIC } from './resonance';
import type { Casters, MagicSave, MagicTuning, SpellView } from './resonance';
import { FORM_OF, FORMS } from './spells';
import type { Direction, Region } from './region';

export interface Query {
  /** First and last level; the gate caps the last. */
  levels?: readonly [number, number];
  classes?: readonly ClassId[];
  activities?: readonly Activity[];
  /** Cells to look in, of those within reach. */
  cells?: readonly number[];
  /** Round this flag alone. */
  flag?: number;
  /** Part of a name: finds only heroes seen before. */
  name?: string;
  limit?: number;
}

export type Command =
  /** Opens the roll of adventurers, or asks it something else: who was in it is let go. */
  | { do: 'search'; query: Query }
  /** Asks the open roll something narrower or wider: who still fits stays. */
  | { do: 'refine'; query: Query }
  | { do: 'close' }
  /** Everyone in a cell, or at one of its settlements, of any side and level: whom the player meets there. */
  | { do: 'look'; cell: number; settlement?: number }
  | { do: 'look away' }
  | { do: 'follow'; hero: string }
  | { do: 'unfollow'; hero: string }
  /** A new hero of level 1 at the side's start, whom the player then plays. */
  | { do: 'create'; role: ClassId }
  | { do: 'play'; hero: string }
  /** The played hero gains levels, by the player's hand. */
  | { do: 'gain'; levels: number }
  /** The played hero sets out for a neighboring cell. */
  | { do: 'travel'; to: number }
  /** The player leaves the played hero: a flag goes up where they stand. */
  | { do: 'leave'; order: Order; follow: boolean }
  | { do: 'unretire'; hero: string }
  /** Goes back to a flag: searches with no flag named look round this one first. */
  | { do: 'return'; flag: number }
  /**
   * Trainers of a side, the player's if none is named, begin to teach a spell that was lost or is
   * another side's; the hero in the player's hand is the first to learn it, if it is of their form.
   */
  | { do: 'recover'; spell: string; side?: number }
  /** They cease to teach it: who knows it keeps it until they choose another. */
  | { do: 'forget'; spell: string; side?: number }
  | { do: 'pass'; hours: number };

export interface HeroView {
  id: string;
  name: string;
  sex: 'f' | 'm';
  role: ClassId;
  side: number;
  level: number;
  cell: number;
  dir: Direction;
  activity: Activity;
  place: string;
  /** The hour this is true of. */
  hour: number;
  status: 'free' | 'shown' | 'followed' | 'played' | 'dead' | 'retired';
  followed: boolean;
  order?: Order;
  /** The spell a caster lives by: the id of one of `spells`. */
  spell?: string;
}

/** What became of someone held, in the roll, in view or followed, while time passed. */
export interface Fate {
  hero: string;
  hour: number;
  what: 'fell' | 'stopped' | 'rose' | 'learned';
  level: number;
  cell: number;
  followed: boolean;
}

export type Result =
  | { ok: false; why: string }
  | {
      ok: true;
      /** The roll, or those in view, or the one hero a command was about. */
      heroes?: HeroView[];
      /** For a search: the heroes the player follows, wherever they are, who fit it. */
      followed?: HeroView[];
      flag?: number;
      ticks?: TickReport[];
      fates?: Fate[];
    };

export interface Flag {
  cell: number;
  dir: Direction;
  hour: number;
}

export interface Options {
  /** Index of the player's side. */
  side: number;
  /** The world's own by default. */
  seed?: string;
  tickHours?: number;
  /** Adventurers per inhabitant. */
  share?: number;
  /** Numbers of the spells' laws, where they are not `MAGIC`'s. */
  magic?: Partial<MagicTuning>;
}

export const POPULATION_VERSION = 2;
export interface PopulationSave {
  v: typeof POPULATION_VERSION;
  seed: string;
  side: number;
  tickHours: number;
  share: number;
  magic: Partial<MagicTuning>;
  hour: number;
  best: number;
  focus: number;
  flags: Flag[];
  free: Uint16Array;
  held: Uint16Array;
  camps: Uint8Array;
  heroes: Record<string, ArrayBufferView>;
  ledger: Record<string, ArrayLike<number>>;
  lives: [number, ReturnType<Lives['begin']>][];
  spells: MagicSave;
  roll: number[];
  view: number[];
}

/** One who matches a query: a hero with a record, or a slot nobody has been seen in. */
export interface Match {
  key: number;
  /** Number of the record, −1 for a stranger. */
  hero: number;
  cell: number;
  stratum: number;
  slot: number;
  level: number;
}

const STATUS = ['free', 'shown', 'followed', 'played', 'dead', 'retired'] as const;
const no = (why: string): Result => ({ ok: false, why });

export class Population {
  /** World hours since the game began at midnight before day 0; below 0 while the field warms up. */
  hour: number;
  /** The highest level the player has reached with a hero: no search goes above it (D-194). */
  best = 1;
  readonly flags: Flag[] = [];
  private focus = -1;
  /** 1 for a cell within reach of one of the first `reachedBy` flags. */
  private readonly reached: Uint8Array;
  private reachedBy = 0;
  readonly field: Field;
  readonly heroes: Heroes;
  readonly ledger: Ledger;
  readonly lives: Lives;
  readonly places: Places;
  readonly pasts: Pasts;
  readonly laws: Laws;
  protected readonly magic: Magic;
  /** 1 for a camp that is cleared, `camps.each` to a cell. */
  protected readonly camps: Uint8Array;
  protected roll: number[] = [];
  protected view: number[] = [];
  protected readonly lots: Lots;
  /** Heroes free or shown by the stratum they stand in. */
  private readonly standing = new Map<number, number[]>();
  protected fates: Fate[] = [];
  readonly seed: string;
  readonly side: number;
  readonly tickHours: number;
  private readonly share: number;
  private readonly tuned: Partial<MagicTuning>;

  constructor(
    readonly region: Region,
    options: Options,
    saved?: PopulationSave,
  ) {
    const { side, seed = region.seed, tickHours = POPULATION.tickHours, share = POPULATION.share, magic = {} } = options; // prettier-ignore
    if (!region.sides[side]) throw new RangeError(`population: no side ${side}`);
    if (!Number.isInteger(tickHours) || tickHours < 1 || tickHours > 72)
      throw new RangeError(`population: a tick of ${tickHours} hours`);
    this.seed = seed;
    this.side = side;
    this.tickHours = tickHours;
    this.share = share;
    this.tuned = { ...magic };
    this.lots = new Lots(seed);
    this.laws = lawsOf(region, tickHours / 24);
    this.field = new Field(region, this.laws, share);
    this.reached = new Uint8Array(region.cells.length);
    this.camps = new Uint8Array(region.cells.length * POPULATION.camps.each);
    this.heroes = saved ? Heroes.load(saved.heroes) : new Heroes();
    this.magic = this.magicOf({ ...MAGIC, ...magic });
    this.places = new Places(region, this.heroes, this.lots);
    this.ledger = new Ledger(region, (d) => this.wordsOf(d));
    this.pasts = new Pasts(region, this.heroes, this.ledger, this.lots, this.laws);
    this.lives = new Lives(this.heroes, this.laws, this.lots, this.places, {
      move: (i, to, hour) => this.move(i, to, hour),
      raise: (i, by, hour) => this.raise(i, by, hour),
      fall: (i, hour) => this.fall(i, hour),
      isOwn: (i) => this.heroes.side(i) === side,
    });
    if (saved) {
      this.hour = saved.hour;
      this.best = saved.best;
      this.focus = saved.focus;
      this.flags.push(...saved.flags.map((f) => ({ ...f })));
      this.field.free.set(saved.free);
      this.field.held.set(saved.held);
      this.camps.set(saved.camps);
      this.magic.load(saved.spells);
      this.ledger.load(saved.ledger);
      for (const [i, life] of saved.lives) this.lives.of.set(i, structuredClone(life));
      this.roll = [...saved.roll];
      this.view = [...saved.view];
      for (let i = 0; i < this.heroes.count; i++) {
        const s = this.heroes.status[i];
        if (s === FREE) this.field.known[this.at(i)]++;
        if (s === FREE || s === SHOWN) this.stand(i);
      }
      return;
    }
    this.hour = -24 * POPULATION.warmUpDays;
    this.field.settle(rng(seed, 'population-field').fork('start'));
    this.magic.enter(
      rng(seed, 'population-spells').fork('start'),
      this.casters(),
      this.casters(true),
    );
    this.magic.resound(1);
    this.pass(24 * POPULATION.warmUpDays + POPULATION.startHour);
    const start = region.sides[side].start;
    // The game opens at the side's start; there is something to come back to before anyone is left.
    this.plant(start, region.cells[start].settlements[0].dir);
  }

  // ---- What a view may read ----

  hero(id: string): HeroView | undefined {
    const i = this.heroes.find(keyFromId(id));
    return i < 0 ? undefined : this.viewOf(i);
  }
  /** A cell's strata: free and held. Read only. */
  get census(): { strata: number; free: Int32Array; held: Int32Array } {
    return this.field;
  }
  /** Every spell there is here, known or lost, with its users and its resonance. */
  spells(): SpellView[] {
    return this.magic.views();
  }
  /** Every deed a hero may claim or has claimed, with those who have. */
  deeds(): (Deed & { claimants: string[] })[] {
    const { ledger, heroes } = this;
    return Array.from({ length: ledger.count }, (_, n) => ({
      ...ledger.deed(n),
      claimants: (ledger.claims.get(n) ?? []).map((i) => heroes.id(i)),
    }));
  }
  /** Adventurers of a side: those of the field and those held out of it. */
  total(side: number): number {
    let sum = 0;
    const { strata, free, held } = this.field;
    for (let at = 0; at < free.length; at++)
      if (sideOf(at % strata) === side) sum += free[at] + held[at];
    return sum;
  }
  /** Whether a cell lies within reach of a flag: its middle within 100 km (D-217). */
  isWithin(cell: number, flag: number): boolean {
    const { cells, radius } = this.region;
    return metersBetween(this.flags[flag].dir, cells[cell].dir, radius) <= POPULATION.reach;
  }
  /** How many of a band and side are at each activity in a cell this hour, in the order of `ACTIVITIES`. */
  activities(cell: number, side: number, band: number): number[] {
    let n = 0;
    for (let role = 0; role < CLASS_COUNT; role++) {
      const at = this.index(cell, stratumOf(side, role, band));
      n += this.field.free[at] + this.shownIn(at).length;
    }
    return this.split(cell, side, band, n);
  }

  // ---- The authority ----

  apply(c: Command): Result {
    switch (c.do) {
      case 'search':
        return this.search(c.query, false);
      case 'refine':
        return this.search(c.query, true);
      case 'close':
        this.setRoll([]);
        return { ok: true };
      case 'look':
        return this.look(c.cell, c.settlement);
      case 'look away':
        this.setView([]);
        return { ok: true };
      case 'create':
        return this.create(c.role);
      case 'gain':
        return this.gain(c.levels);
      case 'travel':
        return this.travel(c.to);
      case 'leave':
        return this.leave(c.order, c.follow);
      case 'return':
        if (!this.flags[c.flag]) return no('there is no such flag');
        this.focus = c.flag;
        return { ok: true, flag: c.flag };
      case 'recover':
      case 'forget':
        return this.teach(c.spell, c.side ?? this.side, c.do === 'recover');
      case 'pass': {
        if (!Number.isInteger(c.hours) || c.hours < 1) return no('time passes in whole hours');
        const ticks = this.pass(c.hours);
        const fates = this.fates;
        this.fates = [];
        return { ok: true, ticks, fates };
      }
      case 'follow':
      case 'unfollow':
      case 'play':
      case 'unretire': {
        const i = this.heroes.find(keyFromId(c.hero));
        if (i < 0) return no('nobody has seen such a hero');
        if (this.heroes.status[i] === DEAD) return no('the hero is dead');
        return this[c.do](i);
      }
    }
  }

  // ---- Counting ----

  private index(cell: number, stratum: number): number {
    return cell * this.field.strata + stratum;
  }
  /** Where a hero is counted. */
  private at(i: number): number {
    return this.index(this.heroes.cell[i], this.heroes.stratum(i));
  }
  /** How many in a stratum of a cell nobody has ever seen. */
  protected strangers(at: number): number {
    return this.field.free[at] - this.field.known[at];
  }
  private stand(i: number): void {
    const at = this.at(i);
    const list = this.standing.get(at);
    if (list) list.push(i);
    else this.standing.set(at, [i]);
  }
  /** Those in a stratum with a record, free or shown, in the order of their keys. */
  private residents(at: number): number[] {
    const h = this.heroes;
    return [...(this.standing.get(at) ?? [])].sort((a, b) => h.key(a) - h.key(b));
  }
  private shownIn(at: number): number[] {
    return (this.standing.get(at) ?? []).filter((i) => this.heroes.status[i] === SHOWN);
  }

  /** Takes a hero out of the counts, as they stand, or puts them back; every change goes between the two. */
  private count(i: number, by: 1 | -1): void {
    const at = this.at(i);
    const s = this.heroes.status[i];
    if (s === FREE) {
      this.field.free[at] += by;
      this.field.known[at] += by;
    } else if (this.heroes.isHeld(i)) this.field.held[at] += by;
    if (s !== FREE && s !== SHOWN) return;
    if (by > 0) this.stand(i);
    else {
      const list = this.standing.get(at)!;
      list.splice(list.indexOf(i), 1);
    }
  }
  protected become(i: number, status: Status): void {
    this.count(i, -1);
    this.heroes.status[i] = status;
    this.count(i, 1);
  }
  protected move(i: number, to: number, hour: number): void {
    this.count(i, -1);
    this.heroes.from[i] = this.heroes.cell[i];
    this.heroes.cell[i] = to;
    this.heroes.moved[i] = hour;
    this.count(i, 1);
  }
  protected raise(i: number, by: number, hour: number): void {
    const h = this.heroes;
    const before = Math.floor(h.level[i]);
    this.count(i, -1);
    h.level[i] = Math.min(50.999, h.level[i] + by);
    this.count(i, 1);
    const level = Math.floor(h.level[i]);
    if (level === before) return;
    this.lives.note(i, hour, 'level', level);
    if (h.isHeld(i)) this.tell(i, hour, 'rose');
  }
  private tell(i: number, hour: number, what: Fate['what']): void {
    const h = this.heroes;
    const followed = (h.flags[i] & STAR) !== 0;
    this.fates.push({ hero: h.id(i), hour, what, level: Math.floor(h.level[i]), cell: h.cell[i], followed }); // prettier-ignore
  }
  /**
   * Ends a hero's days in the field: `moved` is the hour of it from now on. Who gives up arms on the
   * road still walks to its end, so their journey stays as it is.
   */
  private end(i: number, status: Status, hour: number): void {
    const h = this.heroes;
    const isOnTheWay = this.places.isOnTheWay(i, hour);
    if (!isOnTheWay) h.from[i] = h.cell[i];
    this.become(i, status);
    if (!isOnTheWay || status === DEAD) h.moved[i] = hour;
    this.roll = this.roll.filter((x) => x !== i);
    this.view = this.view.filter((x) => x !== i);
  }
  /** A hero falls: one of the losses of the hour, and the one with this name. */
  protected fall(i: number, hour: number): void {
    const h = this.heroes;
    const held = h.isHeld(i);
    this.ledger.lose(hour, h.cell[i], h.stratum(i), 1, 1);
    this.end(i, DEAD, hour);
    if (held) this.tell(i, hour, 'fell');
  }

  // ---- Time ----

  private pass(hours: number): TickReport[] {
    const reports: TickReport[] = [];
    const end = this.hour + hours;
    while (this.hour < end) {
      const tick = (Math.floor(this.hour / this.tickHours) + 1) * this.tickHours;
      this.hour = Math.min(end, tick);
      this.lives.run(this.hour);
      if (this.hour === tick) reports.push(this.tick());
    }
    return reports;
  }

  protected tick(): TickReport {
    const { field, hour } = this;
    const days = this.tickHours / 24;
    const r = rng(this.seed, 'population-field').fork(String(Math.round(hour / this.tickHours)));
    const spells = rng(this.seed, 'population-spells').fork(
      String(Math.round(hour / this.tickHours)),
    );
    const report = field.report(hour);
    // What was done in the hours before the tick was done where people were.
    this.camp(r, days, report);
    field.tick(r, days, hour <= 0, report, (cell, stratum, n) =>
      this.ledger.lose(hour, cell, stratum, n, 0),
    );
    for (let i = 0; i < this.heroes.count; i++)
      if (this.heroes.status[i] <= SHOWN) this.live(i, hour, days, report);
    const casters = this.casters();
    this.magic.thin(spells, casters);
    this.magic.study(spells, days, casters);
    for (let i = 0; i < this.heroes.count; i++)
      if (this.goesToTrainers(i) && this.magic.studyOne(i, hour, days) && this.heroes.isHeld(i))
        this.tell(i, hour, 'learned');
    field.arrive(r, days, hour <= 0, report);
    this.magic.enter(spells, this.casters(), casters);
    this.magic.spread(days);
    this.magic.resound();
    return report;
  }

  protected magicOf(
    tuning: MagicTuning,
    make = (...a: ConstructorParameters<typeof Magic>) => new Magic(...a),
  ): Magic {
    return make(this.region, this.heroes, this.lots, rng(this.seed, 'spells'), tuning);
  }
  /** The strangers who cast, by side, form and cell; or none of them, in the same shape. */
  private casters(none = false): Casters {
    const { free, known } = this.field;
    return this.region.sides.map((_, side) =>
      FORMS.map((_f, form) =>
        this.region.cells.map((_c, cell) => {
          let n = 0;
          if (!none)
            for (let role = 0; role < CLASS_COUNT; role++)
              for (let b = 0; b < BANDS && FORM_OF[role] === form; b++) {
                const at = this.index(cell, stratumOf(side, role, b));
                n += free[at] - known[at];
              }
          return n;
        }),
      ),
    );
  }
  /** The strangers of a side who cast a form, by their keys. */
  private castersOf(side: number, form: number): number[] {
    const out: number[] = [];
    for (let cell = 0; cell < this.region.cells.length; cell++)
      for (let role = 0; role < CLASS_COUNT; role++)
        for (let b = 0; b < BANDS && FORM_OF[role] === form; b++) {
          const stratum = stratumOf(side, role, b);
          const { free, known } = this.field;
          const at = this.index(cell, stratum);
          for (const slot of this.heroes.unseen(cell, stratum, free[at] - known[at]))
            out.push(keyOf(cell, stratum, slot));
        }
    return out;
  }
  /** Those in the player's hand choose for themselves, and those at rest or at a trade learn nothing. */
  private goesToTrainers(i: number): boolean {
    const s = this.heroes.status[i];
    return s <= SHOWN || (s === FOLLOWED && this.lives.of.get(i)!.order === 'adventure');
  }
  private teach(spell: string, side: number, on: boolean): Result {
    const why = this.magic.teach(spell, side, on);
    if (why !== undefined) return no(why);
    const i = this.played();
    const k = this.magic.find(spell);
    if (
      on &&
      i >= 0 &&
      side === this.side &&
      FORM_OF[this.heroes.role(i)] === this.magic.spells[k].form
    )
      // prettier-ignore
      this.heroes.spell[i] = k;
    return { ok: true };
  }

  /** One tick for someone with a record, by the law and in the order of the strangers' (`Field.tick`). */
  protected live(i: number, hour: number, days: number, report: TickReport): void {
    const { heroes: h, laws, lots } = this;
    const key = h.key(i);
    const side = h.side(i);
    const band = bandOf(Math.floor(h.level[i]));
    const kind = this.field.kindOf(h.cell[i], band);
    report.people[kind]++;
    if (lots.at(FOR.loss, key, hour) < within(laws.deaths[h.cell[i]], days)) {
      this.fall(i, hour);
      report.losses[side]++;
      report.lost[kind]++;
      return;
    }
    const traveling = this.places.isOnTheWay(i, hour);
    if (!traveling && lots.at(FOR.retire, key, hour) < within(laws.stops[band], days)) {
      const held = h.isHeld(i);
      this.end(i, RETIRED, hour);
      if (held) this.tell(i, hour, 'stopped');
      report.retirements[side]++;
      return;
    }
    const luck = 1 + POPULATION.luck * (2 * lots.at(FOR.luck, key, hour) - 1);
    this.raise(i, laws.gained(h.cell[i], h.level[i], h.isInFirstBand(i), days * luck), hour);
    const now = bandOf(Math.floor(h.level[i]));
    if (now > band) report.rose[kind]++;
    if (traveling) return;
    if (lots.at(FOR.move, key, hour) >= within(laws.moveRate(h.cell[i], side, now), days)) return;
    const way = laws.wayAt(h.cell[i], side, now, lots.at(FOR.way, key, hour));
    this.move(i, this.region.cells[h.cell[i]].ways[way].to, hour);
  }

  /**
   * The camps: those with enough adventurers of their level about are cleared, by a company of one side,
   * and fill again in time. The company is drawn from everyone of that side and level there. Those of
   * them who have names claim their part of the deed; the other places stay open.
   */
  private camp(r: Rng, days: number, report: TickReport): void {
    const { region, heroes: h, camps, ledger } = this;
    const C = POPULATION.camps;
    const { free, held, strata } = this.field;
    // Those the player follows are about too, if adventure is what they were told.
    const abroad = new Map<number, number[]>();
    for (const [i, life] of this.lives.of)
      if (h.status[i] === FOLLOWED && life.order === 'adventure')
        abroad.set(h.cell[i], [...(abroad.get(h.cell[i]) ?? []), i]);
    region.cells.forEach((_c, cell) => {
      const busy = new Set<number>();
      for (let k = 0; k < C.each; k++) {
        const band = this.campBand(cell, k);
        const low = Math.max(0, band - 1);
        const high = Math.min(BANDS - 1, band + 1);
        const about = region.sides.map((_, side) => {
          let n = 0;
          for (let role = 0; role < CLASS_COUNT; role++)
            for (let b = low; b <= high; b++) n += free[cell * strata + stratumOf(side, role, b)];
          return n;
        });
        const named = region.sides.map((_, side) => {
          const all = [...(abroad.get(cell) ?? [])];
          for (let role = 0; role < CLASS_COUNT; role++)
            for (let b = low; b <= high; b++) {
              const at = this.index(cell, stratumOf(side, role, b));
              if (held[at] > 0 || this.field.known[at] > 0) all.push(...this.residents(at));
            }
          return all.filter((i) => h.side(i) === side && bandOf(Math.floor(h.level[i])) >= low && bandOf(Math.floor(h.level[i])) <= high && !busy.has(i) && !this.places.isOnTheWay(i, this.hour)).sort((x, y) => h.key(x) - h.key(y)); // prettier-ignore
        });
        // The held stand beside the free.
        named.forEach((list, side) => (about[side] += list.filter((i) => h.isHeld(i)).length));
        const n = about.reduce((x, y) => x + y, 0);
        const at = cell * C.each + k;
        if (camps[at]) {
          if (r.nextFloat() >= within(C.refill / (1 + n / 10), days)) continue;
          camps[at] = 0;
          report.campsFilled++;
          continue;
        }
        if (n === 0 || r.nextFloat() >= within(C.clear * n, days)) continue;
        let left = r.nextFloat() * n;
        const side = Math.max(
          0,
          about.findIndex((x) => (left -= x) < 0),
        );
        const company = Math.min(about[side], 1 + r.int(C.company));
        if (company === 0) continue;
        camps[at] = 1;
        report.campsCleared++;
        const deed = ledger.record({ hour: this.hour, cell, side, band, camp: k, company });
        let seats = company;
        let others = about[side];
        for (const i of named[side]) {
          if (seats > 0 && this.lots.at(FOR.party, h.key(i), this.hour, k) < seats / others) {
            ledger.claim(deed, i);
            busy.add(i);
            seats--;
          }
          others--;
        }
      }
    });
  }
  private campBand(cell: number, k: number): number {
    const shift = this.lots.at(FOR.camp, cell, k) * 10 - 5;
    return bandOf(Math.max(1, Math.min(50, Math.round(this.region.cells[cell].level + shift))));
  }
  private wordsOf(d: PlayDeed): string {
    const { settlements } = this.region.cells[d.cell];
    const near = settlements[Math.floor(this.lots.at(FOR.camp, d.cell, d.camp, 1) * Math.min(3, settlements.length))]; // prettier-ignore
    const level = Math.min(50, firstOf(d.band) + 2);
    const at = near.id < 0 ? this.places.near(d.cell) : `the country round ${near.name}`;
    return campWords(
      level,
      this.lots.at(FOR.camp, d.cell, d.camp, Math.floor(d.hour / 24) + 2),
      at,
    );
  }

  // ---- Who is where, doing what ----

  /** Splits a number over the activities of the hour: whole numbers, right on average over many cells. */
  private split(cell: number, side: number, band: number, n: number): number[] {
    const time = ((this.hour % 24) + 24) % 24;
    const { shares } = RHYTHM.find((x) => time < x.until)!;
    const { border } = this.region.cells[cell];
    const u = this.lots.at(FOR.round, cell * 100 + side * BANDS + band, this.hour);
    let sum = 0;
    let before = 0;
    return ACTIVITIES.map((name, k) => {
      const share = name === 'skirmishing' ? (border ? shares[k] : 0) : name === 'hunting' && !border ? shares[k] + shares[5] : shares[k]; // prettier-ignore
      sum += share * n;
      const upTo = k === ACTIVITIES.length - 1 ? n : Math.min(n, Math.floor(sum + u));
      const mine = Math.max(0, upTo - before);
      before = Math.max(before, upTo);
      return mine;
    });
  }

  /**
   * What everyone of a band and side in a cell is doing this hour: the hour's counts, dealt over the
   * people in an order drawn for the hour. Who has been looked at this hour keeps what they were
   * seen at, and who is on a journey travels; the rest is dealt over the others. So taking someone
   * out of the field, or putting them back, changes nobody else's hour.
   */
  private doing(cell: number, side: number, band: number): Map<number, number> {
    const h = this.heroes;
    const out = new Map<number, number>();
    const others: number[] = [];
    let n = 0;
    const settled: number[] = [];
    for (let role = 0; role < CLASS_COUNT; role++) {
      const stratum = stratumOf(side, role, band);
      const at = this.index(cell, stratum);
      const strangers = this.strangers(at);
      const known = this.standing.get(at) ?? [];
      n += strangers + known.length;
      for (const j of h.unseen(cell, stratum, strangers)) others.push(keyOf(cell, stratum, j));
      for (const i of known) {
        const key = h.key(i);
        if (h.last[i] === this.hour) out.set(key, h.activity[i]);
        else if (this.places.isOnTheWay(i, this.hour)) out.set(key, TRAVELING);
        else {
          others.push(key);
          continue;
        }
        settled.push(out.get(key)!);
      }
    }
    const left = this.split(cell, side, band, n);
    for (const a of settled) left[a]--;
    const order = others
      .map((key) => ({ key, u: this.lots.at(FOR.order, key, this.hour) }))
      .sort((a, b) => a.u - b.u || a.key - b.key);
    let a = 0;
    for (const { key } of order) {
      while (a < left.length && left[a] <= 0) a++;
      out.set(key, a < left.length ? a : RESTING);
      if (a < left.length) left[a]--;
    }
    return out;
  }

  // ---- Searching ----

  /** The highest level a search returns. */
  protected gate(): number {
    return this.best;
  }
  protected isReached(cell: number, flag?: number): boolean {
    if (flag !== undefined) return this.isWithin(cell, flag);
    // Flags stay for good, so what each new one reaches is added to what the others did.
    for (; this.reachedBy < this.flags.length; this.reachedBy++)
      for (let c = 0; c < this.reached.length; c++)
        if (this.isWithin(c, this.reachedBy)) this.reached[c] = 1;
    return this.reached[cell] === 1;
  }

  protected matches(q: Query): Match[] {
    const { heroes: h, region } = this;
    const [low, top] = q.levels ?? [1, 50];
    const high = Math.min(top, this.gate());
    const roles = (q.classes ?? CLASSES_OF).map((c) => CLASSES_OF.indexOf(c));
    const wanted = q.activities?.map((a) => ACTIVITIES.indexOf(a));
    const name = q.name?.toLowerCase();
    const out: Match[] = [];
    if (low > high) return out;
    for (let cell = 0; cell < region.cells.length; cell++) {
      if (q.cells && !q.cells.includes(cell)) continue;
      if (!this.isReached(cell, q.flag)) continue;
      for (let band = bandOf(Math.max(1, low)); band <= bandOf(high); band++) {
        let doing: Map<number, number> | undefined;
        const take = (m: Match): void => {
          if (Math.floor(m.level) < low || Math.floor(m.level) > high) return;
          if (wanted) {
            doing ??= this.doing(cell, this.side, band);
            if (!wanted.includes(doing.get(m.key)!)) return;
          }
          if (name !== undefined && (m.hero < 0 || !this.nameOf(m.hero).text.toLowerCase().includes(name))) return; // prettier-ignore
          out.push(m);
        };
        for (const role of roles) {
          const stratum = stratumOf(this.side, role, band);
          const at = this.index(cell, stratum);
          for (const i of this.standing.get(at) ?? [])
            take({ key: h.key(i), hero: i, cell, stratum, slot: -1, level: h.level[i] });
          if (name !== undefined) continue;
          for (const slot of h.unseen(cell, stratum, this.strangers(at))) {
            const key = keyOf(cell, stratum, slot);
            take({ key, hero: -1, cell, stratum, slot, level: this.pasts.levelMet(key, band, this.hour) }); // prettier-ignore
          }
        }
      }
    }
    return out;
  }

  /**
   * Those of the roll who still fit when it is refined, then familiar faces, the last seen first, then
   * strangers, every so-many-th of them all in the order of their cells and strata, which gives each
   * cell and stratum its share. The roll is told by level.
   */
  private search(q: Query, refine: boolean): Result {
    if (q.flag !== undefined && !this.flags[q.flag]) return no('there is no such flag');
    const h = this.heroes;
    const limit = Math.max(0, Math.min(POPULATION.roll, q.limit ?? POPULATION.roll));
    const old = new Set(refine ? this.roll : []);
    if (!refine) this.setRoll([]);
    const focused = q.flag ?? (this.focus >= 0 ? this.focus : undefined);
    let all = this.matches({ ...q, flag: focused });
    // Round the flag the player went back to first, and farther only if that gives too few.
    if (q.flag === undefined && focused !== undefined && all.length < limit) all = this.matches(q);
    const kept = all.filter((m) => m.hero >= 0 && old.has(m.hero));
    const met = all
      .filter((m) => m.hero >= 0 && !old.has(m.hero))
      .sort((a, b) => h.last[b.hero] - h.last[a.hero] || a.key - b.key);
    const chosen = [...kept, ...met].slice(0, limit);
    const strangers = all.filter((m) => m.hero < 0);
    const more = Math.min(strangers.length, limit - chosen.length);
    const u = this.lots.at(FOR.pick, 0, this.hour);
    for (let k = 0; k < more; k++)
      chosen.push(strangers[Math.floor(((k + u) * strangers.length) / more)]);
    const roll = this.show(chosen);
    this.setRoll(roll);
    const heroes = roll
      .map((i) => this.viewOf(i))
      .sort((a, b) => b.level - a.level || keyFromId(a.id) - keyFromId(b.id));
    const [low, high] = q.levels ?? [1, 50];
    const followed = [...this.lives.of.keys()]
      .filter((i) => h.status[i] === FOLLOWED)
      .map((i) => this.viewOf(i))
      .filter(
        (v) =>
          v.level >= low &&
          v.level <= high &&
          (!q.classes || q.classes.includes(v.role)) &&
          (!q.activities || q.activities.includes(v.activity)) &&
          (!q.name || v.name.toLowerCase().includes(q.name.toLowerCase())),
      )
      .sort((a, b) => b.level - a.level || keyFromId(a.id) - keyFromId(b.id));
    return { ok: true, heroes, followed };
  }

  /** Gives each of those chosen a record, if they had none, and holds them out of the field. */
  private show(chosen: readonly Match[]): number[] {
    const h = this.heroes;
    // Everyone's hour is read before anyone's changes.
    const doing = new Map<number, Map<number, number>>();
    const now = chosen.map((m) => {
      const band = bandOf(Math.floor(m.level));
      const side = sideOf(m.stratum);
      const group = (m.cell * 8 + side) * BANDS + band;
      let map = doing.get(group);
      if (!map) doing.set(group, (map = this.doing(m.cell, side, band)));
      return map.get(m.key)!;
    });
    return chosen.map((m, k) => {
      let i = m.hero;
      if (i < 0) {
        // Their spell first: the line it is dealt over is that of the strangers, them among it.
        const strangers = (side: number, form: number): number[] => this.castersOf(side, form);
        const tick = Math.floor(this.hour / this.tickHours);
        const spell = this.magic.meet(m.key, m.stratum, tick, strangers);
        i = h.add(m.cell, m.stratum, m.slot, m.level, this.hour);
        h.spell[i] = spell;
        // They were one of the free all along; now they have a name.
        this.field.known[this.at(i)]++;
        this.stand(i);
        this.pasts.claim(i);
      }
      this.become(i, SHOWN);
      h.last[i] = this.hour;
      h.activity[i] = now[k];
      return i;
    });
  }

  private setRoll(next: number[]): void {
    const old = this.roll;
    this.roll = next;
    this.release(old);
  }
  private setView(next: number[]): void {
    const old = this.view;
    this.view = next;
    this.release(old);
  }
  /** Puts back into the field whoever is in neither list and is nobody's to keep. */
  protected release(heroes: readonly number[]): void {
    for (const i of heroes)
      if (this.heroes.status[i] === SHOWN && !this.roll.includes(i) && !this.view.includes(i))
        this.become(i, FREE);
  }

  private look(cell: number, settlement?: number): Result {
    if (!this.region.cells[cell]) return no('there is no such cell');
    const { heroes: h, field } = this;
    const found: Match[] = [];
    for (let stratum = 0; stratum < field.strata; stratum++) {
      const at = this.index(cell, stratum);
      for (const i of this.residents(at))
        found.push({ key: h.key(i), hero: i, cell, stratum, slot: -1, level: h.level[i] });
      for (const slot of h.unseen(cell, stratum, this.strangers(at))) {
        const key = keyOf(cell, stratum, slot);
        const level = this.pasts.levelMet(key, stratum % BANDS, this.hour);
        found.push({ key, hero: -1, cell, stratum, slot, level });
      }
    }
    const here = found.filter(
      (m) => settlement === undefined || this.places.baseOf(m.key, cell) === settlement,
    );
    const view = this.show(here);
    this.setView(view);
    return { ok: true, heroes: view.map((i) => this.viewOf(i)) };
  }

  // ---- Following and playing ----

  private one(i: number): Result {
    return { ok: true, heroes: [this.viewOf(i)] };
  }
  private star(i: number, on: boolean): void {
    this.heroes.flags[i] = on ? this.heroes.flags[i] | STAR : this.heroes.flags[i] & ~STAR;
  }

  private follow(i: number): Result {
    const h = this.heroes;
    if (h.flags[i] & STAR) return no('the player follows them already');
    if (h.status[i] === PLAYED) this.star(i, true);
    else if (h.status[i] === SHOWN) {
      this.star(i, true);
      this.become(i, FOLLOWED);
      this.setRoll(this.roll.filter((x) => x !== i));
      this.setView(this.view.filter((x) => x !== i));
      this.lives.begin(i, 'adventure', this.hour);
      this.lives.note(i, this.hour, 'followed', 0);
    } else return no('only a hero in front of the player can be followed');
    return this.one(i);
  }

  /** Lets a followed hero go: back into the field where they stand, whatever they had been told. */
  private unfollow(i: number): Result {
    const h = this.heroes;
    if (!(h.flags[i] & STAR)) return no('the player does not follow them');
    this.star(i, false);
    if (h.status[i] === FOLLOWED) {
      this.become(i, FREE);
      this.lives.of.delete(i);
      h.last[i] = this.hour;
    }
    return this.one(i);
  }

  private played(): number {
    return this.heroes.status.subarray(0, this.heroes.count).indexOf(PLAYED);
  }

  private create(role: ClassId): Result {
    if (this.played() >= 0) return no('the player leaves one hero before they make another');
    const h = this.heroes;
    const { start } = this.region.sides[this.side];
    const stratum = stratumOf(this.side, CLASSES_OF.indexOf(role), 0);
    const i = h.add(start, stratum, h.nextMade(start, stratum), 1, this.hour);
    h.flags[i] = MADE | KNOWN_HAND;
    this.magic.begin(i, this.hour);
    // A record begins as free: count it in, then out again into the player's hand.
    this.count(i, 1);
    this.become(i, PLAYED);
    this.setRoll([]);
    return this.one(i);
  }

  private play(i: number): Result {
    const h = this.heroes;
    if (this.played() >= 0) return no('the player leaves one hero before they take up another');
    if (h.side(i) !== this.side) return no('the hero is of another side');
    if (h.status[i] !== SHOWN && h.status[i] !== FOLLOWED)
      return no(h.status[i] === RETIRED ? 'the hero has retired' : 'the hero is not at hand');
    if (h.level[i] >= this.best + 1 && !(h.flags[i] & KNOWN_HAND))
      return no('the hero is above any level the player has reached');
    if (h.status[i] === SHOWN && !this.roll.includes(i) && !this.isReached(h.cell[i]))
      return no('the hero is out of reach');
    h.last[i] = this.hour;
    h.flags[i] |= KNOWN_HAND;
    this.become(i, PLAYED);
    this.roll = this.roll.filter((x) => x !== i);
    this.view = this.view.filter((x) => x !== i);
    this.setRoll([]);
    return this.one(i);
  }

  private gain(levels: number): Result {
    const i = this.played();
    if (i < 0) return no('the player plays nobody');
    if (!Number.isInteger(levels) || levels < 1) return no('levels come whole');
    this.raise(i, levels, this.hour);
    this.fates = [];
    this.best = Math.max(this.best, Math.floor(this.heroes.level[i]));
    return this.one(i);
  }

  private travel(to: number): Result {
    const i = this.played();
    if (i < 0) return no('the player plays nobody');
    if (this.places.isOnTheWay(i, this.hour)) return no('the hero is on the way');
    if (!this.region.cells[this.heroes.cell[i]].ways.some((w) => w.to === to))
      return no('no way leads there from here');
    // By the player's hand in the middle of an hour: they are gone with the next.
    this.move(i, to, this.hour + 1);
    return this.one(i);
  }

  protected plant(cell: number, dir: Direction): number {
    this.flags.push({ cell, dir, hour: this.hour });
    return this.flags.length - 1;
  }

  private leave(order: Order, follow: boolean): Result {
    const i = this.played();
    if (i < 0) return no('the player plays nobody');
    if (!ORDERS.includes(order)) return no('there is no such order');
    if (!follow && order !== 'adventure') return no('only a followed hero keeps an order');
    const h = this.heroes;
    // They stand where the player has them, not where they were when the player took them up.
    if (h.last[i] !== this.hour) h.activity[i] = RESTING;
    const flag = this.plant(h.cell[i], this.places.at(i, h.activity[i], this.hour));
    this.focus = flag;
    this.star(i, follow);
    h.last[i] = this.hour;
    if (!follow) this.become(i, FREE);
    else {
      this.become(i, FOLLOWED);
      const life = this.lives.begin(i, order, this.hour);
      this.lives.note(i, this.hour, 'order', ORDERS.indexOf(order));
      if (order !== 'adventure') this.goToTown(i);
      if (order === 'settle') life.trade = this.tradeOf(i);
      if (order === 'retire') {
        this.end(i, RETIRED, this.hour);
        life.trade = RETIRED_TRADES[Math.floor(this.lots.at(FOR.trade, h.key(i)) * RETIRED_TRADES.length)]; // prettier-ignore
      }
    }
    return { ok: true, heroes: [this.viewOf(i)], flag };
  }

  /** Sends a hero to the nearest settlement that is not a hostile side's, if they are not at one. */
  private goToTown(i: number): void {
    const { cells, sides } = this.region;
    const h = this.heroes;
    if (this.places.isOnTheWay(i, this.hour)) return;
    const isGood = (c: number): boolean =>
      cells[c].settlements[0].id >= 0 &&
      (cells[c].side < 0 || sides[h.side(i)].stances[cells[c].side] !== 'hostile');
    if (isGood(h.cell[i])) return;
    const { cost } = waysFrom(cells, [h.cell[i]]);
    let best = -1;
    for (let c = 0; c < cells.length; c++)
      if (isGood(c) && (best < 0 || cost[c] < cost[best])) best = c;
    if (best >= 0) this.move(i, best, this.hour + 1);
  }

  private tradeOf(i: number): number {
    const role = this.heroes.role(i);
    const suits = TRADES.flatMap((t, k) =>
      (!t.classes || t.classes.includes(role)) &&
      (t.axis === undefined || this.lives.trait(i, t.axis) * t.sign! > 0.3) &&
      !(RETIRED_TRADES as readonly number[]).includes(k)
        ? [k]
        : [],
    );
    return suits[Math.floor(this.lots.at(FOR.trade, this.heroes.key(i)) * suits.length)];
  }

  /** Any retired hero of the player's side comes back, at the level they left with, and is followed. */
  private unretire(i: number): Result {
    const h = this.heroes;
    if (h.status[i] !== RETIRED) return no('the hero has not retired');
    if (h.side(i) !== this.side) return no('the hero is of another side');
    if (!this.places.isOnTheWay(i, this.hour)) h.from[i] = h.cell[i];
    this.star(i, true);
    this.become(i, FOLLOWED);
    h.activity[i] = RESTING;
    this.lives.begin(i, 'adventure', this.hour);
    this.lives.note(i, this.hour, 'order', 0);
    return this.one(i);
  }

  // ---- People ----

  nameOf(i: number): { text: string; sex: 'f' | 'm' } {
    const { home } = this.pasts.of(i);
    const { names } = this.region.cultures[home.culture];
    const given = names[Math.floor(this.lots.at(FOR.name, this.heroes.key(i)) * names.length)];
    return { text: `${given.text} of ${home.name}`, sex: given.sex };
  }

  /** What a hero is doing this hour: the same whether they were looked at in it or not. */
  private activityOf(i: number): number {
    const h = this.heroes;
    const s = h.status[i];
    if (this.places.isTraveling(i, this.hour)) return TRAVELING;
    if (s === FOLLOWED || h.last[i] === this.hour) return h.activity[i];
    if (s !== FREE && s !== SHOWN) return RESTING;
    const hour = this.doing(h.cell[i], h.side(i), bandOf(Math.floor(h.level[i])));
    return hour.get(h.key(i)) ?? RESTING;
  }

  private viewOf(i: number): HeroView {
    const h = this.heroes;
    const { text: name, sex } = this.nameOf(i);
    const s = h.status[i];
    const life = this.lives.of.get(i);
    const activity = this.activityOf(i);
    return {
      id: h.id(i),
      name,
      sex,
      role: CLASSES_OF[h.role(i)],
      side: h.side(i),
      level: Math.floor(h.level[i]),
      cell: h.cell[i],
      dir: this.places.at(i, activity, this.hour),
      activity: ACTIVITIES[activity],
      place: this.places.words(i, activity, this.hour),
      hour: this.hour,
      status: STATUS[s],
      followed: (h.flags[i] & STAR) !== 0,
      ...(life && s === FOLLOWED ? { order: life.order } : {}),
      ...(h.spell[i] !== NO_SPELL ? { spell: this.magic.spells[h.spell[i]].id } : {}),
    };
  }

  // ---- Saving ----

  save(): PopulationSave {
    const { free, held } = this.field;
    return {
      v: POPULATION_VERSION,
      seed: this.seed,
      side: this.side,
      tickHours: this.tickHours,
      share: this.share,
      magic: { ...this.tuned },
      hour: this.hour,
      best: this.best,
      focus: this.focus,
      flags: this.flags.map((f) => ({ ...f })),
      free: Uint16Array.from(free),
      held: Uint16Array.from(held),
      camps: this.camps.slice(),
      heroes: this.heroes.save(),
      ledger: this.ledger.save(),
      lives: [...this.lives.of].map(([i, life]) => [i, structuredClone(life)]),
      roll: [...this.roll],
      view: [...this.view],
      spells: this.magic.save(),
    };
  }

  static load(region: Region, saved: PopulationSave): Population {
    if (saved.v !== POPULATION_VERSION)
      throw new Error(`population: a save of version ${String(saved.v)}`);
    return new Population(region, saved, saved);
  }
}
