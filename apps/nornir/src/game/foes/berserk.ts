/**
 * The bärsärk's rage (WP-2.161, P-054), an overlay over the foes' base machine (`foes.ts`): a
 * mood over its states, told to the host as it changes, with the numbers of `FOES.rage`.
 *
 * - **Rouse.** In a fight (chasing, or held below a refuge), once its health is at 60% or less or
 *   the fight has lasted 10 s, and no blow of its own is under way, it stops and roars for 1.6 s:
 *   the telegraph the player sees coming (`telegraph`, `rouse`). It stands, facing its target, and
 *   no blow of its own begins meanwhile; it shrugs off half of every blow it takes (`guard`).
 * - **The shape** (P-056). It is `turn` s into the roar when it goes into its *hamn*, a bear in a
 *   coat of its own (`Foe.hamn`), and it rages as that. The bear is larger than the person, which
 *   its blows and those it takes are measured by; no number of it is another.
 * - **Rage**, for 12 s: it moves at 1.25 times its row's speeds (9.4 m/s in the chase: a
 *   player's run no longer leaves it behind), strikes 1.5 times as often and 1.35 times as hard,
 *   takes 1.5 times the damage of every blow, and does not flee.
 * - **Spent**, for 6 s: a person again, it moves at 0.6 of its speeds, strikes at 0.75 of its
 *   usual rate with its usual force, and still takes 1.5 times the damage; it may flee again, as
 *   slowly.
 * - **Calm** again after that, and no sooner than 30 s after one roar does the next begin. A
 *   bärsärk that goes home or falls is calm, and out of its shape, at once.
 *
 * The rage is the fighter's own multipliers (`Fighter.dealt`, `taken`, `haste`) and the foe's
 * pace (`Foe.pace`); the base machine does the rest.
 */
import type { Foe, FoeOverlay, Foes } from './foes';

/** What the overlay keeps of one bärsärk. */
interface Berserk {
  /** The rules' clock when its last roar began (s). */
  rousedAt: number;
}

/** Clock comparisons forgive this much (s): a sum of fixed steps drifts by less. */
const EPS = 1e-9;

const own = (f: Foe): Berserk => f.own as Berserk;

/** Stands and faces its target: the step of a bärsärk that roars. */
function stand(f: Foe, dt: number, foes: Foes): true {
  const t = foes.targetOf(f);
  if (t) foes.face(f, t);
  // The held rule does not count the roar as a chase that makes no progress.
  f.bestAt = foes.time;
  foes.halt(f, dt);
  return true;
}

/** No mood: its own pace and its blows as its row has them. */
function calm(f: Foe, foes: Foes): void {
  f.pace = 1;
  f.fighter.dealt = f.fighter.taken = f.fighter.haste = 1;
  foes.setMood(f, 'calm');
  foes.setShape(f, null);
}

export const BERSERK: FoeOverlay = {
  spawned(f) {
    f.own = { rousedAt: -Infinity } satisfies Berserk;
  },

  step(f, dt, foes) {
    const r = foes.numbers.rage;
    const now = foes.time;
    const me = f.fighter;
    switch (f.mood) {
      case 'calm': {
        if (f.state !== 'chase' && f.state !== 'held') return false;
        if (now - own(f).rousedAt < r.every - EPS || foes.planted(f)) return false;
        const hurt = me.health <= r.below * me.spec.health;
        if (!hurt && now - f.foughtSince < r.after - EPS) return false;
        own(f).rousedAt = now;
        // No blow of its own begins while it roars, and others' do half their damage.
        me.swingAt = Math.max(me.swingAt, foes.combat.time + r.rouse);
        me.taken = r.guard;
        foes.setMood(f, 'rouse');
        foes.telegraph(f, 'rouse', r.rouse);
        return stand(f, dt, foes);
      }
      case 'rouse':
        if (now - f.moodSince >= r.turn - EPS) foes.setShape(f, f.hamn);
        if (now - f.moodSince < r.rouse - EPS) return stand(f, dt, foes);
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
        foes.setShape(f, null);
        return false;
      case 'spent':
        if (now - f.moodSince >= r.spent.for - EPS) calm(f, foes);
        return false;
    }
  },

  /** Roaring and raging it does not flee, whatever its health. */
  flees: (f) => f.mood !== 'rouse' && f.mood !== 'rage',

  changed(f, _from, foes) {
    // The fight is over for it: on its way home, home, or fallen.
    if (f.state === 'return' || f.state === 'rest' || f.state === 'dead') calm(f, foes);
  },
};
