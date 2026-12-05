/**
 * The ground controller (P-019, WP-2.21): a kinematic capsule on the one height function. It
 * stands, walks, runs, backpedals, sidesteps, turns and jumps on the planet's surface, at a
 * fixed step, from an intent the app samples (src/app/input/). Headless (D-083): it knows the
 * ground only through the functions it is given, which the app points at the drawn surface
 * and the height service (Rule 12).
 *
 * - **Moving.** The feet move along great circles; the heading is carried along (parallel
 *   transport), so the walk is the same over a pole. Speed eases toward the wanted speed;
 *   backpedaling runs at BACKPEDAL of it.
 * - **Ground.** A move is refused where the ground ahead rises more steeply than MAX_SLOPE over
 *   SLOPE_PROBE meters, unless the rise is under STEP_HEIGHT (hillocks and small rocks), and
 *   into water deeper than WADE_DEPTH. On the ground the feet follow it down to STEP_DOWN per
 *   step; a larger drop is a fall.
 * - **Jumping and falling.** A jump leaves the ground at the speed that reaches JUMP_HEIGHT,
 *   keeps its horizontal velocity, and allows AIR_CONTROL of the ground's acceleration; gravity
 *   brings it back to the ground, which it lands on without a bounce, and a ceiling stops it.
 * - **Layers** (D-111, WP-2.35b). Where the ground gives its layered queries (`layers`: the
 *   floor at or under the feet plus a reach, and the ceiling over it, `world/edits/ground.ts`),
 *   the body walks on whichever floor it stands on, the terrain or a tunnel's, and a move is
 *   refused where the column ahead has no floor within reach (a tunnel's wall, the rock) or a
 *   ceiling lower than the body (BODY_HEIGHT over the higher of the feet and the floor). With a
 *   plain height function, the one surface is the floor everywhere and nothing roofs it.
 *
 * Speeds and limits are tuning values for feel (P-019's table and crossing times set them in
 * WP-2.24).
 */
import { Vec3d } from '../../core/vec3d';
import { localFrame } from '../../world/edits/frame';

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
export interface CharacterColumn {
  floor: number;
  ceiling: number;
}

/** The ground as the controller sees it: height above sea level (m) and water, or null if unknown. */
export interface CharacterGround {
  /** The surface: the highest ground over a direction. */
  height(d: Readonly<Vec3d>): number | null;
  water?(d: Readonly<Vec3d>): boolean | null;
  /**
   * The layered ground (D-111): the highest floor at or under `feet + reach` and the ceiling over
   * it, null if unknown. Without it, the surface is the floor everywhere.
   */
  layers?(d: Readonly<Vec3d>, feet: number, reach: number): CharacterColumn | null;
}

const north = new Vec3d();
const east = new Vec3d();
const fwd = new Vec3d();
const right = new Vec3d();
const move = new Vec3d();
const probe = new Vec3d();
const next = new Vec3d();

export class CharacterController {
  /** Unit direction under the feet. */
  readonly spot = new Vec3d(0, 0, 1);
  /** Compass heading (rad, clockwise from north). */
  heading = 0;
  /** Height of the feet above sea level (m). */
  height = 0;
  /** Horizontal velocity in the local frame: forward and right of the heading (m/s). */
  readonly velocity = { forward: 0, right: 0 };
  /** Vertical speed (m/s, up positive). */
  climb = 0;
  onGround = false;
  /** Distance walked (m), for a figure's stride. */
  walked = 0;
  readonly input: CharacterInput = { forward: 0, sidestep: 0, turn: 0, run: true, jump: false };
  tuning = CHARACTER_TUNING;

  constructor(
    readonly radius: number,
    readonly ground: CharacterGround,
  ) {}

  /**
   * Puts the character over `dir`, facing `heading`, standing still on the ground there: the
   * highest floor at or under `feet` (m; the top surface by default, so a tunnel's floor is
   * reached by putting it down at the floor's height).
   */
  place(dir: Readonly<Vec3d>, heading: number, feet = Infinity): void {
    this.spot.copy(dir).normalize();
    this.heading = wrap(heading);
    this.velocity.forward = this.velocity.right = 0;
    this.climb = 0;
    const c = this.column(this.spot, feet, this.tuning.stepHeight);
    const g = c && c.floor > -Infinity ? c.floor : null;
    this.height = Math.max(0, g ?? 0);
    this.onGround = g !== null;
  }

