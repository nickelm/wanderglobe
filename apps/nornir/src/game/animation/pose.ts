/**
 * Poses and what is done to them (P-051, section 3): weighted sums, masked blends, additive
 * deltas, and forward kinematics to model space and to a skin's matrices, with a body's
 * proportions. Everything works on arrays the caller holds; nothing here allocates per frame.
 *
 * A pose is local: each bone's translation, rotation and scale in its parent. A `ModelPose` holds
 * the same bones in model space.
 */
import type { AnimClip } from './clip';
import { quatMul, quatNormalize, rotate } from './math';
import { FINGER_ROLES } from './rig';
import type { BoneRole, Rig } from './rig';

/** Each bone's transform in its parent. */
export interface Pose {
  readonly t: Float32Array;
  readonly r: Float32Array;
  readonly s: Float32Array;
}

/** A pose at rest. */
export function createPose(rig: Rig): Pose {
  return { t: rig.restT.slice(), r: rig.restR.slice(), s: rig.restS.slice() };
}

export function copyPose(out: Pose, from: Readonly<Pose>): void {
  out.t.set(from.t);
  out.r.set(from.r);
  out.s.set(from.s);
}

/** Starts a weighted sum of clips in `out`: the rotations go to nothing, the rest to the rest pose. */
export function beginBlend(out: Pose, rig: Rig): void {
  out.r.fill(0);
  out.t.set(rig.restT);
  out.s.set(rig.restS);
  const { root, pelvis } = rig.role;
  out.t.fill(0, root * 3, root * 3 + 3);
  out.t.fill(0, pelvis * 3, pelvis * 3 + 3);
}

/**
 * Adds a clip's pose at `time` (s) with `weight`; a loop wraps, a one-shot holds its ends. A
 * frame is an index and the two frames round `time` are mixed; a quaternion that points away
 * from the sum so far is added negated, so the sum takes the short way.
 */
export function addClip(out: Pose, rig: Rig, clip: AnimClip, time: number, weight: number): void {
  const last = clip.frames - 1;
  let u = clip.duration > 0 ? time / clip.duration : 0;
  u = clip.loop ? u - Math.floor(u) : u < 0 ? 0 : u > 1 ? 1 : u;
  const f = u * last;
  const f0 = f >= last ? Math.max(0, last - 1) : Math.floor(f);
  const f1 = Math.min(last, f0 + 1);
  const b = (f - f0) * weight;
  const a = weight - b;
  const src = clip.rotations;
  const n4 = clip.bones * 4;
  const r = out.r;
  let i0 = f0 * n4;
  let i1 = f1 * n4;
  for (let i = 0; i < n4; i += 4, i0 += 4, i1 += 4) {
    const x = src[i0] * a + src[i1] * b;
    const y = src[i0 + 1] * a + src[i1 + 1] * b;
    const z = src[i0 + 2] * a + src[i1 + 2] * b;
    const w = src[i0 + 3] * a + src[i1 + 3] * b;
    if (x * r[i] + y * r[i + 1] + z * r[i + 2] + w * r[i + 3] < 0) {
      r[i] -= x;
      r[i + 1] -= y;
      r[i + 2] -= z;
      r[i + 3] -= w;
    } else {
      r[i] += x;
      r[i + 1] += y;
      r[i + 2] += z;
      r[i + 3] += w;
    }
  }
  const root = rig.role.root * 3;
  const pelvis = rig.role.pelvis * 3;
  for (let k = 0; k < 3; k++) {
    out.t[root + k] += clip.rootT[f0 * 3 + k] * a + clip.rootT[f1 * 3 + k] * b;
    out.t[pelvis + k] += clip.pelvisT[f0 * 3 + k] * a + clip.pelvisT[f1 * 3 + k] * b;
  }
}

/** Ends a weighted sum: divides by its total weight. A total of nothing gives the rest pose. */
export function endBlend(out: Pose, rig: Rig, total: number): void {
  if (!(total > 1e-6)) {
    out.t.set(rig.restT);
    out.r.set(rig.restR);
    return;
  }
  for (let i = 0; i < out.r.length; i += 4) quatNormalize(out.r, i);
  const { root, pelvis } = rig.role;
  for (let k = 0; k < 3; k++) {
    out.t[root * 3 + k] /= total;
    out.t[pelvis * 3 + k] /= total;
  }
}

/** A clip's pose at `time` (s). */
export function sampleClip(clip: AnimClip, rig: Rig, time: number, out: Pose): void {
  beginBlend(out, rig);
  addClip(out, rig, clip, time, 1);
  endBlend(out, rig, 1);
}

