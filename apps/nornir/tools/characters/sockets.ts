/**
 * Where rigid gear hangs on the canonical rigs (P-051): a bone and the grip frame in that bone's
 * axes, by the names of `items/equipment.ts` (`hand_r`, `hip_l`, …).
 *
 * Hands: the haft's line is fitted through the curled fingers of a clip in which the fist is
 * closed (Sword_Idle for the right hand, Idle_Shield_Loop for the left).
 * Hung places: set by hand in the bind pose against the outfits' measured back, sides and front.
 *
 * Types that need another place than their socket's have an entry of their own, `back.shield`,
 * `hip_l.axe`: look up `${socket}.${item type}` first and `${socket}` second.
 */
import type { Document } from '@gltf-transform/core';
import {
  createRig,
  sampleClip,
  buildClip,
  createPose,
  createModelPose,
  createProportions,
} from '../../src/game/animation';
import type { AnimClip, KeyTrack, ModelPose, Rig } from '../../src/game/animation';
import { rotate } from '../../src/game/animation/math';
import { forwardKinematics } from '../../src/game/animation/pose';
import type { SocketFrame } from '../../src/game/character/manifest';
import { BODY_FRAMES } from '../../src/game/character/peoples';
import type { BodyFrame } from '../../src/game/character/peoples';
import { canonicalRigs, libraryFile, outfitFiles, packFile, readGltf } from './rig';
import { add, cross, dot, sub } from './vec';

type Vec3 = [number, number, number];
const unit = (a: Vec3): Vec3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const mean = (list: readonly Vec3[]): Vec3 =>
  list.reduce((s, p) => add(s, p, 1 / list.length), [0, 0, 0] as Vec3);

/** Reads a clip of an animation library as the pose core plays it. */
export function clipOf(doc: Document, name: string, rig: Rig): AnimClip {
  const a = doc
    .getRoot()
    .listAnimations()
    .find((x) => x.getName() === name);
  if (!a) throw new Error(`No clip "${name}"`);
  const tracks: KeyTrack[] = a.listChannels().flatMap((c): KeyTrack[] => {
    const path = c.getTargetPath();
    if (path !== 'rotation' && path !== 'translation') return [];
    const s = c.getSampler()!;
    return [
      {
        bone: c.getTargetNode()!.getName(),
        path,
        times: s.getInput()!.getArray()!,
        values: s.getOutput()!.getArray()!,
        interpolation: s.getInterpolation() === 'STEP' ? 'STEP' : 'LINEAR',
      },
    ];
  });
  return buildClip(rig, { name, loop: /Idle|Loop/.test(name), tracks });
}

/** The rig in a clip at a time (s), in model space. */
export function posed(rig: Rig, clip: AnimClip, time: number): ModelPose {
  const pose = createPose(rig);
  const model = createModelPose(rig);
  sampleClip(clip, rig, time, pose);
  forwardKinematics(rig, pose, createProportions(rig), model);
  return model;
}

/** The quaternion of a frame given by its y and z axes (z is made square to y). */
export function frameQuat(y: Vec3, z: Vec3): [number, number, number, number] {
  const b = unit(y);
  const c = unit(add(z, b, -dot(z, b)));
  const a = cross(b, c);
  const m = [a, b, c];
  const at = (r: number, k: number) => m[k][r];
  const w = Math.sqrt(Math.max(0, 1 + at(0, 0) + at(1, 1) + at(2, 2))) / 2;
  const x = Math.sqrt(Math.max(0, 1 + at(0, 0) - at(1, 1) - at(2, 2))) / 2;
  const yy = Math.sqrt(Math.max(0, 1 - at(0, 0) + at(1, 1) - at(2, 2))) / 2;
  const zz = Math.sqrt(Math.max(0, 1 - at(0, 0) - at(1, 1) + at(2, 2))) / 2;
  // The largest of the four fixes the signs of the others.
  if (w >= x && w >= yy && w >= zz)
    return [
      (at(2, 1) - at(1, 2)) / (4 * w),
      (at(0, 2) - at(2, 0)) / (4 * w),
      (at(1, 0) - at(0, 1)) / (4 * w),
      w,
    ];
  if (x >= yy && x >= zz)
    return [
      x,
      (at(1, 0) + at(0, 1)) / (4 * x),
      (at(0, 2) + at(2, 0)) / (4 * x),
      (at(2, 1) - at(1, 2)) / (4 * x),
    ];
  if (yy >= zz)
    return [
      (at(1, 0) + at(0, 1)) / (4 * yy),
      yy,
      (at(2, 1) + at(1, 2)) / (4 * yy),
      (at(0, 2) - at(2, 0)) / (4 * yy),
    ];
  return [
    (at(0, 2) + at(2, 0)) / (4 * zz),
    (at(2, 1) + at(1, 2)) / (4 * zz),
    zz,
    (at(1, 0) - at(0, 1)) / (4 * zz),
  ];
}

