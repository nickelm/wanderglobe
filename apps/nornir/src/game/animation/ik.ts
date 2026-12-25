/**
 * Inverse kinematics on the model-space pose (P-051, section 3): an analytic two-bone solver, the
 * feet on the ground with the pelvis dropped to the lower one, and the look-at split between neck
 * and head. Angles are limited everywhere; what cannot be reached is approached.
 */
import {
  clamp,
  flatLength,
  quatAxis,
  quatBetween,
  quatMul,
  quatMulInv,
  quatNormalize,
  rotate,
  smoothstep,
} from './math';
import type { Floats } from './math';
import { placeBone } from './pose';
import type { ModelPose, ModelTurns, Pose, Proportions } from './pose';
import type { Rig, Side } from './rig';
import { Spring, springRate } from './spring';

const DEG = Math.PI / 180;

export const IK_TUNING = {
  /** How far a knee or an elbow bends (rad): never quite straight, never folded flat. */
  minBend: 0.4 * DEG,
  maxBend: 155 * DEG,
  /** The steepest ground a sole lies flat on (rad). */
  maxTilt: 38 * DEG,
  /** How far the pelvis goes down to reach the lower foot, and up out of a dip (m). */
  maxDrop: 0.55,
  maxRise: 0.12,
  pelvisHalflife: 0.09,
  /**
   * How far a leg too short for its stride pulls the pelvis down before its foot comes off the
   * ground (m), and how much more of it where one foot stands lower than the other (share).
   */
  maxPull: 0.035,
  slopePull: 0.5,
  /** The highest step the feet follow (m); ground farther off is treated as this far. */
  maxStep: 0.7,
  /** Ground farther down than this is an edge: the foot stays level over it (m). */
  maxDown: 0.62,
  /** A standing foot is let go when the clip pulls it this far from its place (m). */
  maxSlide: 0.2,
  /** A foot stands once it is this near the ground in the blend, until it is this far off (m). */
  touchDown: 0.025,
  liftOff: 0.045,
  /** One that stood keeps its place while the clip still drags it this near the ground (m). */
  drag: 0.03,
  /**
   * A body that has stood this long (s) sets a foot that is this far from its clip (m) over, one
   * after the other, and lifts it by so much of the way, at most so far (m).
   */
  settleAfter: 0.4,
  settleOff: 0.06,
  settleLift: 0.45,
  settleMost: 0.07,
  settleHalflife: 0.085,
  /**
   * On a slope this steep from foot to foot the feet stand so much closer together (share), the
   * more so the shorter the legs are for the body: from hips at this height over the rig's to
   * hips at that.
   */
  narrowFrom: 0.15,
  narrowFull: 0.7,
  narrow: 0.45,
  longLegs: 1.1,
  shortLegs: 0.85,
  /** How far a standing foot goes up on its toes where the leg is too short to stay flat (rad). */
  maxHeel: 48 * DEG,
  heelHalflife: 0.035,
  /** How fast a lifted foot takes up what its lock held back (s, half the way). */
  releaseHalflife: 0.05,
  /** A jump of the ground under a lifted foot (a stair) larger than this is smoothed (m). */
  stepJump: 0.06,
  /**
   * A lifted foot looks this far ahead of itself for a step up (s of the body's way, and m at
   * most), and lifts over one higher than the slope it is on by this much (m).
   */
  aheadTime: 0.14,
  aheadMost: 0.45,
  aheadRise: 0.05,
  /** How much of the slope a lifted foot keeps. */
  swingTilt: 0.35,
  /** How far the head turns from the chest (rad): sideways, up and down. */
  lookYaw: 70 * DEG,
  lookPitch: 35 * DEG,
  /** Past this the head gives up and looks ahead (rad). */
  lookGiveUp: 115 * DEG,
  /** The neck's share of the look. */
  neckShare: 0.4,
  lookHalflife: 0.12,
  /** How much of a clip's bowed head is held up: the packs' look at the ground before their feet. */
  headUp: 0.8,
};

export interface TwoBoneResult {
  /** The turns to lay onto the upper and the lower bone's model rotations. */
  readonly upper: Float32Array;
  readonly lower: Float32Array;
  /** Where the middle joint and the end come to lie. */
  readonly mid: Float32Array;
  readonly end: Float32Array;
  /** Whether the end is at the target; false where the limb is too short or bends too far. */
  reached: boolean;
}

export function createTwoBoneResult(): TwoBoneResult {
  return {
    upper: new Float32Array([0, 0, 0, 1]),
    lower: new Float32Array([0, 0, 0, 1]),
    mid: new Float32Array(3),
    end: new Float32Array(3),
    reached: true,
  };
}

const v3 = new Float64Array(3);
const q4 = new Float64Array(4);
const n3 = new Float64Array(3);

