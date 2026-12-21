/**
 * Nornir's character controller (P-019, WP-2.21; cut in WP-2.115, P-047, P-048): the game's
 * rules for a body on the ground — the speeds, the acceleration, turning, the jump, air control,
 * how deep it wades, and what a fall costs — over Wanderglobe's `KinematicBody`, which does the
 * sweep, the step, the floor, the ceiling and the fall and reports them (`@nickelm/wanderglobe/body`).
 * Headless (D-083, Rule 6): it knows the ground only through the provider its host gives it,
 * which the shell points at the drawn surface and the layered ground (Rule 12), and it imports
 * the engine only through `@nickelm/wanderglobe/body`, `/edits` and `/core`.
 *
 * Today its values and behavior are those of the ground controller before the cut, the same as
 * the engine's reference controller: walk 1.6 m/s, run 5.5 m/s, backpedal at 55%, a 0.35 m step,
 * a climb refused over 50° along 0.6 m of the move, wading to 0.6 m, a 1.5 m jump with 20% air
 * control, and no slide. WP-2.122 applies D-700's speeds and slope rules, D-701's fall damage
 * and D-702's swimming here; until then a landing is kept (`lastFall`) and costs nothing.
 *
 * - **Moving.** The feet move along great circles; the heading is carried along (parallel
 *   transport), so the walk is the same over a pole. Speed eases toward the wanted speed;
 *   backpedaling runs at `backpedal` of it.
 * - **Jumping.** A jump leaves the ground at the speed that reaches `jumpHeight`, keeps its
 *   horizontal velocity, and allows `airControl` of the ground's acceleration in the air.
 *
 * Speeds and limits are tuning values for feel.
 */
import { KinematicBody } from '@nickelm/wanderglobe/body';
import type { BodyColumn, BodyFall, BodyGround, BodySpec, BodyStep } from '@nickelm/wanderglobe/body';
import { Vec3d } from '@nickelm/wanderglobe/core';
import { localFrame } from '@nickelm/wanderglobe/edits';

const DEG = Math.PI / 180;

export const CHARACTER_TUNING = {
  walk: 1.6,
  run: 5.5,
  /** Backpedaling runs at this share of the speed. */
  backpedal: 0.55,
  /** How fast the speed eases toward the wanted one on the ground (1/s). */
  accel: 10,
  /** Turning speed on the keys (rad/s). */
  turnRate: 180 * DEG,
  /** Steepest climb (rise over run) along the move, over `slopeProbe` meters ahead. */
  maxSlope: Math.tan(50 * DEG),
  slopeProbe: 0.6,
  /** The steepest ground (rise over run) the body stands on; Infinity: it never slides. */
  maxStand: Infinity,
  /** Half the footprint the stand is read over (m). */
  footprint: 0.5,
  /** A rise under this is stepped up whatever its slope (m). */
  stepHeight: 0.35,
  /** On the ground the feet follow it down this far per step before it counts as a fall (m). */
  stepDown: 0.3,
  /** Deepest water waded into (m). */
  wadeDepth: 0.6,
  jumpHeight: 1.5,
  gravity: 9.81,
  /** Share of the ground's acceleration available in the air. */
  airControl: 0.2,
  /** The body's height (m): a move is refused under a lower ceiling. */
  bodyHeight: 1.8,
};

export type CharacterTuning = typeof CHARACTER_TUNING;

/** The body's spec from the tuning. */
export function characterSpec(t: CharacterTuning): BodySpec {
  return {
    height: t.bodyHeight,
    footprint: t.footprint,
    step: t.stepHeight,
    stepDown: t.stepDown,
    climb: t.maxSlope,
    probe: t.slopeProbe,
    stand: t.maxStand,
    gravity: t.gravity,
  };
}

/** What the controller reads each step: −1..1 each, from the input layer's intent. */
export interface CharacterInput {
  forward: number;
  /** Right positive. */
  sidestep: number;
  /** Clockwise positive. */
  turn: number;
  run: boolean;
  /** A jump was asked for this step (the key's press). */
  jump: boolean;
}

/** A column of the layered ground: its floor and the ceiling over it (m). */
export type CharacterColumn = BodyColumn;

/** The ground as the controller sees it: the body's, and whether a direction is water. */
export interface CharacterGround extends BodyGround {
  water?(d: Readonly<Vec3d>): boolean | null;
}

const north = new Vec3d();
const east = new Vec3d();
const fwd = new Vec3d();
const right = new Vec3d();
const move = new Vec3d();

export class CharacterController {
  /** The kinematic body it moves. */
  readonly body: KinematicBody;
  /** Compass heading (rad, clockwise from north). */
  heading = 0;
  /** Horizontal velocity in the local frame: forward and right of the heading (m/s). */
  readonly velocity = { forward: 0, right: 0 };
  /** Distance walked (m), for a figure's stride. */
  walked = 0;
  /** The last landing the body reported (D-701), a copy; null before the first. */
  lastFall: BodyFall | null = null;
  readonly input: CharacterInput = { forward: 0, sidestep: 0, turn: 0, run: true, jump: false };
  private tune: CharacterTuning = CHARACTER_TUNING;

