/**
 * From the character controller to the animator (P-051, section 5): how the body moves, written
 * into an `ActorDrive` each frame. One way only: the animator never answers.
 *
 * The feet must stand still on the ground that is drawn, and the body is drawn between two fixed
 * steps, slowed by walls and slopes. So where the host gives the pose it draws, the velocity and
 * the turn are what that pose did since the last frame, not what the controller wants.
 */
import type { Vec3d } from '@nickelm/wanderglobe/core';
import type { CharacterController } from '../character/controller';
import { clamp, wrapAngle } from './math';
import type { ActorDrive } from './stateMachine';

/** The part of the character controller the animation reads. */
export type ControllerState = Readonly<
  Pick<CharacterController, 'velocity' | 'heading' | 'height' | 'onGround' | 'lastFall'>
> &
  Partial<Readonly<Pick<CharacterController, 'state'>>>;

/** The pose the host draws: between the controller's last two steps. */
export interface DrawnPose {
  /** The unit direction under the feet. */
  spot: Readonly<Vec3d>;
  /** Compass heading (rad), and the feet over the sea's level (m). */
  heading: number;
  height: number;
  /** Of the world the pose is on (m). */
  radius: number;
}

export const DRIVE_TUNING = {
  /** The most of the turn (rad/s) and the climb (m/s) that are taken for motion. */
  maxTurn: 20,
  maxClimb: 80,
  /** Farther than this in one frame is a jump of place, not a motion (m/s). */
  maxSpeed: 60,
  /** Off the ground upward faster than this is a jump (m/s). */
  leap: 0.5,
};

/** Follows a controller from frame to frame. */
export class ControllerDrive {
  /** Whether the last update was a jump of place; the animator should be told to `snap`. */
  jumped = false;
  private heading = 0;
  private height = 0;
  private x = 0;
  private y = 0;
  private z = 0;
  private onGround = true;
  private fall: ControllerState['lastFall'] = null;
  private fresh = true;

  /** After a teleport, so that it is not read as a turn or a fall. */
  reset(): void {
    this.fresh = true;
  }

  /** Writes the state after the controller's steps, `dt` s after the last call. */
  update(c: ControllerState, drive: ActorDrive, dt: number, drawn?: Readonly<DrawnPose>): void {
    const T = DRIVE_TUNING;
    const heading = drawn ? drawn.heading : c.heading;
    const height = drawn ? drawn.height : c.height;
    const still = this.fresh || !(dt > 0);
    const v = drive.velocity;
    this.jumped = this.fresh;
    v.forward = c.velocity.forward;
    v.right = c.velocity.right;
    if (drawn && !still) {
      this.moved(drawn, dt, v);
      const speed = Math.sqrt(v.forward * v.forward + v.right * v.right);
      if (speed > T.maxSpeed) {
        this.jumped = true;
        v.forward = v.right = 0;
      }
    } else if (drawn) v.forward = v.right = 0;
    const known = !still && !this.jumped;
    drive.turnRate = known
      ? clamp(wrapAngle(heading - this.heading) / dt, -T.maxTurn, T.maxTurn)
      : 0;
    v.up = known ? clamp((height - this.height) / dt, -T.maxClimb, T.maxClimb) : 0;
    drive.onGround = c.onGround;
    drive.swimming = c.state === 'swimming';
    drive.sliding = c.state === 'sliding';
    if (known) {
      // The ground is left upward by a jump, and downward or level by a ledge.
      if (this.onGround && !c.onGround && v.up > T.leap) drive.events.push(JUMP);
      if (c.lastFall && c.lastFall !== this.fall)
        drive.events.push({ type: 'land', speed: c.lastFall.speed });
    }
    // The ground left between two frames may show its climb only in the next one.
    this.onGround = c.onGround || (this.onGround && known && v.up <= T.leap && v.up > -T.leap);
    this.heading = heading;
    this.height = height;
    if (drawn) {
      this.x = drawn.spot.x;
      this.y = drawn.spot.y;
      this.z = drawn.spot.z;
    }
    this.fall = c.lastFall;
    this.fresh = false;
  }

  /** The way since the last frame in that frame's heading, as the feet's locks take it back. */
  private moved(d: Readonly<DrawnPose>, dt: number, v: ActorDrive['velocity']): void {
    const { x, y, z } = d.spot;
    const k = (d.radius + d.height) / dt;
    const dx = (x - this.x) * k;
    const dy = (y - this.y) * k;
    const dz = (z - this.z) * k;
    // East is the pole's axis (+y) across the spot, north the spot across the east.
    let ex = z;
    let ez = -x;
    const n = Math.sqrt(ex * ex + ez * ez);
    if (n < 1e-9) {
      ex = 1;
      ez = 0;
    } else {
      ex /= n;
      ez /= n;
    }
    const nx = y * ez;
    const ny = z * ex - x * ez;
    const nz = -y * ex;
    const east = dx * ex + dz * ez;
    const north = dx * nx + dy * ny + dz * nz;
    const s = Math.sin(this.heading);
    const c = Math.cos(this.heading);
    v.forward = north * c + east * s;
    v.right = east * c - north * s;
  }
}

const JUMP = { type: 'jump' } as const;
