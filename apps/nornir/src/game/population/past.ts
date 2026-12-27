/**
 * A person's past (P-027, section 2), run backward from the level and the place where they were first
 * met, and the deeds of the record they were part of.
 *
 * The level curve has two stretches. Since the game began levels come at the field's pace, some two
 * days each. Before it, in the quiet years, they came one or two a year, and brought nobody past
 * level 30. So whoever the backward curve brings to level 1 since the beginning set out then, and
 * everyone else is a veteran of so many years.
 */
import { lerp } from '../../history/maths';
import { FOR } from './draws';
import type { Lots } from './draws';
import type { Heroes } from './heroes';
import { Laws } from './laws';
import type { Ledger } from './ledger';
import { POPULATION } from './numbers';
import { metersBetween, waysFrom } from './region';
import type { Hamlet, Region } from './region';

const P = POPULATION.past;
export const TRAITS = [
  ['cautious', 'bold'],
  ['generous', 'greedy'],
  ['skeptical', 'devout'],
  ['independent', 'loyal'],
  ['homeloving', 'restless'],
  ['solitary', 'sociable'],
  ['ruthless', 'honorable'],
] as const;

export interface Past {
  home: Hamlet;
  homeCell: number;
  /** Year of birth. */
  born: number;
  /** When they set out: a year of the quiet time, or an hour since the game began. */
  setOut: { year: number } | { hour: number };
  /** Level, with its fraction, when first met; and at the game's beginning for a veteran. */
  met: number;
  start: number;
  /** Levels a year before that. */
  pace: number;
}

export class Pasts {
  /** For each side, its settlements and the running sum of their weights. */
  private readonly homes: { cell: number; home: Hamlet; upTo: number }[][];
  /** For each side, the cell before each on the way from the start. */
  private readonly back: Int32Array[];

  constructor(
    private readonly region: Region,
    private readonly heroes: Heroes,
    private readonly ledger: Ledger,
    private readonly lots: Lots,
    private readonly laws: Laws,
  ) {
    this.back = region.sides.map((s) => waysFrom(region.cells, [s.start]).before);
    this.homes = region.sides.map((_, side) => {
      let sum = 0;
      return region.cells.flatMap((c, cell) =>
        c.side !== side
          ? []
          : c.settlements
              .filter((h) => h.id >= 0)
              .map((home) => ({ cell, home, upTo: (sum += home.people) })),
      );
    });
  }

  /**
   * The level a person of a band is met at: by the law of the band, and not above what the fastest
   * could have reached since the beginning, when nobody was above level 30.
   */
  levelMet(key: number, band: number, hour: number): number {
    const T = POPULATION;
    const most = T.startLevel + 0.99 + (hour / 24) * (T.bandLevels / T.bandDays[0]) * (1 + T.luck);
    const first = band * T.bandLevels + 1;
    const by = Math.min(most, this.laws.depth(band, this.lots.at(FOR.level, key)));
    // As the record keeps it (32 bits), and clear of the next band.
    return Math.fround(Math.max(first, Math.min(first + 4.999, by)));
  }

  of(i: number): Past {
    const h = this.heroes;
    const key = h.key(i);
    const list = this.homes[h.side(i)];
    const at = this.lots.at(FOR.home, key) * list[list.length - 1].upTo;
    const { cell, home } = list.find((x) => at < x.upTo) ?? list[list.length - 1];
    // The field and the slot give the level again, so the record need not hold it.
    const met = h.isMade(i) ? 1 : this.levelMet(key, h.firstBand(i), h.first[i]);
    const days = Math.max(0, h.first[i] / 24);
    const start = Laws.levelBefore(met, days);
    const pace = lerp(P.pace[0], P.pace[1], this.lots.at(FOR.pace, key));
    const age = Math.round(lerp(P.age[0], P.age[1], this.lots.at(FOR.age, key)));
    if (h.isMade(i) || start <= 1) {
      const since = h.isMade(i) ? 0 : Laws.daysBetween(1, met);
      const hour = Math.round(h.first[i] - 24 * since);
      return { home, homeCell: cell, born: this.region.year + 1 - age, setOut: { hour }, met, start: 1, pace }; // prettier-ignore
    }
    const known = Math.min(start, POPULATION.startLevel + 0.99);
    const year = this.region.year - Math.floor((known - 1) / pace);
    return { home, homeCell: cell, born: year - age, setOut: { year }, met, start: known, pace };
  }

