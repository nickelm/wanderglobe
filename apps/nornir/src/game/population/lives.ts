/**
 * The followed heroes (D-166), one by one: P-027's abstract tier, a simulation that touches a hero only
 * when what they are doing ends. Each keeps a standing order (D-192):
 *
 *   adventure   eight active hours a day in stretches of one to three, on a hunt, an errand or under the
 *               ground, as their traits have it; a journey when the law of the field sends them on
 *   rest        at the nearest inn, until the player returns
 *   settle      at a trade in the nearest friendly settlement, until the player calls them back
 *   retire      the same for good: they leave the count of adventurers (`Population`)
 *
 * An active hour brings what it brings anyone in the field, in levels and in danger. A followed hero of
 * the player's own side who loses a fight comes out of it alive six times in ten; the 120 seconds in which
 * the player could step in (P-027, section 6) need a clock that runs by seconds, and are not here.
 */
import { exp } from '../../history/maths';
import { FOR } from './draws';
import type { Lots } from './draws';
import { FOLLOWED } from './heroes';
import type { Heroes } from './heroes';
import type { Laws } from './laws';
import { ACTIVITIES, bandOf, POPULATION } from './numbers';
import type { Places } from './places';
import { RESTING, TRAVELING } from './places';

export const ORDERS = ['adventure', 'rest', 'settle', 'retire'] as const;
export type Order = (typeof ORDERS)[number];

export type Happening = 'followed' | 'level' | 'journey' | 'escape' | 'order';
export interface Entry {
  hour: number;
  what: Happening;
  cell: number;
  /** The level reached, or the order given. */
  value: number;
}

export interface Life {
  order: Order;
  /** The hour at which what they do now ends, and the active hours left in the day after it. */
  until: number;
  left: number;
  /** Hours of what they do now that count as active. */
  active: number;
  /** Draws made so far. */
  drawn: number;
  /** Index into `TRADES`, −1 for none. */
  trade: number;
  log: Entry[];
}

/** What `Lives` asks of the authority: every change of level, place or life goes through it. */
export interface Fortune {
  move(i: number, to: number, hour: number): void;
  raise(i: number, by: number, hour: number): void;
  fall(i: number, hour: number): void;
  isOwn(i: number): boolean;
}

const HUNT = ACTIVITIES.indexOf('hunting');
const QUEST = ACTIVITIES.indexOf('questing');
const DELVE = ACTIVITIES.indexOf('delving');
/** What an hour of each brings beside an ordinary hour: levels, danger. */
const YIELD = [
  { activity: HUNT, levels: 1, danger: 1 },
  { activity: QUEST, levels: 0.95, danger: 0.8 },
  { activity: DELVE, levels: 1.15, danger: 1.5 },
] as const;
const MORNING = 7;

export class Lives {
  /** Of everyone followed, and of those who were when they fell, retired or were played: for the log. */
  readonly of = new Map<number, Life>();

  constructor(
    private readonly heroes: Heroes,
    private readonly laws: Laws,
    private readonly lots: Lots,
    private readonly places: Places,
    private readonly fortune: Fortune,
  ) {}

  begin(i: number, order: Order, hour: number): Life {
    const log = this.of.get(i)?.log ?? [];
    const life: Life = { order, until: hour + 1, left: 0, active: 0, drawn: 0, trade: -1, log };
    // The rest of a day begun is spent as anyone's is; the hour itself as they were seen in it.
    life.left = Math.max(0, Math.min(POPULATION.activeHours, 18 - (hour % 24)));
    this.of.set(i, life);
    return life;
  }

  note(i: number, hour: number, what: Happening, value: number): void {
    this.of.get(i)?.log.push({ hour, what, cell: this.heroes.cell[i], value });
  }

  private draw(i: number, life: Life): number {
    return this.lots.at(FOR.abstract, this.heroes.key(i), life.drawn++);
  }
  trait(i: number, axis: number): number {
    return 2 * this.lots.at(FOR.trait, this.heroes.key(i), axis) - 1;
  }

  /** Shares of a hero's active hours: the bold and the greedy go under the ground, the kind on errands. */
  private mix(i: number): number[] {
    const w = [
      exp(0.4 * this.trait(i, 0)),
      exp(-0.5 * this.trait(i, 1) + 0.3 * this.trait(i, 5)),
      0.4 * exp(0.7 * this.trait(i, 0) + 0.3 * this.trait(i, 1)),
    ];
    const sum = w[0] + w[1] + w[2];
    return w.map((x) => x / sum);
  }

