/**
 * A clip made on one rig, laid on another with the same bones and other lengths (P-051). The
 * joints' turns carry over as they are; what must not is where the feet stand. So the hips'
 * travel, the steps and the clip's speed grow with the legs, and the legs are bent to put each
 * foot where the larger body would have put it: a foot that stood still still does. Where both
 * hands hold one haft, the left arm is bent to keep its hand on it; where the left hand holds
 * something to the mouth, to keep it there.
 */
import type { AnimClip, ClipSource } from './clip';
import { createTwoBoneResult, solveTwoBone } from './ik';
import { quatBetween, quatMul, quatNormalize, rotate, smoothstep } from './math';
import type { Floats } from './math';
import {
  createModelPose,
  createPose,
  createProportions,
  forwardKinematics,
  sampleClip,
} from './pose';
import type { ModelPose } from './pose';
import type { Rig, Side } from './rig';

interface Hand {
  index: readonly number[];
  middle: readonly number[];
  pinky: readonly number[];
}

/** The joints that close round a haft, or null for a rig without them. */
function fingersOf(rig: Rig): Record<Side, Hand> | null {
  const { role: r } = rig;
  const out = {
    L: {
      index: [r.index1L, r.index2L, r.index3L],
      middle: [r.middle1L, r.middle3L],
      pinky: [r.pinky1L, r.pinky2L, r.pinky3L],
    },
    R: {
      index: [r.index1R, r.index2R, r.index3R],
      middle: [r.middle1R, r.middle3R],
      pinky: [r.pinky1R, r.pinky2R, r.pinky3R],
    },
  };
  const all = [out.L, out.R].flatMap((h) => [...h.index, ...h.middle, ...h.pinky]);
  return all.some((i) => i < 0) ? null : out;
}

/** The middle of a closed hand and the way a haft runs through it, little finger to index. */
function gripOf(m: ModelPose, hand: Hand): { at: number[]; along: number[] } {
  const mean = (bones: readonly number[], k: number) =>
    bones.reduce((s, b) => s + m.t[b * 3 + k], 0) / bones.length;
  const k3 = [0, 1, 2];
  const along = k3.map((k) => mean(hand.index, k) - mean(hand.pinky, k));
  const l = Math.hypot(along[0], along[1], along[2]);
  return { at: k3.map((k) => mean(hand.middle, k)), along: along.map((x) => x / l) };
}

export const REFIT_TUNING = {
  /**
   * The hips' height, as a share of the standing one, up to which a body lies, sits on the
   * ground or swims, where the feet do not carry it, and from which they do.
   */
  lying: 0.22,
  upright: 0.42,
  /** How much higher the heel than the ball for a foot to stand on its ball alone (m). */
  onToes: 0.03,
  /** How far apart two hands on one haft are at most, and where a hand has let go of it (m). */
  onHaft: 0.5,
  offHaft: 0.65,
} as const;

/** A leg's length as the hips see it: from the thigh's joint straight down to the ankle's (m). */
function legLength(rig: Rig): number {
  const { thigh, foot } = rig.legs.L;
  return rig.restModelT[thigh * 3 + 1] - rig.restModelT[foot * 3 + 1];
}