/**
 * Bends a limb a-b-c so that its end lands on the target. `a`, `b`, `c` index the joints in `t`
 * (three numbers a joint). The limb keeps the plane it bends in; `pole` (a direction in model
 * space the middle joint points to) sets the plane instead where `usePole` is on, and always
 * where the limb is straight.
 */
export function solveTwoBone(
  t: Readonly<Floats>,
  a: number,
  b: number,
  c: number,
  target: Readonly<Floats>,
  pole: Readonly<Floats>,
  out: TwoBoneResult,
  usePole = false,
  minBend = IK_TUNING.minBend,
  maxBend = IK_TUNING.maxBend,
): void {
  const ax = t[a * 3];
  const ay = t[a * 3 + 1];
  const az = t[a * 3 + 2];
  let ux = t[b * 3] - ax;
  let uy = t[b * 3 + 1] - ay;
  let uz = t[b * 3 + 2] - az;
  let vx = t[c * 3] - t[b * 3];
  let vy = t[c * 3 + 1] - t[b * 3 + 1];
  let vz = t[c * 3 + 2] - t[b * 3 + 2];
  const l1 = Math.max(1e-6, Math.sqrt(ux * ux + uy * uy + uz * uz));
  const l2 = Math.max(1e-6, Math.sqrt(vx * vx + vy * vy + vz * vz));
  ux /= l1;
  uy /= l1;
  uz /= l1;
  vx /= l2;
  vy /= l2;
  vz /= l2;
  // The direction and distance to go, the distance held within what the bend allows.
  let ex = target[0] - ax;
  let ey = target[1] - ay;
  let ez = target[2] - az;
  const want = Math.sqrt(ex * ex + ey * ey + ez * ez);
  const sum = l1 * l1 + l2 * l2;
  const twice = 2 * l1 * l2;
  const least = Math.sqrt(sum + twice * Math.cos(maxBend));
  const most = Math.sqrt(sum + twice * Math.cos(minBend));
  const d = clamp(want, least, most);
  out.reached = Math.abs(d - want) < 5e-4;
  if (want > 1e-6) {
    ex /= want;
    ey /= want;
    ez /= want;
  } else {
    ex = ux;
    ey = uy;
    ez = uz;
  }
  // The bend's axis today: upper × lower; from the pole where the limb is straight.
  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;
  let n = Math.sqrt(nx * nx + ny * ny + nz * nz);
  if (n < 2e-3) {
    nx = pole[1] * uz - pole[2] * uy;
    ny = pole[2] * ux - pole[0] * uz;
    nz = pole[0] * uy - pole[1] * ux;
    n = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (n < 1e-4) {
      // The pole lies along the limb: any axis across it.
      nx = Math.abs(ux) < 0.9 ? 0 : uz;
      ny = Math.abs(ux) < 0.9 ? uz : 0;
      nz = Math.abs(ux) < 0.9 ? -uy : -ux;
      n = Math.max(1e-6, Math.sqrt(nx * nx + ny * ny + nz * nz));
    }
  }
  nx /= n;
  ny /= n;
  nz /= n;
  // The axis wanted: from the pole, or today's swung along with the limb.
  let mx = 0;
  let my = 0;
  let mz = 0;
  let m = 0;
  if (usePole) {
    mx = pole[1] * ez - pole[2] * ey;
    my = pole[2] * ex - pole[0] * ez;
    mz = pole[0] * ey - pole[1] * ex;
    m = Math.sqrt(mx * mx + my * my + mz * mz);
  }
  if (m < 1e-4) {
    quatBetween(q4, 0, ux * l1 + vx * l2, uy * l1 + vy * l2, uz * l1 + vz * l2, ex, ey, ez);
    rotate(n3, 0, q4, 0, nx, ny, nz);
    const k = n3[0] * ex + n3[1] * ey + n3[2] * ez;
    mx = n3[0] - ex * k;
    my = n3[1] - ey * k;
    mz = n3[2] - ez * k;
    m = Math.max(1e-6, Math.sqrt(mx * mx + my * my + mz * mz));
  }
  mx /= m;
  my /= m;
  mz /= m;
  // The middle joint, off the line toward e × m by the triangle's angle at a.
  const cos = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * Math.max(d, 1e-6)), -1, 1);
  const sin = Math.sqrt(1 - cos * cos);
  const px = ex * cos + (ey * mz - ez * my) * sin;
  const py = ey * cos + (ez * mx - ex * mz) * sin;
  const pz = ez * cos + (ex * my - ey * mx) * sin;
  const wx = (ex * d - px * l1) / l2;
  const wy = (ey * d - py * l1) / l2;
  const wz = (ez * d - pz * l1) / l2;
  out.mid[0] = ax + px * l1;
  out.mid[1] = ay + py * l1;
  out.mid[2] = az + pz * l1;
  out.end[0] = ax + ex * d;
  out.end[1] = ay + ey * d;
  out.end[2] = az + ez * d;
  turnFrame(out.upper, ux, uy, uz, px, py, pz, nx, ny, nz, mx, my, mz);
  turnFrame(out.lower, vx, vy, vz, wx, wy, wz, nx, ny, nz, mx, my, mz);
}

