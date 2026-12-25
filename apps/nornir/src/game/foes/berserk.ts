/**
 * The rage of those who go into a shape (WP-2.161, P-054; D-1029), the bärsärk's, the ulvhedin's
 * (WP-2.169), the galtbärsärk's (WP-2.170) and the hjortbärsärk's (WP-2.171), an overlay
 * over the foes' base machine (`foes.ts`): a mood over its states, told to the host as it changes,
 * with the numbers of `FOES.rage`. They differ in their shape (`Foe.hamn`), and so in its gift, and in when they are roused.
 *
 * - **Rouse.** In a fight (chasing, or held below a refuge), once its health is at 60% or less or
 *   the fight has lasted 10 s, and no blow of its own is under way, it stops and roars, or howls,
 *   for 1.6 s, which tells the player of the rage (`telegraph`, `rouse`). It stands, facing its
 *   target, and no blow of its own begins meanwhile; it shrugs off half of every blow it takes
 *   (`guard`). One whose row has it so (`atOnce`, the galtbärsärk) does it as its fight begins, in
 *   place of its shout: it charges, and to one that waited its target would have come already. One
 *   whose row has it so (`fled`, the hjortbärsärk) does it as well when its target gets away from it.
 * - **The shape** (P-056). It is `turn` s into the roar when it goes into its *hamn*, a bear, a
 *   wolf, a boar or a stag as tall as itself in a coat of its own (`Foe.hamn`). It lasts 30 s from there, and 300 s
 *   pass before it may be taken again, by the rule of every change of shape
 *   (`../combat/shapeClock.ts`), which has every hit it lands be a critical one, a tenth to the
 *   whole of the blow on top (D-1040), and lays the shape's gift on it: as a bear its weapons
 *   strike 1.5 times as hard, as a wolf it has a third of haste and strikes 1.5 times as often,
 *   as a boar it has one charge, and as a stag it is 1.3 times as fast.
 * - **Rage**, from the end of the roar until the shape is worn out: it moves at 1.25 times its
 *   row's speeds (a människa at 9.4 m/s in the chase: a player's run no longer leaves it behind),
 *   and as a stag at 1.3 times that (12.2 m/s: it catches one that runs, unless a slow holds it),
 *   takes 1.5 times the damage of every blow, and does not flee. It has no haste of its own, as the
 *   original's has none.
 * - **The charge** (D-1070). Raging, with a charge left and no blow of its own on the way, it
 *   charges as soon as the combat's rule lets it (`Combat.charge`: its target ahead, in sight and 7
 *   to 23 m off) and a body can get there straight (`wayOpen`); farther off it runs up first, and
 *   nearer it fights. It goes at the charge's speed whatever its people, up to where it stands to
 *   fight, each of a group to its own side of the target, and its swing falls when it would have
 *   fallen anyway. A charge not made while its target was near is still there for one that runs. It
 *   does not begin one it could not finish: in the air, off a ledge, it lands first, and at the end
 *   of its leash it keeps it (`withinLeash`).
 * - **Spent**, for 6 s: a person again, it moves at 0.6 of its speeds, is slowed by a third, so that
 *   its swings come at 0.75 of their usual rate, with their usual force, and still takes 1.5 times
 *   the damage; it may flee again, as slowly.
 * - **Calm** again after that, and it fights on as a person: it does not roar again before it may
 *   take the shape again. One that goes home or falls is calm, and out of its shape, at once;
 *   it does not have it back any sooner for that.
 *
 * The rage is what lies on the fighter (`Fighter.taken` and `haste`; `critical` and the gifts are
 * the shape's clock's to lay on it and take off) and the foe's pace (`Foe.pace`); the base
 * machine does the rest.
 */
import { Vec3d } from '@nickelm/wanderglobe/core';
import { CHARACTER_TUNING } from '../character/movement';
import { endRush, rush, wayOpen } from '../character/rush';
import { ShapeClock } from '../combat';
import type { Foe, FoeOverlay, Foes } from './foes';
import { offset } from './steer';

/** What the overlay keeps of each. */
interface Berserk {
  shape: ShapeClock;
  /** Whether its body goes at a charge's speed, and when it next looks for a way to charge (s). */
  rushes: boolean;
  lookAt: number;
}

/** One who found no way to charge looks for it again after so long (s). */
const LOOK_AGAIN = 0.25;

/** Whether its target gets away from it, for one that is roused by that (`FoeNumbers.fled`). */
function fled(f: Foe, foes: Foes): boolean {
  if (!f.n.fled || f.state !== 'chase') return false;
  const t = foes.targetOf(f);
  return t !== null && foes.toward(f, t.feet).dist > f.bestDist + f.n.fled;
}

