/**
 * Who knows which spell, and how strong that leaves it (P-030, section 5; D-201).
 *
 * **What is counted.** The field keeps one whole number per side and spell: how many of its strangers
 * know it. Whoever has a record carries their spell in it. The users of a spell are the two together,
 * and as every caster knows one spell of their form, the users of a form are the field's casters of it,
 * at every hour.
 *
 * **Who, of the strangers, knows what** is asked only when one is met. Then a side's strangers of a form
 * are lined up in an order drawn for the tick, and its counts laid along the line, spell after spell:
 * each has the spell their place falls on (`deal`). Who is met steps out of the line with their spell,
 * and the count of it goes down by one: everybody else keeps theirs. So it does not matter who is looked
 * at, in what order or how often, nor whether the game was saved in between. The line knows no places
 * and no levels: how the strangers' spells differ from cell to cell is not kept.
 *
 * **A tick.** Of the strangers who fell or stopped, any may have known any spell: their spells are drawn
 * out of the counts. Then some of the living go to a trainer (`study`), and choose anew among what
 * their side teaches and the spell they have; and those who set out choose their first. A spell is
 * chosen by its strength where the chooser stands, `taste` times over: one stronger by a tenth is
 * chosen three times as often. Strangers choose by the mean of the cells they stand in, and a person
 * with a record by their own, by the same chances.
 *
 * **A spell recovered** is taught by `first` of a side's trainers, and every day by a part `spreads` of
 * those who did not yet: `reach` is the part who do. Whoever comes to one who does not chooses among the
 * rest. Without it a spell a quarter stronger than any other would be everybody's choice at once, and
 * be common within ten days.
 *
 * **Resonance** follows from the shares: r = −0.3 · tanh(β · ln(n·p)), for a share p of the use of n
 * living spells of a form, those that someone knows or teaches. Nobody's spell has p = 0 and the limit
 * of it, +30%. A form nobody casts leaves its spells at 0. What is shown moves by a quarter of the way
 * at each tick, and that step is its trend.
 */
import type { Rng } from '@nickelm/wanderglobe/core';
import { exp, log } from '../../history/maths';
import { binomial, FOR, multinomial, power } from './draws';
import type { Lots } from './draws';
import { classOf, NO_SPELL, sideOf } from './heroes';
import type { Heroes } from './heroes';
import { within } from './laws';
import type { Region } from './region';
import { fieldOf, FORM_OF, FORMS, spellsOf } from './spells';
import type { Form, Spell } from './spells';

export interface MagicTuning {
  /** Most that resonance gives or takes, how steeply it follows the shares, and what is shown moves at. */
  most: number;
  beta: number;
  damping: number;
  /** The field's factor: `far` where a school is not felt, and `near` more where it is strongest. */
  far: number;
  near: number;
  /** Bounds of resonance and field together. */
  least: number;
  greatest: number;
  /** How often a day a caster goes to a trainer and chooses anew. */
  study: number;
  /** Of a side's trainers, how many teach a recovered spell at first, and the part of the others a day. */
  first: number;
  spreads: number;
  /** The power of a spell's strength its choice goes by: a whole number. */
  taste: number;
}

export const MAGIC: MagicTuning = {
  most: 0.3,
  beta: 0.8,
  damping: 0.25,
  far: 0.85,
  near: 0.3,
  least: 0.6,
  greatest: 1.5,
  study: 1 / 30,
  first: 0.02,
  spreads: 1 / 60,
  taste: 12,
};

/** A spell as a spellbook shows it. */
export interface SpellView {
  id: string;
  form: Form;
  /** The aspects of its schools. */
  schools: string[];
  /** By side: how many know it, whether it is taught, and by what part of the trainers. */
  users: number[];
  taught: boolean[];
  reach: number[];
  resonance: number;
  /** The last step of the resonance. */
  trend: number;
}

export interface MagicSave {
  unmet: Uint16Array;
  reach: Float64Array;
  shown: Float64Array;
  trend: Float64Array;
}