  /** The column at `d` for feet `feet` m high and a reach over them: the layers', or the surface's. */
  column(d: Readonly<Vec3d>, feet: number, reach: number): CharacterColumn | null {
    if (this.ground.layers) return this.ground.layers(d, feet, reach);
    const g = this.ground.height(d);
    return g === null ? null : { floor: g, ceiling: Infinity };
  }

  /** The room over the feet (m): the ceiling less the feet's height, Infinity in the open. */
  headroom(): number {
    const c = this.column(this.spot, this.height, this.tuning.stepHeight);
    return c ? c.ceiling - this.height : Infinity;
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
    const t = this.tuning;
    const inp = this.input;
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
    const k = Math.min(1, dt * t.accel * (this.onGround ? 1 : t.airControl));
    this.velocity.forward += (wantF - this.velocity.forward) * k;
    this.velocity.right += (wantR - this.velocity.right) * k;
    if (Math.abs(this.velocity.forward) < 0.01 && wantF === 0) this.velocity.forward = 0;
    if (Math.abs(this.velocity.right) < 0.01 && wantR === 0) this.velocity.right = 0;

    if (inp.jump && this.onGround) {
      this.climb = Math.sqrt(2 * t.gravity * t.jumpHeight);
      this.onGround = false;
    }
    inp.jump = false;

    // Horizontal move, checked against the ground ahead.
    const df = this.velocity.forward * dt;
    const dr = this.velocity.right * dt;
    const dist = Math.hypot(df, dr);
    if (dist > 0) {
      this.frame(this.spot);
      move.set(0, 0, 0).addScaled(fwd, df).addScaled(right, dr);
      next
        .copy(this.spot)
        .addScaled(move, 1 / this.radius)
        .normalize();
      if (this.canEnter(next, move, dist)) {
        this.carryHeading(next);
        this.spot.copy(next);
        this.walked += dist;
      } else {
        this.velocity.forward = this.velocity.right = 0;
      }
    }

    // Vertical: on the ground follow it, in the air fall under gravity.
    const col = this.column(this.spot, this.height, t.stepHeight);
    // No floor under the feet (the rock): hold where they are.
    const g = col && col.floor > -Infinity ? col.floor : null;
    if (this.onGround) {
      if (g === null) return;
      const drop = this.height - g;
      if (drop > t.stepDown) {
        this.onGround = false;
        this.climb = 0;
      } else {
        this.height = g;
        return;
      }
    }
    // No ground known under the feet yet (tiles still loading): hold, rather than fall forever.
    if (g === null) return;
    this.climb -= t.gravity * dt;
    this.height += this.climb * dt;
    // A ceiling stops a jump.
    if (col && this.height + t.bodyHeight > col.ceiling) {
      this.height = Math.max(g, col.ceiling - t.bodyHeight);
      this.climb = Math.min(0, this.climb);
    }
    if (this.height <= g) {
      this.height = g;
      this.climb = 0;
      this.onGround = true;
    }
  }

  /** Whether the feet may move to `to` (a step `move` of `dist` m from the spot). */
  private canEnter(to: Vec3d, step: Vec3d, dist: number): boolean {
    const t = this.tuning;
    // The floor ahead within what any allowed move could climb.
    const c = this.column(to, this.height, t.stepHeight + dist * t.maxSlope);
    if (c === null) return false;
    // No floor within reach: a wall, the rock beside a tunnel, or a rise too steep.
    if (c.floor === -Infinity) return false;
    const g = c.floor;
    // No room for the body under the ceiling.
    if (c.ceiling - Math.max(g, this.height) < t.bodyHeight) return false;
    if (this.ground.water?.(to) === true && g < t.wadeDepth) return false;
    // In the air the feet pass over anything below them and stop at anything above.
    if (!this.onGround) return g <= this.height + t.stepHeight;
    // The slope over the probe ahead, unless the rise is a small step.
    probe
      .copy(this.spot)
      .addScaled(step, t.slopeProbe / Math.max(dist, 1e-6) / this.radius)
      .normalize();
    const a = this.column(probe, this.height, t.stepHeight + t.slopeProbe * t.maxSlope);
    // A wall within the probe's reach stops the move as a steep rise does.
    if (a && a.floor === -Infinity) return false;
    const ahead = a?.floor ?? g;
    const rise = Math.max(g, ahead) - this.height;
    if (rise <= t.stepHeight) return true;
    return (ahead - this.height) / t.slopeProbe <= t.maxSlope;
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