/** The turn that takes the bone's direction u to p and the bend's axis n to m. */
function turnFrame(
  out: Float32Array,
  ux: number,
  uy: number,
  uz: number,
  px: number,
  py: number,
  pz: number,
  nx: number,
  ny: number,
  nz: number,
  mx: number,
  my: number,
  mz: number,
): void {
  quatBetween(q4, 0, ux, uy, uz, px, py, pz);
  rotate(v3, 0, q4, 0, nx, ny, nz);
  // The twist left about p, from the swung axis to m.
  const cx = v3[1] * mz - v3[2] * my;
  const cy = v3[2] * mx - v3[0] * mz;
  const cz = v3[0] * my - v3[1] * mx;
  const angle = Math.atan2(cx * px + cy * py + cz * pz, v3[0] * mx + v3[1] * my + v3[2] * mz);
  quatAxis(twist, 0, px, py, pz, angle);
  quatMul(out, 0, twist, 0, q4, 0);
  quatNormalize(out, 0);
}
const twist = new Float64Array(4);
/** A foot's roll over its ball. */
const rolled = new Float64Array(4);

/** The ground under a point: its height over the body's feet (m) and its unit normal. */
export interface GroundHit {
  height: number;
  nx: number;
  ny: number;
  nz: number;
}

/**
 * Asks the ground at (x, z) in model space (m, +x left, +z forward, 0 at the body's feet). Fills
 * `out` and returns true, or returns false where there is no ground.
 */
export type GroundProbe = (x: number, z: number, out: GroundHit) => boolean;

/** How the body moves over the ground: what a point that stays put does in model space. */
export interface BodyMotion {
  /** m/s, forward and right of the heading. */
  forward: number;
  right: number;
  /** rad/s, clockwise. */
  turnRate: number;
}

/** What one foot did in the last solve, for tests and debugging. */
export interface FootState {
  planted: boolean;
  /** Where the ball of the foot is held, in model space (m). */
  lockX: number;
  lockZ: number;
  /** How far the lock holds the foot from its clip (m). */
  offX: number;
  offZ: number;
  /** The ground under the sole (m). */
  ground: number;
  /** How far the heel is up, the foot rolled over its ball (rad). */
  heel: number;
  reached: boolean;
  /** The middle of the sole, under the ankle, in model space. */
  readonly sole: Float32Array;
}

interface FootWork extends FootState {
  /** Whether the lock gave way in this step. */
  spent: boolean;
  /** Whether it is being set over while the body stands. */
  sets: boolean;
  tilt: Spring;
  /** 1 while it stands: how far its last lift is taken away. */
  down: Spring;
  /** What is left of a jump of the ground under it (m). */
  jump: number;
  /** How far it is lifted over a step ahead (m). */
  over: Spring;
  known: boolean;
  readonly target: Float32Array;
  readonly turn: Float32Array;
}

const foot = (): FootWork => ({
  planted: false,
  spent: false,
  sets: false,
  lockX: 0,
  lockZ: 0,
  offX: 0,
  offZ: 0,
  ground: 0,
  reached: true,
  sole: new Float32Array(3),
  tilt: new Spring(1),
  down: new Spring(1),
  jump: 0,
  over: new Spring(),
  heel: 0,
  known: false,
  target: new Float32Array(3),
  turn: new Float32Array(4),
});

const SIDES = ['L', 'R'] as const;

/**
 * The feet on the ground. While a foot stands it is locked: the ball stays where it came down
 * and the body moves over it. The sole lies along the ground up to `maxTilt`, the pelvis goes
 * down far enough for both legs to reach, and a lifted foot follows the ground under it.
 */
export class FootIK {
  readonly feet: Readonly<Record<Side, FootState>>;
  private readonly work: Record<Side, FootWork>;
  /** How far the pelvis moved in the last solve (m). */
  drop = 0;
  /** The steps' length over the clip's, for a body too fast for them (`Locomotion.warp`). */
  warp = 1;
  private readonly stretch = new Spring(1);
  /** How much closer together the feet are on a slope. */
  private readonly closer = new Spring();
  /** How long the body has stood (s). */
  private stood = 0;
  private readonly pelvis = new Spring();
  private readonly hit: GroundHit = { height: 0, nx: 0, ny: 1, nz: 0 };
  private readonly ankle = new Float32Array(3);
  private readonly pole = new Float32Array(3);
  private readonly solved = createTwoBoneResult();

  constructor(
    readonly rig: Rig,
    readonly body: Proportions,
  ) {
    this.work = { L: foot(), R: foot() };
    this.feet = this.work;
  }

