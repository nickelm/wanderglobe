/**
 * Locomotion as a blend over the local velocity (P-051, section 3): idle, and walk, brisk walk,
 * run and sprint in eight directions, all on one phase that runs from left footfall to left footfall.
 *
 * The set works with whatever clips there are. A direction without its own clip borrows, in
 * order: a neighbor of the same gait with the hips turned, the slower gait's clip of that
 * direction played faster, a neighbor of that one, the opposite clip played backward, and at last
 * the forward clip with the hips turned to the side.
 */
import type { AnimClip } from './clip';
import { clamp, flatLength, frac, smoothstep, wrapAngle } from './math';
import { addClip } from './pose';
import type { Pose } from './pose';
import type { Rig } from './rig';

export const GAITS = ['walk', 'brisk', 'run', 'sprint'] as const;
export type Gait = (typeof GAITS)[number];
/** The first gait with both feet off the ground at once. */
const RUNS = GAITS.indexOf('run');

/** Clockwise seen from above, as the heading turns. */
export const DIRECTIONS = [
  'forward',
  'forwardRight',
  'right',
  'backRight',
  'back',
  'backLeft',
  'left',
  'forwardLeft',
] as const;
export type Direction = (typeof DIRECTIONS)[number];

export interface LocomotionClips {
  idle: AnimClip;
  /** Another way to stand on the same spots, which the body goes over to now and then. */
  idleShift?: AnimClip;
  walk?: Partial<Record<Direction, AnimClip>>;
  /** A walk with a long, quick stride: a walk mixed with a run is a crouch. */
  brisk?: Partial<Record<Direction, AnimClip>>;
  run?: Partial<Record<Direction, AnimClip>>;
  sprint?: Partial<Record<Direction, AnimClip>>;
  /** Turning on the spot, played at the turn's rate. */
  turnLeft?: AnimClip;
  turnRight?: AnimClip;
}

export const LOCOMOTION_TUNING = {
  /** The playback rate's limits; past them the feet slide rather than flutter. */
  minRate: 0.6,
  maxRate: 1.6,
  /** Shorter legs may step faster, by this power of their length; and strides be drawn out so far. */
  shortPower: 0.5,
  maxWarp: 1.45,
  /** Between a walk's own speed and a run's, the share of the way where the body breaks into one. */
  breakAt: 0.515,
  /** How far past that it goes on with what it does, so that it does not flutter between the two. */
  breakHold: 0.015,
  /** How much sooner it does so going sideways, where a quick walk crosses the feet. */
  breakSideways: 0.12,
  /** And how much later going backward. */
  breakBack: 0.1,
  /** Turning on the spot starts to step at this rate (rad/s). */
  turnFrom: 0.35,
  /** How much of a walk a turn without its own clip borrows, at most. */
  turnStep: 0.4,
  /** Strides per radian turned on the spot, and the most strides a second. */
  turnStrides: 0.45,
  maxTurnRate: 1.6,
  /** Under this speed the body stands (m/s). */
  still: 0.05,
  /** How long it stands one way and then the other (s), and how long it takes to shift over. */
  standOne: 17,
  standOther: 11,
  shiftTime: 1.7,
};

const EIGHTH = Math.PI / 4;

/** What a gait plays toward one direction. */
interface Slot {
  clip: AnimClip;
  /** How far the hips turn to make the clip go that way (rad, clockwise). */
  yaw: number;
  /** Played backward. */
  reverse: boolean;
  /** The clip's speed over the ground (m/s). */
  speed: number;
}

type GaitSlots = readonly Slot[];

/** One clip of the blend. */
export interface BlendEntry {
  clip: AnimClip;
  weight: number;
  reverse: boolean;
  yaw: number;
  /** The stride's clock, the idle's, or the turn's. */
  clock: 'stride' | 'idle';
}