/** The normalized sum of whole poses by weight: rotations the short way, normalized (nlerp). */
export function blendPoses(
  out: Pose,
  poses: readonly Readonly<Pose>[],
  weights: ArrayLike<number>,
): void {
  let total = 0;
  for (let p = 0; p < poses.length; p++) total += Math.max(0, weights[p]);
  if (!(total > 0)) {
    copyPose(out, poses[0]);
    return;
  }
  const n = out.r.length / 4;
  for (let b = 0; b < n; b++) {
    let x = 0;
    let y = 0;
    let z = 0;
    let w = 0;
    for (let p = 0; p < poses.length; p++) {
      const r = poses[p].r;
      const i = b * 4;
      const d = x * r[i] + y * r[i + 1] + z * r[i + 2] + w * r[i + 3];
      const k = d < 0 ? -Math.max(0, weights[p]) : Math.max(0, weights[p]);
      x += r[i] * k;
      y += r[i + 1] * k;
      z += r[i + 2] * k;
      w += r[i + 3] * k;
    }
    out.r[b * 4] = x;
    out.r[b * 4 + 1] = y;
    out.r[b * 4 + 2] = z;
    out.r[b * 4 + 3] = w;
    quatNormalize(out.r, b * 4);
  }
  for (let i = 0; i < n * 3; i++) {
    let t = 0;
    let s = 0;
    for (let p = 0; p < poses.length; p++) {
      const k = Math.max(0, weights[p]) / total;
      t += poses[p].t[i] * k;
      s += poses[p].s[i] * k;
    }
    out.t[i] = t;
    out.s[i] = s;
  }
}

/** A weight per bone. */
export type BoneMask = Float32Array;

/** A mask from weights by role; a bone without its own takes its parent's. The root starts at 0. */
export function createMask(rig: Rig, weights: Partial<Record<BoneRole, number>>): BoneMask {
  const out = new Float32Array(rig.count);
  for (let i = 0; i < rig.count; i++) {
    const r = rig.roleOf[i];
    const own = r ? weights[r] : undefined;
    out[i] = own ?? (rig.parent[i] < 0 ? 0 : out[rig.parent[i]]);
  }
  return out;
}

/**
 * Lays `over` onto `out`: each bone by `weight` × its mask, where `whole` (0 to 1) lifts the mask
 * toward 1 everywhere. `whole` 0 is an upper-body layer; 1 takes the whole body.
 */
export function blendMasked(
  out: Pose,
  over: Readonly<Pose>,
  mask: BoneMask,
  weight: number,
  whole = 0,
): void {
  if (weight <= 0) return;
  const a = out.r;
  const b = over.r;
  for (let i = 0, j = 0, k = 0; i < mask.length; i++, j += 4, k += 3) {
    const w = weight * (mask[i] + (1 - mask[i]) * whole);
    if (w <= 0) continue;
    const u = 1 - w;
    const d = a[j] * b[j] + a[j + 1] * b[j + 1] + a[j + 2] * b[j + 2] + a[j + 3] * b[j + 3];
    const v = d < 0 ? -w : w;
    a[j] = a[j] * u + b[j] * v;
    a[j + 1] = a[j + 1] * u + b[j + 1] * v;
    a[j + 2] = a[j + 2] * u + b[j + 2] * v;
    a[j + 3] = a[j + 3] * u + b[j + 3] * v;
    quatNormalize(a, j);
    out.t[k] = out.t[k] * u + over.t[k] * w;
    out.t[k + 1] = out.t[k + 1] * u + over.t[k + 1] * w;
    out.t[k + 2] = out.t[k + 2] * u + over.t[k + 2] * w;
  }
}

const delta = new Float32Array(4);

/**
 * Adds the difference between `pose` and its `reference` to `out`, by `weight`: each bone turns
 * by reference⁻¹ · pose after its own rotation, and moves by their difference.
 */