  /** Lets both feet go. */
  reset(): void {
    this.drop = 0;
    this.pelvis.reset();
    this.stretch.reset(1);
    this.closer.reset();
    this.stood = 0;
    for (const s of SIDES) {
      const w = this.work[s];
      w.planted = w.known = w.spent = w.sets = false;
      w.offX = w.offZ = w.jump = w.heel = 0;
      w.tilt.reset(1);
      w.down.reset(1);
      w.over.reset();
    }
  }

  /**
   * Solves both legs on `model`, which holds the kinematics of `pose`. `standL` and `standR` say
   * how much each foot stands (0 to 1), `weight` how much of the IK applies, `dip` how far the
   * pelvis is pressed down by a landing (m).
   */
  solve(
    pose: Readonly<Pose>,
    model: ModelPose,
    motion: Readonly<BodyMotion>,
    probe: GroundProbe | null,
    standL: number,
    standR: number,
    weight: number,
    dip: number,
    dt: number,
  ): void {
    const T = IK_TUNING;
    const { rig, body } = this;
    let low = Infinity;
    // Steps drawn out along the way: both feet's paths are longer about the hips.
    const speed = flatLength(motion.forward, motion.right);
    const longer = (this.stretch.to(this.warp, 0.08, dt) - 1) / Math.max(speed, 0.1);
    const still = speed < 0.1 && Math.abs(motion.turnRate) < 0.3;
    this.stood = still ? this.stood + dt : 0;
    const closer = this.closer.to(still ? this.narrowing() : 0, 0.15, dt);
    for (let k = 0; k < 2; k++) {
      const s = SIDES[k];
      const w = this.work[s];
      const leg = rig.legs[s];
      this.settle(w, this.work[SIDES[1 - k]]);
      const over = this.clearance(s, model);
      const near = over < (w.planted ? T.liftOff : T.touchDown) * body.scale;
      const drags = w.planted && over < T.drag * body.scale;
      const stand = w.sets ? 0 : drags ? 1 : near ? (k === 0 ? standL : standR) : 0;
      const { pelvis } = rig.role;
      const x = model.t[leg.ball * 3] - model.t[pelvis * 3];
      const z = model.t[leg.ball * 3 + 2] - model.t[pelvis * 3 + 2];
      const far = ((z * motion.forward - x * motion.right) / Math.max(speed, 0.1)) * longer;
      const farX = -motion.right * far - x * closer;
      const farZ = motion.forward * far - z * closer;
      this.place(w, model, s, motion, stand, farX, farZ, dt);
      this.aim(w, model, leg.foot, body.ankle[s], over, this.sunk(s, model), motion, probe, dt);
      if (w.planted) low = Math.min(low, w.ground);
    }
    const goal = low === Infinity ? 0 : clamp(low, -T.maxDrop * body.scale, T.maxRise * body.scale);
    let drop = this.pelvis.to(goal, T.pelvisHalflife, dt) - dip;
    // Both legs reach, the lifted one too: a foot on its way down must not pull the body down in
    // one frame when it lands. The spring goes on from here, so the way back up is eased as well.
    // Only so far: past that the foot behind comes off the ground, as a heel does, and the body
    // does not sink with every stride.
    const uneven = Math.abs(this.work.L.ground - this.work.R.ground);
    const least = goal - T.maxPull * body.scale - T.slopePull * uneven;
    const ease = Math.exp((-Math.LN2 * dt) / T.heelHalflife);
    let most = Infinity;
    for (const s of SIDES) {
      const w = this.work[s];
      let reach = this.reach(s, model);
      const heel = w.planted && reach < least ? this.tiptoe(s, model, least) : 0;
      w.heel = heel > w.heel ? heel : heel + (w.heel - heel) * ease;
      this.roll(s, model, w.heel);
      reach = this.reach(s, model);
      if (reach < least - 1e-3 && w.planted) {
        w.planted = false;
        w.spent = true;
      }
      most = Math.min(most, Math.max(reach, least));
    }
    if (most < drop) {
      drop = most;
      this.pelvis.reset(drop + dip);
    }
    drop = Math.max(drop, (-T.maxDrop - 0.15) * body.scale) * weight;
    this.drop = drop;
    for (let i = 0; i < rig.count; i++) if (i !== rig.role.root) model.t[i * 3 + 1] += drop;
    for (const s of SIDES) this.bend(s, pose, model, weight, drop);
  }

  /** Whether a foot of a body that stands has to be set over to where the clip has it. */
  private settle(w: FootWork, other: Readonly<FootWork>): void {
    const T = IK_TUNING;
    const off = flatLength(w.offX, w.offZ) / this.body.scale;
    if (this.stood < T.settleAfter || off < 0.012) w.sets = false;
    else if (off > T.settleOff && w.planted && !other.sets) w.sets = true;
  }