const round = (v: number): number => Math.round(v * 1e5) / 1e5 + 0;

/** A frame of model space in a bone's axes, the bone standing as `t` and `r` have it. */
function socketAt(
  rig: Rig,
  bone: string,
  t: ArrayLike<number>,
  r: ArrayLike<number>,
  origin: Vec3,
  y: Vec3,
  z: Vec3,
): SocketFrame {
  const i = rig.index(bone);
  if (i < 0) throw new Error(`Sockets: no bone "${bone}"`);
  const inverse = [-r[i * 4], -r[i * 4 + 1], -r[i * 4 + 2], r[i * 4 + 3]];
  const turn = (v: Vec3): Vec3 => {
    const o: Vec3 = [0, 0, 0];
    rotate(o, 0, inverse, 0, v[0], v[1], v[2]);
    return o;
  };
  const d = turn(sub(origin, [t[i * 3], t[i * 3 + 1], t[i * 3 + 2]]));
  const q = frameQuat(turn(y), turn(z));
  return {
    bone,
    position: d.map(round) as Vec3,
    rotation: q.map(round) as [number, number, number, number],
  };
}

const FINGERS = ['index', 'middle', 'ring', 'pinky'] as const;

export interface Fist {
  /** The middle of the closed hand. */
  origin: Vec3;
  /** Along the haft, from the little finger to the index finger. */
  haft: Vec3;
  /** From the wrist through the knuckles, square to the haft. */
  knuckles: Vec3;
  /** Out of the back of the hand, square to both. */
  back: Vec3;
  /** Mean distance of the finger joints from the haft's middle line (m). */
  radius: number;
}

/** Fits a haft into a closed hand of a posed rig. */
export function fistOf(rig: Rig, model: ModelPose, side: 'l' | 'r'): Fist {
  const at = (bone: string): Vec3 => {
    const i = rig.index(`${bone}_${side}`);
    return [model.t[i * 3], model.t[i * 3 + 1], model.t[i * 3 + 2]];
  };
  // Each finger's curl: the knuckle, two joints and the tip lie on a circle round the haft.
  const curls = FINGERS.map((f) => [
    at(`${f}_01`),
    at(`${f}_02`),
    at(`${f}_03`),
    at(`${f}_04_leaf`),
  ]);
  let haft = unit(sub(mean(curls[0]), mean(curls[3])));
  let centers: Vec3[] = [];
  let radius = 0;
  for (let step = 0; step < 4; step++) {
    // Circle centers in the plane across the haft, by least squares.
    const u = unit(cross(haft, [0.3, 0.2, 0.93]));
    const v = cross(haft, u);
    radius = 0;
    centers = curls.map((ps) => {
      const m = mean(ps);
      const q = ps.map((p) => [dot(sub(p, m), u), dot(sub(p, m), v)]);
      let [a, b, c, d, e] = [0, 0, 0, 0, 0];
      for (const [x, y] of q) {
        const s = x * x + y * y;
        a += x * x;
        b += x * y;
        c += y * y;
        d += (x * s) / 2;
        e += (y * s) / 2;
      }
      const det = a * c - b * b;
      let cx = (d * c - e * b) / det;
      let cy = (a * e - b * d) / det;
      // A half-open finger fits a circle too wide: keep the haft within the hand.
      const l = Math.hypot(cx, cy);
      if (l > 0.012) {
        cx *= 0.012 / l;
        cy *= 0.012 / l;
      }
      radius += q.reduce((s, [x, y]) => s + Math.hypot(x - cx, y - cy), 0) / 16;
      return add(add(m, u, cx), v, cy);
    });
    haft = unit(add(sub(centers[0], centers[3]), sub(centers[1], centers[2]), 0.33));
  }
  const origin = mean(centers);
  const wrist = at('hand');
  const out = sub(mean(curls.map((c) => c[0])), wrist);
  const knuckles = unit(add(out, haft, -dot(out, haft)));
  const middle = mean(curls.map((c) => c[1]));
  let back = cross(haft, knuckles);
  // Away from the curled fingers' middle joints, which lie on the palm's side.
  if (dot(back, sub(middle, wrist)) > 0) back = [-back[0], -back[1], -back[2]];
  return { origin, haft, knuckles, back, radius };
}

