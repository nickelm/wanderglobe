/**
 * Animation clips on flat arrays (P-051, sections 3 and 4): built from a loader's sparse key
 * tracks at an even 30 frames a second, made in place with the ground speed they were recorded
 * at, and read for when each foot stands. All of this runs once at load.
 */
import { clamp, quatNormalize, rotate } from './math';
import {
  createModelPose,
  createPose,
  createProportions,
  forwardKinematics,
  sampleClip,
} from './pose';
import type { ModelPose, Pose, Proportions } from './pose';
import { refitClip } from './refit';
import type { BoneRole, Rig, Side } from './rig';

/** The frame rate clips are resampled at (1/s). */
export const CLIP_FPS = 30;

/** Which hand's weapon a blow is struck with. */
export type Striking = 'right' | 'left' | 'both';

export interface ClipMarkers {
  /** When a blow lands (s). */
  impact?: number;
  /** Which hand strikes, the right one where left out; of both the right lands on `impact`. */
  strikes?: Striking;
  /**
   * When the left hand does it, where it does not with the right (s): its weapon lands after the
   * right one's, or is drawn or put away at a time of its own.
   */
  second?: number;
  /** When an arrow, a spell or a drawn weapon leaves (s). */
  release?: number;
  /** When a hand takes the next arrow out of the quiver, and when it lies on the string (s). */
  pick?: number;
  nock?: number;
  /** The part that goes round while the action goes on (s): the way in before it, out after it. */
  hold?: readonly [number, number];
  /** When each foot comes down and leaves the ground (s), in order. */
  footDownL: readonly number[];
  footDownR: readonly number[];
  footUpL: readonly number[];
  footUpR: readonly number[];
}

/** A velocity over the ground in model space (m/s): x to the left, z forward. */
export interface GroundVelocity {
  x: number;
  z: number;
}

export interface AnimClip {
  readonly name: string;
  /** Seconds from the first frame to the last. A loop's last frame repeats its first. */
  readonly duration: number;
  /** Frames a second: 30, bent so that the frames divide the duration evenly. */
  readonly fps: number;
  readonly frames: number;
  readonly loop: boolean;
  /** Bones a frame. */
  readonly bones: number;
  /** x, y, z, w a bone, bone by bone, frame by frame, without a sign flip between frames. */
  readonly rotations: Float32Array;
  /** The root's and the pelvis's translations in their parents, 3 a frame. */
  readonly rootT: Float32Array;
  readonly pelvisT: Float32Array;
  /** The clip's own speed over the ground (m/s), which its playback rate follows. */
  readonly speed: Readonly<GroundVelocity>;
  readonly markers: ClipMarkers;
  /** 1 where the foot stands, a frame. */
  readonly contactL: Uint8Array;
  readonly contactR: Uint8Array;
  /** Strides (left footfall to left footfall) in the clip, at least 1. */
  readonly strides: number;
  /** Where the left foot first comes down, and first leaves the ground, as a share of the clip. */
  readonly leftDown: number;
  readonly leftUp: number;
  /** Both hands hold one haft in it, and must not be blended apart. */
  readonly haft?: boolean;
}

/** A bone's keys, as glTF stores them. */
export interface KeyTrack {
  bone: string | number;
  path: 'rotation' | 'translation';
  /** Seconds, ascending. */
  times: ArrayLike<number>;
  /** 4 or 3 numbers a key. */
  values: ArrayLike<number>;
  interpolation?: 'LINEAR' | 'STEP';
}

export interface ClipSource {
  name: string;
  /** Seconds; the last key's time where left out. */
  duration?: number;
  loop: boolean;
  tracks: readonly KeyTrack[];
  impact?: number;
  release?: number;
  /** Both hands hold one haft for some of it: they keep their distance on another rig. */
  haft?: boolean;
  /** The speed it was recorded at, where known; else it is read from the root or the feet. */
  speed?: Readonly<GroundVelocity>;
}

export interface BuildClipOptions {
  /** Strip the root's horizontal travel (P-051, section 4). On by default. */
  inPlace?: boolean;
  /** Told each track whose bone the rig does not have; such tracks are left out. */
  onUnknownBone?: (bone: string) => void;
  /**
   * The rig the clip was made on, where it is not this one: same bones, other lengths. The
   * clip is then laid on this rig so that its feet stand as the maker's did (`refit.ts`).
   */
  from?: Rig;
}

/**
 * Builds a clip: resamples the tracks, strips the travel, finds the footfalls. Bones without a
 * track keep the rest pose; translations are kept for the root and the pelvis only.
 */
