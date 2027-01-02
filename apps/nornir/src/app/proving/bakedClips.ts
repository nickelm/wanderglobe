/**
 * The motions of an animal, worked out once (WP-3.42). Every clip is played through on the model's bones
 * the first time it is asked for, and the bones' matrices are kept for each thirtieth of a second. A figure
 * then poses itself by looking up two moments and blending them: it has no bones and no mixer of its own,
 * and a hundred animals cost about what three did.
 *
 * Matrices are blended number by number. Between two moments so close, and over a fade of a quarter of a
 * second, that bends nothing one can see.
 */
import { AnimationMixer, Matrix4 } from 'three/webgpu';
import type { AnimationClip, Object3D } from 'three/webgpu';
import type { AnimalBones } from './animalBody';

/** Moments kept of a second. */
export const MOMENTS = 30;

export interface BakedClip {
  name: string;
  /** s. */
  duration: number;
  /** One moment more than `steps`: the last is the clip's end. */
  steps: number;
  /** 16 numbers to a bone, bone by bone, moment by moment. */
  data: Float32Array;
}

export class BakedClips {
  /** Numbers to a moment. */
  readonly size: number;
  private readonly baked = new Map<string, BakedClip>();
  private readonly mixer: AnimationMixer;

  constructor(
    private readonly scene: Object3D,
    private readonly rig: AnimalBones,
    private readonly clips: readonly AnimationClip[],
  ) {
    this.size = rig.bones.length * 16;
    this.mixer = new AnimationMixer(scene);
  }

  get(name: string): BakedClip {
    let b = this.baked.get(name);
    if (!b) this.baked.set(name, (b = this.bake(name)));
    return b;
  }

  private bake(name: string): BakedClip {
    const clip = this.clips.find((c) => c.name === name);
    if (!clip) throw new Error(`The animal has no clip ${name}`);
    const { mixer, scene, rig, size } = this;
    const steps = Math.max(1, Math.round(clip.duration * MOMENTS));
    const data = new Float32Array((steps + 1) * size);
    const m = new Matrix4();
    mixer.stopAllAction();
    const action = mixer.clipAction(clip).reset().play();
    for (let k = 0; k <= steps; k++) {
      // Just short of the end, where a clip that goes round would be at its start again.
      action.time = Math.min((k / steps) * clip.duration, clip.duration - 1e-5);
      mixer.update(0);
      scene.updateMatrixWorld(true);
      rig.bones.forEach((bone, i) =>
        m.multiplyMatrices(bone.matrixWorld, rig.inverses[i]!).toArray(data, k * size + 16 * i),
      );
    }
    action.stop();
    return { name, duration: clip.duration, steps, data };
  }
}

/** One clip as it plays. */
export interface Played {
  clip: BakedClip;
  /** s into it, and how fast it goes. */
  at: number;
  pace: number;
  /** Goes round; otherwise it holds its last moment. */
  round: boolean;
  weight: number;
  /** How fast its weight changes (1/s). */
  fade: number;
}

/** What a figure plays: clips that fade into each other, and the pose they make. */
export class Player {
  private playing: Played[] = [];

  /** Plays a clip from its start, over `fade` seconds in place of the others. */
  play(clip: BakedClip, { pace = 1, round = true, fade = 0.25 } = {}): Played {
    for (const p of this.playing) p.fade = fade > 0 ? -1 / fade : -Infinity;
    const first = fade <= 0 || this.playing.length === 0;
    const p = { clip, at: 0, pace, round, weight: first ? 1 : 0, fade: first ? 0 : 1 / fade };
    if (first) this.playing = [];
    this.playing.push(p);
    return p;
  }

  step(dt: number): void {
    for (const p of this.playing) {
      p.at += dt * p.pace;
      p.weight = Math.min(1, p.weight + p.fade * dt);
      const { duration } = p.clip;
      p.at = p.round ? p.at - duration * Math.floor(p.at / duration) : Math.min(p.at, duration);
    }
    const last = this.playing.at(-1);
    this.playing = this.playing.filter((p) => p === last || p.weight > 0);
  }

  /** Writes the pose; `rough`, the nearest moment of the heaviest clip alone. */
  pose(to: Float32Array, rough = false): void {
    const last = this.playing.at(-1);
    if (!last) return;
    if (rough) {
      const { data, steps } = last.clip;
      const k = Math.round((last.at / last.clip.duration) * steps) * to.length;
      return to.set(data.subarray(k, k + to.length));
    }
    let sum = 0;
    for (const p of this.playing) sum += p.weight;
    let first = true;
    for (const { clip, at, weight } of this.playing) {
      const share = sum > 0 ? weight / sum : 1;
      if (share <= 0) continue;
      const s = (at / clip.duration) * clip.steps;
      const k = Math.min(clip.steps - 1, Math.floor(s));
      const b = (s - k) * share;
      const a = share - b;
      const [i, j] = [k * to.length, (k + 1) * to.length];
      const { data } = clip;
      if (first) for (let n = 0; n < to.length; n++) to[n] = a * data[i + n]! + b * data[j + n]!;
      else for (let n = 0; n < to.length; n++) to[n]! += a * data[i + n]! + b * data[j + n]!;
      first = false;
    }
  }
}