  /** Lives everyone's life up to an hour. */
  run(to: number): void {
    for (const [i, life] of this.of) {
      if (life.order !== 'adventure') continue;
      while (life.until <= to && this.heroes.status[i] === FOLLOWED) this.next(i, life);
    }
  }

  /** Ends what a hero is at, and begins the next thing. */
  private next(i: number, life: Life): void {
    const h = this.heroes;
    const hour = life.until;
    if (life.active > 0 && !this.outcome(i, life, hour)) return;
    life.active = 0;
    const time = ((hour % 24) + 24) % 24;
    if (time === MORNING) {
      life.left = POPULATION.activeHours;
      const band = bandOf(Math.floor(h.level[i]));
      const p = 1 - exp(-this.laws.moveRate(h.cell[i], h.side(i), band));
      if (this.draw(i, life) < p && !this.places.isOnTheWay(i, hour)) {
        const way = this.laws.wayAt(h.cell[i], h.side(i), band, this.draw(i, life));
        this.fortune.move(i, this.laws.region.cells[h.cell[i]].ways[way].to, hour);
        this.note(i, hour, 'journey', 0);
      }
    }
    if (this.places.isOnTheWay(i, hour)) {
      const far = this.places.arrival(i) - hour;
      return this.start(i, life, TRAVELING, far, Math.min(far, life.left));
    }
    if (time < MORNING || life.left === 0)
      return this.start(i, life, RESTING, time < MORNING ? MORNING - time : 24 + MORNING - time, 0);
    const mix = this.mix(i);
    const u = this.draw(i, life);
    const pick = u < mix[0] ? 0 : u < mix[0] + mix[1] ? 1 : 2;
    const hours = Math.min(life.left, 1 + Math.floor(3 * this.draw(i, life)));
    this.start(i, life, YIELD[pick].activity, hours, hours);
  }

  private start(i: number, life: Life, activity: number, hours: number, active: number): void {
    this.heroes.activity[i] = activity;
    life.until += hours;
    life.active = active;
    life.left -= active;
  }

  /** What the active hours just past brought; false if the hero did not live through them. */
  private outcome(i: number, life: Life, hour: number): boolean {
    const h = this.heroes;
    const mix = this.mix(i);
    const mean = (what: 'levels' | 'danger'): number =>
      YIELD.reduce((sum, y, k) => sum + mix[k] * y[what], 0);
    const y = YIELD.find((x) => x.activity === h.activity[i]);
    const levels = y ? y.levels / mean('levels') : 1;
    const danger = y ? y.danger / mean('danger') : 1;
    const own = this.fortune.isOwn(i);
    // A hero who may escape loses the more fights for it: those who die are as many as in the field.
    const lost = own ? 1 - POPULATION.escape : 1;
    const perHour = this.laws.deaths[h.cell[i]] / POPULATION.activeHours;
    const risk = 1 - exp((-perHour * life.active * danger) / lost);
    if (this.draw(i, life) < risk) {
      if (!own || this.draw(i, life) >= POPULATION.escape) {
        this.fortune.fall(i, hour);
        return false;
      }
      this.note(i, hour, 'escape', 0);
    }
    const luck = 1 + POPULATION.luck * (2 * this.draw(i, life) - 1);
    const days = (life.active * levels * luck) / POPULATION.activeHours;
    this.fortune.raise(i, this.laws.gained(h.cell[i], h.level[i], h.isInFirstBand(i), days), hour);
    return true;
  }
}

/** Trades of a settlement: who takes them up, by class and by a trait and its sign. */
export const TRADES: readonly { name: string; classes?: readonly number[]; axis?: number; sign?: number }[] = [
  { name: 'keeps the smithy', classes: [0, 1] },
  { name: 'is captain of the gate', classes: [0, 1] },
  { name: 'reads and writes for the village', classes: [2, 3] },
  { name: 'tends the herb garden', classes: [4] },
  { name: 'keeps the shrine', classes: [4], axis: 2, sign: 1 },
  { name: 'hunts for the village', classes: [5] },
  { name: 'runs the ferry', classes: [5, 6] },
  { name: 'keeps a stall at the market', axis: 1, sign: 1 },
  { name: 'works a farm at the edge of the village', axis: 4, sign: -1 },
  { name: 'keeps the inn' },
  { name: 'trains the young' },
]; // prettier-ignore
/** The trades of those who retire for good (D-193). */
export const RETIRED_TRADES = [9, 10] as const;
