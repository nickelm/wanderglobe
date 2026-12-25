/**
 * How a body charges (WP-2.170, D-1070): straight at a point that may move, at a speed no gait has,
 * and dead still where it arrives. For any body on a `CharacterController`, a foe's or the
 * player's. Whether and how long one may is the combat's rule (`Combat.charge`).
 *
 * At 25 m/s a body goes 0.42 m in a step of the rules. `rush` divides that, so that it reads the
 * ground and meets what stands on it as often as one who walks, and passes through nothing. It does
 * not ease: it goes at the full speed at once and turns with its target at once, whatever its
 * people's turning. It goes round a trunk as anybody who runs into its side does, steps up what the
 * body steps up, and stops at a wall, a slope too steep to climb, water its body may not enter, and
 * the edge of a drop it would fall from. A slope does not slow it.
 */
import { Vec3d } from '@nickelm/wanderglobe/core';
import { localFrame } from '@nickelm/wanderglobe/edits';
import { CharacterController } from './controller';

/** What a stretch of a rush came to: still on its way, at its target, or as far as it can get. */
export type Rushed = 'going' | 'there' | 'stopped';

/** How a body rushes. */
export interface RushSpec {
  /** m/s. */
  speed: number;
  /** How far from the point it stops (m, from its feet over the ground). */
  stop: number;
  /** The farthest it goes between two looks at the ground (m). */
  stride: number;
}

const d = new Vec3d();
const move = new Vec3d();

/** The way from a body to a point, into `move` (a unit tangent), and how far it is over the ground (m). */
function wayTo(c: CharacterController, to: Readonly<Vec3d>): number {
  d.copy(to).addScaled(c.spot, -c.radius - c.height);
  move.copy(d).addScaled(c.spot, -d.dot(c.spot));
  const far = move.length();
  if (far > 1e-9) move.scale(1 / far);
  return far;
}

/**
 * `dt` seconds of a rush at `to` (planet-centered, m), in place of the controller's own step. Where
 * it says `there` or `stopped` the body stands still; one whose rush is broken off keeps the speed
 * it has (`endRush`).
 */
export function rush(
  c: CharacterController,
  to: Readonly<Vec3d>,
  { speed, stop, stride }: RushSpec,
  dt: number,
): Rushed {
  const parts = Math.max(1, Math.ceil((speed * dt) / stride - 1e-9));
  const h = dt / parts;
  const { gate } = c;
  const { body } = c;
  const { stepDown } = body.spec;
  // It does not go over an edge it would fall from.
  c.gate = (at, floor) => body.height - floor <= stepDown && (gate?.(at, floor) ?? true);
  let state: Rushed = 'going';
  try {
    for (let i = 0; i < parts && state === 'going'; i++) {
      const far = wayTo(c, to) - stop;
      if (far <= 1e-3) state = 'there';
      else {
        const { east, north } = localFrame(c.spot);
        c.heading = Math.atan2(move.dot(east), move.dot(north));
        const long = Math.min(far, speed * h);
        const step = body.step(move.scale(long), h, long);
        c.walked += step.moved;
        c.velocity.forward = step.moved / h;
        c.velocity.right = 0;
        if (step.moved === 0 || !body.onGround) state = 'stopped';
        else if (far <= speed * h && wayTo(c, to) <= stop + 0.05) state = 'there';
      }
    }
  } finally {
    c.gate = gate;
  }
  c.state = body.onGround ? 'grounded' : 'airborne';
  if (state !== 'going') endRush(c);
  return state;
}

/** A rush is over: the body goes on at `most` m/s of the speed it has, or stands still. */
export function endRush(c: CharacterController, most = 0): void {
  c.velocity.forward = Math.min(c.velocity.forward, most);
  c.velocity.right = 0;
}

/** A body looking for its way goes this far in a step (s); how much longer than the straight line its
 * way may be; and how near it has to come to its target's feet (m). */
const LOOK = { dt: 1 / 60, detour: 1.15, near: 0.3 };

/**
 * Whether a body can rush to `to` as things stand: one like it goes there now, by the same steps,
 * and then on to its target's `feet`, over the bare ground, for one who stands on a ledge at arm's
 * length is not reached. Going round a trunk is a way; one much longer than the straight line is
 * none. A body in the air has no way: it would stop where it leaves the ground (`rush`), and lands
 * first.
 */
export function wayOpen(
  c: CharacterController,
  to: Readonly<Vec3d>,
  spec: RushSpec,
  feet: Readonly<Vec3d> = to,
): boolean {
  if (!c.body.onGround) return false;
  const scout = new CharacterController(c.radius, c.ground);
  scout.tuning = c.tuning;
  scout.gate = c.gate;
  scout.obstacles = c.obstacles;
  scout.place(c.spot, c.heading, c.height);
  const goes = (point: Readonly<Vec3d>, stop: number): boolean => {
    const most = scout.walked + LOOK.detour * wayTo(scout, point);
    let state: Rushed = 'going';
    while (state === 'going' && scout.walked <= most)
      state = rush(scout, point, { ...spec, stop }, LOOK.dt);
    return state === 'there';
  };
  if (!goes(to, spec.stop)) return false;
  scout.obstacles = null;
  return goes(feet, LOOK.near);
}
