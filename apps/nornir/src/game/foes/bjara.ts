/**
 * The bjära's shyness (WP-2.161, P-054), an overlay over the foes' base machine (`foes.ts`),
 * with the numbers of `FOES.bjara` and the bjära's row: a hare of yarn, 0.4 m tall, that flees
 * more than it fights.
 *
 * - **Roam.** It wanders within 12 m of its home at a walk (the base machine's rest, as a
 *   patrol), and takes no target for seeing a player.
 * - **Flee.** A player within 10 m that it can see, or one that begins a blow at it: it runs at
 *   7.5 m/s straight away from that player, with a jink every 0.8 s up to 40° to either side
 *   drawn from its own stream, and turns aside where the ground or something on it stops it. It
 *   has no target and strikes no blow while it flees. A player's run of 9 m/s catches it; a
 *   walk does not.
 * - **Watch.** 22 m from the player, or after 6 s of flight, it stops and looks back; a player
 *   within 10 m in sight again and it runs again. After 5 s of watching it goes home (the base
 *   machine's return, at 3 m/s), and runs from a player it meets on the way.
 * - **Cornered.** Struck and still alive (a blow that did not fell it, or _Hamstring cut_), or
 *   stopped in its flight with the player within 2 m: it turns on the player and bites, 3 to 5
 *   every 1.5 s after a 0.4 s wind-up, for 4 s; then it flees again. While it bites it hunts the
 *   player (`Foes.hunting`).
 * - Its 18 health is under any blow of the player's: one blow ends it, and it leaves the fight
 *   1.5 s later (its row's `gone`), unraveled (the view's).
 */
import type { Foe, FoeOverlay, Foes } from './foes';

/** What the overlay keeps of one bjära. */
interface Bjara {
  /** The fighter it runs from; null when there is none. */
  from: string | null;
  /** When it next jinks (the rules' clock, s), and its way now (rad off straight away). */
  jinkAt: number;
  swerve: number;
  /**
   * Stopped in its flight: the side it turned to (1 or -1; 0 while nothing stops it), and until
   * when it tries that side before it tries the other (s).
   */
  aside: number;
  tryUntil: number;
}

/** How long a stopped bjära tries one side before the other (s): the time to turn and start. */
const TRY = 0.35;

/** Clock comparisons forgive this much (s): a sum of fixed steps drifts by less. */
const EPS = 1e-9;

const own = (f: Foe): Bjara => f.own as Bjara;

/** `f` runs from `from`: no target, no fight. */
function bolt(f: Foe, from: string, foes: Foes): void {
  const me = own(f);
  me.from = from;
  // Straight away first; the first jink comes a beat later.
  me.swerve = 0;
  me.aside = 0;
  me.jinkAt = foes.time + foes.numbers.bjara.jink;
  foes.combat.engage(f.id, null);
  if (f.group.target !== null) foes.close(f.group);
  foes.setState(f, 'flee');
}

/** `f` turns on `by` and bites: the group's fight, for as long as it is cornered. */
function corner(f: Foe, by: string, foes: Foes): void {
  if (f.state === 'cornered') return;
  own(f).from = by;
  foes.open(f, by);
  foes.combat.engage(f.id, f.group.target ?? by);
  f.foughtSince = foes.time;
  foes.setState(f, 'cornered');
}

/** A step of the flight. */
function fleeing(f: Foe, dt: number, foes: Foes): true {
  const b = foes.numbers.bjara;
  const me = own(f);
  const now = foes.time;
  const t = me.from === null ? undefined : foes.combat.fighters.get(me.from);
  if (!t || t.dead) {
    me.from = null;
    foes.setState(f, 'watch');
    foes.halt(f, dt);
    return true;
  }
  const { e, nn, dist } = foes.toward(f, t.feet);
  if (dist >= b.watch.at || now - f.since >= b.watch.after - EPS) {
    foes.setState(f, 'watch');
    foes.halt(f, dt);
    return true;
  }
  // Stopped by the ground or by what stands on it: cornered if the player is on it, else it
  // turns aside, to one side and, if that is closed too, to the other.
  if (f.controller.last.blocked !== null && f.speed < 0.5 && now - f.since > 0.2) {
    if (foes.combat.distance(f.fighter, t) <= b.cornered.within) {
      corner(f, t.id, foes);
      foes.halt(f, dt);
      return true;
    }
    if (now >= me.tryUntil - EPS) {
      me.aside = me.aside === 0 ? (f.rolls.chance(0.5) ? 1 : -1) : -me.aside;
      me.swerve = me.aside * b.aside;
      me.tryUntil = now + TRY;
      me.jinkAt = now + b.jink;
    }
  } else if (now >= me.jinkAt - EPS) {
    me.aside = 0;
    me.swerve = f.rolls.range(-b.swerve, b.swerve);
    me.jinkAt = now + b.jink;
  }
  // Away from the player, off by the jink; where it stands on the player, the way it faces.
  const away = dist > 1e-3 ? Math.atan2(-e, -nn) : f.controller.heading;
  const a = away + me.swerve;
  const pace = f.pace * f.fighter.speedFactor(foes.combat.time);
  foes.drive(f, Math.sin(a), Math.cos(a), f.n.speed.flee * pace, dt);
  return true;
}