export function addAdditive(
  out: Pose,
  pose: Readonly<Pose>,
  reference: Readonly<Pose>,
  weight: number,
  mask?: BoneMask,
): void {
  const n = out.r.length / 4;
  for (let i = 0; i < n; i++) {
    const w = weight * (mask ? mask[i] : 1);
    if (w <= 0) continue;
    const j = i * 4;
    const q = reference.r;
    const p = pose.r;
    const ax = -q[j];
    const ay = -q[j + 1];
    const az = -q[j + 2];
    const aw = q[j + 3];
    let x = aw * p[j] + ax * p[j + 3] + ay * p[j + 2] - az * p[j + 1];
    let y = aw * p[j + 1] - ax * p[j + 2] + ay * p[j + 3] + az * p[j];
    let z = aw * p[j + 2] + ax * p[j + 1] - ay * p[j] + az * p[j + 3];
    let c = aw * p[j + 3] - ax * p[j] - ay * p[j + 1] - az * p[j + 2];
    if (c < 0) {
      x = -x;
      y = -y;
      z = -z;
      c = -c;
    }
    // From no turn toward the whole one: nlerp from the identity.
    delta[0] = x * w;
    delta[1] = y * w;
    delta[2] = z * w;
    delta[3] = 1 - w + c * w;
    quatNormalize(delta, 0);
    quatMul(out.r, j, out.r, j, delta, 0);
    for (let k = i * 3; k < i * 3 + 3; k++) out.t[k] += (pose.t[k] - reference.t[k]) * w;
  }
}

/** What a body's proportions are asked for in: 1 is the rig's own. */
export interface BoneProportion {
  /** Along the bone. */
  length?: number;
  /** Across it. */
  thickness?: number;
}

export interface ProportionSpec {
  /** The whole body's size. */
  scale?: number;
  bones?: Partial<Record<BoneRole, BoneProportion>>;
}

/** Proportions laid out for the kinematics. */
export interface Proportions {
  readonly scale: number;
  /**
   * Each bone's stretch in its own space, a symmetric matrix (xx, yy, zz, xy, xz, yz): its length
   * along the bone's direction, its thickness across it, whatever the bone's axes are. It moves
   * the children's joints and the skin alike, and is not handed on to the children's own size.
   */
  readonly stretch: Float32Array;
  /** 1 for the bones that have a stretch other than 1. */
  readonly stretched: Uint8Array;
  /** What the pelvis's own translation is scaled by, so longer legs lift it. */
  readonly pelvis: number;
  /** The ankle joint's height over the sole (m), left and right, scale included. */
  readonly ankle: { readonly L: number; readonly R: number };
  /** The same for the ball of the foot. */
  readonly ball: { readonly L: number; readonly R: number };
}

/**
 * Lays out proportions. A finger, the toes or a bone without a role take the proportions of the
 * bone they hang on; the pelvis's height follows the legs' length, so the soles stay on the ground.
 */
export function createProportions(rig: Rig, spec: ProportionSpec = {}): Proportions {
  const n = rig.count;
  const scale = spec.scale ?? 1;
  const length = new Float32Array(n).fill(1);
  const thickness = new Float32Array(n).fill(1);
  const stretch = new Float32Array(n * 6);
  const stretched = new Uint8Array(n);
  const dir = new Float32Array(3);
  const q = new Float32Array(4);
  // How many bones hang under each, to find the one that carries the limb on.
  const under = new Int32Array(n);
  for (let i = n - 1; i > 0; i--) if (rig.parent[i] >= 0) under[rig.parent[i]] += under[i] + 1;
  const next: Partial<Record<BoneRole, BoneRole>> = {
    pelvis: 'spine1',
    spine3: 'neck',
    handL: 'middle1L',
    handR: 'middle1R',
  };
  for (let i = 0; i < n; i++) {
    const p = rig.parent[i];
    const r = rig.roleOf[i];
    const own = r ? spec.bones?.[r] : undefined;
    const carries =
      p >= 0 && (r === null || r === 'ballL' || r === 'ballR' || FINGER_ROLES.includes(r));
    length[i] = own?.length ?? (carries ? length[p] : 1);
    thickness[i] = own?.thickness ?? (carries ? thickness[p] : 1);
    // The bone's direction on its own axes: to the child that carries on, else away from its parent.
    const named = r && next[r] ? rig.role[next[r]] : -1;
    let child = named >= 0 && rig.parent[named] === i ? named : -1;
    if (child < 0)
      for (let c = i + 1; c < n; c++)
        if (rig.parent[c] === i && (child < 0 || under[c] > under[child])) child = c;
    if (child >= 0) dir.set(rig.restT.subarray(child * 3, child * 3 + 3));
    else if (p >= 0) {
      for (let k = 0; k < 3; k++) q[k] = -rig.restR[i * 4 + k];
      q[3] = rig.restR[i * 4 + 3];
      rotate(dir, 0, q, 0, rig.restT[i * 3], rig.restT[i * 3 + 1], rig.restT[i * 3 + 2]);
    }
    // The root carries no skin and its child is the pelvis, whose height is set below.
    const l = i === rig.role.root ? 1 : length[i];
    const w = i === rig.role.root ? 1 : thickness[i];
    const d = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    const [x, y, z] = [dir[0] / d, dir[1] / d, dir[2] / d];
    const k = l - w;
    stretch.set(
      [w + k * x * x, w + k * y * y, w + k * z * z, k * x * y, k * x * z, k * y * z],
      i * 6,
    );
    stretched[i] = l === 1 && w === 1 ? 0 : 1;
  }

  const none = { L: 0, R: 0 };
  const flat: Proportions = { scale: 1, stretch, stretched, pelvis: 1, ankle: none, ball: none };
  const model = createModelPose(rig);
  forwardKinematics(rig, createPose(rig), flat, model);
  const y = (b: number) => model.t[b * 3 + 1];
  const { pelvis } = rig.role;
  const rest = (b: number) => rig.restModelT[b * 3 + 1];
  const ankle = (b: number) => rest(b) * thickness[b];
  const drop = y(pelvis) - Math.min(y(rig.role.footL), y(rig.role.footR));
  const height = drop + Math.max(ankle(rig.role.footL), ankle(rig.role.footR));
  return {
    scale,
    stretch,
    stretched,
    pelvis: rest(pelvis) > 1e-3 ? height / rest(pelvis) : 1,
    ankle: { L: ankle(rig.role.footL) * scale, R: ankle(rig.role.footR) * scale },
    ball: {
      L: rest(rig.role.ballL) * thickness[rig.role.footL] * scale,
      R: rest(rig.role.ballR) * thickness[rig.role.footR] * scale,
    },
  };
}

