/**
 * What happens to an adventurer in a day, by band, side and cell: the one law that the field's counts,
 * the people picked out of them and the followed heroes all live by. Pure tables over a region.
 *
 * **Leveling.** One person takes `bandDays[b]` days through a band, so within it the level says how
 * long they have been there. A count knows no such thing: all it can do is let a share go up each day.
 * Of a band whose people enter at the bottom, die or stop at a rate H and leave at the top after T
 * days, that share is H / (e^(HT) − 1) a day, and in ticks of D days, (e^(HD) − 1) / (e^(HT) − 1) of
 * those who live through one. That is the field's `climb`; it differs by the danger of the cell.
 *
 * A count that loses a steady share has no memory: whoever is in it may leave tomorrow or in a month,
 * however long they have been there. So a person drawn from it must have a time left of that kind. If
 * persons were drawn at any depth of the band and then leveled at the usual pace, they would be out of
 * it in half the time, and looking at people would make them rise faster (the check of agreement found
 * them nearly twice as fast in the lowest band). Instead the rest of the band a person is first met in
 * goes by a law of its own: drawn evenly over the band (`depth`), the share d of it they have
 * behind them grows as e^(climb·t), so that the time left, −ln(d)/climb, is spread just as the
 * count's is. Near the top that is the usual pace; near the bottom it is slower, never faster. From
 * the next band on they enter at the bottom and level at the usual pace, as `climb` supposes.
 */
import { exp, log } from '../../history/maths';
import { BANDS, firstOf, POPULATION } from './numbers';
import type { Cell, Region, Stance } from './region';

const T = POPULATION;

/** Share of those exposed to a rate (per day) for some days who meet it. */
export const within = (rate: number, days: number): number => 1 - exp(-rate * days);

export class Laws {
  /** Deaths a day in each cell, and those who stop, by band. */
  readonly deaths: Float64Array;
  readonly stops: Float64Array;
  /** What part of a band rises to the next, as a rate a day, by cell and band; and where the danger is the mean. */
  readonly climb: Float64Array;
  private readonly middle: Float64Array;
  private readonly leaving: Float64Array;
  /** Moves a day, by cell, side and band, and the pull of each of the cell's ways. */
  private readonly moves: Float64Array;
  private readonly pulls: readonly (readonly number[])[];

  constructor(
    readonly region: Region,
    tickDays: number,
  ) {
    const { cells, sides } = region;
    this.deaths = Float64Array.from(cells, (c) => T.hazard * T.activeHours * c.danger);
    this.stops = new Float64Array(BANDS).fill(T.retire.any);
    this.stops[BANDS - 1] = T.retire.last;
    this.leaving = this.stops.map((s) => s + T.hazard * T.activeHours * T.danger.mean);
    const climbs = (deaths: number, b: number): number => {
      if (b === BANDS - 1) return 0;
      const h = deaths + this.stops[b];
      return -log(1 - (exp(h * tickDays) - 1) / (exp(h * T.bandDays[b]) - 1)) / tickDays;
    };
    this.middle = this.stops.map((_, b) => climbs(T.hazard * T.activeHours * T.danger.mean, b));
    this.climb = new Float64Array(cells.length * BANDS).map((_, k) =>
      climbs(this.deaths[Math.floor(k / BANDS)], k % BANDS),
    );

    this.moves = new Float64Array(cells.length * sides.length * BANDS);
    const pulls: number[][] = [];
    const open = sides.map((_, f) => cells.map((_c, i) => this.welcome(i, f)));
    cells.forEach((c, i) =>
      sides.forEach((_, f) => {
        for (let b = 0; b < BANDS; b++) {
          const k = this.at(i, f, b);
          const row = c.ways.map((w) => {
            const there = cells[w.to];
            return (
              open[f][w.to] *
              this.fit(there, b) *
              exp(-w.meters / T.move.far) *
              (w.road ? T.move.road : 1)
            );
          });
          pulls[k] = row;
          const best = Math.max(
            0,
            ...c.ways.map((w) => (open[f][w.to] > 0 ? this.fit(cells[w.to], b) : 0)),
          );
          const better = best > 0 ? Math.max(0, 1 - this.fit(c, b) / best) : 0;
          this.moves[k] = row.some((x) => x > 0) ? T.move.any + T.move.misfit * better : 0;
        }
      }),
    );
    this.pulls = pulls;
  }

  private at(cell: number, side: number, band: number): number {
    return (cell * this.region.sides.length + side) * BANDS + band;
  }

