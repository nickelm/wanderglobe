/**
 * The field (P-027, section 1): how many adventurers of each stratum are in each cell, in whole
 * numbers, and a tick of its time.
 *
 * Three counts per stratum. `free` are those of the field, whom a search may still return. Some of
 * them have been seen before and let go, `known` of them: they are people with a record, counted here
 * and nowhere else. `held` are those out of the field while they are looked at, followed or played.
 * So `free − known` are the strangers, and the sum of `free` and `held` is everyone.
 *
 * **A tick moves the strangers by lot and everyone with a record by their own** (`population.ts`). It
 * settles what would otherwise need repair: a stratum never holds fewer than the people known to be
 * in it, whoever comes back finds the place that was kept for them, nobody is counted among the dead
 * of a tick and walks on, and every life lost with a name is one of the losses of the field.
 */
import type { Rng } from '@nickelm/wanderglobe/core';
import { binomial, countOf, multinomial } from './draws';
import { bandIn, sideOf, stratumOf } from './heroes';
import type { Laws } from './laws';
import { within } from './laws';
import { BANDS, bandOf, CLASS_COUNT, POPULATION } from './numbers';
import type { Region } from './region';

/** What a tick did. Every list by side has one number per side of the region. */
export interface TickReport {
  hour: number;
  arrivals: number[];
  /** Lives lost and those who stopped, with a name or without, but for followed heroes. */
  losses: number[];
  retirements: number[];
  /**
   * By band, in the heartlands and then in the borderlands: the people the tick began with (all but
   * the followed and the played), and of them the lost, and those who rose a band.
   */
  people: number[];
  lost: number[];
  rose: number[];
  campsCleared: number;
  campsFilled: number;
}

export class Field {
  readonly strata: number;
  readonly free: Int32Array;
  readonly held: Int32Array;
  readonly known: Int32Array;
  /** Adventurers each side is kept at. */
  readonly target: readonly number[];

  constructor(
    readonly region: Region,
    readonly laws: Laws,
    share: number,
  ) {
    this.strata = region.sides.length * CLASS_COUNT * BANDS;
    const n = region.cells.length * this.strata;
    this.free = new Int32Array(n);
    this.held = new Int32Array(n);
    this.known = new Int32Array(n);
    this.target = region.sides.map((s) => Math.round(share * s.people));
  }

  /** A side's numbers at the outset: its share of the people, in bands that hold steady, where they fit. */
  settle(r: Rng): void {
    const { cells, sides } = this.region;
    const last = bandOf(POPULATION.startLevel);
    const shares = this.laws.shares(last);
    sides.forEach((_, side) => {
      const byBand: number[] = [];
      multinomial(r, this.target[side], shares, byBand);
      byBand.forEach((n, band) => {
        const byCell: number[] = [];
        const pull = cells.map((c) => (c.side === side ? c.people * this.laws.fit(c, band) : 0));
        multinomial(r, n, pull, byCell);
        byCell.forEach((m, cell) => {
          const byClass: number[] = [];
          multinomial(r, m, new Array<number>(CLASS_COUNT).fill(1), byClass);
          byClass.forEach((k, role) => {
            this.free[cell * this.strata + stratumOf(side, role, band)] += k;
          });
        });
      });
    });
  }

  report(hour: number): TickReport {
    const none = (n: number): number[] => new Array<number>(n).fill(0);
    const sides = this.region.sides.length;
    return {
      hour,
      arrivals: none(sides),
      losses: none(sides),
      retirements: none(sides),
      people: none(2 * BANDS),
      lost: none(2 * BANDS),
      rose: none(2 * BANDS),
      campsCleared: 0,
      campsFilled: 0,
    };
  }
  /** Where a report counts a band in a cell. */
  kindOf(cell: number, band: number): number {
    return band + (this.region.cells[cell].border ? BANDS : 0);
  }

  /**
   * The strangers' tick. The order is the law's, for them as for people with a record: some fall, some
   * stop, some rise a band, and then some move on. Before the game begins nobody rises past level 30:
   * who would, stops.
   */
  tick(
    r: Rng,
    days: number,
    quiet: boolean,
    report: TickReport,
    lose: (cell: number, stratum: number, count: number) => void,
  ): void {
    const { region, laws, strata, free, known } = this;
    const strangers = free.map((n, s) => n - known[s]);
    const top = bandOf(POPULATION.startLevel);
    const going: number[] = [];
    const stops = laws.stops.map((x) => within(x, days));
    for (let cell = 0; cell < region.cells.length; cell++) {
      const dies = within(laws.deaths[cell], days);
      const { ways } = region.cells[cell];
      const climb = Array.from({ length: BANDS }, (_, b) => within(laws.climb[cell * BANDS + b], days));
      for (let s = 0; s < strata; s++) {
        const at = cell * strata + s;
        const n = strangers[at];
        if (n === 0) continue;
        const side = sideOf(s);
        const band = bandIn(s);
        const kind = this.kindOf(cell, band);
        report.people[kind] += n;
        const fallen = binomial(r, n, dies);
        let stopped = binomial(r, n - fallen, stops[band]);
        let rise = binomial(r, n - fallen - stopped, climb[band]);
        const stay = n - fallen - stopped - rise;
        if (quiet && band === top) {
          stopped += rise;
          rise = 0;
        }
        report.losses[side] += fallen;
        report.lost[kind] += fallen;
        report.retirements[side] += stopped;
        report.rose[kind] += rise;
        if (fallen > 0) lose(cell, s, fallen);
        free[at] -= n;
        for (const [count, up] of [[stay, 0], [rise, 1]]) {
          if (count === 0) continue;
          const moved = binomial(r, count, within(laws.moveRate(cell, side, band + up), days));
          free[at + up] += count - moved;
          if (moved === 0) continue;
          multinomial(r, moved, laws.pullsOf(cell, side, band + up), going);
          ways.forEach((w, k) => (free[w.to * strata + s + up] += going[k]));
        }
      }
    } // prettier-ignore
  }

  /** New adventurers at each side's start: as many as it will lose, and a part of what it lacks. */
  arrive(r: Rng, days: number, quiet: boolean, report: TickReport): void {
    const { region, laws, strata, free, held } = this;
    const top = bandOf(POPULATION.startLevel);
    region.sides.forEach((side, f) => {
      let people = 0;
      let leaving = 0;
      for (let cell = 0; cell < region.cells.length; cell++)
        for (let s = stratumOf(f, 0, 0); s < stratumOf(f + 1, 0, 0); s++) {
          const n = free[cell * strata + s] + held[cell * strata + s];
          if (n === 0) continue;
          people += n;
          const stops = laws.stops[bandIn(s)] + (quiet && bandIn(s) === top ? laws.climb[cell * BANDS + top] : 0); // prettier-ignore
          leaving += n * within(laws.deaths[cell] + stops, days);
        }
      const short = (this.target[f] - people) * within(POPULATION.refill, days);
      const n = countOf(r, leaving + short);
      report.arrivals[f] += n;
      const byClass: number[] = [];
      multinomial(r, n, new Array<number>(CLASS_COUNT).fill(1), byClass);
      byClass.forEach((k, role) => (free[side.start * strata + stratumOf(f, role, 0)] += k));
    });
  }
}
