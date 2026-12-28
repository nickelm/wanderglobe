/**
 * Casting (WP-2.206; P-066, part E), a part of `Combat`: how a spell is begun, broken off and let go.
 *
 * - **A cast** takes its time and needs its target before one, in range and in sight, as it begins and
 *   as it ends. It is aimed at whom it was begun at, whatever is selected by then. Its mana is paid
 *   as it ends, so one that is broken off costs nothing.
 * - **Whoever moves** breaks off its cast, and cannot begin one. Nobody swings while casting, and a
 *   swing begun before it is broken off.
 * - **A blow** at the caster, whether it lands or not, interrupts it by a chance that goes by the two
 *   levels alone. The cast is lost and none begins for 3 s; one more than half done still
 *   ends, and the 3 s come after it.
 * - **Quick Cast** is for the next spell: it takes its own time, whatever the spell's and the
 *   caster's dexterity, no blow interrupts it, and it does not wait for the 3 s to pass.
 * - **A bolt** goes farther, and each has a wait of its own from when it is let go.
 * - **A spell asked for during a cast** begins as that one ends; one alone waits so.
 *
 * - **A charm** (WP-2.213) is cast the same way, on oneself without a target. A curse is laid at once,
 *   whatever its caster is doing, but for being stunned; it neither breaks off a cast nor waits for one.
 *
 * - **A shot** (WP-2.214) is drawn the same way and lands as a blow of the bow (`Combat.land`).
 *
 * Armor does nothing against a spell, and nobody evades or blocks one. The draws come from a fork of
 * their own, so that a fight without spells rolls as it did.
 */
import type { Rng } from '@nickelm/wanderglobe/core';
import { PLAIN } from '../classes';
import type { Spell, SpellId } from '../classes';
import type { Fighter } from './combat';
import type { CastEnd, CombatAction, CombatEvent, Refusal } from './events';
import type { CombatNumbers } from './numbers';

/** A cast under way. */
export interface Cast {
  readonly spell: Spell;
  readonly target: string;
  readonly from: number;
  readonly until: number;
  /** By _Quick Cast_: no blow interrupts it. */
  readonly quick: boolean;
}

/** What the casting asks of the combat it is a part of. */
export interface CastingHost {
  readonly time: number;
  readonly n: CombatNumbers;
  readonly fighters: ReadonlyMap<string, Fighter>;
  emit(e: CombatEvent): void;
  /** A blow of its own on its way comes to nothing. */
  stay(f: Fighter): void;
  refuse(f: Fighter, action: CombatAction, r: Refusal): false;
  /** Why `f` may not strike at `target`, for a spell that goes so far. */
  reaches(f: Fighter, target: string | null, range: number): Refusal | null;
  /** The spell strikes: `amount` points. */
  strikes(from: Fighter, to: Fighter, amount: number, spell: Spell): void;
  /** An arrow flies at `to`. */
  shoots(from: Fighter, to: Fighter, shot: Spell): void;
  /** A charm takes hold. */
  enchants(from: Fighter, to: Fighter, spell: Spell): void;
  /** Whether it is singing that already, so that casting it again ends it. */
  sings(f: Fighter, spell: Spell): boolean;
}

const EPS = 1e-9;

export class Casting {
  constructor(
    private readonly host: CastingHost,
    private readonly rolls: Rng,
  ) {}

  spell(f: Fighter, id: SpellId): Spell | undefined {
    return f.spec.spells?.find((s) => s.id === id);
  }

  /** Why a fighter may not cast a spell now, or null if it may, or may have it wait for its cast's end. */
  check(f: Fighter, id: SpellId): Refusal | null {
    const { time, n } = this.host;
    if (f.dead) return { reason: 'dead' };
    if (f.stunned(time)) return { reason: 'stunned' };
    const spell = this.spell(f, id);
    if (!spell) return { reason: 'notLearned' };
    const again = (f.spellAt.get(id) ?? -Infinity) - (f.casting?.until ?? time);
    if (again > EPS || (spell.waits && f.casting?.spell.id === id))
      return { reason: 'cooldown', value: Math.max(again, 0) || spell.waits! };
    if (this.host.sings(f, spell)) return null;
    const { kind } = spell.does ?? {};
    if ((kind === 'travel' || kind === 'burst') && f.inCombat) return { reason: 'fighting' };
    const vigor = (f.casting?.spell.vigor ?? 0) + (spell.vigor ?? 0);
    if (spell.vigor && f.vigor < vigor) return { reason: 'vigor', value: spell.vigor };
    if (f.mana < (f.casting?.spell.mana ?? 0) + spell.mana)
      return { reason: 'mana', value: spell.mana };
    if (spell.cast === 0) return spell.own ? null : this.host.reaches(f, f.target, spell.range);
    if (f.casting) return null;
    if (time - f.movedAt < n.casting.still - EPS) return { reason: 'moving' };
    if (f.castAt - time > EPS && !f.quick) return { reason: 'interrupted', value: f.castAt - time };
    return spell.own ? null : this.host.reaches(f, f.target, spell.range);
  }