/** Fills the eight slots of each gait; a gait with no clips at all is null. */
function layOut(clips: LocomotionClips): (GaitSlots | null)[] {
  return GAITS.map((gait, g) => {
    if (!DIRECTIONS.some((d) => clips[gait]?.[d])) return null;
    const own = (i: number) => clips[gait]?.[DIRECTIONS[(i + 8) % 8]];
    const slower = (i: number) => {
      for (let k = g - 1; k >= 0; k--) {
        const c = clips[GAITS[k]]?.[DIRECTIONS[(i + 8) % 8]];
        if (c) return c;
      }
      return undefined;
    };
    return DIRECTIONS.map((_, i): Slot => {
      // Each try: where the clip is read, how many eighths the hips turn, and whether it reverses.
      const tries: [(i: number) => AnimClip | undefined, number, boolean][] = [
        [own, 0, false],
        [own, 1, false],
        [own, -1, false],
        [slower, 0, false],
        [slower, 1, false],
        [slower, -1, false],
        [own, 4, true],
        [own, 3, true],
        [own, 5, true],
        [slower, 4, true],
        [slower, 3, true],
        [slower, 5, true],
        [own, 2, false],
        [own, -2, false],
      ];
      for (const [from, step, reverse] of tries) {
        const clip = from(i - step);
        if (!clip) continue;
        const speed = Math.max(0.2, flatLength(clip.speed.x, clip.speed.z));
        const yaw = wrapAngle((reverse ? step - 4 : step) * EIGHTH);
        return { clip, yaw, reverse, speed };
      }
      // Only clips more than a quarter turn away: the nearest gait's any clip, hips forward.
      const any = DIRECTIONS.map((_d, k) => own(k)).find((c) => c)!;
      return { clip: any, yaw: 0, reverse: false, speed: 1 };
    });
  });
}

/** The blend's state: the phase, the weights and what they add up to. */
export class Locomotion {
  /** Strides so far: a whole number at each left footfall. Only ever grows. */
  phase = 0;
  /** The idle's own clock (s). */
  idleTime = 0;
  /** The clips playing; the first `count` are live. */
  readonly entries: BlendEntry[];
  count = 0;
  /** How far the hips turn toward the motion (rad, clockwise). */
  yaw = 0;
  /** Strides a second, and the playback rate that gives. */
  strideRate = 0;
  rate = 1;
  /** How much longer than the clips' the steps have to be at that rate (`FootIK.warp`). */
  warp = 1;
  /** The share of the blend that steps, 0 standing to 1. */
  moving = 0;
  /** Whether the clips play backward; a change is a jump the caller smooths. */
  reversed = false;
  /** The share of the blend that went over to other clips in the last `solve`, 0 to 1. */
  changed = 0;
  /** Whether a footfall fell in the last `advance`. */
  leftFootfall = false;
  rightFootfall = false;
  private readonly slots: (GaitSlots | null)[];
  /** Whether any gait has a clip. */
  private readonly steps: boolean;
  /** The slowest gait's steps ahead: what a turn on the spot plays without clips of its own. */
  private readonly onSpot: AnimClip | undefined;
  /** The one direction slot a hard edge holds on to, so it does not flutter. */
  private held = 0;
  /** Whether it has broken into a run, which it holds on to in the same way. */
  private runs = false;
  /** The blend before the last `solve`; the first `had` are live. */
  private readonly before: BlendEntry[];
  private had = 0;

  constructor(
    readonly clips: LocomotionClips,
    /** The leg length over the rig's own: longer legs take longer strides. */
    public legScale = 1,
  ) {
    this.slots = layOut(clips);
    this.steps = this.slots.some((s) => s !== null);
    this.onSpot = this.slots.find((s) => s !== null)?.[0].clip;
    const eight = (): BlendEntry[] =>
      Array.from({ length: 8 }, () => ({
        clip: clips.idle,
        weight: 0,
        reverse: false,
        yaw: 0,
        clock: 'idle',
      }));
    this.entries = eight();
    this.before = eight();
  }

  /** The speed of a gait toward `angle` (rad, clockwise from forward), or 0 without the gait. */
  gaitSpeed(gait: Gait, angle = 0): number {
    const s = this.slots[GAITS.indexOf(gait)];
    if (!s) return 0;
    const u = (wrapAngle(angle) / EIGHTH + 8) % 8;
    const i = Math.floor(u) % 8;
    const f = u - Math.floor(u);
    return (s[i].speed * (1 - f) + s[(i + 1) % 8].speed * f) * this.legScale;
  }

