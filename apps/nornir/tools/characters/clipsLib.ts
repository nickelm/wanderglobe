/**
 * Clips as the import tools work on them (P-051): every bone at every frame, 30 a second, on the
 * animation library's own rig. Read from the libraries, cut, joined and written by `clips.ts`,
 * made from nothing by `authored.ts`.
 */
import {
  createModelPose,
  createPose,
  createProportions,
  createRig,
} from '../../src/game/animation';
import { CLIP_FPS, forwardKinematics } from '../../src/game/animation';
import type {
  GroundVelocity,
  ModelPose,
  ModelTurns,
  Pose,
  Proportions,
  Rig,
} from '../../src/game/animation';
import { quatMul, quatNormalize, rotate } from '../../src/game/animation/math';
import type { AssetSource } from '../../src/game/character/manifest';
import { packFile, readGltf, readSkeleton } from './rig';

export interface DenseClip {
  name: string;
  /** A loop's last frame repeats its first. */
  loop: boolean;
  frames: number;
  /** x, y, z, w a bone, bone by bone, frame by frame. */
  r: Float64Array;
  /** The root's and the pelvis's translations in their parents, 3 a frame. */
  root: Float64Array;
  pelvis: Float64Array;
  /** Speed over the ground the clip was made at (m/s). */
  speed?: GroundVelocity;
  /** Both hands hold one haft for some of it. */
  haft?: boolean;
  /** The left hand holds something to the mouth for some of it. */
  mouth?: boolean;
  source: AssetSource;
}

export interface Library {
  rig: Rig;
  clips: Map<string, DenseClip>;
  /** The root's forward travel over the clip in the root-motion file, frame by frame (m). */
  travel: Map<string, Float64Array>;
}

export const emptyClip = (
  rig: Rig,
  name: string,
  frames: number,
  loop: boolean,
  source: AssetSource,
): DenseClip => ({
  name,
  loop,
  frames,
  r: new Float64Array(frames * rig.count * 4),
  root: new Float64Array(frames * 3),
  pelvis: new Float64Array(frames * 3),
  source,
});

const FILES = [
  ['ual1', 'UAL1_Standard'],
  ['ual2', 'UAL2_Standard'],
] as const;

/** Both libraries' clips as they are, and the root's travel from the root-motion files. */
export async function readLibrary(packsDir: string): Promise<Library> {
  let rig: Rig | null = null;
  const clips = new Map<string, DenseClip>();
  const travel = new Map<string, Float64Array>();
  for (const [pack, file] of FILES) {
    for (const moving of [false, true]) {
      const name = `Unreal-Godot/${file}${moving ? '_RM' : ''}.glb`;
      const root = (await readGltf(packFile(packsDir, pack, name))).getRoot();
      const { data } = readSkeleton(root.listSkins()[0]);
      const own = createRig(data);
      rig ??= own;
      if (own.names.join() !== rig.names.join()) throw new Error(`${file}: another skeleton`);
      for (const anim of root.listAnimations()) {
        const channels = anim.listChannels();
        const end = Math.max(...channels.map((c) => c.getSampler()!.getInput()!.getMax([0])[0]));
        const frames = Math.round(end * CLIP_FPS) + 1;
        const key = anim.getName();
        if (!moving && clips.has(key)) continue; // The rest pose is in both.
        const source = { pack, file: `${file}.glb` };
        const clip = emptyClip(rig, key, frames, /_Loop$|^Sword_Idle$/.test(key), source);
        for (const c of channels) {
          const bone = rig.index(c.getTargetNode()!.getName());
          const path = c.getTargetPath();
          const at = path === 'translation' ? [clip.root, clip.pelvis][bone] : undefined;
          if (path !== 'rotation' && !at) continue;
          const s = c.getSampler()!;
          const times = s.getInput()!.getArray()!;
          const values = s.getOutput()!;
          const size = at ? 3 : 4;
          const a = new Array<number>(size).fill(0);
          const b = new Array<number>(size).fill(0);
          let k = 0;
          for (let f = 0; f < frames; f++) {
            const t = f / CLIP_FPS;
            while (k < times.length - 1 && times[k + 1] <= t + 1e-5) k++;
            const next = Math.min(times.length - 1, k + 1);
            const span = times[next] - times[k];
            const u = span > 0 ? Math.min(1, Math.max(0, (t - times[k]) / span)) : 0;
            values.getElement(k, a);
            values.getElement(next, b);
            const d = size === 4 && a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0;
            const out = at ?? clip.r;
            const o = at ? f * 3 : (f * rig.count + bone) * 4;
            for (let n = 0; n < size; n++) out[o + n] = a[n] * (1 - u) + (d ? -b[n] : b[n]) * u;
            if (!at) quatNormalize(clip.r, o);
          }
        }
        if (moving)
          travel.set(
            key,
            Float64Array.from({ length: frames }, (_, f) => clip.root[f * 3 + 2] - clip.root[2]),
          );
        else clips.set(key, clip);
      }
    }
  }
  return { rig: rig!, clips, travel };
}

/** A body that is not the rig's own: its proportions, and the carriage the game lays on it. */
export interface BodyShape {
  body: Proportions;
  /** Turns in the model's axes, about its x-axis alone, as the bones up the chain have them too. */
  turns?: ModelTurns;
}

/**
 * A posed body on a rig, with its joints in model space: what the tools look at and work on. What
 * `shape` turns is in `model` and not in `pose`: the game lays it on by itself.
 */