/** Clock comparisons forgive this much (s): a sum of fixed steps drifts by less. */
const EPS = 1e-9;

/** The cosine of how far round its target a place may be for a charge to go to it. */
const BESIDE = 0.35;

/** Where a charge goes, and a scratch direction. */
const to = new Vec3d();
const dir = new Vec3d();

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

/** Out of its shape, in the rule's book and in its body; a charge ends with it. */
function leave(f: Foe, foes: Foes): void {
  foes.combat.endCharge(f.id, 'broken');
  settle(f);
  own(f).shape.leave();
  foes.setShape(f, null);
}

/** A body whose charge the rules have ended goes on no faster than it runs. */
function settle(f: Foe): void {
  const o = own(f);
  if (!o.rushes || f.fighter.charging) return;
  o.rushes = false;
  endRush(f.controller, f.n.speed.chase * f.pace);
}

/**
 * Whether it would catch a target `feet` that runs from it before its leash sends its group home: a
 * charge cut off there is a charge lost. The target gets on by a player's run while the charge
 * makes up the way between them.
 */
function withinLeash(f: Foe, feet: Readonly<Vec3d>, speed: number, foes: Foes): boolean {
  const { chaseStart } = f.group;
  if (!chaseStart) return true;
  const { run } = CHARACTER_TUNING;
  const from = dir.copy(feet).normalize().distanceTo(chaseStart) * foes.radius;
  const gap = foes.toward(f, feet).dist;
  return from + (gap * run) / (speed - run) < f.n.leash;
}

/** The step of one that charges, or that begins to; false where it does neither. */
function charge(f: Foe, dt: number, foes: Foes): boolean {
  const { combat } = foes;
  const me = f.fighter;
  const o = own(f);
  const t = foes.targetOf(f);
  if (!t) return false;
  const { speed, stride } = combat.n.charge;
  const ring = t.spec.radius + me.spec.radius + f.n.stand;
  // Alone it goes straight for its target. Others in the fight: to its own place beside them, unless
  // that is on the far side.
  const { e, nn } = foes.toward(f, t.feet);
  const { angle, engaged } = foes.slot(f);
  const beside = engaged > 1 && Math.cos(angle - Math.atan2(-e, -nn)) > BESIDE;
  to.copy(t.feet);
  if (beside) {
    const r = to.length();
    offset(to.normalize(), Math.sin(angle) * ring, Math.cos(angle) * ring, r, to).scale(r);
  }
  const spec = { speed, stop: beside ? 0 : ring, stride };
  if (!me.charging) {
    if (me.charges <= 0 || f.state !== 'chase' || foes.striking(f)) return false;
    if (foes.time < o.lookAt || combat.chargeRefusal(f.id)) return false;
    if (!withinLeash(f, t.feet, speed, foes)) return false;
    if (!wayOpen(f.controller, to, spec, t.feet)) {
      o.lookAt = foes.time + LOOK_AGAIN;
      return false;
    }
    combat.charge(f.id);
    o.rushes = true;
  }
  const at = rush(f.controller, to, spec, dt);
  // The held rule counts from here, for whoever got no farther too.
  f.bestDist = Infinity;
  f.bestAt = foes.time;
  if (at === 'going') return true;
  o.rushes = false;
  // Alone, it fights from the side it has come from.
  if (engaged === 1) f.group.slotBase = Math.atan2(-e, -nn);
  combat.endCharge(f.id, at === 'there' ? 'arrived' : 'blocked');
  return true;
}

export const BERSERK: FoeOverlay = {
  spawned(f, foes) {
    f.own = {
      shape: new ShapeClock(foes.numbers.rage.shape, f.fighter),
      rushes: false,
      lookAt: 0,
    } satisfies Berserk;
  },

  step(f, dt, foes) {
    const r = foes.numbers.rage;
    const now = foes.time;
    const me = f.fighter;
    settle(f);
    switch (f.mood) {
      case 'calm': {
        const fights = f.state === 'chase' || f.state === 'held';
        if (!fights && !(f.n.atOnce && f.state === 'alert')) return false;
        if (!own(f).shape.ready(now + r.turn) || foes.striking(f)) return false;
        const roused = f.n.atOnce || me.health <= r.below * me.spec.health || fled(f, foes);
        if (!roused && now - f.foughtSince < r.after - EPS) return false;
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
        if (!own(f).shape.over(now)) return charge(f, dt, foes);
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