  /**
   * Sets the weights for a velocity (m/s, forward and right) and a turn (rad/s, clockwise). The
   * weights add up to 1.
   */
  solve(forward: number, right: number, turnRate = 0): void {
    for (let k = 0; k < this.count; k++) Object.assign(this.before[k], this.entries[k]);
    this.had = this.count;
    this.blend(forward, right, turnRate);
    // What each clip has now and had not before.
    let gained = 0;
    for (let k = 0; k < this.count; k++) {
      const e = this.entries[k];
      let was = 0;
      for (let n = 0; n < this.had; n++) {
        const b = this.before[n];
        if (b.clip === e.clip && b.reverse === e.reverse && b.clock === e.clock) was += b.weight;
      }
      gained += Math.max(0, e.weight - was);
    }
    this.changed = this.had > 0 ? gained : 0;
  }

  private blend(forward: number, right: number, turnRate: number): void {
    const T = LOCOMOTION_TUNING;
    this.count = 0;
    this.warp = 1;
    const speed = flatLength(forward, right);
    if (speed <= T.still || !this.steps) {
      this.runs = false;
      this.solveStanding(turnRate);
      return;
    }
    const angle = Math.atan2(right, forward);
    // The two gaits round the speed, and how far between them.
    let lo = -1;
    let hi = -1;
    let vLo = 0;
    let vHi = 0;
    for (let g = 0; g < GAITS.length; g++) {
      if (!this.slots[g]) continue;
      const v = this.gaitSpeed(GAITS[g], angle);
      // A gait that borrows the slower one's clip here adds nothing to it.
      if (lo >= 0 && v <= vLo * 1.05) continue;
      if (lo < 0 || v <= speed) {
        lo = g;
        vLo = v;
      } else if (hi < 0) {
        hi = g;
        vHi = v;
      }
    }
    let up = hi >= 0 && speed > vLo ? (speed - vLo) / (vHi - vLo) : 0;
    // A walk mixed with a run has no footfall of its own: a body whose pace lies between them,
    // one with short legs or a bear's, does the nearer one faster or slower, and never both: at a
    // steady pace a mix of the two would slide for as long as it is kept.
    if (lo < RUNS && hi >= RUNS) {
      const sooner =
        T.breakSideways * Math.abs(right / speed) + T.breakBack * Math.min(0, forward / speed);
      this.runs = up > T.breakAt - sooner + (this.runs ? -T.breakHold : T.breakHold);
      up = this.runs ? 1 : 0;
    } else this.runs = lo >= RUNS;
    // Under the slowest gait at its slowest rate, the idle takes the rest of the stride away.
    const step = Math.min(1, speed / (vLo * T.minRate));
    this.moving = step;
    this.yaw = 0;
    let length = 0;
    let natural = 0;
    let reversed = 0;
    for (let k = 0; k < 2; k++) {
      const g = k === 0 ? lo : hi;
      const w = step * (k === 0 ? 1 - up : up);
      if (g < 0 || w <= 0) continue;
      const slots = this.slots[g]!;
      const u = (angle / EIGHTH + 8) % 8;
      const i = Math.floor(u) % 8;
      const j = (i + 1) % 8;
      let f = u - Math.floor(u);
      if (jumps(slots[i], slots[j])) {
        // The two disagree on where the hips point: take one, and keep it until well past halfway.
        const hold = this.held === i ? 0.6 : this.held === j ? 0.4 : 0.5;
        f = f > hold ? 1 : 0;
      }
      this.held = f > 0.5 ? j : i;
      for (let n = 0; n < 2; n++) {
        const s = slots[n === 0 ? i : j];
        const v = w * (n === 0 ? 1 - f : f);
        if (v <= 0) continue;
        this.add(s.clip, v, s.reverse, s.yaw, 'stride');
        const seconds = s.clip.duration / s.clip.strides;
        length += v * s.speed * this.legScale * seconds;
        natural += v / seconds;
        this.yaw += v * s.yaw;
        if (s.reverse) reversed += v;
      }
    }
    this.yaw /= step;
    this.reversed = reversed > step / 2;
    natural /= step;
    // The stride's length is a sum like the pose; the rate is the speed over it, within limits.
    const wanted = speed / Math.max(length, 1e-3) / natural;
    const most = T.maxRate * Math.max(1, this.legScale ** -T.shortPower);
    this.rate = clamp(wanted, T.minRate, most);
    this.warp = clamp(wanted / this.rate, 1, T.maxWarp);
    this.strideRate = this.rate * natural;
    if (step < 1) this.stand(1 - step);
  }

