/**
 * Blight, disease and renewal (WP-2.242), a part of `Combat`: what goes on by itself on a fighter once a
 * spell has laid it there. The rules are the original's.
 *
 * - **A blight** does its damage as it is laid and again every so often. It is one spell alone: the
 *   greater of two stays, and the same again begins anew. Its ticks break off no cast.
 * - **Diseased**, one moves slower and strikes weaker, has half of what a heal gives, and gets no health
 *   back by itself (`DISEASE`). Damage does not end it.
 * - **A renewal** gives health every so often, less in a fight (`RENEWAL`); the greater stays, as with a blight.
 * - **A cure** ends the disease and the blight. So does breaking free, and a fall ends all three.
 */
import { DISEASE, RENEWAL } from '../classes';
import type { Spell, SpellId } from '../classes';
import type { Fighter } from './combat';
import type { CombatEvent } from './events';

/** What comes again and again: whose it is, how many points, when next, and until when (s). */
export interface Coming {
  readonly by: string;
  readonly spell: SpellId;
  readonly points: number;
  readonly every: number;
  at: number;
  readonly until: number;
}

/** What goes on by itself on one fighter. */
export class Ailments {
  blight: Coming | null = null;
  renewal: Coming | null = null;
  /** Until when it is diseased (s). */
  diseased = -Infinity;

  ill(now: number): boolean {
    return now < this.diseased;
  }

  /** What it moves at, what a heal gives it, as shares; and what its strength loses. */
  speed(now: number): number {
    return this.ill(now) ? 1 - DISEASE.slower : 1;
  }
  healed(now: number): number {
    return this.ill(now) ? DISEASE.heals : 1;
  }
  weaker(now: number): number {
    return this.ill(now) ? DISEASE.weaker : 0;
  }

  /** The disease and the blight are over; true where there was one. */
  cure(now: number, blights = true): boolean {
    const had = this.ill(now) || (blights && this.blight !== null);
    this.diseased = -Infinity;
    if (blights) this.blight = null;
    return had;
  }

  clear(): void {
    this.blight = this.renewal = null;
    this.diseased = -Infinity;
  }
}

export interface IllsHost {
  readonly time: number;
  emit(e: CombatEvent): void;
  /** A spell of `by` came upon it: that begins a fight, angers it and may break off its cast. */
  provoked(f: Fighter, by: Fighter): void;
  /** A tick of a blight: so many points, which may be its end. */
  hurts(f: Fighter, points: number, by: string, spell: SpellId): void;
  /** A tick of a renewal. */
  gives(from: Fighter | undefined, to: Fighter, points: number, spell: SpellId): void;
}

const EPS = 1e-9;

export class Ills {
  constructor(private readonly host: IllsHost) {}

  /** A blight has struck for the first time with so many points. */
  blight(from: Fighter, to: Fighter, points: number, spell: Spell): void {
    if (to.dead) return;
    const next = this.begin(from, to.ails.blight, points, spell);
    if (next) to.ails.blight = next;
  }

  /** A renewal is laid; false where a greater one lies there. */
  renew(from: Fighter, to: Fighter, points: number, spell: Spell): boolean {
    const next = this.begin(from, to.ails.renewal, points, spell);
    if (next) to.ails.renewal = next;
    return next !== null;
  }

  /** What lies there gives way to as much or more, and that begins anew. */
  private begin(from: Fighter, old: Coming | null, points: number, spell: Spell): Coming | null {
    const { time } = this.host;
    const { every, lasts } = (spell.over ?? spell.heals?.over)!;
    if (old && old.by !== from.id && old.points > points) return null;
    return { by: from.id, spell: spell.id, points, every, at: time + every, until: time + lasts };
  }

  /** A disease takes hold, or a friend is cured. */
  lay(from: Fighter, to: Fighter, spell: Spell): void {
    const { host } = this;
    const does = spell.does!;
    const { ails } = to;
    if (does.kind === 'disease') {
      host.provoked(to, from);
      ails.diseased = Math.max(ails.diseased, host.time + does.lasts);
    } else if (does.kind !== 'cure' || !ails.cure(host.time, does.blights)) return;
    const both = { time: host.time, id: from.id, target: to.id };
    host.emit({ type: 'enchant', ...both, spell: spell.id, does, on: true });
  }

  /** One fighter's for a step that ends now. */
  step(f: Fighter, fighter: (id: string) => Fighter | undefined): void {
    const { time } = this.host;
    const { ails } = f;
    for (let b = ails.blight; b && b.at <= time + EPS; b = ails.blight) {
      if (this.over(b)) ails.blight = null;
      this.host.hurts(f, b.points, b.by, b.spell);
      if (f.dead) return;
    }
    for (let r = ails.renewal; r && r.at <= time + EPS; r = ails.renewal) {
      if (this.over(r)) ails.renewal = null;
      const points = f.inCombat ? r.points * RENEWAL.fighting : r.points;
      this.host.gives(fighter(r.by), f, points, r.spell);
    }
  }

  /** Whether this tick is the last; else when the next one is. */
  private over(c: Coming): boolean {
    c.at += c.every;
    return c.at > c.until + EPS;
  }
}