/** How far a frame's outfits reach (m). */
interface Extents {
  back(y: number, x?: number): number;
  front(y: number, x?: number): number;
  side(y: number): number;
}

async function measure(packs: string, frame: BodyFrame): Promise<Extents> {
  const points: Vec3[] = [];
  for (const file of outfitFiles(packs, frame)) {
    const doc = await readGltf(file);
    for (const mesh of doc.getRoot().listMeshes())
      for (const prim of mesh.listPrimitives()) {
        const p = prim.getAttribute('POSITION')!;
        for (let i = 0; i < p.getCount(); i++) points.push(p.getElement(i, [0, 0, 0]) as Vec3);
      }
  }
  const near = (y: number, x: number, half: number) =>
    points.filter((p) => Math.abs(p[1] - y) < 0.05 && Math.abs(p[0] - x) < half);
  return {
    back: (y, x = 0) => near(y, x, 0.13).reduce((m, p) => Math.min(m, p[2]), 0),
    front: (y, x = 0) => near(y, x, 0.05).reduce((m, p) => Math.max(m, p[2]), 0),
    side: (y) => near(y, 0, 0.26).reduce((m, p) => Math.max(m, Math.abs(p[0])), 0),
  };
}

/** How far gear on the back leans in from the shoulders down, in the bind pose (rad). */
const BACK_LEAN = (10 * Math.PI) / 180;
/** How far a shield turns about its handle, so that its rim clears the forearm (rad). */
const SHIELD_TURN = (20 * Math.PI) / 180;

