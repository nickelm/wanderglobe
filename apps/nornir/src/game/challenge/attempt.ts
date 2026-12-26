/**
 * The attempt (WP-2.125a, D-694, D-696): a state machine over a `ChallengeRecord`. It starts in the
 * village a while before nightfall; it ends at the peak's top, or fails at nightfall or at the
 * player's death; the next begins in the village at the next day's start, with the count and the
 * best time kept. It knows a `Challenge`, not how it was chosen.
 *
 * The host calls `step` once a frame with where the body is, moves the body at `begin` and `next`,
 * and saves when `step` says that the attempt ended.
 */
import { Vec3d } from '@nickelm/wanderglobe/core';
import type { WorldTime } from '@nickelm/wanderglobe/core';
import { attemptTimes, isNight } from './clock';
import type { SunClock } from './clock';
import { CHALLENGE } from './numbers';
import { CHALLENGE_VERSION } from './record';
import type { ChallengeRecord } from './record';
import type { Challenge, Triple } from './types';

/** The player as the attempt sees them. */
export interface Climber {
  /**
   * The body's unit direction, its feet over the mean sea, or a swimmer's water where that lies
   * higher, and its eyes over them (m).
   */
  spot: Readonly<Vec3d>;
  feet: number;
  eye: number;
  dead: boolean;
}

/** How far a place is from the goal (m): across the ground, and the top over the feet. */
export interface ToGoal {
  across: number;
  up: number;
  /** The bearing to the goal, clockwise from north (rad). */
  bearing: number;
}

export const spotOf = (s: Readonly<Triple>): Vec3d => new Vec3d(s[0], s[1], s[2]);

/** The bearing from `a` to `b` (rad, clockwise from north, −π to π) along the great circle. */
export function bearingTo(a: Readonly<Vec3d>, b: Readonly<Vec3d>): number {
  // East is the y axis across `a`; north is a across east.
  const east = b.x * a.z - b.z * a.x;
  const north = b.y - a.y * a.dot(b);
  return Math.atan2(east, north);
}

export class Attempt {
  private readonly top: Vec3d;
  private readonly middle: Vec3d;

  constructor(
    private rec: ChallengeRecord,
    private readonly sun: SunClock,
    private readonly radius: number,
  ) {
    this.top = spotOf(rec.challenge.peak.spot);
    this.middle = spotOf(rec.challenge.village.spot);
  }

  /** The first attempt at a challenge, on the first day at or after `after` that has a nightfall. */
  static begin(challenge: Challenge, sun: SunClock, radius: number, after: WorldTime): Attempt {
    const times = attemptTimes(sun, villageEye(challenge), challenge.budget, after);
    const { start, nightfall } = times;
    return new Attempt(
      { v: CHALLENGE_VERSION, challenge, attempt: 1, status: 'open', start, nightfall },
      sun,
      radius,
    );
  }

  /** What a save holds of it. */
  get record(): Readonly<ChallengeRecord> {
    return this.rec;
  }

  /** The village's middle, where an attempt starts. */
  get village(): Readonly<Vec3d> {
    return this.middle;
  }

  /** The drawn top. */
  get goal(): Readonly<Vec3d> {
    return this.top;
  }

  get open(): boolean {
    return this.rec.status === 'open';
  }

  /** How long the ended attempt took (s), null while it is open. */
  get took(): number | null {
    return this.rec.end === undefined ? null : this.rec.end - this.rec.start;
  }

  toGoal(spot: Readonly<Vec3d>, feet: number): ToGoal {
    const across = 2 * this.radius * Math.asin(Math.min(1, spot.distanceTo(this.top) / 2));
    return {
      across,
      up: this.rec.challenge.peak.height - feet,
      bearing: bearingTo(spot, this.top),
    };
  }

  /** Whether feet there are at the top: within 15 m across and 5 m up or down. */
  atTop(spot: Readonly<Vec3d>, feet: number): boolean {
    const { across, up } = this.toGoal(spot, feet);
    return across <= CHALLENGE.reached.across && Math.abs(up) <= CHALLENGE.reached.up;
  }

  /**
   * One frame of an open attempt at world time `t`; true when it ended in it. The dead reach no top,
   * and a top reached in the frame night falls counts.
   */
  step(t: WorldTime, who: Readonly<Climber>): boolean {
    if (!this.open) return false;
    if (who.dead) return this.finish(t, 'failed', 'death');
    if (this.atTop(who.spot, who.feet)) return this.finish(t, 'reached');
    const eyes = { dir: who.spot, height: who.feet + who.eye };
    // The phase holds night until dawn, so a clock that jumped past nightfall is caught too; one
    // that jumped a whole night is caught by the village's own nightfall, with the climb's margin.
    if (isNight(this.sun, t, eyes) || t > this.rec.nightfall + HIGHEST_GAIN)
      return this.finish(t, 'failed', 'nightfall');
    return false;
  }

  private finish(t: WorldTime, status: 'reached' | 'failed', cause?: 'nightfall' | 'death'): true {
    const { best } = this.rec;
    this.rec = { ...this.rec, status, end: t };
    if (cause) this.rec.cause = cause;
    const took = t - this.rec.start;
    if (status === 'reached') this.rec.best = best === undefined ? took : Math.min(best, took);
    return true;
  }

  /** The next attempt: in the village, at the next day's start. The count and the best time stay. */
  next(): void {
    const { challenge, attempt, best, start, nightfall, end } = this.rec;
    const after = Math.max(end ?? start, nightfall === Infinity ? 0 : nightfall);
    const times = attemptTimes(this.sun, villageEye(challenge), challenge.budget, after);
    this.rec = {
      v: CHALLENGE_VERSION,
      challenge,
      attempt: attempt + 1,
      status: 'open',
      start: times.start,
      nightfall: times.nightfall,
    };
    if (best !== undefined) this.rec.best = best;
  }
}

/** How much later than the village's a climber's nightfall may be at most (s): half a night. */
const HIGHEST_GAIN = 3 * 3600;

/** The eyes of someone standing in the village's middle. */
export const villageEye = (c: Challenge) => ({
  dir: spotOf(c.village.spot),
  height: Math.max(0, c.village.height) + CHALLENGE.sight.eye,
});