  /** How well a cell suits a band, 0..1. */
  fit(cell: Cell, band: number): number {
    return exp(-Math.abs(cell.level - (firstOf(band) + 2)) / T.move.levels);
  }

  /**
   * How freely one goes into a cell. Of a hostile side's land only what lies along the border is open
   * (D-216: no enemies in the heartland).
   */
  private welcome(cell: number, side: number): number {
    const { cells, sides } = this.region;
    const owner = cells[cell].side;
    const stance: Stance | 'nobody' = owner < 0 ? 'nobody' : sides[side].stances[owner];
    if (stance === 'hostile' && !cells[cell].ways.some((w) => cells[w.to].side === side)) return 0;
    return T.move.welcome[stance];
  }

  moveRate(cell: number, side: number, band: number): number {
    return this.moves[this.at(cell, side, band)];
  }

  /** The pull of each of a cell's ways, in their order. */
  pullsOf(cell: number, side: number, band: number): readonly number[] {
    return this.pulls[this.at(cell, side, band)];
  }

  /** The way taken at a draw `u` in [0, 1). */
  wayAt(cell: number, side: number, band: number, u: number): number {
    const row = this.pullsOf(cell, side, band);
    let left = u * row.reduce((a, b) => a + b, 0);
    let last = -1;
    for (let i = 0; i < row.length; i++) {
      if (!(row[i] > 0)) continue;
      last = i;
      if ((left -= row[i]) < 0) break;
    }
    return last;
  }

  /** Levels a day of someone at a level, on average. */
  static pace(level: number): number {
    return T.bandLevels / T.bandDays[Math.min(BANDS - 1, Math.floor((level - 1) / T.bandLevels))];
  }

  /** Days in the field from one level (with its fraction) down to another at the average pace. */
  static daysBetween(low: number, high: number): number {
    let days = 0;
    for (let b = 0; b < BANDS; b++) {
      const from = Math.max(low, firstOf(b));
      const to = Math.min(high, firstOf(b) + T.bandLevels);
      if (to > from) days += (to - from) * (T.bandDays[b] / T.bandLevels);
    }
    return days;
  }

  /** The level someone had `days` before they were at `level`, not below 1. */
  static levelBefore(level: number, days: number): number {
    let at = level;
    for (let b = BANDS - 1; b >= 0 && days > 0; b--) {
      if (at <= firstOf(b)) continue;
      const per = T.bandDays[b] / T.bandLevels;
      const spent = Math.min(days, (at - firstOf(b)) * per);
      at -= spent / per;
      days -= spent;
    }
    return at;
  }

  /** The level, with its fraction, of someone drawn from a band at `u` in [0, 1). */
  depth(band: number, u: number): number {
    return firstOf(band) + T.bandLevels * Math.min(0.9999, u);
  }

  /** Levels gained in some days in the field, by someone who may still be in the band they were met in. */
  gained(cell: number, level: number, isFirstBand: boolean, days: number): number {
    const band = Math.min(BANDS - 1, Math.floor((level - 1) / T.bandLevels));
    if (!isFirstBand || band === BANDS - 1) return Laws.pace(level) * days;
    // Below a hundredth the wait would be months for nothing anyone could see.
    const d = Math.max(0.01, (level - firstOf(band)) / T.bandLevels);
    const climb = this.climb[cell * BANDS + band];
    const left = -log(d) / climb;
    const top = firstOf(band) + T.bandLevels;
    if (days >= left) return top - level + Laws.pace(top) * (days - left);
    return Math.max(0, firstOf(band) + T.bandLevels * d * exp(climb * days) - level);
  }

  /** Shares of the bands in a side that has long lived by these laws, up to band `last`. */
  shares(last: number): number[] {
    const out: number[] = [];
    let enter = 1;
    for (let b = 0; b <= last; b++) {
      out.push(enter / (this.leaving[b] + this.middle[b]));
      enter = out[b] * this.middle[b];
    }
    const sum = out.reduce((x, y) => x + y, 0);
    return out.map((x) => x / sum);
  }
}

const made = new WeakMap<Region, Map<number, Laws>>();
/** The laws of a region for a length of tick, worked out once. */
export function lawsOf(region: Region, tickDays: number): Laws {
  const all = made.get(region) ?? new Map<number, Laws>();
  made.set(region, all);
  const laws = all.get(tickDays) ?? new Laws(region, tickDays);
  all.set(tickDays, laws);
  return laws;
}