  /** How much closer the feet belong on the ground they were on last (share). */
  private narrowing(): number {
    const T = IK_TUNING;
    const { L, R } = this.work;
    const apart = flatLength(L.sole[0] - R.sole[0], L.sole[2] - R.sole[2]);
    const steep = Math.abs(L.ground - R.ground) / Math.max(apart, 0.05);
    const short = 1 - smoothstep(T.shortLegs, T.longLegs, this.body.pelvis);
    return T.narrow * short * smoothstep(T.narrowFrom, T.narrowFull, steep);
  }

  /** How far the whole foot is off flat ground in the clip (m): the lower of heel and ball. */
  private clearance(s: Side, model: Readonly<ModelPose>): number {
    const { foot: ankle, ball } = this.rig.legs[s];
    const heel = model.t[ankle * 3 + 1] - this.body.ankle[s];
    return Math.max(0, Math.min(heel, model.t[ball * 3 + 1] - this.body.ball[s]));
  }

  /** How far the ball is under flat ground (m), as where the turns of two gaits are mixed. */
  private sunk(s: Side, model: Readonly<ModelPose>): number {
    return Math.max(0, this.body.ball[s] - model.t[this.rig.legs[s].ball * 3 + 1]);
  }

  /** Locks a standing foot, or lets the last lock's offset run out. */
  private place(
    w: FootWork,
    model: Readonly<ModelPose>,
    side: Side,
    motion: Readonly<BodyMotion>,
    stand: number,
    /** How far the longer step puts it from its clip (m). */
    farX: number,
    farZ: number,
    dt: number,
  ): void {
    const T = IK_TUNING;
    const { foot: ankle, ball } = this.rig.legs[side];
    const bx = model.t[ball * 3] + farX;
    const bz = model.t[ball * 3 + 2] + farZ;
    // The body moved and turned; what stands still went the other way in its space.
    const x = w.lockX + motion.right * dt;
    const z = w.lockZ - motion.forward * dt;
    const s = Math.sin(motion.turnRate * dt);
    const c = Math.cos(motion.turnRate * dt);
    w.lockX = x * c + z * s;
    w.lockZ = z * c - x * s;
    if (stand <= 0.5) w.spent = false;
    if (stand > 0.5 && !w.spent) {
      if (!w.planted) {
        w.lockX = bx + w.offX;
        w.lockZ = bz + w.offZ;
      }
      w.planted = true;
      w.offX = w.lockX - bx;
      w.offZ = w.lockZ - bz;
      // Pulled too far, it goes back to its clip and is not locked again before its next step.
      const off = flatLength(w.offX, w.offZ);
      const most = T.maxSlide * this.body.scale;
      if (off > most) {
        w.offX *= most / off;
        w.offZ *= most / off;
        w.planted = false;
        w.spent = true;
      }
    } else {
      w.planted = false;
      const soon = this.stood > 0 ? T.settleHalflife : T.releaseHalflife;
      const keep = Math.exp((-Math.LN2 * dt) / soon);
      w.offX *= keep;
      w.offZ *= keep;
    }
    w.sole[0] = model.t[ankle * 3] + farX + w.offX;
    w.sole[2] = model.t[ankle * 3 + 2] + farZ + w.offZ;
  }

  /** Finds the ground under the sole and where the ankle goes over it. */
  private aim(
    w: FootWork,
    model: Readonly<ModelPose>,
    ankle: number,
    height: number,
    over: number,
    sunk: number,
    motion: Readonly<BodyMotion>,
    probe: GroundProbe | null,
    dt: number,
  ): void {
    const T = IK_TUNING;
    const { hit } = this;
    hit.height = 0;
    hit.nx = hit.nz = 0;
    hit.ny = 1;
    const edge = -T.maxDown * this.body.scale;
    if (probe && (!probe(w.sole[0], w.sole[2], hit) || hit.height < edge)) {
      hit.height = 0;
      hit.nx = hit.nz = 0;
      hit.ny = 1;
    }
    const step = T.maxStep * this.body.scale;
    const ground = clamp(hit.height, -step, step);
    const change = ground - w.ground;
    if (w.known && !w.planted && Math.abs(change) > T.stepJump) w.jump -= change;
    w.jump *= Math.exp(-springRate(T.releaseHalflife) * dt);
    if (Math.abs(w.jump) < 1e-4) w.jump = 0;
    w.ground = ground;
    w.known = true;
    // The normal, held to the steepest the ankle takes.
    const flat = flatLength(hit.nx, hit.nz);
    const slope = Math.min(Math.atan2(flat, Math.max(hit.ny, 1e-3)), T.maxTilt);
    // On its way down it is flat to the slope before it stands, so the toes do not come down late.
    const near = 1 - smoothstep(T.touchDown, 4 * T.touchDown, over / this.body.scale);
    const flatTo = w.planted ? 1 : T.swingTilt + (1 - T.swingTilt) * near;
    const share = w.tilt.to(flatTo, 0.03, dt);
    const down = w.down.to(w.planted ? 1 : 0, 0.03, dt);
    if (flat > 1e-5) quatAxis(w.turn, 0, hit.nz / flat, 0, -hit.nx / flat, slope * share);
    else {
      w.turn[0] = w.turn[1] = w.turn[2] = 0;
      w.turn[3] = 1;
    }
    rotate(w.target, 0, w.turn, 0, 0, height, 0);
    // The clip's lift of the heel stays; what holds the whole foot off the ground goes while it
    // stands, so a clip that floats a finger's width still touches; toes under it come up.
    const heel = Math.max(0, model.t[ankle * 3 + 1] - height + sunk);
    const most = T.settleMost * this.body.scale;
    const rise = w.sets
      ? Math.min(T.settleLift * flatLength(w.offX, w.offZ), most)
      : w.planted || !probe
        ? 0
        : this.stepAhead(w, motion, probe, ground, step);
    const quick = rise > w.over.value && !w.sets;
    const hop = Math.max(0, w.over.to(rise, quick ? 0.02 : 0.05, dt));
    const lift = heel - over * clamp(down, 0, 1) + hop;
    w.target[0] += w.sole[0];
    w.target[1] += ground + w.jump + lift;
    w.target[2] += w.sole[2];
    w.sole[1] = ground + w.jump + lift;
  }

