/**
 * The rage of those who go into a shape (WP-2.161, P-054; D-1029), the bärsärk's and the
 * ulvhedin's (WP-2.169), an overlay over the foes' base machine (`foes.ts`): a mood over its
 * states, told to the host as it changes, with the numbers of `FOES.rage`. The two differ in
 * their shape alone (`Foe.hamn`), and so in its gift.
 *
 * - **Rouse.** In a fight (chasing, or held below a refuge), once its health is at 60% or less or
 *   the fight has lasted 10 s, and no blow of its own is under way, it stops and roars, or howls,
 *   for 1.6 s: the telegraph the player sees coming (`telegraph`, `rouse`). It stands, facing its
 *   target, and no blow of its own begins meanwhile; it shrugs off half of every blow it takes
 *   (`guard`).
 * - **The shape** (P-056). It is `turn` s into the roar when it goes into its *hamn*, a bear or a
 *   wolf as tall as itself in a coat of its own (`Foe.hamn`). It lasts 30 s from there, and 300 s
 *   pass before it may be taken again, by the rule of every change of shape
 *   (`../combat/shapeClock.ts`), which has every hit it lands be a critical one, a tenth to the
 *   whole of the blow on top (D-1040), and lays the shape's gift on it: as a bear its weapons
 *   strike 1.5 times as hard, and as a wolf it has a third of haste and strikes 1.5 times as often.
 * - **Rage**, from the end of the roar until the shape is worn out: it moves at 1.25 times its
 *   row's speeds (a människa at 9.4 m/s in the chase: a player's run no longer leaves it behind),
 *   takes 1.5 times the damage of every blow, and does not flee. It has no haste of its own, as the
 *   original's has none.
 * - **Spent**, for 6 s: a person again, it moves at 0.6 of its speeds, is slowed by a third, so that
 *   its swings come at 0.75 of their usual rate, with their usual force, and still takes 1.5 times
 *   the damage; it may flee again, as slowly.
 * - **Calm** again after that, and it fights on as a person: it does not roar again before it may
 *   take the shape again. One that goes home or falls is calm, and out of its shape, at once;
 *   it does not have it back any sooner for that.
 *
 * The rage is what lies on the fighter (`Fighter.taken` and `haste`; `critical`, `might` and `swift`
 * are the shape's clock's to lay on it and take off) and the foe's pace (`Foe.pace`); the base
 * machine does the rest.
 */
import { ShapeClock } from '../combat';
import type { Foe, FoeOverlay, Foes } from './foes';

/** What the overlay keeps of each. */
interface Berserk {
  shape: ShapeClock;
}

/** Clock comparisons forgive this much (s): a sum of fixed steps drifts by less. */
const EPS = 1e-9;

const own = (f: Foe): Berserk => f.own as Berserk;

/** Stands and faces its target: the step of one that roars. */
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
  f.fighter.taken = 1;
  f.fighter.haste = 0;
  foes.setMood(f, 'calm');
  leave(f, foes);
}

/** Out of its shape, in the rule's book and in its body. */
function leave(f: Foe, foes: Foes): void {
  own(f).shape.leave();
  foes.setShape(f, null);
}

export const BERSERK: FoeOverlay = {
  spawned(f, foes) {
    f.own = { shape: new ShapeClock(foes.numbers.rage.shape, f.fighter) } satisfies Berserk;
  },

  step(f, dt, foes) {
    const r = foes.numbers.rage;
    const now = foes.time;
    const me = f.fighter;
    switch (f.mood) {
      case 'calm': {
        if (f.state !== 'chase' && f.state !== 'held') return false;
        if (!own(f).shape.ready(now + r.turn) || foes.planted(f)) return false;
        const hurt = me.health <= r.below * me.spec.health;
        if (!hurt && now - f.foughtSince < r.after - EPS) return false;
        // No blow of its own begins while it roars, and others' do half their damage.
        me.swingAt = Math.max(me.swingAt, foes.combat.time + r.rouse);
        me.taken = r.guard;
        foes.setMood(f, 'rouse');
        foes.telegraph(f, 'rouse', r.rouse);
        return stand(f, dt, foes);
      }
      case 'rouse':
        if (f.hamn && now - f.moodSince >= r.turn - EPS && own(f).shape.take(now, f.hamn.id))
          foes.setShape(f, f.hamn);
        if (now - f.moodSince < r.rouse - EPS) return stand(f, dt, foes);
        f.pace = r.speed;
        me.taken = r.taken;
        foes.setMood(f, 'rage');
        return false;
      case 'rage':
        if (!own(f).shape.over(now)) return false;
        f.pace = r.spent.speed;
        me.taken = r.spent.taken;
        me.haste = r.spent.haste;
        foes.setMood(f, 'spent');
        leave(f, foes);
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
