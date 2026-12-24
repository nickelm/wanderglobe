/**
 * When a blow goes forward (WP-2.166): from the clip alone, once. A blow draws the weapon back,
 * holds it there and lets it go; the trace is of the last. The moment is where the tip, followed
 * back from the blow's landing, was last nearly at rest, in the clip's own time, so that it holds
 * whatever the length of the wind-up the rules give it.
 */
import { createModelPose, createPose, createProportions } from '../../game/animation';
import { forwardKinematics, sampleClip } from '../../game/animation';
import type { AnimClip, Rig } from '../../game/animation';

export const STROKE = {
  /** The clip is read this finely (1/s). */
  rate: 120,
  /** A tip slower than this share of the blow's fastest is at rest. */
  rest: 0.3,
  /** The fastest is looked for this long before the landing and after it (s). */
  before: 0.16,
  after: 0.06,
  /** The longest a stroke is before the landing and after it (s). */
  longest: 0.4,
  through: 0.3,
  /** Where the tip is taken, from the hand along the haft (m). */
  tip: 0.7,
} as const;

/** The forward part of a blow, in its clip's time (s). */
export interface Stroke {
  from: number;
  lands: number;
  to: number;
}

const known = new WeakMap<AnimClip, Map<number, Stroke>>();

/**
 * The stroke of the hand `bone`, whose haft points along `axis` in that bone's frame, for the
 * landing at `lands` (s of the clip).
 */
export function strokeOf(
  clip: AnimClip,
  rig: Rig,
  bone: number,
  axis: readonly number[],
  lands: number,
): Stroke {
  let of = known.get(clip);
  if (!of) known.set(clip, (of = new Map()));
  const have = of.get(bone);
  if (have) return have;
  const S = STROKE;
  const pose = createPose(rig);
  const model = createModelPose(rig);
  const body = createProportions(rig);
  const first = Math.max(0, lands - S.longest - 1 / S.rate);
  const last = Math.min(clip.duration, lands + S.through);
  const n = Math.max(2, Math.ceil((last - first) * S.rate) + 1);
  const at = (i: number) => first + ((last - first) * i) / (n - 1);
  const speed = new Float32Array(n);
  let was: number[] | null = null;
  for (let i = 0; i < n; i++) {
    sampleClip(clip, rig, at(i), pose);
    forwardKinematics(rig, pose, body, model);
    const [x, y, z, w] = model.r.subarray(bone * 4, bone * 4 + 4);
    const [a, b, c] = axis;
    // The axis turned by the hand's own turn.
    const tx = 2 * (y * c - z * b);
    const ty = 2 * (z * a - x * c);
    const tz = 2 * (x * b - y * a);
    const turned = [
      a + w * tx + y * tz - z * ty,
      b + w * ty + z * tx - x * tz,
      c + w * tz + x * ty - y * tx,
    ];
    const tip = turned.map((v, k) => model.t[bone * 3 + k] + v * S.tip);
    if (was) speed[i] = Math.hypot(tip[0] - was[0], tip[1] - was[1], tip[2] - was[2]) * S.rate;
    was = tip;
  }
  speed[0] = speed[1];
  let peak = -1;
  for (let i = 0; i < n; i++)
    if (at(i) >= lands - S.before && at(i) <= lands + S.after)
      if (peak < 0 || speed[i] > speed[peak]) peak = i;
  let from = Math.max(0, peak);
  while (from > 0 && speed[from] > S.rest * speed[peak]) from--;
  let to = Math.max(0, peak);
  while (to < n - 1 && (speed[to] > S.rest * speed[peak] || at(to) < lands)) to++;
  const stroke = { from: at(from), lands, to: at(to) };
  of.set(bone, stroke);
  return stroke;
}
