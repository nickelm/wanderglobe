/**
 * A people's carriage over a pose (P-051): a stoop, a lifted head, arms held off the body
 * (`People.posture`). It goes on the finished local pose, before the feet are solved and the
 * matrices are made, and allocates nothing.
 */
import type { BoneRole as RigRole, Pose, Rig } from '../animation';
import { quatMul } from '../animation/math';
import { RIG_ROLES } from './assembly';
import type { BoneRole, People } from './peoples';

/** A posture laid on a rig: a turn for each bone it names, in the character's own frame. */
export interface PostureLayer {
  /** x, y, z, w a bone; the identity where nothing turns. */
  readonly turns: Float32Array;
  readonly bones: readonly number[];
  /** The model rotations of the pose, and a scratch quaternion. */
  readonly model: Float32Array;
  readonly q: Float32Array;
}

/** XYZ Euler angles as a quaternion, the way three has them. */
function quat([x, y, z]: readonly number[]): [number, number, number, number] {
  const [c1, c2, c3] = [x, y, z].map((v) => Math.cos(v / 2));
  const [s1, s2, s3] = [x, y, z].map((v) => Math.sin(v / 2));
  return [
    s1 * c2 * c3 + c1 * s2 * s3,
    c1 * s2 * c3 - s1 * c2 * s3,
    c1 * c2 * s3 + s1 * s2 * c3,
    c1 * c2 * c3 - s1 * s2 * s3,
  ];
}

export function layPosture(rig: Rig, posture: People['posture']): PostureLayer {
  const turns = new Float32Array(rig.count * 4);
  for (let i = 3; i < turns.length; i += 4) turns[i] = 1;
  const bones: number[] = [];
  for (const [role, angles] of Object.entries(posture)) {
    const own = RIG_ROLES[role as BoneRole];
    const share = own[0].endsWith('L') ? 1 : 1 / own.length;
    for (const name of own as readonly RigRole[]) {
      const side = name.endsWith('R') ? -1 : 1;
      const bone = rig.role[name] as number;
      turns.set(
        quat([angles[0] * share, angles[1] * share * side, angles[2] * share * side]),
        bone * 4,
      );
      bones.push(bone);
    }
  }
  return { turns, bones, model: new Float32Array(rig.count * 4), q: new Float32Array(4) };
}

/** Turns the pose's bones by the posture, `share` of it (0 to 1: a sleeper lies as anyone does). */
export function addPosture(rig: Rig, layer: PostureLayer, pose: Pose, share = 1): void {
  if (layer.bones.length === 0 || share <= 0) return;
  const { turns, model, q } = layer;
  const { r } = pose;
  for (let b = 0; b < rig.count; b++) {
    const p = rig.parent[b];
    const i = b * 4;
    // The model rotation without the posture: a turn is in the character's frame, whatever the
    // pose, and those further up carry the bone along by themselves.
    if (p < 0) for (let k = 0; k < 4; k++) model[i + k] = r[i + k];
    else quatMul(model, i, model, p * 4, r, i);
    if (turns[i + 3] === 1 || p < 0) continue;
    // In the parent's axes: parent⁻¹ · turn · parent.
    q[0] = turns[i] * share;
    q[1] = turns[i + 1] * share;
    q[2] = turns[i + 2] * share;
    q[3] = 1 - (1 - turns[i + 3]) * share;
    const j = p * 4;
    quatMul(q, 0, q, 0, model, j);
    model[j] = -model[j];
    model[j + 1] = -model[j + 1];
    model[j + 2] = -model[j + 2];
    quatMul(q, 0, model, j, q, 0);
    model[j] = -model[j];
    model[j + 1] = -model[j + 1];
    model[j + 2] = -model[j + 2];
    const l = 1 / Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]);
    q[0] *= l;
    q[1] *= l;
    q[2] *= l;
    q[3] *= l;
    quatMul(r, i, q, 0, r, i);
  }
}
