/**
 * The reference controller (P-019, WP-2.21; cut in WP-2.115, D-683): the engine's own rules for
 * its reference body, a copy of the ground controller's values and behavior as they stood
 * before the cut, for the engine's tools, tests and the walker. It moves on the engine's
 * `KinematicBody` (`world/body/`), which does the sweep, the step, the floor, the ceiling and
 * the fall; the rules here are the speeds, the acceleration, turning, the jump, air control and
 * the wading limit. Nornir's `CharacterController` (`apps/nornir/src/game/character/`) is the
 * game's, and departs from these values as the game's packages tune it (WP-2.122); this one
 * stays as it is, so the engine's checks walk the same way from package to package.
 *
 * - **Moving.** The feet move along great circles; the heading is carried along (parallel
 *   transport), so the walk is the same over a pole. Speed eases toward the wanted speed;
 *   backpedaling runs at BACKPEDAL of it.
 * - **Ground.** The body refuses a move where the ground ahead rises more steeply than MAX_SLOPE
 *   over SLOPE_PROBE meters along it, unless the rise is under STEP_HEIGHT (hillocks and small
 *   rocks); the rules here refuse water deeper than WADE_DEPTH. On the ground the feet follow it
 *   down to STEP_DOWN per step; a larger drop is a fall. Nothing slides: the body stands on any
 *   slope.
 * - **Jumping and falling.** A jump leaves the ground at the speed that reaches JUMP_HEIGHT,
 *   keeps its horizontal velocity, and allows AIR_CONTROL of the ground's acceleration; gravity
 *   brings it back to the ground, which it lands on without a bounce, and a ceiling stops it.
 * - **Layers** (D-111, WP-2.35b), **never under the ground** and **waiting for the ground**: the
 *   body's (`world/body/kinematicBody.ts`).
 *
 * Speeds and limits are tuning values for feel.
 */
import { Vec3d } from '../core/vec3d';
import { KinematicBody } from '../world/body/kinematicBody';
import type { BodyColumn, BodyGround, BodySpec, BodyStep } from '../world/body/kinematicBody';
import { localFrame } from '../world/edits/frame';

const DEG = Math.PI / 180;

/** The reference body's values: the ground controller's before WP-2.115. */
export const REFERENCE_TUNING = {
  walk: 1.6,
  run: 5.5,
  /** Backpedaling runs at this share of the speed. */
  backpedal: 0.55,
  /** How fast the speed eases toward the wanted one on the ground (1/s). */
  accel: 10,
  /** Turning speed on the keys (rad/s). */
  turnRate: 180 * DEG,
  /** Steepest climb (rise over run) over SLOPE_PROBE meters ahead. */
  maxSlope: Math.tan(50 * DEG),
  slopeProbe: 0.6,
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

export type ReferenceTuning = typeof REFERENCE_TUNING;

/** The body's spec from the tuning: no slide (any slope stands), the footprint a point. */
export function referenceSpec(t: ReferenceTuning): BodySpec {
  return {
    height: t.bodyHeight,
    footprint: 0,
    step: t.stepHeight,
    stepDown: t.stepDown,
    climb: t.maxSlope,
    probe: t.slopeProbe,
    stand: Infinity,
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

/** A column of the layered ground: its floor (−Infinity where none is within reach) and ceiling (m). */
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

export class ReferenceController {
  /** The kinematic body it moves. */
  readonly body: KinematicBody;
  /** Compass heading (rad, clockwise from north). */
  heading = 0;
  /** Horizontal velocity in the local frame: forward and right of the heading (m/s). */
  readonly velocity = { forward: 0, right: 0 };
  /** Distance walked (m), for a figure's stride. */
  walked = 0;
  readonly input: CharacterInput = { forward: 0, sidestep: 0, turn: 0, run: true, jump: false };
  private tune: ReferenceTuning = REFERENCE_TUNING;

  constructor(
    readonly radius: number,
    readonly ground: CharacterGround,
  ) {
    this.body = new KinematicBody(radius, ground, referenceSpec(this.tune));
    this.body.gate = (to, g) => !(this.ground.water?.(to) === true && g < this.tune.wadeDepth);
  }

  /** The values it runs on; setting them sets the body's spec too. */
  get tuning(): ReferenceTuning {
    return this.tune;
  }

  set tuning(t: ReferenceTuning) {
    this.tune = t;
    this.body.spec = referenceSpec(t);
  }

  /** Unit direction under the feet. */
  get spot(): Vec3d {
    return this.body.spot;
  }

  /** Height of the feet above sea level (m). */
  get height(): number {
    return this.body.height;
  }

  set height(h: number) {
    this.body.height = h;
  }

  /** Vertical speed (m/s, up positive). */
  get climb(): number {
    return this.body.climb;
  }

  set climb(v: number) {
    this.body.climb = v;
  }

  get onGround(): boolean {
    return this.body.onGround;
  }

  set onGround(v: boolean) {
    this.body.onGround = v;
  }

  /** How often a body found in the rock was lifted onto the floor over it (a count, for checks). */
  get lifts(): number {
    return this.body.lifts;
  }

  /** The body's last step: its contacts and fall. */
  get last(): BodyStep {
    return this.body.last;
  }

  /**
   * Puts the character over `dir`, facing `heading`, standing still on the ground there: the
   * highest floor at or under `feet` (m; the top surface by default, so a tunnel's floor is
   * reached by putting it down at the floor's height). Where the ground is not known yet, the
   * body waits over `dir` and is put down when it is (`step`).
   */
  place(dir: Readonly<Vec3d>, heading: number, feet = Infinity): void {
    this.heading = wrap(heading);
    this.velocity.forward = this.velocity.right = 0;
    this.body.place(dir, feet);
  }

  /** The lowest floor over `feet` at `d` (m): the ground's, or the top surface; null if none. */
  floorAbove(d: Readonly<Vec3d>, feet: number): number | null {
    return this.body.floorAbove(d, feet);
  }

  /** The column at `d` for feet `feet` m high and a reach over them: the layers', or the surface's. */
  column(d: Readonly<Vec3d>, feet: number, reach: number): CharacterColumn | null {
    return this.body.column(d, feet, reach);
  }

  /** The room over the feet (m): the ceiling less the feet's height, Infinity in the open. */
  headroom(): number {
    return this.body.headroom();
  }

  /** Horizontal speed (m/s). */
  get speed(): number {
    return Math.hypot(this.velocity.forward, this.velocity.right);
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