export function buildClip(rig: Rig, source: ClipSource, options: BuildClipOptions = {}): AnimClip {
  const end = source.tracks.reduce((m, t) => Math.max(m, t.times[t.times.length - 1] ?? 0), 0);
  const duration = Math.max(source.duration ?? end, 0);
  const frames = Math.max(2, Math.round(duration * CLIP_FPS) + 1);
  const n = rig.count;
  const rotations = new Float32Array(frames * n * 4);
  const rootT = new Float32Array(frames * 3);
  const pelvisT = new Float32Array(frames * 3);
  const { root, pelvis } = rig.role;
  for (let f = 0; f < frames; f++) {
    rotations.set(rig.restR, f * n * 4);
    rootT.set(rig.restT.subarray(root * 3, root * 3 + 3), f * 3);
    pelvisT.set(rig.restT.subarray(pelvis * 3, pelvis * 3 + 3), f * 3);
  }
  for (const track of source.tracks) {
    const bone = typeof track.bone === 'number' ? track.bone : rig.index(track.bone);
    if (bone < 0 || bone >= n) {
      options.onUnknownBone?.(String(track.bone));
      continue;
    }
    if (track.times.length === 0) continue;
    if (track.path === 'rotation') resample(track, duration, frames, 4, rotations, bone * 4, n * 4);
    else if (bone === root) resample(track, duration, frames, 3, rootT, 0, 3);
    else if (bone === pelvis) resample(track, duration, frames, 3, pelvisT, 0, 3);
  }
  // No sign flips from frame to frame, so sampling mixes two frames without a check.
  for (let i = n * 4; i < rotations.length; i += 4) {
    let d = 0;
    for (let k = 0; k < 4; k++) d += rotations[i + k] * rotations[i + k - n * 4];
    if (d < 0) for (let k = 0; k < 4; k++) rotations[i + k] *= -1;
  }
  const raw: AnimClip = {
    name: source.name,
    duration: duration > 0 ? duration : 1 / CLIP_FPS,
    fps: duration > 0 ? (frames - 1) / duration : CLIP_FPS,
    frames,
    loop: source.loop,
    bones: n,
    rotations,
    rootT,
    pelvisT,
    speed: source.speed ?? { x: 0, z: 0 },
    markers: {
      impact: source.impact,
      release: source.release,
      footDownL: [],
      footDownR: [],
      footUpL: [],
      footUpR: [],
    },
    contactL: new Uint8Array(frames),
    contactR: new Uint8Array(frames),
    strides: 1,
    leftDown: 0,
    leftUp: 0.5,
    ...(source.haft ? { haft: true } : {}),
  };
  const made =
    options.from && options.from !== rig ? refitClip(raw, options.from, rig, source) : raw;
  const placed = options.inPlace === false ? made : makeInPlace(made, rig);
  const walked = detectFootfalls(placed, rig);
  if (source.speed) return { ...walked, speed: { ...made.speed } };
  // Recorded in place already: the speed is what the standing foot slides back at.
  if (walked.loop && Math.hypot(walked.speed.x, walked.speed.z) < 0.05)
    return { ...walked, speed: speedFromFeet(walked, rig) };
  return walked;
}

function resample(
  track: KeyTrack,
  duration: number,
  frames: number,
  size: 3 | 4,
  out: Float32Array,
  offset: number,
  stride: number,
): void {
  const { times, values } = track;
  const last = times.length - 1;
  if (values.length !== times.length * size)
    throw new Error(`Clip: the ${track.path} track of "${track.bone}" is not ${size} a key`);
  let k = 0;
  for (let f = 0; f < frames; f++) {
    const t = (f / (frames - 1)) * duration;
    while (k < last && times[k + 1] <= t) k++;
    const next = Math.min(last, k + 1);
    const span = times[next] - times[k];
    const u = track.interpolation === 'STEP' || span <= 0 ? 0 : clamp((t - times[k]) / span, 0, 1);
    const o = offset + f * stride;
    if (size === 3) {
      for (let c = 0; c < 3; c++)
        out[o + c] = values[k * 3 + c] * (1 - u) + values[next * 3 + c] * u;
      continue;
    }
    let d = 0;
    for (let c = 0; c < 4; c++) d += values[k * 4 + c] * values[next * 4 + c];
    // Slerp, as the exporter meant the keys; the frames after it are close enough for nlerp.
    const angle = Math.acos(clamp(Math.abs(d), 0, 1));
    const s = Math.sin(angle);
    const a = s < 1e-4 ? 1 - u : Math.sin((1 - u) * angle) / s;
    const b = (s < 1e-4 ? u : Math.sin(u * angle) / s) * (d < 0 ? -1 : 1);
    for (let c = 0; c < 4; c++) out[o + c] = values[k * 4 + c] * a + values[next * 4 + c] * b;
    quatNormalize(out, o);
  }
}