  /** Begins a spell, or has it wait for the end of the one under way; the same again lets that go. */
  cast(f: Fighter, id: SpellId): boolean {
    const { host } = this;
    const r = this.check(f, id);
    if (r) return host.refuse(f, id, r);
    const spell = this.spell(f, id)!;
    // One laid at once, and a chant that ends.
    if (spell.cast === 0 || host.sings(f, spell)) {
      const to = spell.own ? f : host.fighters.get(f.target!)!;
      if (spell.cast === 0) this.pay(f, spell);
      host.enchants(f, to, spell);
      return true;
    }
    if (f.casting) {
      f.next = f.next === id ? null : id;
      return true;
    }
    const { quick } = f;
    const duration = quick ? host.n.casting.quick.lasts : spell.cast;
    if (quick) {
      f.quick = false;
      f.quickAt = host.time + host.n.casting.quick.waits;
    }
    const target = spell.own ? f.id : f.target!;
    host.stay(f);
    f.casting = { spell, target, from: host.time, until: host.time + duration, quick };
    host.emit({ type: 'cast', time: host.time, id: f.id, target, spell: id, duration, quick });
    return true;
  }

  /** Why _Quick Cast_ is refused now, or null. */
  checkQuick(f: Fighter): Refusal | null {
    const { time } = this.host;
    if (f.dead) return { reason: 'dead' };
    if (f.stunned(time)) return { reason: 'stunned' };
    if (!f.spec.quickCast) return { reason: 'notLearned' };
    const wait = f.quickAt - time;
    return wait > EPS ? { reason: 'cooldown', value: wait } : null;
  }

  /** Makes the next spell a quick one, or lets that be. */
  quicken(f: Fighter): boolean {
    const r = this.checkQuick(f);
    if (r) return this.host.refuse(f, 'quickCast', r);
    f.quick = !f.quick;
    return true;
  }

  /**
   * A blow of `by` was struck at a fighter, whatever came of it: it may lose its cast. `near` is one
   * that hit, by no arrow and no spell.
   */
  struck(f: Fighter, by: Fighter, near = false): void {
    const { casting } = f;
    // One with a bow who is hit from near does not shoot (Niklas, 2026-12-28; D-1345).
    if (near && !f.dead && f.spec.spells?.some((s) => s.shot)) {
      f.castAt = Math.max(f.castAt, this.host.time + this.host.n.casting.interrupted.waits);
      this.stop(f, 'struck');
      return;
    }
    if (!casting || casting.quick || f.dead) return;
    const { chance, level, waits, half } = this.host.n.casting.interrupted;
    const over = (by.spec.level ?? PLAIN.level) - (f.spec.level ?? PLAIN.level);
    if (this.rolls.nextFloat() >= chance + level * over) return;
    const { time } = this.host;
    const done = (time - casting.from) / (casting.until - casting.from);
    if (done > half) {
      f.castAt = Math.max(f.castAt, casting.until + waits);
      return;
    }
    f.castAt = time + waits;
    this.stop(f, 'struck');
  }

  /** The cast under way comes to nothing. */
  stop(f: Fighter, how: Exclude<CastEnd, 'done'>): void {
    const { casting } = f;
    if (!casting) return;
    f.casting = f.next = null;
    this.end(f, casting, how);
  }

  /** One fighter's casting for a step that ends now: broken off, or over. */
  step(f: Fighter): void {
    const { casting } = f;
    const { host } = this;
    if (!casting) return;
    const to = host.fighters.get(casting.target);
    if (!to || to.dead) return this.stop(f, 'target');
    if (f.movedAt > casting.from + EPS) return this.stop(f, 'moved');
    if (host.time < casting.until - EPS) return;
    const { spell } = casting;
    // Whom it cannot see any more, or has behind it, it does not strike; how far it is by now is no matter.
    const r = spell.own ? null : host.reaches(f, casting.target, Infinity);
    if (r) {
      this.stop(f, r.reason === 'facing' ? 'facing' : 'sight');
      return;
    }
    const { next } = f;
    f.casting = f.next = null;
    this.pay(f, spell);
    this.end(f, casting, 'done');
    if (spell.shot) host.shoots(f, to, spell);
    else if (spell.damage) {
      const [lo, hi] = spell.damage;
      host.strikes(f, to, lo + this.rolls.nextFloat() * (hi - lo), spell);
    } else host.enchants(f, to, spell);
    if (next && !f.dead) this.cast(f, next);
  }

  private pay(f: Fighter, spell: Spell): void {
    f.mana -= spell.mana;
    f.vigor = Math.max(0, f.vigor - (spell.vigor ?? 0));
    if (spell.waits) f.spellAt.set(spell.id, this.host.time + spell.waits);
  }

  private end(f: Fighter, { spell, target, quick }: Cast, how: CastEnd): void {
    const { time } = this.host;
    this.host.emit({ type: 'castEnd', time, id: f.id, target, spell: spell.id, quick, how });
  }
}