  /** How much higher the ground is just ahead of a lifted foot than its slope would have it (m). */
  private stepAhead(
    w: FootWork,
    motion: Readonly<BodyMotion>,
    probe: GroundProbe,
    ground: number,
    most: number,
  ): number {
    const T = IK_TUNING;
    const { hit } = this;
    const speed = flatLength(motion.forward, motion.right);
    if (speed < 0.5) return 0;
    const far = Math.min(T.aheadMost * this.body.scale, speed * T.aheadTime);
    const x = (-motion.right / speed) * far;
    const z = (motion.forward / speed) * far;
    const slope = -(hit.nx * x + hit.nz * z) / Math.max(hit.ny, 0.2);
    if (!probe(w.sole[0] + x, w.sole[2] + z, hit)) return 0;
    const rise = Math.min(hit.height, most) - ground;
    // Gentler ground ahead of a steep place is no step, nor is the slope going on.
    return rise - slope > T.aheadRise && rise > T.aheadRise ? rise : 0;
  }

  /** The least roll over the ball with which the leg reaches from the pelvis `least` lower (rad). */
  private tiptoe(s: Side, model: Readonly<ModelPose>, least: number): number {
    const { target } = this.work[s];
    const x = target[0];
    const y = target[1];
    const z = target[2];
    let low = 0;
    let high = IK_TUNING.maxHeel;
    for (let i = 0; i < 9; i++) {
      const mid = i === 0 ? high : (low + high) / 2;
      this.lift(s, model, mid);
      const reaches = this.reach(s, model) >= least;
      target[0] = x;
      target[1] = y;
      target[2] = z;
      if (reaches) high = mid;
      else if (i === 0) return high;
      else low = mid;
    }
    return high;
  }

  /** Moves the ankle's goal round the ball of the foot by `heel` (rad); the turn is `rolled`. */
  private lift(s: Side, model: Readonly<ModelPose>, heel: number): void {
    const { foot: ankle, ball } = this.rig.legs[s];
    const { t } = model;
    const w = this.work[s];
    // From the ankle to the ball as the foot lies on the ground.
    const dx = t[ball * 3] - t[ankle * 3];
    const dy = t[ball * 3 + 1] - t[ankle * 3 + 1];
    const dz = t[ball * 3 + 2] - t[ankle * 3 + 2];
    rotate(v3, 0, w.turn, 0, dx, dy, dz);
    const flat = Math.max(1e-4, flatLength(v3[0], v3[2]));
    quatAxis(rolled, 0, v3[2] / flat, 0, -v3[0] / flat, heel);
    for (let k = 0; k < 3; k++) w.target[k] += v3[k];
    rotate(v3, 0, rolled, 0, v3[0], v3[1], v3[2]);
    for (let k = 0; k < 3; k++) w.target[k] -= v3[k];
  }

  private roll(s: Side, model: Readonly<ModelPose>, heel: number): void {
    if (heel < 1e-3) return;
    this.lift(s, model, heel);
    const { turn } = this.work[s];
    quatMul(turn, 0, rolled, 0, turn, 0);
  }

