/**
 * Populations with one thing wrong with each, to show that the checks can fail: each is `Population`
 * with one of its steps done badly, and names the check that must catch it. They live only here.
 */
import { Population } from '../../src/game/population';
import { keyOf } from '../../src/game/population/heroes';
import type {
  Command,
  Match,
  PopulationSave,
  Query,
  Result,
  TickReport,
} from '../../src/game/population';

export type CheckName =
  'determinism' | 'accounting' | 'balance' | 'consistency' | 'agreement' | 'gates' | 'budgets';

const SHOWN = 1;
const DEAD = 4;

export const FAULTS: readonly { name: string; check: CheckName; Kind: typeof Population }[] = [
  {
    name: 'every third search lists what it found the other way round',
    check: 'determinism',
    Kind: class extends Population {
      private asked = 0;
      protected override matches(q: Query): Match[] {
        const all = super.matches(q);
        return ++this.asked % 3 === 0 ? all.reverse() : all;
      }
    },
  },
  {
    name: 'a save forgets where travelers came from',
    check: 'determinism',
    Kind: class extends Population {
      override save(): PopulationSave {
        const s = super.save();
        return { ...s, heroes: { ...s.heroes, from: s.heroes.cell } };
      }
    },
  },
  {
    name: 'a stratum is sampled one past its count',
    check: 'accounting',
    Kind: class extends Population {
      protected override strangers(at: number): number {
        const n = super.strangers(at);
        return n > 0 ? n + 1 : 0;
      }
    },
  },
  {
    name: 'one in fifty who are let go is not put back',
    check: 'accounting',
    Kind: class extends Population {
      private let = 0;
      protected override release(heroes: readonly number[]): void {
        const before = heroes.filter((i) => this.heroes.status[i] === SHOWN);
        super.release(heroes);
        for (const i of before)
          if (this.heroes.status[i] === 0 && ++this.let % 50 === 0) {
            const at = this.heroes.cell[i] * this.field.strata + this.heroes.stratum(i);
            this.field.free[at]--;
            this.field.known[at]--;
          }
      }
    },
  },
  {
    name: 'a loss is reported and not subtracted',
    check: 'balance',
    Kind: class extends Population {
      protected override tick(): TickReport {
        const report = super.tick();
        // One of the dead still counts, on a day in ten.
        if (report.losses[0] > 0 && Math.round(this.hour / 24) % 10 === 0) this.field.free[0]++;
        return report;
      }
    },
  },
  {
    name: 'half as many again arrive as should, and all are reported',
    check: 'balance',
    Kind: class extends Population {
      protected override tick(): TickReport {
        const report = super.tick();
        report.arrivals.forEach((n, side) => {
          const more = Math.floor(n / 2);
          const { start } = this.region.sides[side];
          this.field.free[start * this.field.strata + (side * this.field.strata) / this.region.sides.length] += more; // prettier-ignore
          report.arrivals[side] += more;
        });
        return report;
      }
    },
  },
  {
    name: 'a hero is advanced backward while nobody looks',
    check: 'consistency',
    Kind: class extends Population {
      protected override live(i: number, hour: number, days: number, report: TickReport): void {
        super.live(i, hour, days, report);
        if (i % 97 === 5 && this.heroes.status[i] === 0 && this.heroes.level[i] % 5 > 2.5)
          this.heroes.level[i] -= 1;
      }
    },
  },
  {
    name: 'the dead come back, one in fifty',
    check: 'consistency',
    Kind: class extends Population {
      override apply(c: Command): Result {
        const r = super.apply(c);
        if (c.do === 'pass')
          for (let i = 0; i < this.heroes.count; i += 50)
            if (this.heroes.status[i] === DEAD) this.become(i, 0);
        return r;
      }
    },
  },
  {
    name: 'a hero in ten crosses the region between two hours',
    check: 'consistency',
    Kind: class extends Population {
      protected override live(i: number, hour: number, days: number, report: TickReport): void {
        super.live(i, hour, days, report);
        if (i % 10 !== 7 || this.heroes.status[i] !== 0) return;
        this.move(i, (this.heroes.cell[i] + 8) % this.region.cells.length, hour);
        this.heroes.from[i] = this.heroes.cell[i];
      }
    },
  },
  {
    name: 'a claim is taken by more than there were',
    check: 'consistency',
    Kind: class extends Population {
      constructor(...args: ConstructorParameters<typeof Population>) {
        super(...args);
        this.ledger.roomIn = () => 1;
      }
    },
  },
  {
    name: 'a hero claims a deed a day after they were seen far away',
    check: 'consistency',
    Kind: class extends Population {
      protected override tick(): TickReport {
        const report = super.tick();
        const n = this.ledger.count - 1;
        const d = n < 0 ? undefined : this.ledger.deed(n);
        if (d?.hour !== this.hour || this.ledger.roomIn(n) < 1) return report;
        for (let i = 0; i < this.heroes.count; i++)
          if (this.heroes.status[i] <= SHOWN && Math.abs(this.heroes.cell[i] - d.cell) === 6) {
            this.ledger.claim(n, i);
            break;
          }
        return report;
      }
    },
  },
  {
    name: 'a list shows its first hero twice',
    check: 'consistency',
    Kind: class extends Population {
      override apply(c: Command): Result {
        const r = super.apply(c);
        return r.ok && c.do === 'search' && r.heroes?.length
          ? { ...r, heroes: [...r.heroes, r.heroes[0]] }
          : r;
      }
    },
  },
  {
    name: 'those who were seen level a tenth faster',
    check: 'agreement',
    Kind: class extends Population {
      protected override raise(i: number, by: number, hour: number): void {
        super.raise(i, by * 1.1, hour);
      }
    },
  },
  {
    name: 'one death in five of those who were seen does not happen',
    check: 'agreement',
    Kind: class extends Population {
      protected override live(i: number, hour: number, days: number, report: TickReport): void {
        // On a day in five the seen are safe.
        const { deaths } = this.laws;
        const isSafe = (i + Math.round(hour / 24)) % 5 === 0;
        const { [this.heroes.cell[i]]: was } = deaths;
        const cell = this.heroes.cell[i];
        if (isSafe) deaths[cell] = 0;
        super.live(i, hour, days, report);
        deaths[cell] = was;
      }
    },
  },
  {
    name: 'the gate stands five levels too high',
    check: 'gates',
    Kind: class extends Population {
      protected override gate(): number {
        return this.best + 5;
      }
    },
  },
  {
    name: 'every cell is within reach',
    check: 'gates',
    Kind: class extends Population {
      protected override isReached(): boolean {
        return true;
      }
    },
  },
  {
    name: 'a search finds a few of the other side as well',
    check: 'gates',
    Kind: class extends Population {
      protected override matches(q: Query): Match[] {
        const all = super.matches(q);
        const { strata } = this.field;
        const half = strata / this.region.sides.length;
        for (let c = 0; c < this.region.cells.length; c++)
          for (let s = half; s < half + 3; s++)
            if (this.field.free[c * strata + s] > this.field.known[c * strata + s])
              for (const slot of this.heroes.unseen(c, s, 1))
                all.push({ key: keyOf(c, s, slot), hero: -1, cell: c, stratum: s, slot, level: s % 10 * 5 + 1 }); // prettier-ignore
        return all;
      }
    },
  },
  {
    name: 'a search does its work a few hundred times over',
    check: 'budgets',
    Kind: class extends Population {
      protected override matches(q: Query): Match[] {
        const end = performance.now() + 1.1 * 30;
        while (performance.now() < end) super.matches(q);
        return super.matches(q);
      }
    },
  },
  {
    name: 'a save holds a tenth of a second',
    check: 'budgets',
    Kind: class extends Population {
      override save(): PopulationSave {
        const end = performance.now() + 100;
        while (performance.now() < end) super.save();
        return super.save();
      }
    },
  },
];
