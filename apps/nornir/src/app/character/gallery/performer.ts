/**
 * One of the gallery's people as the animator sees it (P-051): a body that is told to go, turn,
 * leap or swim, moves over the yard by simple rules and fills its `ActorDrive` with what it did.
 * It stands in for the character controller, whose rules are not on show here. Headless.
 */
import { Vec3d } from '@nickelm/wanderglobe/core';
import type { ActorDrive, CharacterAnimator } from '../../../game/animation';
import { FootProbe } from '../playerGround';
import type { FloorAt } from '../playerGround';
import type { PlayerBody } from '../playerBody';
import { floorAt, waterOver } from './yard';

/** The yard lies on a world this large, at its equator, for the feet's questions (m). */
const RADIUS = 6.4e6;
const yardFloor: FloorAt = (d, feet, reach) => {
  const h = floorAt((d.x / d.z) * RADIUS, (d.y / d.z) * RADIUS);
  return h <= feet + reach ? h : null;
};

/** How soon a body has the speed it is told (1/s), and a step it takes is eased out (s). */
const ACCEL = 14;
const STEP_HALFLIFE = 0.055;

export interface Puppet {
  /** What a body and its cues read of the animator. */
  readonly animator: Pick<CharacterAnimator, 'locomotion' | 'state' | 'snap'>;
  readonly drive: ActorDrive;
}

export class Performer {
  /** Where the feet are: east and north (m), and up as the body is drawn. */
  east = 0;
  north = 0;
  up = 0;
  /** Clockwise from north (rad). */
  heading = 0;
  /** What it was told: m/s forward and to the right of its facing, and a turn (rad/s). */
  readonly go = { forward: 0, right: 0, turn: 0 };
  /** Whether it swims where the water is; otherwise it stands on the bottom. */
  swims = false;
  private readonly now = { forward: 0, right: 0 };
  private climb = 0;
  private aloft = false;
  private lift = 0;
  private floor = 0;
  private readonly feet: FootProbe;
  private readonly spot = new Vec3d();
  private readonly start = { east: 0, north: 0, heading: 0 };
  private readonly gravity: number;

  constructor(
    readonly puppet: Puppet,
    readonly body: PlayerBody,
  ) {
    this.feet = new FootProbe(yardFloor, RADIUS, body.size);
    this.gravity = body.tuning.gravity;
    puppet.drive.probe = this.feet.probe;
  }

  /** The way it was stood (rad). */
  get facing(): number {
    return this.start.heading;
  }

  /** The feet over the ground (m). */
  get height(): number {
    return this.aloft ? this.up - this.floor : 0;
  }

  get inTheAir(): boolean {
    return this.aloft;
  }

  /** Puts it at its place, at rest. */
  stand(east: number, north: number, heading: number): void {
    Object.assign(this.start, { east, north, heading });
    this.back();
  }

  /** Back to where it started, as after a teleport. */
  back(): void {
    this.east = this.start.east;
    this.north = this.start.north;
    this.heading = this.start.heading;
    this.go.forward = this.go.right = this.go.turn = 0;
    this.now.forward = this.now.right = this.climb = this.lift = 0;
    this.aloft = this.swims = false;
    this.up = this.floor = floorAt(this.east, this.north);
    this.feet.reset();
    this.puppet.animator.snap();
  }

  /** Goes off the ground at a speed upward (m/s), as a jump of its own or thrown. */
  leap(speed: number, jumps: boolean): void {
    if (jumps) this.puppet.drive.events.push({ type: 'jump' });
    this.climb = speed;
    this.aloft = true;
  }

  /** The speed that takes it as high as its people jumps, or `share` of that (m/s). */
  leapSpeed(share = 1): number {
    return Math.sqrt(2 * this.gravity * this.body.tuning.jumpHeight * share);
  }

  /** Comes down at once, as if at a speed (m/s). */
  land(speed: number): void {
    if (!this.aloft) return;
    this.lift = this.up - this.floor;
    this.aloft = false;
    this.climb = 0;
    this.puppet.drive.events.push({ type: 'land', speed });
  }

  /** `dt` s of motion, and the drive after it. */
  step(dt: number): void {
    const { go, now } = this;
    const { drive } = this.puppet;
    const k = 1 - Math.exp(-ACCEL * dt);
    now.forward += (go.forward - now.forward) * k;
    now.right += (go.right - now.right) * k;
    // Standing still is standing still.
    if (go.forward === 0 && Math.abs(now.forward) < 0.02) now.forward = 0;
    if (go.right === 0 && Math.abs(now.right) < 0.02) now.right = 0;
    const s = Math.sin(this.heading);
    const c = Math.cos(this.heading);
    this.east += (now.forward * s + now.right * c) * dt;
    this.north += (now.forward * c - now.right * s) * dt;
    this.heading += go.turn * dt;

    const before = this.floor;
    this.floor = floorAt(this.east, this.north);
    const from = this.up;
    if (this.aloft) {
      this.climb -= this.gravity * dt;
      this.up += this.climb * dt;
      if (this.up <= this.floor && this.climb < 0) {
        this.up = this.floor;
        this.land(-this.climb);
      }
    } else {
      // A stair is taken at once and eased out of what is drawn, as the player's figure does it.
      const walked = Math.sqrt(now.forward * now.forward + now.right * now.right) * dt * 1.05;
      const rise = this.floor - before;
      if (Math.abs(rise) > walked + 0.02) this.lift -= rise - Math.sign(rise) * walked;
      this.lift *= Math.exp((-Math.LN2 * dt) / STEP_HALFLIFE);
      if (Math.abs(this.lift) < 1e-4) this.lift = 0;
      this.up = this.floor + this.lift;
    }
    const water = waterOver(this.east, this.north);
    const depth = this.body.tuning.swimDepth;
    drive.swimming = this.swims && water > 0.3;
    if (drive.swimming) {
      // At the surface where it is deep; over the bottom where it is not.
      this.aloft = false;
      this.up = this.floor + Math.max(0, water - depth);
      drive.waterline = Math.min(water, depth);
    }
    drive.velocity.forward = now.forward;
    drive.velocity.right = now.right;
    drive.velocity.up = dt > 0 ? (this.up - from) / dt : 0;
    drive.turnRate = go.turn;
    drive.onGround = !this.aloft && !drive.swimming;
    this.spot.set(this.east / RADIUS, this.north / RADIUS, 1).normalize();
    this.feet.place(this.spot, this.heading, this.up, dt);
  }
}