export class Body {
  readonly pose: Pose;
  readonly model: ModelPose;
  private readonly body: Proportions;
  private readonly turns: ModelTurns | undefined;
  private readonly shaped: boolean;

  constructor(
    readonly rig: Rig,
    shape?: BodyShape,
  ) {
    this.pose = createPose(rig);
    this.model = createModelPose(rig);
    this.body = shape?.body ?? createProportions(rig);
    this.turns = shape?.turns;
    this.shaped = shape !== undefined;
  }

  /** Takes a frame of a clip. */
  load(clip: DenseClip, frame: number): this {
    const n = this.rig.count * 4;
    this.pose.r.set(clip.r.subarray(frame * n, frame * n + n));
    this.pose.t.set(clip.root.subarray(frame * 3, frame * 3 + 3), this.rig.role.root * 3);
    this.pose.t.set(clip.pelvis.subarray(frame * 3, frame * 3 + 3), this.rig.role.pelvis * 3);
    return this.solve();
  }

  /** Writes the pose into a clip's frame. */
  store(clip: DenseClip, frame: number): void {
    const n = this.rig.count * 4;
    clip.r.set(this.pose.r, frame * n);
    const { root, pelvis } = this.rig.role;
    for (let k = 0; k < 3; k++) {
      clip.root[frame * 3 + k] = this.pose.t[root * 3 + k];
      clip.pelvis[frame * 3 + k] = this.pose.t[pelvis * 3 + k];
    }
  }

  solve(): this {
    forwardKinematics(this.rig, this.pose, this.body, this.model, this.turns);
    return this;
  }

  bone(name: string): number {
    const i = this.rig.index(name);
    if (i < 0) throw new Error(`No bone "${name}"`);
    return i;
  }

  /** A joint in model space (m). */
  at(name: string): [number, number, number] {
    const i = this.bone(name) * 3;
    return [this.model.t[i], this.model.t[i + 1], this.model.t[i + 2]];
  }

  /** A bone's rotation in model space. */
  quat(name: string): readonly [number, number, number, number] {
    const i = this.bone(name) * 4;
    const { r } = this.model;
    return [r[i], r[i + 1], r[i + 2], r[i + 3]];
  }

  local(name: string): readonly [number, number, number, number] {
    const i = this.bone(name) * 4;
    const { r } = this.pose;
    return [r[i], r[i + 1], r[i + 2], r[i + 3]];
  }

  /** Sets a bone's rotation in its parent; `solve` afterwards. */
  setLocal(name: string, q: readonly [number, number, number, number]): void {
    this.pose.r.set(q, this.bone(name) * 4);
  }

  /** Moves the hips in model space (m). */
  moveHips(d: readonly [number, number, number]): void {
    const { root, pelvis } = this.rig.role;
    const r = this.model.r;
    const o = root * 4;
    const v = [0, 0, 0];
    rotate(v, 0, [-r[o], -r[o + 1], -r[o + 2], r[o + 3]], 0, d[0], d[1], d[2]);
    const size = this.shaped ? this.body.scale * this.body.pelvis : 1;
    for (let k = 0; k < 3; k++) this.pose.t[pelvis * 3 + k] += v[k] / size;
    this.solve();
  }

  /** Lays a turn in model space onto a bone and all that hangs on it. */
  turnModel(name: string, q: readonly [number, number, number, number]): void {
    const i = this.bone(name);
    const p = this.rig.parent[i];
    const { r } = this.model;
    const at = i * 4;
    const m = [0, 0, 0, 1];
    quatMul(m, 0, q as unknown as number[], 0, r, at);
    if (this.turns?.on[i] === 1) {
      const t = this.turns.q;
      quatMul(m, 0, [-t[at], -t[at + 1], -t[at + 2], t[at + 3]], 0, m, 0);
    }
    if (p >= 0) quatMul(m, 0, [-r[p * 4], -r[p * 4 + 1], -r[p * 4 + 2], r[p * 4 + 3]], 0, m, 0);
    quatNormalize(m, 0);
    this.pose.r.set(m, at);
    this.solve();
  }
}

/** A clip's pose at a share of its length, 0 to 1, into a body. */
export function sampleDense(clip: DenseClip, share: number, rig: Rig, out: Body): Body {
  const at = Math.min(1, Math.max(0, share)) * (clip.frames - 1);
  const f = Math.min(clip.frames - 2, Math.floor(at));
  const u = at - f;
  const n = rig.count * 4;
  for (let i = 0; i < n; i += 4) {
    const a = f * n + i;
    const b = a + n;
    let d = 0;
    for (let k = 0; k < 4; k++) d += clip.r[a + k] * clip.r[b + k];
    for (let k = 0; k < 4; k++)
      out.pose.r[i + k] = clip.r[a + k] * (1 - u) + clip.r[b + k] * (d < 0 ? -u : u);
    quatNormalize(out.pose.r, i);
  }
  const { root, pelvis } = rig.role;
  for (let k = 0; k < 3; k++) {
    const mixed = (v: Float64Array) => v[f * 3 + k] * (1 - u) + v[f * 3 + 3 + k] * u;
    out.pose.t[root * 3 + k] = mixed(clip.root);
    out.pose.t[pelvis * 3 + k] = mixed(clip.pelvis);
  }
  return out.solve();
}