/** The hung places of a frame, in its bind pose. */
function hungSockets(rig: Rig, body: Extents): Record<string, SocketFrame> {
  const heightOf = (bone: string) => rig.restModelT[rig.index(bone) * 3 + 1];
  const waist = heightOf('pelvis') + 0.1;
  const shoulder = heightOf('upperarm_l');
  const chest = heightOf('spine_03');
  const beltLine = heightOf('spine_01') + 0.08;
  const hung = (bone: string, origin: Vec3, y: Vec3, z: Vec3) =>
    socketAt(rig, bone, rig.restModelT, rig.restModelR, origin, y, z);
  const hip = Math.max(body.side(waist), body.side(waist - 0.1));
  const spine = Math.min(body.back(chest), body.back(chest + 0.1), body.back(chest - 0.1));
  const hipFrames = (s: 1 | -1) => ({
    // Blade down and back along the thigh, its flat to the leg.
    blade: hung(
      'pelvis',
      [s * (hip + 0.035), waist + 0.05, 0.1],
      [s * 0.1, -0.8, -0.6],
      [0, -0.6, 0.8],
    ),
    // Head up in a belt ring, haft down beside the leg, edge to the back.
    hafted: hung(
      'pelvis',
      [s * (hip + 0.045), waist - 0.33, 0.01],
      [s * -0.03, 1, 0.12],
      [0, 0.12, -1],
    ),
  });
  const left = hipFrames(1);
  const right = hipFrames(-1);
  const away: Vec3 = [0, 0, -1];
  // The upper spine leans forward in nearly every clip, so that gear upright in the bind pose
  // would stand off the hips: on the back everything leans in from the shoulders down.
  const [c, k] = [Math.cos(BACK_LEAN), Math.sin(BACK_LEAN)];
  const leaned = (v: Vec3): Vec3 => [v[0], v[1] * c + v[2] * k, v[2] * c - v[1] * k];
  const onBack = (origin: Vec3, y: Vec3, z: Vec3) => {
    const pivot: Vec3 = [0, shoulder - 0.05, spine];
    return hung('spine_03', add(pivot, leaned(sub(origin, pivot))), leaned(y), leaned(z));
  };
  return {
    hip_l: left.blade,
    'hip_l.axe': left.hafted,
    'hip_l.mace': left.hafted,
    hip_r: right.blade,
    'hip_r.axe': right.hafted,
    'hip_r.mace': right.hafted,
    // The book hangs by its spine, a cover to the hip.
    'hip_r.tome': hung(
      'pelvis',
      [-(hip + 0.05), waist + 0.02, -0.01],
      [0, 0.1, 1],
      [-0.12, -1, 0.1],
    ),
    'hip_r.orb': hung('pelvis', [-(hip + 0.06), waist - 0.01, 0], [-0.22, -1, 0], [0, 0, 1]),
    // Hilt over the right shoulder, blade down to the left hip, flat to the back.
    back: onBack([-0.15, shoulder + 0.06, spine - 0.035], [0.48, -0.88, 0], [0.88, 0.48, 0]),
    'back.greataxe': onBack(
      [0.1, shoulder - 0.56, spine - 0.055],
      [-0.38, 0.92, 0],
      [-0.92, -0.38, 0],
    ),
    'back.maul': onBack([0.1, shoulder - 0.56, spine - 0.095], [-0.38, 0.92, 0], [-0.92, -0.38, 0]),
    'back.staff': onBack(
      [0.04, shoulder - 0.3, spine - 0.045],
      [-0.26, 0.96, 0],
      [-0.96, -0.26, 0],
    ),
    'back.spear': onBack(
      [0.04, shoulder - 0.3, spine - 0.045],
      [-0.26, 0.96, 0],
      [-0.96, -0.26, 0],
    ),
    'back.bow': onBack([-0.05, shoulder - 0.2, spine - 0.04], [-0.42, 0.9, 0], [-0.9, -0.42, 0]),
    'back.shield': onBack([0, chest - 0.02, spine - 0.03], [0, 1, 0], away),
    back_low: onBack([0, chest - 0.05, spine + 0.012], [0, 1, 0.04], away),
    'back_low.quiver': onBack([-0.045, chest - 0.02, spine + 0.008], [-0.36, 0.93, 0], away),
    // Fittings that sit on worn cloth.
    clasp: hung(
      'spine_03',
      [0, shoulder - 0.005, body.front(shoulder - 0.005) + 0.021],
      [0, 0.93, -0.36],
      [0, 0.36, 0.93],
    ),
    buckle: hung('pelvis', [0, waist, body.front(waist) + 0.008], [0, 1, 0], [0, 0, 1]),
    // The leather belt lies higher than the war belt.
    'buckle.belt': hung(
      'spine_01',
      [0, beltLine, body.front(beltLine) + 0.004],
      [0, 1, 0],
      [0, 0, 1],
    ),
    pouch: hung('pelvis', [-(hip - 0.03), waist - 0.01, 0.075], [0, 1, 0], [-0.8, 0, 0.6]),
  };
}

/** The sockets of each frame's rig. */
export async function rigSockets(
  packs: string,
): Promise<Record<BodyFrame, Record<string, SocketFrame>>> {
  const rigs = await canonicalRigs(packs);
  const swords = await readGltf(libraryFile(packs));
  const shields = await readGltf(packFile(packs, 'ual2', 'Unreal-Godot/UAL2_Standard.glb'));
  const out = {} as Record<BodyFrame, Record<string, SocketFrame>>;
  for (const frame of BODY_FRAMES) {
    const rig = createRig(rigs[frame]);
    const r = posed(rig, clipOf(swords, 'Sword_Idle', rig), 0);
    const l = posed(rig, clipOf(shields, 'Idle_Shield_Loop', rig), 0);
    const right = fistOf(rig, r, 'r');
    const left = fistOf(rig, l, 'l');
    const face = add(left.back, left.knuckles, Math.tan(SHIELD_TURN));
    out[frame] = {
      hand_r: socketAt(rig, 'hand_r', r.t, r.r, right.origin, right.haft, right.knuckles),
      hand_l: socketAt(rig, 'hand_l', l.t, l.r, left.origin, left.haft, left.knuckles),
      // A shield faces the way the back of the hand does, turned so that the forearm is behind it.
      'hand_l.shield': socketAt(rig, 'hand_l', l.t, l.r, left.origin, left.haft, face),
      ...hungSockets(rig, await measure(packs, frame)),
    };
  }
  return out;
}