/** Lays a clip made on `from` on `to`; what the hands hold on to, `ClipSource` says. */
export function refitClip(
  clip: AnimClip,
  from: Rig,
  to: Rig,
  { haft = false, mouth = false }: Pick<ClipSource, 'haft' | 'mouth'> = {},
): AnimClip {
  if (from.count !== to.count || from.names.some((n, i) => to.names[i] !== n))
    throw new Error(`refitClip: "${clip.name}" was made on a rig with other bones`);
  const larger = legLength(to) / legLength(from);
  const { root, pelvis } = to.role;
  const n = to.count;
  const rotations = clip.rotations.slice();
  const pelvisT = clip.pelvisT.slice();
  const pose = createPose(from);
  const theirs = createModelPose(from);
  const theirBody = createProportions(from);
  const ours = createPose(to);
  const model = createModelPose(to);
  const body = createProportions(to);
  const solved = createTwoBoneResult();
  // The root lies on its back in many rigs: the hips' offsets are taken in the model's axes.
  const lay = from.restModelR.slice(root * 4, root * 4 + 4);
  const back = [-lay[0], -lay[1], -lay[2], lay[3]];
  const p = pelvis * 3;
  const rest = new Float64Array(6);
  rotate(rest, 0, lay, 0, from.restT[p], from.restT[p + 1], from.restT[p + 2]);
  rotate(rest, 3, lay, 0, to.restT[p], to.restT[p + 1], to.restT[p + 2]);
  const v = new Float64Array(3);
  const target = new Float64Array(3);
  const pole = [0, 0, 1];
  const turned = new Float64Array(12);
  /** Bends a limb of three joints to the target; its end keeps its turn, with `end` on top. */
  const bend = (f: number, a: number, b: number, c: number, end?: Readonly<Floats>) => {
    solveTwoBone(model.t, a, b, c, target, pole, solved);
    // The new turns in the model, then each in its parent.
    quatMul(turned, 0, solved.upper, 0, model.r, a * 4);
    quatMul(turned, 4, solved.lower, 0, model.r, b * 4);
    for (let k = 0; k < 4; k++) turned[8 + k] = model.r[c * 4 + k];
    if (end) quatMul(turned, 8, end, 0, turned, 8);
    const over = to.parent[a] * 4;
    const chain = [model.r.subarray(over, over + 4), turned, turned.subarray(4)];
    [a, b, c].forEach((bone, i) => {
      const q = chain[i];
      const at = (f * n + bone) * 4;
      quatMul(rotations, at, [-q[0], -q[1], -q[2], q[3]], 0, turned, i * 4);
      if (f === 0) return;
      let d = 0;
      for (let k = 0; k < 4; k++) d += rotations[at + k] * rotations[at + k - n * 4];
      if (d < 0) for (let k = 0; k < 4; k++) rotations[at + k] *= -1;
    });
  };
  const { handL, upperArmL, lowerArmL, head } = to.role;
  const fingers = fingersOf(to);
  const between = new Float64Array(8);
  for (let f = 0; f < clip.frames; f++) {
    const t = f === clip.frames - 1 ? clip.duration * (1 - 1e-7) : f / clip.fps;
    sampleClip(clip, from, t, pose);
    forwardKinematics(from, pose, theirBody, theirs);

    const o = f * 3;
    rotate(v, 0, lay, 0, pelvisT[o], pelvisT[o + 1], pelvisT[o + 2]);
    const { lying, upright, onToes } = REFIT_TUNING;
    const w = smoothstep(lying, upright, v[1] / rest[1]);
    for (let k = 0; k < 3; k++) {
      const grown = rest[3 + k] + (v[k] - rest[k]) * larger;
      v[k] = k === 1 ? v[1] + (grown - v[1]) * w : grown;
    }
    rotate(pelvisT, o, back, 0, v[0], v[1], v[2]);

    ours.r.set(pose.r);
    ours.t.set(clip.rootT.subarray(o, o + 3), root * 3);
    ours.t.set(pelvisT.subarray(o, o + 3), p);
    forwardKinematics(to, ours, body, model);
    if (haft && fingers) {
      // The haft runs from the right hand's grip to the left's. Another hand's fingers hold it
      // at another slant, and the left hand has to follow that.
      const [here, there] = [fingers.L, fingers.R].map((h) => gripOf(model, h));
      const [left, right] = [fingers.L, fingers.R].map((h) => gripOf(theirs, h));
      const d = [0, 1, 2].map((k) => left.at[k] - right.at[k]);
      const [a, b] = [right.along, there.along];
      quatBetween(between, 0, a[0], a[1], a[2], b[0], b[1], b[2]);
      rotate(d, 0, between, 0, d[0], d[1], d[2]);
      const { onHaft, offHaft } = REFIT_TUNING;
      const hold = 1 - smoothstep(onHaft, offHaft, Math.hypot(d[0], d[1], d[2]));
      if (hold > 0) {
        const [c, e] = [here.along, left.along];
        rotate(v, 0, between, 0, e[0], e[1], e[2]);
        quatBetween(between, 4, c[0], c[1], c[2], v[0], v[1], v[2]);
        const turn = between.subarray(4);
        for (let k = 0; k < 3; k++) turn[k] *= hold;
        turn[3] = 1 - hold + turn[3] * hold;
        quatNormalize(turn, 0);
        // The hand turns about its joint, which has to make up for where that takes the grip.
        const j = handL * 3;
        const t = model.t;
        rotate(v, 0, turn, 0, here.at[0] - t[j], here.at[1] - t[j + 1], here.at[2] - t[j + 2]);
        for (let k = 0; k < 3; k++)
          target[k] = t[j + k] + (there.at[k] + d[k] - v[k] - t[j + k]) * hold;
        bend(f, upperArmL, lowerArmL, handL, turn);
      }
    }
    if (mouth && fingers) {
      const [here, left] = [gripOf(model, fingers.L), gripOf(theirs, fingers.L)];
      for (let k = 0; k < 3; k++)
        target[k] =
          model.t[head * 3 + k] +
          (left.at[k] - theirs.t[head * 3 + k]) -
          (here.at[k] - model.t[handL * 3 + k]);
      bend(f, upperArmL, lowerArmL, handL);
    }
    if (w === 0) continue;
    for (const side of ['L', 'R'] as const) {
      const { thigh, calf, foot, ball } = to.legs[side];
      const lift = (bone: number) => theirs.t[bone * 3 + 1] - from.restModelT[bone * 3 + 1];
      // A foot stands on its heel, or it stands on its ball and the ankle is where that leaves it.
      const toes = smoothstep(0, onToes, lift(foot) - lift(ball));
      for (let k = 0; k < 3; k++) {
        const placed = (bone: number) =>
          to.restModelT[bone * 3 + k] +
          (theirs.t[bone * 3 + k] - from.restModelT[bone * 3 + k]) * larger;
        const heel = placed(foot);
        const above = placed(ball) - (model.t[ball * 3 + k] - model.t[foot * 3 + k]);
        const own = model.t[foot * 3 + k];
        target[k] = own + (heel + (above - heel) * toes - own) * w;
      }
      bend(f, thigh, calf, foot);
    }
  }
  const { x, z } = clip.speed;
  return { ...clip, rotations, pelvisT, speed: { x: x * larger, z: z * larger } };
}
