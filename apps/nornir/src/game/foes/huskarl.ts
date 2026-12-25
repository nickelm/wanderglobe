/**
 * The huskarl's stag (WP-2.171, P-066, D-1206), an overlay over the foes' base machine
 * (`foes.ts`) with the numbers of `FOES.huskarl`. It is the bärsärk's opposite: it does not
 * rage, is no easier to hurt for its shape, and is never spent.
 *
 * - **Until it is badly hurt** it fights as the base machine has it, with a shield or a two-handed
 *   weapon, and does not flee.
 * - **The change.** At `below` of its health in a fight it bellows (`telegraph`, `rouse`), and `turn` s
 *   later it is a stag as tall as itself, in a coat of its own (`Foe.hamn`), with the same weapon
 *   and shield. It goes on fighting meanwhile: the change costs no blow and wards none
 *   off.
 * - **The stag** has a fifth more of its full health, at once (`SHAPE_GIFTS.stag`, D-1205), for
 *   30 s, and may be taken again only 1800 s after it was (`STAG_RULE`): once in any fight.
 *   One that goes home or falls is out of it at once.
 */
import { ShapeClock } from '../combat';
import type { Foe, FoeOverlay, Foes } from './foes';

/** Clock comparisons forgive this much (s): a sum of fixed steps drifts by less. */
const EPS = 1e-9;

const clock = (f: Foe): ShapeClock => f.own as ShapeClock;

/** A person again, in the rule's book and in its body. */
function leave(f: Foe, foes: Foes): void {
  clock(f).leave();
  foes.setShape(f, null);
}

export const HUSKARL: FoeOverlay = {
  spawned(f, foes) {
    f.own = new ShapeClock(foes.numbers.huskarl.shape, f.fighter);
  },

  step(f, _dt, foes) {
    const n = foes.numbers.huskarl;
    const now = foes.time;
    const shape = clock(f);
    if (shape.over(now)) leave(f, foes);
    if (f.mood === 'calm') {
      const fights = f.state === 'chase' || f.state === 'held';
      const hurt = f.fighter.health <= n.below * f.fighter.spec.health;
      if (fights && hurt && shape.ready(now + n.turn)) {
        foes.setMood(f, 'rouse');
        foes.telegraph(f, 'rouse', n.turn);
      }
    } else if (now - f.moodSince >= n.turn - EPS) {
      if (f.hamn && shape.take(now, f.hamn.id)) foes.setShape(f, f.hamn);
      foes.setMood(f, 'calm');
    }
    return false;
  },

  changed(f, _from, foes) {
    // The fight is over for it: on its way home, home, or fallen.
    if (f.state !== 'return' && f.state !== 'rest' && f.state !== 'dead') return;
    foes.setMood(f, 'calm');
    leave(f, foes);
  },
};