/** A step of the watch: it stands, looking back at what it ran from. */
function watching(f: Foe, dt: number, foes: Foes): true {
  const b = foes.numbers.bjara;
  const me = own(f);
  const seen = foes.sees(f, b.shy);
  if (seen) bolt(f, seen, foes);
  else if (foes.time - f.since >= b.watch.for - EPS) {
    me.from = null;
    foes.startReturn(f);
  } else {
    const t = me.from === null ? undefined : foes.combat.fighters.get(me.from);
    if (t && !t.dead) foes.face(f, t);
  }
  foes.halt(f, dt);
  return true;
}

/** A step of the cornered bjära: at its target and biting, until its time is up. */
function biting(f: Foe, dt: number, foes: Foes): true {
  const b = foes.numbers.bjara;
  const n = f.n;
  const t = foes.targetOf(f);
  if (!t) {
    // Its target is out of its sight, and it runs from it still; or fallen, and it goes home.
    const id = own(f).from;
    const from = id === null ? undefined : foes.combat.fighters.get(id);
    if (from && !from.dead) bolt(f, from.id, foes);
    else foes.goHome(f.group);
    foes.halt(f, dt);
    return true;
  }
  // Its fight was over while its bite was on its way (`Foes.goHome`).
  if (!foes.striking(f) && f.group.target === null) {
    foes.startReturn(f);
    foes.halt(f, dt);
    return true;
  }
  // A bite on its way lands first; it keeps to its target meanwhile, as before it.
  if (!foes.striking(f) && foes.time - f.since >= b.cornered.for - EPS) {
    bolt(f, t.id, foes);
    foes.halt(f, dt);
    return true;
  }
  const { e, nn, dist } = foes.toward(f, t.feet);
  const gap = foes.combat.distance(f.fighter, t);
  foes.face(f, t);
  if (gap <= n.stand || dist < 1e-3) {
    foes.halt(f, dt);
    return true;
  }
  const pace = f.pace * f.fighter.speedFactor(foes.combat.time);
  const speed = Math.min(n.speed.chase, Math.max(1, gap * 6)) * pace;
  foes.drive(f, e / dist, nn / dist, speed, dt);
  return true;
}

export const BJARA: FoeOverlay = {
  spawned(f) {
    f.own = { from: null, jinkAt: 0, swerve: 0, aside: 0, tryUntil: 0 } satisfies Bjara;
    // It roams: a bjära alone does not stand at its place as a group's first does.
    f.activity = 'patrol';
  },

  step(f, dt, foes) {
    switch (f.state) {
      case 'flee':
        return fleeing(f, dt, foes);
      case 'watch':
        return watching(f, dt, foes);
      case 'cornered':
        return biting(f, dt, foes);
      case 'return': {
        // On its way home it is as shy as at home.
        const seen = foes.sees(f, foes.numbers.bjara.shy);
        if (!seen) return false;
        bolt(f, seen, foes);
        foes.halt(f, dt);
        return true;
      }
      default:
        // At rest the base machine roams it, and asks `sighted` when it sees a player.
        return false;
    }
  },

  sighted(f, target, foes) {
    bolt(f, target, foes);
    return true;
  },

  struck(f, by, foes, how) {
    // A blow that felled it: nothing to answer.
    if (f.fighter.dead) return true;
    if (how !== 'windup') corner(f, by, foes);
    else if (f.state !== 'flee' && f.state !== 'cornered') bolt(f, by, foes);
    return true;
  },

  /** The base machine's flight is not its own: it never chases, so it is never asked. */
  flees: () => false,

  changed(f, _from, foes) {
    // No calm after it comes home: it is as shy as before.
    if (f.state === 'rest') f.lookAt = Math.min(f.lookAt, foes.time);
  },
};
