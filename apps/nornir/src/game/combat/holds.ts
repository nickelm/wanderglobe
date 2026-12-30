/**
 * Sleep, root and stun (WP-2.222; P-066, part G), a part of `Combat`: how they take hold, what ends
 * them, and when they do not take. The rules are the original's.
 *
 * - **Asleep** or **stunned**, one neither moves, strikes, casts nor defends itself. **Rooted**, one
 *   does all but move.
 * - **What ends them.** Any blow ends a sleep, one that misses too, and any damage ends a root. A
 *   stun lasts its time. So does each of them, unless it is ended by a friend's spell or by breaking
 *   free.
 * - **Immune.** After a spell has held a person, the same kind does not take again for a minute; after
 *   a style's stun it is five times as long as that lasted. A monster is not immune: a second hold of
 *   a kind lasts half as long as the first, a third a quarter, and a fourth does not take, until none
 *   has held it for a minute (D-1389). Each kind has its own count. One that has lost a quarter of its
 *   health does not fall asleep.
 * - **Whoever charges** is not held (D-1070, D-1274).
 * - **Breaking free** ends all that holds or hampers one, at once and even in a sleep, and has a long
 *   wait.
 */
import { HOLDS } from '../classes';
import type { Hold, Spell } from '../classes';
import type { Fighter } from './combat';
import type { CombatEvent, HoldEnd } from './events';
import type { CombatNumbers } from './numbers';

const each = (value: number): Record<Hold, number> => ({ sleep: value, root: value, stun: value });

/** What holds a fighter, and what will not. */
export class Held {
  /** Until when it is asleep, rooted, stunned (s); -Infinity while it is not. */
  readonly until = each(-Infinity);
  /** Until when it is immune (s). */
  readonly safe = each(-Infinity);
  /** How often each has held a monster of late, and until when that counts (s). */
  readonly times = each(0);
  readonly counts = each(-Infinity);
  /** Whether a spell laid it, which leaves a person immune. */
  readonly bySpell: Record<Hold, boolean> = { sleep: false, root: false, stun: false };

  on(hold: Hold, now: number): boolean {
    return now < this.until[hold];
  }

  /** `immunity`: that too is forgotten. */
  clear(immunity: boolean): void {
    Object.assign(this.until, each(-Infinity));
    if (!immunity) return;
    Object.assign(this.safe, each(-Infinity));
    Object.assign(this.times, each(0));
  }
}

/** What the holds ask of the combat they are a part of. */
export interface HoldsHost {
  readonly time: number;
  readonly n: CombatNumbers;
  emit(e: CombatEvent): void;
  /** A spell of `by` came upon it: that begins a fight, angers it and may break off its cast. */
  provoked(f: Fighter, by: Fighter): void;
  /** It drops what it is doing: its blow, its cast, its style. */
  drops(f: Fighter): void;
}

/** A person: one of a class. The rest are monsters. */
const person = (f: Fighter): boolean => f.spec.class !== undefined;

export class Holds {
  constructor(private readonly host: HoldsHost) {}

  /** How long a spell's hold would last on a fighter now (s); 0 where it would not take. */
  takes(f: Fighter, hold: Hold, lasts: number): number {
    const { time, n } = this.host;
    const { holds: held } = f;
    if (f.unstoppable || time < held.safe[hold]) return 0;
    if (person(f)) return held.on(hold, time) ? 0 : lasts;
    if (hold === 'sleep' && f.health < n.holds.awake * f.full) return 0;
    const before = time >= held.counts[hold] ? 0 : held.times[hold];
    if (before >= n.holds.times) return 0;
    const left = lasts / 2 ** before;
    return left < n.holds.least || time + left <= held.until[hold] ? 0 : left;
  }

  /**
   * A spell lays a hold on a foe. `off` is how far from the middle of its area that one is: at the edge a
   * person is held half as long.
   */
  lay(from: Fighter, to: Fighter, spell: Spell, off = 0): void {
    const { does } = spell;
    if (does?.kind !== 'hold') return;
    const { host } = this;
    const { hold } = does;
    host.provoked(to, from);
    // Any other spell wakes who is asleep, whether it takes or not.
    if (hold !== 'sleep') this.end(to, 'sleep', 'broken');
    const lasts = this.takes(to, hold, does.lasts * (person(to) ? 1 - off / 2 : 1));
    const both = { time: host.time, id: from.id, target: to.id };
    if (lasts <= 0) {
      host.emit({ type: 'immune', ...both, ability: 'spell', hold });
      return;
    }
    host.emit({ type: 'enchant', ...both, spell: spell.id, does, on: true });
    this.hold(from, to, hold, lasts, true);
    if (hold === 'sleep' && (!spell.area || from.target === to.id)) from.spares = to.id;
  }

  /** A style that landed stuns for as long as it would now; false where it does not take. */
  stun(from: Fighter, to: Fighter, lasts: number, again: number): boolean {
    const left = this.takes(to, 'stun', lasts);
    if (left <= 0) return false;
    if (person(to)) to.holds.safe.stun = this.host.time + (1 + again) * left;
    this.hold(from, to, 'stun', left, false);
    return true;
  }

  /** It is held from now, whatever did it. */
  private hold(from: Fighter, to: Fighter, hold: Hold, lasts: number, bySpell: boolean): void {
    const { time, n } = this.host;
    if (!person(to)) {
      const { times, counts } = to.holds;
      times[hold] = time < counts[hold] ? times[hold] + 1 : 1;
      counts[hold] = time + lasts + n.holds.immune;
    }
    to.holds.until[hold] = time + lasts;
    to.holds.bySpell[hold] = bySpell;
    if (hold !== 'root') this.host.drops(to);
    this.host.emit({ type: hold, time, id: from.id, target: to.id, duration: lasts });
  }

  /** A hold is over; false where there was none. */
  end(f: Fighter, hold: Hold, how: HoldEnd): boolean {
    const { holds: held } = f;
    const { time, n } = this.host;
    if (held.until[hold] === -Infinity) return false;
    held.until[hold] = -Infinity;
    if (!person(f)) held.counts[hold] = time + n.holds.immune;
    else if (held.bySpell[hold]) held.safe[hold] = Math.max(held.safe[hold], time + n.holds.immune);
    const still = hold !== 'root' && f.out(time) !== null;
    this.host.emit({ type: `${hold}End`, time, id: f.id, how, ...(still ? { still } : {}) });
    return true;
  }

  /** It was hurt. */
  hurt(f: Fighter): void {
    this.end(f, 'sleep', 'broken');
    this.end(f, 'root', 'broken');
  }

  /** One fighter's holds for a step that ends now. */
  step(f: Fighter): void {
    for (const hold of HOLDS) if (this.host.time >= f.holds.until[hold]) this.end(f, hold, 'time');
  }
}
