/**
 * Inertialization (P-051, section 3): when an action enters, its clip plays at once, and the
 * difference from the pose that was on screen decays on a critically damped spring that starts at
 * the old pose's speed. The new clip moves too: its own speed shows with its second pose and is
 * taken off then, so a limb never moves at both speeds at once. Only one clip is sampled, and the
 * limbs never stop or jump.
 */
import { clamp, quatMul, quatMulInv, quatNormalize } from './math';
import { copyPose, createPose } from './pose';
import type { Pose } from './pose';
import type { Rig } from './rig';
import { springRate } from './spring';

/** The fastest turn (rad/s) and move (m/s) carried over from the old pose, over the new clip's. */
const MAX_TURN = 8;
const MAX_MOVE = 1.5;
/** What a limb and the body do at most: a speed read over a very short step says more. */
const FASTEST_TURN = 30;
const FASTEST_MOVE = 6;

const q = new Float32Array(4);
const own = new Float32Array(3);

export class Inertializer {
  /** Whether a difference is still decaying. */
  active = false;
  private readonly n: number;
  private readonly moved: readonly number[];
  /** Per bone: the offset's rotation vector (rad) and its rate; for root and pelvis the shift. */
  private readonly turn: Float32Array;
  private readonly turnRate: Float32Array;
  private readonly shift: Float32Array;
  private readonly shiftRate: Float32Array;
  /** The last capture as it was taken: the offsets, and the old pose's own rates. */
  private readonly turnFrom: Float32Array;
  private readonly turnOld: Float32Array;
  private readonly shiftFrom = new Float32Array(6);
  private readonly shiftOld = new Float32Array(6);
  /** The last two poses that left here, and the time between them (s). */
  private readonly last: Pose;
  private readonly before: Pose;
  private lastDt = 0;
  private seen = 0;
  private halflife = 0.08;
  private age = 0;
  private asked = 0;
  /** The pose the last capture went toward, whose speed is not known yet, and its step (s). */
  private readonly goal: Pose;
  private goalDt = 0;
  private unsettled = false;

  constructor(rig: Rig) {
    this.n = rig.count;
    this.moved = [rig.role.root, rig.role.pelvis];
    this.turn = new Float32Array(this.n * 3);
    this.turnRate = new Float32Array(this.n * 3);
    this.turnFrom = new Float32Array(this.n * 3);
    this.turnOld = new Float32Array(this.n * 3);
    this.shift = new Float32Array(6);
    this.shiftRate = new Float32Array(6);
    this.last = createPose(rig);
    this.before = createPose(rig);
    this.goal = createPose(rig);
  }

  /** Asks for the next pose to be reached smoothly, half the way in `halflife` s. */
  request(halflife: number): void {
    this.asked = Math.max(this.asked, halflife);
  }

  /** Forgets the past: the next pose is taken as it is. */
  reset(): void {
    this.active = this.unsettled = false;
    this.asked = 0;
    this.seen = 0;
  }

  /** Smooths `pose` in place, `dt` s after the last call. */
  apply(pose: Pose, dt: number): void {
    if (this.asked > 0 && this.seen > 0) this.capture(pose, dt);
    else if (this.unsettled && dt > 1e-4) this.settle(pose, dt);
    this.asked = 0;
    if (this.active) this.decay(pose, dt);
    copyRotations(this.before, this.last, this.moved);
    copyRotations(this.last, pose, this.moved);
    if (this.seen === 0) copyPose(this.before, pose);
    this.lastDt = dt;
    this.seen = Math.min(2, this.seen + 1);
  }

  private capture(pose: Readonly<Pose>, dt: number): void {
    const carry = this.seen > 1 && this.lastDt > 1e-4 ? 1 / this.lastDt : 0;
    const { turn, turnRate, shift, shiftRate, turnFrom, turnOld, shiftFrom, shiftOld } = this;
    for (let i = 0; i < this.n; i++) {
      quatMulInv(q, 0, this.last.r, i * 4, pose.r, i * 4);
      toVector(turnFrom, i * 3, 1);
      quatMulInv(q, 0, this.last.r, i * 4, this.before.r, i * 4);
      toVector(turnOld, i * 3, carry);
    }
    for (let m = 0; m < 2; m++)
      for (let k = 0; k < 3; k++) {
        const at = this.moved[m] * 3 + k;
        shiftFrom[m * 3 + k] = this.last.t[at] - pose.t[at];
        shiftOld[m * 3 + k] = (this.last.t[at] - this.before.t[at]) * carry;
      }
    limit(turnOld, FASTEST_TURN);
    limit(shiftOld, FASTEST_MOVE);
    // The new clip's speed is not known yet. Taken as the old pose's until `settle` knows better,
    // the first pose goes on from the last by one step of the old motion.
    for (let k = 0; k < turn.length; k++) turn[k] = turnFrom[k] + turnOld[k] * dt;
    for (let k = 0; k < shift.length; k++) shift[k] = shiftFrom[k] + shiftOld[k] * dt;
    turnRate.fill(0);
    shiftRate.fill(0);
    this.halflife = this.asked;
    this.age = 0;
    this.active = true;
    copyRotations(this.goal, pose, this.moved);
    this.goalDt = dt;
    this.unsettled = true;
  }