/**
 * Strips the horizontal travel and keeps its mean as the clip's speed: the root stays over the
 * origin, and in a loop the pelvis loses its drift but keeps its sway. The root's height and
 * turn stay, so a fall still falls.
 */
export function makeInPlace(clip: AnimClip, rig: Rig): AnimClip {
  const last = clip.frames - 1;
  const rootT = clip.rootT.slice();
  const pelvisT = clip.pelvisT.slice();
  let x = rootT[last * 3] - rootT[0];
  let z = rootT[last * 3 + 2] - rootT[2];
  for (let f = 0; f <= last; f++) {
    rootT[f * 3] = 0;
    rootT[f * 3 + 2] = 0;
  }
  if (clip.loop) {
    // The pelvis's drift in the root's own axes, its vertical part kept.
    const q = rig.restModelR.slice(rig.role.root * 4, rig.role.root * 4 + 4);
    const v = new Float32Array(3);
    rotate(
      v,
      0,
      q,
      0,
      pelvisT[last * 3] - pelvisT[0],
      pelvisT[last * 3 + 1] - pelvisT[1],
      pelvisT[last * 3 + 2] - pelvisT[2],
    );
    if (Math.hypot(v[0], v[2]) > 0.02) {
      x += v[0];
      z += v[2];
      const back = new Float32Array(3);
      rotate(back, 0, [-q[0], -q[1], -q[2], q[3]], 0, v[0], 0, v[2]);
      for (let f = 0; f <= last; f++)
        for (let k = 0; k < 3; k++) pelvisT[f * 3 + k] -= (back[k] * f) / last;
    }
  }
  // In place already: the speed it was given stays.
  const speed =
    clip.duration > 0 && (x !== 0 || z !== 0)
      ? { x: x / clip.duration, z: z / clip.duration }
      : clip.speed;
  return { ...clip, rootT, pelvisT, speed };
}

/** Each frame's low point of a foot: which joint it is, where it is, and how far off its rest height. */
interface FootPath {
  heel: Float32Array;
  ball: Float32Array;
  heelLift: Float32Array;
  ballLift: Float32Array;
}

interface FootScratch {
  pose: Pose;
  model: ModelPose;
  body: Proportions;
}

function footPaths(clip: AnimClip, rig: Rig): Record<Side, FootPath> {
  const s: FootScratch = {
    pose: createPose(rig),
    model: createModelPose(rig),
    body: createProportions(rig),
  };
  const path = (): FootPath => ({
    heel: new Float32Array(clip.frames * 3),
    ball: new Float32Array(clip.frames * 3),
    heelLift: new Float32Array(clip.frames),
    ballLift: new Float32Array(clip.frames),
  });
  const out = { L: path(), R: path() };
  // One step of a frame's rounding short of the end, so a loop's last frame is not its first.
  for (let f = 0; f < clip.frames; f++) {
    const t = f === clip.frames - 1 ? clip.duration * (1 - 1e-7) : f / clip.fps;
    sampleClip(clip, rig, t, s.pose);
    forwardKinematics(rig, s.pose, s.body, s.model);
    for (const side of ['L', 'R'] as const) {
      const { foot, ball } = rig.legs[side];
      const p = out[side];
      p.heel.set(s.model.t.subarray(foot * 3, foot * 3 + 3), f * 3);
      p.ball.set(s.model.t.subarray(ball * 3, ball * 3 + 3), f * 3);
      p.heelLift[f] = p.heel[f * 3 + 1] - rig.restModelT[foot * 3 + 1];
      p.ballLift[f] = p.ball[f * 3 + 1] - rig.restModelT[ball * 3 + 1];
    }
  }
  return out;
}

/** What a foot must do to stand. */
const STANDING = {
  /** How far under the ground a sole may be: deeper, and the body swims (m). */
  deepest: -0.06,
  /** How far a standing foot's own speed may be from the ground's: a share of it, and m/s more. */
  slip: 0.3,
  slack: 0.1,
} as const;

/**
 * Finds when each foot stands: when its heel or its ball is within a small share of its travel
 * of its lowest point and, in a loop that travels, goes back with the ground; a foot that skims
 * the ground forward has left it. Fills the contacts, the foot markers, and the phase of the
 * left footfall.
 */