/** Resonance of a spell with `users` of the `all` of a form, among `n` living spells. */
export function resonanceOf(users: number, all: number, n: number, t: MagicTuning): number {
  if (all === 0) return 0;
  if (users === 0) return t.most;
  return t.most * (2 / (exp(2 * t.beta * log((n * users) / all)) + 1) - 1);
}

export class Magic {
  readonly spells: readonly Spell[];
  /** By side and spell: the strangers who know it, and the part of the trainers who teach it. */
  readonly unmet: Int32Array;
  readonly reach: Float64Array;
  readonly shown: Float64Array;
  readonly trend: Float64Array;
  private readonly n: number;
  /** The field's factor, by cell and spell. */
  private readonly factors: Float64Array;
  private dealt = new Map<number, Map<number, number>>();

  constructor(
    private readonly region: Region,
    private readonly heroes: Heroes,
    private readonly lots: Lots,
    r: Rng,
    readonly tuning: MagicTuning,
  ) {
    const { spells, books } = spellsOf(region, r);
    if (spells.length >= NO_SPELL)
      throw new Error('population: more spells than a record can tell');
    this.spells = spells;
    this.n = spells.length;
    this.unmet = new Int32Array(region.sides.length * this.n);
    this.reach = Float64Array.from(books.flat(), Number);
    this.shown = new Float64Array(this.n);
    this.trend = new Float64Array(this.n);
    this.factors = Float64Array.from(
      { length: region.cells.length * this.n },
      (_, k) => tuning.far + tuning.near * fieldOf(region, spells[k % this.n].schools, Math.floor(k / this.n)), // prettier-ignore
    );
  }

  // ---- What a view may read ----

  /** Everyone who knows each spell, by side and spell: strangers and those with a record. */
  users(): Int32Array {
    const { heroes: h, unmet, n } = this;
    const out = unmet.slice();
    for (let i = 0; i < h.count; i++)
      if (h.spell[i] !== NO_SPELL && h.isAlive(i)) out[h.side(i) * n + h.spell[i]]++;
    return out;
  }
  views(): SpellView[] {
    const users = this.users();
    return this.spells.map((s, k) => ({
      id: s.id,
      form: FORMS[s.form],
      schools: s.schools.map((x) => this.region.schools[x].aspect),
      users: this.region.sides.map((_, side) => users[side * this.n + k]),
      taught: this.region.sides.map((_, side) => this.reach[side * this.n + k] > 0),
      reach: this.region.sides.map((_, side) => this.reach[side * this.n + k]),
      resonance: this.shown[k],
      trend: this.trend[k],
    }));
  }
  /** What resonance and the field make of a spell's power in a cell. */
  strength(spell: number, cell: number): number {
    const { least, greatest } = this.tuning;
    const x = this.factors[cell * this.n + spell] * (1 + this.shown[spell]);
    return Math.max(least, Math.min(greatest, x));
  }

  // ---- Learning ----

  /**
   * The chances of the spells for casters of a side, `where` of them in each cell, who go to a trainer
   * with the spell `own` (−1 for none): what is taught, and what they have.
   */
  protected chances(side: number, form: number, where: readonly number[], own: number): number[] {
    const { n, spells, tuning } = this;
    const out = new Array<number>(n).fill(0);
    const row = new Array<number>(n).fill(0);
    const reach = spells.map((s, k) =>
      s.form !== form ? 0 : k === own ? 1 : this.reach[side * n + k],
    );
    where.forEach((people, cell) => {
      if (people === 0) return;
      let all = 0;
      for (let k = 0; k < n; k++)
        all += row[k] = reach[k] > 0 ? power(this.strength(k, cell), tuning.taste) : 0;
      // Those whose trainer has not heard of the spell they would choose take one that all teach, or,
      // where there is none, one of those that are taught at all.
      let known = 0;
      let got = 0;
      for (let k = 0; k < n; k++) {
        if (reach[k] === 1) known += row[k];
        got += reach[k] * row[k];
      }
      for (let k = 0; k < n; k++) {
        const rest = known > 0 ? (reach[k] === 1 ? row[k] / known : 0) : (reach[k] * row[k]) / got;
        out[k] += people * ((reach[k] * row[k]) / all + (1 - got / all) * rest);
      }
    });
    return out;
  }
  /** What one caster takes home from a trainer in a cell, at a draw `u`. */
  private choice(side: number, form: number, cell: number, own: number, u: number): number {
    const one = new Array<number>(cell + 1).fill(0);
    one[cell] = 1;
    const chances = this.chances(side, form, one, own);
    let left = u;
    let last = own;
    for (let k = 0; k < this.n; k++) {
      if (!(chances[k] > 0)) continue;
      last = k;
      if ((left -= chances[k]) < 0) break;
    }
    return last;
  }