  /**
   * Does the capture's step over with the new clip's own speed, which its second pose shows: the
   * difference began one step of that speed further off, and changes by what the two speeds differ.
   */
  private settle(pose: Readonly<Pose>, dt: number): void {
    const { turn, turnRate, shift, shiftRate, turnFrom, turnOld, shiftFrom, shiftOld } = this;
    const h = this.goalDt;
    for (let i = 0; i < this.n; i++) {
      quatMulInv(q, 0, pose.r, i * 4, this.goal.r, i * 4);
      toVector(own, 0, 1 / dt);
      limit(own, FASTEST_TURN);
      for (let k = 0; k < 3; k++) {
        turn[i * 3 + k] = turnFrom[i * 3 + k] + own[k] * h;
        turnRate[i * 3 + k] = turnOld[i * 3 + k] - own[k];
      }
    }
    for (let m = 0; m < 2; m++)
      for (let k = 0; k < 3; k++) {
        const at = this.moved[m] * 3 + k;
        const v = clamp((pose.t[at] - this.goal.t[at]) / dt, -FASTEST_MOVE, FASTEST_MOVE);
        shift[m * 3 + k] = shiftFrom[m * 3 + k] + v * h;
        shiftRate[m * 3 + k] = shiftOld[m * 3 + k] - v;
      }
    limit(turnRate, MAX_TURN);
    limit(shiftRate, MAX_MOVE);
    const y = springRate(this.halflife);
    const e = Math.exp(-y * h);
    step(turn, turnRate, y, e, h);
    step(shift, shiftRate, y, e, h);
    this.unsettled = false;
  }

  private decay(pose: Pose, dt: number): void {
    const y = springRate(this.halflife);
    const e = Math.exp(-y * dt);
    step(this.turn, this.turnRate, y, e, dt);
    step(this.shift, this.shiftRate, y, e, dt);
    const { turn } = this;
    for (let i = 0; i < this.n; i++) {
      const x = turn[i * 3];
      const u = turn[i * 3 + 1];
      const z = turn[i * 3 + 2];
      const a2 = x * x + u * u + z * z;
      if (a2 < 1e-10) continue;
      const a = Math.sqrt(a2);
      const s = Math.sin(a / 2) / a;
      q[0] = x * s;
      q[1] = u * s;
      q[2] = z * s;
      q[3] = Math.cos(a / 2);
      quatMul(pose.r, i * 4, q, 0, pose.r, i * 4);
      quatNormalize(pose.r, i * 4);
    }
    for (let m = 0; m < 2; m++)
      for (let k = 0; k < 3; k++) pose.t[this.moved[m] * 3 + k] += this.shift[m * 3 + k];
    this.age += dt;
    if (this.age > this.halflife * 10) this.active = false;
  }
}

/** One exact step of critically damped decay to nothing. */
function step(x: Float32Array, v: Float32Array, y: number, e: number, dt: number): void {
  for (let i = 0; i < x.length; i++) {
    const j = v[i] + x[i] * y;
    x[i] = e * (x[i] + j * dt);
    v[i] = e * (v[i] - j * y * dt);
  }
}

/** Shortens each three numbers of `v` to a length of at most `max`. */
function limit(v: Float32Array, max: number): void {
  for (let i = 0; i < v.length; i += 3) {
    const n2 = v[i] * v[i] + v[i + 1] * v[i + 1] + v[i + 2] * v[i + 2];
    if (n2 <= max * max) continue;
    const k = max / Math.sqrt(n2);
    v[i] *= k;
    v[i + 1] *= k;
    v[i + 2] *= k;
  }
}

/** Writes the rotation vector of `q`, taken the short way, times `k`. */
function toVector(out: Float32Array, o: number, k: number): void {
  const sign = q[3] < 0 ? -1 : 1;
  const s = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2]);
  const angle = 2 * Math.atan2(s, q[3] * sign);
  const m = s > 1e-6 ? (sign * angle * k) / s : 0;
  out[o] = q[0] * m;
  out[o + 1] = q[1] * m;
  out[o + 2] = q[2] * m;
}

function copyRotations(out: Pose, from: Readonly<Pose>, moved: readonly number[]): void {
  out.r.set(from.r);
  for (const b of moved) for (let k = b * 3; k < b * 3 + 3; k++) out.t[k] = from.t[k];
}