export function detectFootfalls(clip: AnimClip, rig: Rig): AnimClip {
  const paths = footPaths(clip, rig);
  const contacts = { L: new Uint8Array(clip.frames), R: new Uint8Array(clip.frames) };
  const down: Record<Side, number[]> = { L: [], R: [] };
  const up: Record<Side, number[]> = { L: [], R: [] };
  for (const side of ['L', 'R'] as const) {
    const { heelLift, ballLift } = paths[side];
    const low = Array.from(heelLift, (h, f) => Math.min(h, ballLift[f]));
    const min = low.reduce((a, b) => Math.min(a, b), Infinity);
    const max = low.reduce((a, b) => Math.max(a, b), -Infinity);
    const reach = min + Math.max(0.015, 0.08 * (max - min));
    const c = contacts[side];
    // A foot that never comes within a hand of the ground does not stand (a swim, a leap).
    if (min < 0.12 && min > STANDING.deepest) low.forEach((h, f) => (c[f] = h <= reach ? 1 : 0));
    const pace = Math.hypot(clip.speed.x, clip.speed.z);
    if (clip.loop && pace > 0.3) {
      // With the ground between a frame and one of its neighbors, round the loop's end.
      const steps = clip.frames - 1;
      const still = Array.from({ length: steps }, (_, f) => {
        const at = heelLift[f] + heelLift[f + 1] < ballLift[f] + ballLift[f + 1] ? 'heel' : 'ball';
        const p = paths[side][at];
        const x = (p[f * 3 + 3] - p[f * 3]) * clip.fps + clip.speed.x;
        const z = (p[f * 3 + 5] - p[f * 3 + 2]) * clip.fps + clip.speed.z;
        return Math.hypot(x, z) < STANDING.slip * pace + STANDING.slack;
      });
      for (let f = 0; f <= steps; f++)
        if (!still[f % steps] && !still[(f + steps - 1) % steps]) c[f] = 0;
    }
    // Between the heel's stand and the ball's the foot may show a few frames of nothing.
    const round = clip.loop ? clip.frames - 1 : Infinity;
    for (let f = clip.loop ? 0 : 1; f < clip.frames - 1; f++) {
      if (c[f] === 1 || c[(f || round) - 1] === 0) continue;
      if ([1, 2, 3].some((k) => c[(f + k) % round] === 1)) c[f] = 1;
    }
    if (clip.loop) c[clip.frames - 1] = c[0];
    for (let f = 1; f < clip.frames; f++) {
      if (c[f] === 1 && c[f - 1] === 0) down[side].push(f / clip.fps);
      if (c[f] === 0 && c[f - 1] === 1) up[side].push((f - 1) / clip.fps);
    }
  }
  const share = (t: number | undefined, other: number) =>
    t === undefined ? other : (t / clip.duration) % 1;
  return {
    ...clip,
    contactL: contacts.L,
    contactR: contacts.R,
    markers: {
      ...clip.markers,
      footDownL: down.L,
      footDownR: down.R,
      footUpL: up.L,
      footUpR: up.R,
    },
    strides: Math.max(1, down.L.length),
    leftDown: share(down.L[0], 0),
    leftUp: share(up.L[0], 0.5),
  };
}

/** The velocity that keeps the standing feet still: the median of their slide, reversed. */
function speedFromFeet(clip: AnimClip, rig: Rig): GroundVelocity {
  const xs: number[] = [];
  const zs: number[] = [];
  eachStandingStep(clip, rig, (_side, dx, dz) => {
    xs.push(-dx * clip.fps);
    zs.push(-dz * clip.fps);
  });
  if (xs.length === 0) return { x: 0, z: 0 };
  const mid = (a: number[]) => a.sort((p, q) => p - q)[a.length >> 1];
  const v = { x: mid(xs), z: mid(zs) };
  // A shuffle on the spot is not travel.
  return Math.hypot(v.x, v.z) < 0.15 ? { x: 0, z: 0 } : v;
}

/** Calls `f` with the movement of the lower joint of a foot between each two frames it stands in. */
function eachStandingStep(
  clip: AnimClip,
  rig: Rig,
  f: (side: Side, dx: number, dz: number) => void,
): void {
  const paths = footPaths(clip, rig);
  for (const side of ['L', 'R'] as const) {
    const c = side === 'L' ? clip.contactL : clip.contactR;
    const p = paths[side];
    for (let k = 1; k < clip.frames; k++) {
      if (c[k] === 0 || c[k - 1] === 0) continue;
      const at = p.heelLift[k] < p.ballLift[k] ? p.heel : p.ball;
      f(side, at[k * 3] - at[k * 3 - 3], at[k * 3 + 2] - at[k * 3 - 1]);
    }
  }
}