  /** A hero whom the player makes learns their first spell where they set out. */
  begin(i: number, hour: number): void {
    const h = this.heroes;
    const form = FORM_OF[h.role(i)];
    if (form >= 0)
      h.spell[i] = this.choice(h.side(i), form, h.cell[i], -1, this.lots.at(FOR.spell, h.key(i), hour)); // prettier-ignore
  }

  /** One tick for a caster with a record; true if they come away with another spell. */
  studyOne(i: number, hour: number, days: number): boolean {
    const h = this.heroes;
    const own = h.spell[i];
    if (own === NO_SPELL) return false;
    if (this.lots.at(FOR.study, h.key(i), hour) >= within(this.tuning.study, days)) return false;
    h.spell[i] = this.choice(h.side(i), this.spells[own].form, h.cell[i], own, this.lots.at(FOR.spell, h.key(i), hour)); // prettier-ignore
    return h.spell[i] !== own;
  }

  private each(what: (side: number, form: number) => void): void {
    for (let side = 0; side < this.region.sides.length; side++)
      for (let form = 0; form < FORMS.length; form++) what(side, form);
  }
  private unmetOf(side: number, form: number): number {
    return this.spells.reduce((sum, s, k) => sum + (s.form === form ? this.unmet[side * this.n + k] : 0), 0); // prettier-ignore
  }

  /** The strangers who are gone take their spells with them; `where` has those left, by side, form and cell. */
  thin(r: Rng, where: Casters): void {
    this.each((side, form) => {
      let all = this.unmetOf(side, form);
      for (const left = Math.max(0, sum(where[side][form])); all > left; all--) {
        let u = r.int(all);
        const k = this.spells.findIndex((s, j) => s.form === form && (u -= this.unmet[side * this.n + j]) < 0); // prettier-ignore
        this.unmet[side * this.n + k]--;
      }
    });
  }

  /** The strangers' visits to the trainers. */
  study(r: Rng, days: number, where: Casters): void {
    const p = within(this.tuning.study, days);
    this.each((side, form) => {
      const at = side * this.n;
      const common = this.chances(side, form, where[side][form], -1);
      const was = this.unmet.slice(at, at + this.n);
      const got: number[] = [];
      was.forEach((users, k) => {
        if (users === 0 || this.spells[k].form !== form) return;
        const go = binomial(r, users, p);
        if (go === 0) return;
        multinomial(r, go, this.reach[at + k] === 1 ? common : this.chances(side, form, where[side][form], k), got); // prettier-ignore
        this.unmet[at + k] -= go;
        got.forEach((x, j) => (this.unmet[at + j] += x));
      });
    });
  }

  /** More trainers take up the spells that some teach. */
  spread(days: number): void {
    const part = within(this.tuning.spreads, days);
    // One in a thousand who has not heard of it is as good as none.
    this.reach.forEach((x, k) => {
      if (x > 0 && x < 1) this.reach[k] = x > 0.999 ? 1 : x + part * (1 - x);
    });
  }

