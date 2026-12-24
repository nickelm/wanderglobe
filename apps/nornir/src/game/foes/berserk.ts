/**
 * The bärsärk's rage (WP-2.161, P-054), an overlay over the foes' base machine (`foes.ts`): a
 * mood over its states, told to the host as it changes, with the numbers of `FOES.rage`.
 *
 * - **Bite.** In a fight (chasing, or held below a refuge), once its health is at 60% or less or
 *   the fight has lasted 10 s, and no blow of its own is under way, it stops and bites its
 *   shield for 1.6 s: the telegraph the player sees coming (`telegraph`, `bite`). It stands,
 *   facing its target, and no blow of its own begins meanwhile; the shield at its mouth is
 *   in the way of the blows it takes, which do half their damage (`guard`).
 * - **Rage**, for 12 s: it moves at 1.25 times its row's speeds (9.4 m/s in the chase: a
 *   player's run no longer leaves it behind), strikes 1.5 times as often and 1.35 times as hard,
 *   takes 1.5 times the damage of every blow, and does not flee.
 * - **Spent**, for 6 s: it moves at 0.6 of its speeds, strikes at 0.75 of its usual rate with
 *   its usual force, and still takes 1.5 times the damage; it may flee again, as slowly.
 * - **Calm** again after that, and no sooner than 30 s after one bite does the next begin. A
 *   bärsärk that goes home or falls is calm at once.
 *
 * The rage is the fighter's own multipliers (`Fighter.dealt`, `taken`, `haste`) and the foe's
 * pace (`Foe.pace`); the base machine does the rest.
 */
import type { Foe, FoeOverlay, Foes } from './foes';

/** What the overlay keeps of one bärsärk. */
interface Berserk {
  /** The rules' clock when its last bite began (s). */
  bitAt: number;
}

/** Clock comparisons forgive this much (s): a sum of fixed steps drifts by less. */
const EPS = 1e-9;

const own = (f: Foe): Berserk => f.own as Berserk;

/** Stands and faces its target: the step of a bärsärk biting its shield. */
function stand(f: Foe, dt: number, foes: Foes): true {
  const t = foes.targetOf(f);
  if (t) foes.face(f, t);
  // The held rule does not count the bite as a chase that makes no progress.
  f.bestAt = foes.time;
  foes.halt(f, dt);
  return true;
}

/** No mood: its own pace and its blows as its row has them. */
function calm(f: Foe, foes: Foes): void {
  f.pace = 1;
  f.fighter.dealt = f.fighter.taken = f.fighter.haste = 1;
  foes.setMood(f, 'calm');
}

export const BERSERK: FoeOverlay = {
  spawned(f) {
    f.own = { bitAt: -Infinity } satisfies Berserk;
  },

  step(f, dt, foes) {
    const r = foes.numbers.rage;
    const now = foes.time;
    const me = f.fighter;
    switch (f.mood) {
      case 'calm': {
        if (f.state !== 'chase' && f.state !== 'held') return false;
        if (now - own(f).bitAt < r.every - EPS || foes.planted(f)) return false;
        const hurt = me.health <= r.below * me.spec.health;
        if (!hurt && now - f.foughtSince < r.after - EPS) return false;
        own(f).bitAt = now;
        // No blow of its own begins while it bites, and its shield is in the way of others'.
        me.swingAt = Math.max(me.swingAt, foes.combat.time + r.bite);
        me.taken = r.guard;
        foes.setMood(f, 'bite');
        foes.telegraph(f, 'bite', r.bite);
        return stand(f, dt, foes);
      }
      case 'bite':
        if (now - f.moodSince < r.bite - EPS) return stand(f, dt, foes);
        f.pace = r.speed;
        me.dealt = r.dealt;
        me.taken = r.taken;
        me.haste = r.haste;
        foes.setMood(f, 'rage');
        return false;
      case 'rage':
        if (now - f.moodSince < r.for - EPS) return false;
        f.pace = r.spent.speed;
        me.dealt = 1;
        me.taken = r.spent.taken;
        me.haste = r.spent.haste;
        foes.setMood(f, 'spent');
        return false;
      case 'spent':
        if (now - f.moodSince >= r.spent.for - EPS) calm(f, foes);
        return false;
    }
  },

  /** Biting its shield and raging it does not flee, whatever its health. */
  flees: (f) => f.mood !== 'bite' && f.mood !== 'rage',

  changed(f, _from, foes) {
    // The fight is over for it: on its way home, home, or fallen.
    if (f.state === 'return' || f.state === 'rest' || f.state === 'dead') calm(f, foes);
  },
};