/** Writes one body's proportions over another's of the same rig, in place. */
export function copyProportions(from: Proportions, to: Proportions): void {
  to.stretch.set(from.stretch);
  to.stretched.set(from.stretched);
  const { scale, pelvis, ankle, ball } = from;
  Object.assign(to, { scale, pelvis, ankle: { ...ankle }, ball: { ...ball } });
}

/** Every bone in model space: position, rotation, and the size its parents hand on. */
export interface ModelPose {
  readonly t: Float32Array;
  readonly r: Float32Array;
  readonly s: Float32Array;
}

export function createModelPose(rig: Rig): ModelPose {
  return {
    t: rig.restModelT.slice(),
    r: rig.restModelR.slice(),
    s: new Float32Array(rig.count * 3).fill(1),
  };
}

/**
 * Turns laid onto bones in model space before their children follow (hips, chest, lean, look-at):
 * `on` marks the bones that have one, `q` holds them.
 */
export interface ModelTurns {
  readonly on: Uint8Array;
  readonly q: Float32Array;
}

export function createModelTurns(rig: Rig): ModelTurns {
  return { on: new Uint8Array(rig.count), q: new Float32Array(rig.count * 4) };
}

/** One bone's model transform from its parent's. A turn on the root turns the body about the origin. */
export function placeBone(
  rig: Rig,
  pose: Readonly<Pose>,
  body: Proportions,
  out: ModelPose,
  i: number,
  turns?: ModelTurns,
): void {
  const p = rig.parent[i];
  const i3 = i * 3;
  const i4 = i * 4;
  const { t, r, s } = out;
  const turned = turns !== undefined && turns.on[i] === 1;
  if (p < 0) {
    const k = body.scale;
    s[i3] = pose.s[i3] * k;
    s[i3 + 1] = pose.s[i3 + 1] * k;
    s[i3 + 2] = pose.s[i3 + 2] * k;
    t[i3] = pose.t[i3] * k;
    t[i3 + 1] = pose.t[i3 + 1] * k;
    t[i3 + 2] = pose.t[i3 + 2] * k;
    if (turned) {
      rotate(t, i3, turns.q, i4, t[i3], t[i3 + 1], t[i3 + 2]);
      quatMul(r, i4, turns.q, i4, pose.r, i4);
    } else {
      r[i4] = pose.r[i4];
      r[i4 + 1] = pose.r[i4 + 1];
      r[i4 + 2] = pose.r[i4 + 2];
      r[i4 + 3] = pose.r[i4 + 3];
    }
    return;
  }
  const p3 = p * 3;
  const k = i === rig.role.pelvis ? body.pelvis : 1;
  s[i3] = s[p3] * pose.s[i3];
  s[i3 + 1] = s[p3 + 1] * pose.s[i3 + 1];
  s[i3 + 2] = s[p3 + 2] * pose.s[i3 + 2];
  let x = pose.t[i3] * k;
  let y = pose.t[i3 + 1] * k;
  let z = pose.t[i3 + 2] * k;
  if (body.stretched[p] === 1) {
    const m = body.stretch;
    const o = p * 6;
    const a = m[o] * x + m[o + 3] * y + m[o + 4] * z;
    const b = m[o + 3] * x + m[o + 1] * y + m[o + 5] * z;
    z = m[o + 4] * x + m[o + 5] * y + m[o + 2] * z;
    x = a;
    y = b;
  }
  rotate(t, i3, r, p * 4, x * s[p3], y * s[p3 + 1], z * s[p3 + 2]);
  t[i3] += t[p3];
  t[i3 + 1] += t[p3 + 1];
  t[i3 + 2] += t[p3 + 2];
  quatMul(r, i4, r, p * 4, pose.r, i4);
  if (turned) quatMul(r, i4, turns.q, i4, r, i4);
}