  /** The highest the pelvis may stand for the leg to reach its target (m, from where it is). */
  private reach(s: Side, model: Readonly<ModelPose>): number {
    const { thigh, calf, foot: end } = this.rig.legs[s];
    const { t } = model;
    const length = (dist3(t, thigh, calf) + dist3(t, calf, end)) * 0.99995;
    const w = this.work[s];
    const x = w.target[0] - t[thigh * 3];
    const z = w.target[2] - t[thigh * 3 + 2];
    const up = Math.sqrt(Math.max(0, length * length - x * x - z * z));
    return w.target[1] + up - t[thigh * 3 + 1];
  }

  private bend(
    s: Side,
    pose: Readonly<Pose>,
    model: ModelPose,
    weight: number,
    drop: number,
  ): void {
    const { rig, body, solved, ankle, pole } = this;
    const w = this.work[s];
    const { thigh, calf, foot: end, below } = rig.legs[s];
    const { t, r } = model;
    ankle[0] = t[end * 3] + (w.target[0] - t[end * 3]) * weight;
    // The pelvis has moved the ankle already; the clip's height is without that.
    const y = t[end * 3 + 1] - drop;
    ankle[1] = y + (w.target[1] - y) * weight;
    ankle[2] = t[end * 3 + 2] + (w.target[2] - t[end * 3 + 2]) * weight;
    // A straight knee bends the way the toes point.
    const { ball } = rig.legs[s];
    pole[0] = t[ball * 3] - t[end * 3];
    pole[1] = 0;
    pole[2] = t[ball * 3 + 2] - t[end * 3 + 2];
    solveTwoBone(t, thigh, calf, end, ankle, pole, solved);
    w.reached = solved.reached;
    quatMul(r, thigh * 4, solved.upper, 0, r, thigh * 4);
    quatMul(r, calf * 4, solved.lower, 0, r, calf * 4);
    for (let k = 0; k < 3; k++) {
      t[calf * 3 + k] = solved.mid[k];
      t[end * 3 + k] = solved.end[k];
    }
    const { turn } = w;
    if (weight < 1) {
      for (let k = 0; k < 3; k++) turn[k] *= weight;
      turn[3] = 1 - weight + turn[3] * weight;
      quatNormalize(turn, 0);
    }
    quatMul(r, end * 4, turn, 0, r, end * 4);
    for (let k = 0; k < below.length; k++) {
      const i = below[k];
      if (i !== calf && i !== end) placeBone(rig, pose, body, model, i);
    }
    if (w.heel >= 1e-3) this.flatten(s, model, w.heel * weight);
    // The sole as it came out: under the ankle along the foot's own up.
    const height = body.ankle[s];
    rotate(w.sole, 0, turn, 0, 0, -height, 0);
    for (let k = 0; k < 3; k++) w.sole[k] += t[end * 3 + k];
  }

  /** Keeps the toes along the ground under a heel that is up. */
  private flatten(s: Side, model: ModelPose, heel: number): void {
    const { rig } = this;
    const { ball, below, foot: ankle } = rig.legs[s];
    const { t, r } = model;
    const x = t[ball * 3] - t[ankle * 3];
    const z = t[ball * 3 + 2] - t[ankle * 3 + 2];
    const flat = Math.max(1e-4, flatLength(x, z));
    quatAxis(rolled, 0, z / flat, 0, -x / flat, -heel);
    for (let k = 0; k < below.length; k++) {
      const i = below[k];
      if (i !== ball && rig.parent[i] !== ball) continue;
      quatMul(r, i * 4, rolled, 0, r, i * 4);
      if (i === ball) continue;
      const dx = t[i * 3] - t[ball * 3];
      const dy = t[i * 3 + 1] - t[ball * 3 + 1];
      const dz = t[i * 3 + 2] - t[ball * 3 + 2];
      rotate(t, i * 3, rolled, 0, dx, dy, dz);
      for (let c = 0; c < 3; c++) t[i * 3 + c] += t[ball * 3 + c];
    }
  }
}

function dist3(t: Readonly<Float32Array>, a: number, b: number): number {
  const x = t[a * 3] - t[b * 3];
  const y = t[a * 3 + 1] - t[b * 3 + 1];
  const z = t[a * 3 + 2] - t[b * 3 + 2];
  return Math.sqrt(x * x + y * y + z * z);
}

const whole = new Float64Array(4);
const tilted = new Float64Array(4);

/** The turn that looks `yaw` to the left and `pitch` up (rad). */
function lookTurn(out: Floats, o: number, yaw: number, pitch: number): void {
  quatAxis(out, o, 0, 1, 0, yaw);
  quatAxis(tilted, 0, 1, 0, 0, -pitch);
  quatMul(out, o, out, o, tilted, 0);
}

/** Turns the neck and head toward a direction, within what a neck can do. */
export class LookAt {
  /** Where the head is turned (rad): left and up are positive. */
  readonly yaw = new Spring();
  readonly pitch = new Spring();
  /** The way the head looks, in its own bone's frame. */
  private readonly ahead = new Float32Array(3);
  private posed = false;

