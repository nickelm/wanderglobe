/**
 * The proving ground's character (WP-2.143): Nornir's `CharacterController` on the proving
 * ground, stepped at the input layer's fixed rate (`FixedStep`) and drawn between its last two
 * steps, as the shell's walker is; the chase camera's target is written from the drawn pose.
 * The engine's `Walker` is not used: it hands the controller a ground without the water's level
 * (D-702), which the proving ground's pool needs, so the page passes the proving ground itself.
 */
import { Vec3d } from '@nickelm/wanderglobe/core';
import { localFrame } from '@nickelm/wanderglobe/edits';
import type { ChaseTarget } from '@nickelm/wanderglobe/render';
import type { Landing } from '../../game/character/movement';
import { CharacterController } from '../../game/character/controller';
import type { ProvingGround } from '../../game/proving';
import { FixedStep } from '../input/fixedStep';

/** The camera's reference point over a man's feet (m): the head's center, as the shell's walker has it. */
export const EYE_REF = 1.62;

export class ProvingPlayer {
  readonly controller: CharacterController;
  readonly steps = new FixedStep();
  /** The pose drawn this frame. */
  readonly renderSpot = new Vec3d(0, 0, 1);
  renderHeading = 0;
  renderHeight = 0;
  /** The camera's reference point over the feet (m), by the body's stature. */
  eye = EYE_REF;
  private readonly prevSpot = new Vec3d(0, 0, 1);
  private prevHeading = 0;
  private prevHeight = 0;

  /** Told of each landing, with its speed and the water it fell into. */
  onLand: ((fall: Landing) => void) | null = null;

  constructor(readonly ground: ProvingGround) {
    this.controller = new CharacterController(ground.radius, ground);
  }

  /**
   * Puts the character at local (x, y), facing `heading`, on the highest floor at or under `feet`
   * (m over the patch's ground; the highest of all by default).
   */
  place(x: number, y: number, heading: number, feet = Infinity): void {
    this.controller.place(this.ground.direction(x, y), heading, this.ground.elevation + feet);
    this.steps.reset();
    this.keep();
    this.renderSpot.copy(this.controller.spot);
    this.renderHeading = this.controller.heading;
    this.renderHeight = this.controller.height;
    this.controller.lastFall = null;
  }

  /** Runs the fixed steps a frame of `dt` seconds holds. */
  advance(dt: number): void {
    for (let n = this.steps.advance(dt); n > 0; n--) {
      this.keep();
      this.controller.step(this.steps.dt);
      if (this.controller.landed) this.onLand?.(this.controller.landed);
      // A jump is asked for once, at its press.
      this.controller.input.jump = false;
    }
  }

  private keep(): void {
    this.prevSpot.copy(this.controller.spot);
    this.prevHeading = this.controller.heading;
    this.prevHeight = this.controller.height;
  }

  /** The pose between the last two steps, and the chase camera's target from it. */
  pose(target: ChaseTarget): void {
    const a = this.steps.alpha;
    const c = this.controller;
    this.renderSpot
      .copy(this.prevSpot)
      .scale(1 - a)
      .addScaled(c.spot, a)
      .normalize();
    let dh = c.heading - this.prevHeading;
    dh -= 2 * Math.PI * Math.round(dh / (2 * Math.PI));
    this.renderHeading = this.prevHeading + dh * a;
    this.renderHeight = this.prevHeight + (c.height - this.prevHeight) * a;
    const { east, north } = localFrame(this.renderSpot);
    const sh = Math.sin(this.renderHeading);
    const ch = Math.cos(this.renderHeading);
    target.forward.set(0, 0, 0).addScaled(north, ch).addScaled(east, sh);
    target.up.copy(this.renderSpot);
    target.pos
      .copy(this.renderSpot)
      .scale(this.ground.radius + this.renderHeight)
      .addScaled(this.renderSpot, this.eye);
    target.velocity.copy(target.forward).scale(c.speed);
    target.onGround = c.onGround;
  }

  /** The drawn feet, planet-centered (m). */
  feet(out = new Vec3d()): Vec3d {
    return out.copy(this.renderSpot).scale(this.ground.radius + this.renderHeight);
  }
}