/** The whole pose in model space. Sizes multiply by axis: exact while they are even. */
export function forwardKinematics(
  rig: Rig,
  pose: Readonly<Pose>,
  body: Proportions,
  out: ModelPose,
  turns?: ModelTurns,
): void {
  for (let i = 0; i < rig.count; i++) placeBone(rig, pose, body, out, i, turns);
}

/**
 * Each bone's model matrix, column-major, 16 a bone. With `stretched` false the bone's own length
 * and thickness are left out: what a held item hangs on.
 */
export function modelMatrices(
  model: Readonly<ModelPose>,
  body: Proportions,
  out: Float32Array,
  stretched = true,
): void {
  const n = model.r.length / 4;
  for (let i = 0; i < n; i++) boneMatrix(model, body, i, out, i * 16, stretched);
}

/** One bone's model matrix at `out[o]`. */
export function boneMatrix(
  model: Readonly<ModelPose>,
  body: Proportions,
  i: number,
  out: Float32Array,
  o = 0,
  stretched = true,
): void {
  const { t, r, s } = model;
  const i3 = i * 3;
  const x = r[i * 4];
  const y = r[i * 4 + 1];
  const z = r[i * 4 + 2];
  const w = r[i * 4 + 3];
  const sx = s[i3];
  const sy = s[i3 + 1];
  const sz = s[i3 + 2];
  out[o] = (1 - 2 * (y * y + z * z)) * sx;
  out[o + 1] = 2 * (x * y + w * z) * sx;
  out[o + 2] = 2 * (x * z - w * y) * sx;
  out[o + 3] = 0;
  out[o + 4] = 2 * (x * y - w * z) * sy;
  out[o + 5] = (1 - 2 * (x * x + z * z)) * sy;
  out[o + 6] = 2 * (y * z + w * x) * sy;
  out[o + 7] = 0;
  out[o + 8] = 2 * (x * z + w * y) * sz;
  out[o + 9] = 2 * (y * z - w * x) * sz;
  out[o + 10] = (1 - 2 * (x * x + y * y)) * sz;
  out[o + 11] = 0;
  out[o + 12] = t[i3];
  out[o + 13] = t[i3 + 1];
  out[o + 14] = t[i3 + 2];
  out[o + 15] = 1;
  if (!stretched || body.stretched[i] === 0) return;
  const m = body.stretch;
  const j = i * 6;
  for (let k = o; k < o + 3; k++) {
    const a = out[k];
    const b = out[k + 4];
    const c = out[k + 8];
    out[k] = a * m[j] + b * m[j + 3] + c * m[j + 4];
    out[k + 4] = a * m[j + 3] + b * m[j + 1] + c * m[j + 5];
    out[k + 8] = a * m[j + 4] + b * m[j + 5] + c * m[j + 2];
  }
}

/** The skin's matrices: each bone's model matrix times its inverse bind matrix. */
export function skinningPalette(
  rig: Rig,
  matrices: Readonly<Float32Array>,
  out: Float32Array,
): void {
  const ib = rig.inverseBind;
  for (let o = 0; o < out.length; o += 16) {
    const a0 = matrices[o];
    const a1 = matrices[o + 1];
    const a2 = matrices[o + 2];
    const a4 = matrices[o + 4];
    const a5 = matrices[o + 5];
    const a6 = matrices[o + 6];
    const a8 = matrices[o + 8];
    const a9 = matrices[o + 9];
    const a10 = matrices[o + 10];
    for (let c = o; c < o + 16; c += 4) {
      const x = ib[c];
      const y = ib[c + 1];
      const z = ib[c + 2];
      out[c] = a0 * x + a4 * y + a8 * z;
      out[c + 1] = a1 * x + a5 * y + a9 * z;
      out[c + 2] = a2 * x + a6 * y + a10 * z;
      out[c + 3] = 0;
    }
    out[o + 12] += matrices[o + 12];
    out[o + 13] += matrices[o + 13];
    out[o + 14] += matrices[o + 14];
    out[o + 15] = 1;
  }
}