  constructor(readonly rig: Rig) {
    const h = rig.role.head * 4;
    const r = rig.restModelR;
    whole.set([-r[h], -r[h + 1], -r[h + 2], r[h + 3]]);
    rotate(this.ahead, 0, whole, 0, 0, 0, 1);
  }

  /**
   * How far up the clip itself has the head look (rad), from the pose of the frame before, less
   * the turn laid on it.
   */
  bowed(model: Readonly<ModelPose>): number {
    // No frame before the first.
    if (!this.posed) {
      this.posed = true;
      return 0;
    }
    const a = this.ahead;
    rotate(v3, 0, model.r, this.rig.role.head * 4, a[0], a[1], a[2]);
    return Math.asin(clamp(v3[1], -1, 1)) - this.pitch.value;
  }

  /**
   * Eases toward `dir` (model space, any length), or back to straight ahead for null and for
   * what lies behind; lays the turns onto the neck and the head. `lift` (rad) holds the head up
   * beside the look.
   */
  update(
    dir: Readonly<{ x: number; y: number; z: number }> | null,
    weight: number,
    dt: number,
    turns: ModelTurns,
    lift = 0,
  ): void {
    const T = IK_TUNING;
    let yaw = 0;
    let pitch = 0;
    if (dir) {
      const flat = flatLength(dir.x, dir.z);
      const side = Math.atan2(dir.x, dir.z);
      if (flat + Math.abs(dir.y) > 1e-6 && Math.abs(side) < T.lookGiveUp) {
        yaw = clamp(side, -T.lookYaw, T.lookYaw) * weight;
        pitch = clamp(Math.atan2(dir.y, flat), -T.lookPitch, T.lookPitch) * weight;
      }
    }
    this.yaw.to(yaw, T.lookHalflife, dt);
    this.pitch.to(pitch + lift, T.lookHalflife, dt);
    const { neck, head } = this.rig.role;
    if (Math.abs(this.yaw.value) + Math.abs(this.pitch.value) < 1e-4) {
      turns.on[neck] = turns.on[head] = 0;
      return;
    }
    turns.on[neck] = turns.on[head] = 1;
    const k = T.neckShare;
    lookTurn(turns.q, neck * 4, this.yaw.value * k, this.pitch.value * k);
    // The head makes up the rest: the whole turn, less what the neck has done.
    lookTurn(whole, 0, this.yaw.value, this.pitch.value);
    quatMulInv(turns.q, head * 4, whole, 0, turns.q, neck * 4);
  }
}

export const LEAN_TUNING = {
  /** Lean per m/s² of acceleration forward and sideways (rad), and its limit. */
  perAccel: 0.012,
  maxAccel: 8 * DEG,
  /** The share of the lean a turn at speed would need for balance, and its limit (rad). */
  turnShare: 0.45,
  maxTurn: 14 * DEG,
  halflife: 0.12,
};

/** The body's lean into its acceleration and its turns. */
export class Lean {
  /** Forward and to the left (rad). */
  readonly forward = new Spring();
  readonly left = new Spring();
  private lastForward = 0;
  private lastRight = 0;
  private fresh = true;

  reset(): void {
    this.fresh = true;
    this.forward.reset();
    this.left.reset();
  }

  /**
   * Follows the motion and lays the lean onto the root; `weight` 0 stands the body up. `aside`
   * and `ahead` are tilts of the body's own (rad), to the left and forward, on top.
   */
  update(
    motion: Readonly<BodyMotion>,
    weight: number,
    dt: number,
    out: Floats,
    aside = 0,
    ahead = 0,
  ): boolean {
    const T = LEAN_TUNING;
    const g = 9.81;
    let f = 0;
    let l = 0;
    if (dt > 1e-5 && !this.fresh) {
      f = (motion.forward - this.lastForward) / dt;
      l = -(motion.right - this.lastRight) / dt;
    }
    this.fresh = false;
    this.lastForward = motion.forward;
    this.lastRight = motion.right;
    // Clockwise at speed is a pull to the right, so the body leans right: left is negative.
    const roll = Math.atan((motion.forward * -motion.turnRate) / g) * T.turnShare;
    this.forward.to(clamp(f * T.perAccel, -T.maxAccel, T.maxAccel) * weight, T.halflife, dt);
    this.left.to(
      (clamp(l * T.perAccel, -T.maxAccel, T.maxAccel) + clamp(roll, -T.maxTurn, T.maxTurn)) *
        weight,
      T.halflife,
      dt,
    );
    const a = this.forward.value + ahead;
    const b = this.left.value + aside;
    const n = Math.sqrt(a * a + b * b);
    if (n < 1e-4) return false;
    // Forward is up toward +z, a turn about +x; left is up toward +x, a turn about −z.
    quatAxis(out, 0, a / n, 0, -b / n, n);
    return true;
  }
}
