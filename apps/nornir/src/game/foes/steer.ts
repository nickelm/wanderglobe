/**
 * Steering a body over the ground (WP-2.161): the wolves' own helpers (`../wolves/wolves.ts`,
 * WP-2.127) as free functions over a `CharacterController`, so the foes' rules and each kind's
 * overlay steer alike. Offsets are east and north (m) in the local frame at the body; a step
 * allocates nothing but the small records the offsets come back in.
 */
import { Vec3d } from '@nickelm/wanderglobe/core';
import type { CharacterController } from '../character/controller';

// Scratch, so a step allocates no vectors.
const east = new Vec3d();
const north = new Vec3d();
const d = new Vec3d();
const feet = new Vec3d();

/** A horizontal offset: east and north (m), and its length. */
export interface Offset {
  e: number;
  nn: number;
  dist: number;
}

/** East and north at a unit direction, into the module's scratch (as `localFrame`). */
function frameAt(p: Readonly<Vec3d>): void {
  east.set(p.z, 0, -p.x);
  if (east.lengthSq() < 1e-18) east.set(1, 0, 0);
  east.normalize();
  north.copy(p).cross(east);
}

/** The offset from the body to a planet-centered point (m). */
export function toward(c: CharacterController, p: Readonly<Vec3d>, radius: number): Offset {
  const spot = c.spot;
  frameAt(spot);
  feet.copy(spot).scale(radius + c.height);
  d.copy(p).sub(feet);
  const e = d.dot(east);
  const nn = d.dot(north);
  return { e, nn, dist: Math.hypot(e, nn) };
}

/** How fast `v` (m/s, planet-centered) goes the way (`e`, `nn`), east and north, a unit offset. */
export function along(c: CharacterController, v: Readonly<Vec3d>, e: number, nn: number): number {
  frameAt(c.spot);
  return v.dot(east) * e + v.dot(north) * nn;
}

/** The offset from the body to a unit direction on the ground. */
export function towardDir(c: CharacterController, dir: Readonly<Vec3d>, radius: number): Offset {
  const spot = c.spot;
  frameAt(spot);
  d.copy(dir).sub(spot).scale(radius);
  const e = d.dot(east);
  const nn = d.dot(north);
  return { e, nn, dist: Math.hypot(e, nn) };
}

/** The unit direction `e` m east and `nn` m north of `from`, into `out`. */
export function offset(
  from: Readonly<Vec3d>,
  e: number,
  nn: number,
  radius: number,
  out: Vec3d,
): Vec3d {
  frameAt(from);
  return out
    .copy(from)
    .addScaled(east, e / radius)
    .addScaled(north, nn / radius)
    .normalize();
}

/** Turns the body toward `heading` (rad from north), by no more than `rate` rad/s allows. */
export function turnTo(c: CharacterController, heading: number, rate: number, dt: number): void {
  let dh = heading - c.heading;
  dh -= 2 * Math.PI * Math.round(dh / (2 * Math.PI));
  const most = rate * dt;
  c.heading += Math.max(-most, Math.min(most, dh));
}

/**
 * One step of the body: heading toward (`de`, `dn`), east and north, at `speed` m/s, turning by
 * `rate` rad/s at most. `top` is the controller's own fastest speed (its tuning's `run`), which
 * the input is a share of. `keep` leaves the heading as it is: the body faces its target and
 * steps sideways into its place. A speed of 0 stands.
 */
export function drive(
  c: CharacterController,
  de: number,
  dn: number,
  speed: number,
  top: number,
  rate: number,
  dt: number,
  keep = false,
): void {
  const inp = c.input;
  inp.run = true;
  inp.jump = false;
  inp.turn = 0;
  if (speed > 0 && (de !== 0 || dn !== 0)) {
    const want = Math.atan2(de, dn);
    if (keep) {
      // Move toward (de, dn) without turning: split it along and across the heading.
      const s = Math.sin(c.heading);
      const k = Math.cos(c.heading);
      const k2 = speed / top;
      inp.forward = (de * s + dn * k) * k2;
      inp.sidestep = (de * k - dn * s) * k2;
    } else {
      turnTo(c, want, rate, dt);
      let off = want - c.heading;
      off -= 2 * Math.PI * Math.round(off / (2 * Math.PI));
      // Slow while the body is still turning toward the way; turn on the spot past 70°.
      const ahead = Math.cos(off);
      inp.forward = ahead > 0.34 ? (speed / top) * ahead : 0;
      inp.sidestep = 0;
    }
  } else {
    inp.forward = 0;
    inp.sidestep = 0;
  }
  c.step(dt);
}