/**
 * How far a standing foot slides over the ground in a step (m), when the clip plays at its own
 * rate while the body moves at `speed`: a number along the clip's own direction, or a velocity.
 * The clip's own speed where left out.
 */
export function measureFootSlide(
  clip: AnimClip,
  rig: Rig,
  speed: number | Readonly<GroundVelocity> = clip.speed,
): number {
  let v: Readonly<GroundVelocity>;
  if (typeof speed === 'number') {
    const own = Math.hypot(clip.speed.x, clip.speed.z);
    v =
      own > 1e-6
        ? { x: (clip.speed.x / own) * speed, z: (clip.speed.z / own) * speed }
        : { x: 0, z: speed };
  } else v = speed;
  let slide = 0;
  eachStandingStep(clip, rig, (_side, dx, dz) => {
    slide += Math.hypot(dx + v.x / clip.fps, dz + v.z / clip.fps);
  });
  const steps = clip.markers.footDownL.length + clip.markers.footDownR.length;
  return slide / Math.max(1, steps);
}

/**
 * When a hand moves fastest (s): a guess at an attack's impact for a clip that has no marker.
 * `role` is the hand, or another bone that strikes.
 */
export function guessImpact(clip: AnimClip, rig: Rig, role: BoneRole = 'handR'): number {
  const bone = rig.role[role] * 3;
  const pose = createPose(rig);
  const model = createModelPose(rig);
  const body = createProportions(rig);
  let best = 0;
  let at = clip.duration / 2;
  let [x, y, z] = [0, 0, 0];
  for (let f = 0; f < clip.frames; f++) {
    sampleClip(clip, rig, Math.min(f / clip.fps, clip.duration * (1 - 1e-7)), pose);
    forwardKinematics(rig, pose, body, model);
    const d = Math.hypot(model.t[bone] - x, model.t[bone + 1] - y, model.t[bone + 2] - z);
    if (f > 0 && d > best) {
      best = d;
      at = (f - 0.5) / clip.fps;
    }
    x = model.t[bone];
    y = model.t[bone + 1];
    z = model.t[bone + 2];
  }
  return at;
}

/**
 * Part of a clip as one of its own (s), backward where `reverse` is on: a weapon goes back the way
 * it came, and one who lies down does what one who gets up did.
 */
export function partOf(
  clip: AnimClip,
  {
    from = 0,
    to = clip.duration,
    reverse = false,
  }: { from?: number; to?: number; reverse?: boolean },
): AnimClip {
  const first = clamp(Math.round(from * clip.fps), 0, clip.frames - 2);
  const last = clamp(Math.round(to * clip.fps), first + 1, clip.frames - 1);
  const frames = last - first + 1;
  const take = <A extends Float32Array | Uint8Array>(a: A, n: number): A => {
    const out = a.slice(first * n, (last + 1) * n) as A;
    if (reverse)
      for (let f = 0; f < frames; f++)
        out.set(a.subarray((last - f) * n, (last - f + 1) * n), f * n);
    return out;
  };
  const t0 = first / clip.fps;
  const duration = (frames - 1) / clip.fps;
  const when = (t: number) => (reverse ? duration - (t - t0) : t - t0);
  const at = (t: number | undefined) => (t === undefined ? undefined : clamp(when(t), 0, duration));
  const within = (ts: readonly number[]) =>
    ts
      .map(when)
      .filter((t) => t >= 0 && t <= duration)
      .sort((a, b) => a - b);
  const m = clip.markers;
  return {
    ...clip,
    name: `${clip.name}${reverse ? ' reversed' : ''}${frames < clip.frames ? ` ${first}-${last}` : ''}`,
    duration,
    frames,
    loop: false,
    rotations: take(clip.rotations, clip.bones * 4),
    rootT: take(clip.rootT, 3),
    pelvisT: take(clip.pelvisT, 3),
    contactL: take(clip.contactL, 1),
    contactR: take(clip.contactR, 1),
    markers: {
      impact: at(m.impact),
      release: at(m.release),
      footDownL: within(reverse ? m.footUpL : m.footDownL),
      footDownR: within(reverse ? m.footUpR : m.footDownR),
      footUpL: within(reverse ? m.footDownL : m.footUpL),
      footUpR: within(reverse ? m.footDownR : m.footUpR),
    },
  };
}

/** The rest pose as a clip, for a role no clip fills. */
export function restClip(rig: Rig, name = 'rest'): AnimClip {
  return buildClip(rig, { name, duration: 1, loop: true, tracks: [], speed: { x: 0, z: 0 } });
}