  constructor(
    readonly radius: number,
    readonly ground: CharacterGround,
  ) {
    this.body = new KinematicBody(radius, ground, characterSpec(this.tune));
    this.body.gate = (to, g) => !(this.ground.water?.(to) === true && g < this.tune.wadeDepth);
  }

  /** The values it runs on; setting them sets the body's spec too. */
  get tuning(): CharacterTuning {
    return this.tune;
  }

  set tuning(t: CharacterTuning) {
    this.tune = t;
    this.body.spec = characterSpec(t);
  }

  /** Unit direction under the feet. */
  get spot(): Vec3d {
    return this.body.spot;
  }

  /** Height of the feet above sea level (m). */
  get height(): number {
    return this.body.height;
  }

  get onGround(): boolean {
    return this.body.onGround;
  }

  /** The body's last step: its contacts and fall. */
  get last(): BodyStep {
    return this.body.last;
  }

  /** The room over the feet (m): the ceiling less the feet's height, Infinity in the open. */
  headroom(): number {
    return this.body.headroom();
  }

  /** Horizontal speed (m/s). */
  get speed(): number {
    return Math.hypot(this.velocity.forward, this.velocity.right);
  }

  /**
   * Puts the character over `dir`, facing `heading`, standing still on the highest floor at or
   * under `feet` (m; the top surface by default). Where the ground is not known yet, the body
   * waits over `dir` and is put down when it is.
   */
  place(dir: Readonly<Vec3d>, heading: number, feet = Infinity): void {
    this.heading = wrap(heading);
    this.velocity.forward = this.velocity.right = 0;
    this.body.place(dir, feet);
  }

  /** Turns by `d` radians (positive clockwise). */
  turn(d: number): void {
    this.heading = wrap(this.heading + d);
  }

  /** One step of `dt` seconds. */
  step(dt: number): void {
    const t = this.tune;
    const inp = this.input;
    const body = this.body;
    // Put down where the ground was unknown: wait for it, turning on the spot.
    if (!body.settle()) {
      if (inp.turn !== 0) this.turn(inp.turn * t.turnRate * dt);
      inp.jump = false;
      return;
    }
    if (inp.turn !== 0) this.turn(inp.turn * t.turnRate * dt);
    // The wanted velocity in the heading's frame.
    const len = Math.hypot(inp.forward, inp.sidestep);
    let wantF = 0;
    let wantR = 0;
    if (len > 0) {
      const top = (inp.run ? t.run : t.walk) * (inp.forward < 0 ? t.backpedal : 1);
      wantF = (top * inp.forward) / Math.max(1, len);
      wantR = (top * inp.sidestep) / Math.max(1, len);
    }
    const k = Math.min(1, dt * t.accel * (body.onGround ? 1 : t.airControl));
    this.velocity.forward += (wantF - this.velocity.forward) * k;
    this.velocity.right += (wantR - this.velocity.right) * k;
    if (Math.abs(this.velocity.forward) < 0.01 && wantF === 0) this.velocity.forward = 0;
    if (Math.abs(this.velocity.right) < 0.01 && wantR === 0) this.velocity.right = 0;

    if (inp.jump && body.onGround) body.jump(Math.sqrt(2 * t.gravity * t.jumpHeight));
    inp.jump = false;

    // The move along the ground, in the heading's frame; the body checks it against the ground.
    const df = this.velocity.forward * dt;
    const dr = this.velocity.right * dt;
    const dist = Math.hypot(df, dr);
    move.set(0, 0, 0);
    if (dist > 0) {
      this.frame(body.spot);
      move.addScaled(fwd, df).addScaled(right, dr);
    }
    const r = body.step(move, dt, dist);
    if (r.moved > 0) {
      this.carryHeading(body.spot);
      this.walked += dist;
    } else if (r.blocked !== null) {
      this.velocity.forward = this.velocity.right = 0;
    }
    if (r.landed) this.lastFall = { ...r.landed };
  }

  /** The forward and right axes of the heading at `d`. */
  private frame(d: Readonly<Vec3d>): void {
    const f = localFrame(d);
    north.copy(f.north);
    east.copy(f.east);
    const s = Math.sin(this.heading);
    const c = Math.cos(this.heading);
    fwd.set(0, 0, 0).addScaled(north, c).addScaled(east, s);
    right.set(0, 0, 0).addScaled(east, c).addScaled(north, -s);
  }

  /** Carries the heading's forward axis to `to` (parallel transport) and reads it back. */
  private carryHeading(to: Readonly<Vec3d>): void {
    fwd.addScaled(to, -fwd.dot(to)).normalize();
    const f = localFrame(to);
    this.heading = Math.atan2(fwd.dot(f.east), fwd.dot(f.north));
  }
}

function wrap(h: number): number {
  return h - 2 * Math.PI * Math.floor((h + Math.PI) / (2 * Math.PI));
}
