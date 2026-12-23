/**
 * The pose a people's own body is modeled in (P-051): the bind pose under the people's mean
 * proportions, so meters are its real ones. What is made there goes back into the plain bind
 * pose through its bones; the game's skinning then brings it out exactly as it was made.
 */
import {
  createModelPose,
  createPose,
  createProportions,
  forwardKinematics,
  modelMatrices,
  skinningPalette,
} from '../../../src/game/animation';
import type { Rig } from '../../../src/game/animation';
import { defaultAppearance, toBoneProportions } from '../../../src/game/character/appearance';
import { rigProportions } from '../../../src/game/character/assembly';
import type { People } from '../../../src/game/character/peoples';
import type { MeshData } from '../skinMesh';

export interface Stand {
  rig: Rig;
  /** Each bone's joint (m). */
  joint: (bone: string) => [number, number, number];
  /** Bind pose to this one, a matrix a bone. */
  palette: Float32Array;
}

export function standOf(rig: Rig, people: People): Stand {
  const body = createProportions(rig, {
    bones: rigProportions(toBoneProportions(defaultAppearance(people), people)),
  });
  const model = createModelPose(rig);
  forwardKinematics(rig, createPose(rig), body, model);
  const matrices = new Float32Array(rig.count * 16);
  modelMatrices(model, body, matrices);
  const palette = new Float32Array(rig.count * 16);
  skinningPalette(rig, matrices, palette);
  const joint = (bone: string): [number, number, number] => {
    const i = rig.index(bone) * 3;
    return [model.t[i], model.t[i + 1], model.t[i + 2]];
  };
  return { rig, joint, palette };
}

/** The mean matrix of a vertex's bones. */
function blend(
  m: Float32Array,
  joints: ArrayLike<number>,
  w: ArrayLike<number>,
  i: number,
): number[] {
  const out = new Array<number>(16).fill(0);
  for (let b = i * 4; b < i * 4 + 4; b++)
    if (w[b] > 0) for (let k = 0; k < 16; k++) out[k] += w[b] * m[joints[b] * 16 + k];
  return out;
}

/** The inverse of a column-major affine matrix. */
function inverse(m: readonly number[]): number[] {
  const [a, b, c, , d, e, f, , g, h, i] = m;
  const det = a * (e * i - f * h) - d * (b * i - c * h) + g * (b * f - c * e);
  const r = [
    (e * i - f * h) / det,
    (c * h - b * i) / det,
    (b * f - c * e) / det,
    0,
    (f * g - d * i) / det,
    (a * i - c * g) / det,
    (c * d - a * f) / det,
    0,
    (d * h - e * g) / det,
    (b * g - a * h) / det,
    (a * e - b * d) / det,
    0,
  ];
  const t = [0, 1, 2].map((k) => -(r[k] * m[12] + r[4 + k] * m[13] + r[8 + k] * m[14]));
  return [...r, ...t, 1];
}

/** Moves a mesh by `to`, or out of `from`, or both: from one stand into another or the bind pose. */
export function restand(m: MeshData, from: Stand | null, to: Stand | null): MeshData {
  const position = new Float32Array(m.position.length);
  const normal = new Float32Array(m.normal.length);
  for (let i = 0; i < position.length / 3; i++) {
    let p = [...m.position.subarray(i * 3, i * 3 + 3)];
    let n = [...m.normal.subarray(i * 3, i * 3 + 3)];
    const steps = [
      from && inverse(blend(from.palette, m.joints, m.weights, i)),
      to && blend(to.palette, m.joints, m.weights, i),
    ];
    for (const a of steps) {
      if (!a) continue;
      p = [0, 1, 2].map((k) => a[k] * p[0] + a[4 + k] * p[1] + a[8 + k] * p[2] + a[12 + k]);
      // As the shader turns a normal: by the matrix itself.
      n = [0, 1, 2].map((k) => a[k] * n[0] + a[4 + k] * n[1] + a[8 + k] * n[2]);
    }
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    position.set(p, i * 3);
    normal.set(
      n.map((v) => v / l),
      i * 3,
    );
  }
  return { ...m, position, normal };
}