  private solveStanding(turnRate: number): void {
    const T = LOCOMOTION_TUNING;
    this.yaw = 0;
    this.reversed = false;
    this.rate = 1;
    this.strideRate = 0;
    this.moving = 0;
    const turn = Math.abs(turnRate);
    let w = 0;
    if (turn > T.turnFrom) {
      const own = turnRate > 0 ? this.clips.turnRight : this.clips.turnLeft;
      const clip = own ?? this.onSpot;
      if (clip) {
        w = clamp((turn - T.turnFrom) / 1, 0, 1) * (own ? 1 : T.turnStep);
        this.moving = w;
        this.strideRate = Math.min(T.maxTurnRate, turn * T.turnStrides);
        this.rate = (this.strideRate * clip.duration) / clip.strides;
        this.add(clip, w, false, 0, 'stride');
      }
    }
    if (w < 1) this.stand(1 - w);
  }

  /** The idle's share, by its clock on one leg or on the other. */
  private stand(weight: number): void {
    const T = LOCOMOTION_TUNING;
    const { idle, idleShift } = this.clips;
    let over = 0;
    if (idleShift) {
      const t = this.idleTime % (T.standOne + T.standOther);
      over =
        smoothstep(T.standOne - T.shiftTime, T.standOne, t) *
        (1 - smoothstep(-T.shiftTime, 0, t - T.standOne - T.standOther));
    }
    if (over < 1) this.add(idle, weight * (1 - over), false, 0, 'idle');
    if (idleShift && over > 0) this.add(idleShift, weight * over, false, 0, 'idle');
  }

  private add(
    clip: AnimClip,
    weight: number,
    reverse: boolean,
    yaw: number,
    clock: BlendEntry['clock'],
  ): void {
    for (let k = 0; k < this.count; k++) {
      const e = this.entries[k];
      if (e.clip !== clip || e.reverse !== reverse || e.clock !== clock) continue;
      e.weight += weight;
      return;
    }
    const e = this.entries[this.count++];
    e.clip = clip;
    e.weight = weight;
    e.reverse = reverse;
    e.yaw = yaw;
    e.clock = clock;
  }

  /** Moves the clocks on and notes the footfalls passed. */
  advance(dt: number): void {
    this.idleTime += dt;
    const before = this.phase;
    this.phase += this.strideRate * dt;
    this.leftFootfall = this.moving > 0.2 && Math.floor(this.phase) > Math.floor(before);
    this.rightFootfall =
      this.moving > 0.2 && Math.floor(this.phase - 0.5) > Math.floor(before - 0.5);
  }

  /** Where a clip of the blend is at (s). */
  timeOf(e: Readonly<BlendEntry>): number {
    if (e.clock === 'idle') return frac(this.idleTime / e.clip.duration) * e.clip.duration;
    const u = this.phase / e.clip.strides;
    // Backward, a foot comes down where the clip lifts it.
    return frac(e.reverse ? e.clip.leftUp - u : e.clip.leftDown + u) * e.clip.duration;
  }

  /** Adds the blend to a sum begun with `beginBlend`; the weights add up to `weight`. */
  sample(out: Pose, rig: Rig, weight = 1): void {
    for (let k = 0; k < this.count; k++) {
      const e = this.entries[k];
      addClip(out, rig, e.clip, this.timeOf(e), e.weight * weight);
    }
  }

  /**
   * How much of the stride has a foot on the ground, 0 to 1. The idle's share does not count
   * once the body steps, else a small step would never lift its foot.
   */
  contact(side: 'L' | 'R'): number {
    if (this.moving < 0.1) return 1;
    let sum = 0;
    for (let k = 0; k < this.count; k++) {
      const e = this.entries[k];
      if (e.clock === 'stride') sum += e.weight * contactAt(e.clip, side, this.timeOf(e));
    }
    return sum / this.moving;
  }
}

/** 1 where the clip's foot stands at `time` (s), else 0. */
export function contactAt(clip: AnimClip, side: 'L' | 'R', time: number): number {
  const u = clip.loop ? frac(time / clip.duration) : clamp(time / clip.duration, 0, 1);
  const c = side === 'L' ? clip.contactL : clip.contactR;
  return c[Math.round(u * (clip.frames - 1))];
}

/** Whether two slots are too far apart to mix: the hips more than a quarter turn, or the reverse. */
function jumps(a: Slot, b: Slot): boolean {
  return a.reverse !== b.reverse || Math.abs(wrapAngle(a.yaw - b.yaw)) > Math.PI / 2;
}