  /** The strangers who are new learn their first spell where they stand, which is where they set out. */
  enter(r: Rng, where: Casters, from: Casters): void {
    this.each((side, form) => {
      const came = where[side][form].map((n, cell) => n - (from[side][form][cell] ?? 0));
      const got: number[] = [];
      multinomial(r, sum(came), this.chances(side, form, came, -1), got);
      got.forEach((x, k) => (this.unmet[side * this.n + k] += x));
    });
  }

  /** The resonance after a tick: a part of the way to what the shares make of it, or all of it. */
  resound(part = this.tuning.damping): void {
    const users = this.users();
    const of = this.spells.map((_, k) => this.region.sides.reduce((n, _s, side) => n + users[side * this.n + k], 0)); // prettier-ignore
    const isLiving = (k: number): boolean =>
      of[k] > 0 || this.region.sides.some((_, side) => this.reach[side * this.n + k] > 0);
    FORMS.forEach((_, form) => {
      const mine = this.spells.flatMap((s, k) => (s.form === form ? [k] : []));
      const all = mine.reduce((n, k) => n + of[k], 0);
      const living = mine.filter(isLiving).length;
      for (const k of mine) {
        this.trend[k] = part * (resonanceOf(of[k], all, living, this.tuning) - this.shown[k]);
        this.shown[k] += this.trend[k];
      }
    });
    this.dealt.clear();
  }

  // ---- Meeting a stranger ----

  /** The stranger with a key is met: their spell goes out of the count, into the record it is told for. */
  meet(
    key: number,
    stratum: number,
    tick: number,
    strangers: (side: number, form: number) => number[],
  ): number {
    // prettier-ignore
    const side = sideOf(stratum);
    const form = FORM_OF[classOf(stratum)];
    if (form < 0) return NO_SPELL;
    const group = side * FORMS.length + form;
    let line = this.dealt.get(group);
    if (!line) this.dealt.set(group, (line = this.deal(side, form, tick, strangers(side, form))));
    const spell = line.get(key)!;
    this.unmet[side * this.n + spell]--;
    return spell;
  }
  protected deal(
    side: number,
    form: number,
    tick: number,
    keys: readonly number[],
  ): Map<number, number> {
    // prettier-ignore
    const line = keys
      .map((key) => ({ key, u: this.lots.at(FOR.deal, key, tick) }))
      .sort((a, b) => a.u - b.u || a.key - b.key);
    const out = new Map<number, number>();
    let at = 0;
    this.spells.forEach((s, k) => {
      if (s.form !== form) return;
      for (let j = 0; j < this.unmet[side * this.n + k]; j++) out.set(line[at++].key, k);
    });
    return out;
  }

  // ---- What is taught ----

  find(id: string): number {
    return this.spells.findIndex((s) => s.id === id);
  }
  /** Trainers of a side begin or cease to teach a spell. Says why not, if they cannot. */
  teach(id: string, side: number, on: boolean): string | undefined {
    const k = this.find(id);
    if (k < 0) return 'there is no such spell';
    if (!this.region.sides[side]) return 'there is no such side';
    const at = side * this.n;
    if (this.reach[at + k] > 0 === on) return on ? 'it is taught already' : 'nobody teaches it'; // prettier-ignore
    const { form } = this.spells[k];
    if (!on && !this.spells.some((s, j) => j !== k && s.form === form && this.reach[at + j] > 0))
      return 'it is the last of its form';
    this.reach[at + k] = on ? this.tuning.first : 0;
    return undefined;
  }

  save(): MagicSave {
    return {
      unmet: Uint16Array.from(this.unmet),
      reach: this.reach.slice(),
      shown: this.shown.slice(),
      trend: this.trend.slice(),
    };
  }
  load(s: MagicSave): void {
    this.unmet.set(s.unmet);
    this.reach.set(s.reach);
    this.shown.set(s.shown);
    this.trend.set(s.trend);
  }
}

/** Strangers who cast, by side, form and cell. */
export type Casters = number[][][];
const sum = (a: readonly number[]): number => a.reduce((x, y) => x + y, 0);
