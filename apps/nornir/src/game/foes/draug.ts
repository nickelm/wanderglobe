/**
 * The draug's day and night (WP-2.161, P-054), an overlay over the foes' base machine
 * (`foes.ts`), with the numbers of `FOES.draug` and the draug's row: the dead who will not lie
 * still, strong and slow.
 *
 * - **Dormant.** It lies in its ruin, the group's home, and does not patrol. By day it wakes
 *   only for a player within 8 m that it can see; at night for one within 24 m; and whenever it
 *   is struck.
 * - **Rise.** A draug that wakes takes 1.5 s to stand, and the player sees it (`telegraph`,
 *   `rise`). The dormant draugar of its group within the assist rise with it. It
 *   faces its target and no blow of its own begins meanwhile; then it walks at it (the base
 *   machine's chase, at the row's 3.2 m/s), without a shout.
 * - **By day** it keeps within 25 m of its ruin: a draug in a fight that far from the group's
 *   home turns back. **At night** it follows to the row's leash, 120 m from where the chase
 *   began. **Struck from beyond the 25 m**, by a spell or an arrow, it follows by day as far as at
 *   night (D-1306), until it is home again. When the night ends (`Foes.night` turns false), a draug in a fight outside its ruin
 *   (the group's `ruin` radius round the home) goes home; one inside fights on.
 * - It never flees (its row), walks home ignoring the player as every foe does, lies down again
 *   there at full health, and leaves the fight 2 s after it falls (its row's `gone`): it fades
 *   (`FOES.draug.dissolve`, the view's) and leaves no body.
 */
import type { Vec3d } from '@nickelm/wanderglobe/core';
import type { Foe, FoeOverlay, Foes } from './foes';

/** What the overlay keeps of one draug. */
interface Draug {
  /** Whether it was night at its last step: the night's end is seen once. */
  night: boolean;
  /** Struck by day from beyond its bounds: it follows as at night. */
  provoked: boolean;
}

/** Clock comparisons forgive this much (s): a sum of fixed steps drifts by less. */
const EPS = 1e-9;

const own = (f: Foe): Draug => f.own as Draug;

/** How far (m) a place on the ground is from the foe's home. */
const awayFrom = (f: Foe, up: Readonly<Vec3d>, foes: Foes): number =>
  f.group.home.distanceTo(up) * foes.radius;

/** Whether the draug lies still: dormant, or just home and about to lie down. */
const lying = (f: Foe): boolean => f.state === 'dormant' || f.state === 'rest';

/**
 * `f` wakes for `target`: the group's fight opens at it if the group is in none, and it rises
 * with every dormant draug of its group within the assist.
 */
function wake(f: Foe, target: string, foes: Foes): void {
  const rise = foes.numbers.draug.rise;
  foes.open(f, target);
  const at = f.group.target ?? target;
  for (const o of f.group.foes) {
    if (o.removed || !lying(o) || o.fighter.dead) continue;
    if (o !== f && foes.flat(o, f.controller.spot) > f.n.group.assist) continue;
    foes.combat.engage(o.id, at);
    // No blow of its own begins while it rises.
    o.fighter.swingAt = Math.max(o.fighter.swingAt, foes.combat.time + rise);
    foes.setState(o, 'rise');
    foes.telegraph(o, 'rise', rise);
  }
}

export const DRAUG: FoeOverlay = {
  spawned(f, foes) {
    f.own = { night: foes.night, provoked: false } satisfies Draug;
    foes.setState(f, 'dormant');
  },

  step(f, dt, foes) {
    const n = foes.numbers.draug;
    const me = own(f);
    // It goes nowhere before its blow has landed, and hears of the night's end then.
    const stays = f.state === 'chase' && foes.striking(f);
    const dawn = me.night && !foes.night && !stays;
    if (!stays) me.night = foes.night;
    switch (f.state) {
      case 'dormant': {
        const seen = foes.sees(f);
        if (seen) wake(f, seen, foes);
        foes.halt(f, dt);
        return true;
      }
      case 'rise': {
        const t = foes.targetOf(f);
        if (t) foes.face(f, t);
        foes.halt(f, dt);
        if (foes.time - f.since >= n.rise - EPS) foes.startChase(f);
        return true;
      }
      case 'chase':
      case 'held': {
        if (foes.night || stays || me.provoked) return false;
        // By day it keeps near its ruin, and the night's end sends it back inside.
        const out = foes.flat(f, f.group.home);
        const ruin = f.group.ruin ?? f.n.group.home;
        if (out <= n.dayLeash && !(dawn && out > ruin)) return false;
        foes.startReturn(f);
        foes.halt(f, dt);
        return true;
      }
      default:
        return false;
    }
  },

  struck(f, by, foes, how) {
    const from = foes.combat.fighters.get(by);
    if (how !== 'windup' && from && awayFrom(f, from.up, foes) > foes.numbers.draug.dayLeash)
      own(f).provoked = true;
    if (!lying(f) || f.fighter.dead) return false;
    wake(f, by, foes);
    return true;
  },

  changed(f, _from, foes) {
    // Home again: it lies down where the others rest.
    if (f.state === 'rest' || f.state === 'return') own(f).provoked = false;
    if (f.state === 'rest') foes.setState(f, 'dormant');
  },
};