  /** Level in a year before the game, 0 before they set out. */
  static inYear(p: Past, year: number, last: number): number {
    if (!('year' in p.setOut) || year < p.setOut.year) return 0;
    return Math.max(1, Math.floor(p.start - (last - year) * p.pace));
  }
  /** Level at an hour of play before the first meeting, 0 before they set out. */
  static atHour(p: Past, hour: number, first: number): number {
    if ('hour' in p.setOut && hour < p.setOut.hour) return 0;
    if (hour < 0) return Math.floor(p.start);
    return Math.max(1, Math.floor(Laws.levelBefore(p.met, (first - hour) / 24)));
  }

  /** Cells they came through: from home to where their side gathers, on to where they are, and round it. */
  private route(home: number, side: number, cell: number): Set<number> {
    const out = new Set<number>([cell]);
    for (const end of [home, cell]) for (let c = end; c >= 0; c = this.back[side][c]) out.add(c);
    for (const w of this.region.cells[cell].ways) out.add(w.to);
    return out;
  }

  /**
   * Claims for someone met for the first time: at most a few deeds that fit their side, their level at
   * the time and their road, with time to walk between them; and now and then a friend among the
   * nameless dead. Two deeds of one year in the history count as overlapping, since a year is all it
   * says. Claims are made once, here, and stand from then on.
   */
  claim(i: number): void {
    const h = this.heroes;
    if (h.isMade(i)) return;
    const { region, ledger, lots } = this;
    const key = h.key(i);
    const past = this.of(i);
    const side = h.side(i);
    const route = this.route(past.homeCell, side, h.cell[i]);
    const now = h.first[i];
    const chance = lerp(
      P.chance[0],
      P.chance[1],
      past.met / POPULATION.bandLevels / POPULATION.bands,
    );
    const taken: { hour: number; cell: number }[] = [{ hour: now, cell: h.cell[i] }];
    const years = new Set<number>();
    const fitting: { n: number; order: number }[] = [];
    for (const c of route)
      for (const n of ledger.deedsIn(c)) {
        const d = ledger.deed(n);
        if ((d.side >= 0 && d.side !== side) || (d.hour !== undefined && d.hour > now)) continue;
        const level =
          d.year !== undefined
            ? Pasts.inYear(past, d.year, region.year)
            : Pasts.atHour(past, d.hour!, now);
        if (level < d.levels[0] || level > d.levels[1]) continue;
        const order = lots.at(FOR.claim, key, n);
        if (order < chance && ledger.roomIn(n) > 0) fitting.push({ n, order });
      }
    fitting.sort((a, b) => a.order - b.order || a.n - b.n);
    let claimed = 0;
    for (const { n } of fitting) {
      if (claimed === P.most) break;
      const d = ledger.deed(n);
      if (d.year !== undefined) {
        if (years.has(d.year)) continue;
        years.add(d.year);
      } else {
        const here = region.cells[d.cell].dir;
        const clash = taken.some((t) => {
          const far = metersBetween(here, region.cells[t.cell].dir, region.radius);
          const days = Math.abs(t.hour - d.hour!) / 24;
          return days === 0 || far > P.stride * days;
        });
        if (clash) continue;
        taken.push({ hour: d.hour!, cell: d.cell });
      }
      ledger.claim(n, i);
      claimed++;
    }
    if (lots.at(FOR.kin, key) >= P.kin) return;
    for (let k = ledger.losses.length - 1; k >= 0; k--) {
      const l = ledger.losses[k];
      if (l.hour < now - 40 * 24) break;
      if (l.named < l.count && route.has(l.cell) && h.sideIn(l.stratum) === side) {
        ledger.mourn(k, i);
        return;
      }
    }
  }
}
