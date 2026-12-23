/**
 * Two hands on one haft on a body of any shape (P-051). A clip's turns put the left hand where it
 * lies on the body the clip was made for; longer arms and larger hands take it off the haft. So
 * the way from the right grip to the left is read on that body, laid out from the right hand
 * as the body has it, and the left arm is bent to it. The hands keep their turns.
 */
import { createTwoBoneResult, solveTwoBone } from './ik';
import { clamp, quatMul, smoothstep } from './math';
import { createModelPose, placeBone } from './pose';
import type { ModelPose, Pose, Proportions } from './pose';
import { REFIT_TUNING } from './refit';
import type { Rig } from './rig';
import { Spring } from './spring';

export class HaftHold {
  /** The arms from the shoulders on, parents first, and the left one below its elbow's parent. */
  private readonly arms: readonly number[];
  private readonly left: readonly number[];
  private readonly able: boolean;
  private readonly flat: ModelPose;
  private readonly weight = new Spring();
  private readonly solved = createTwoBoneResult();
  private readonly target = new Float32Array(3);
  private readonly pole = [0, 0, 1];

  constructor(
    readonly rig: Rig,
    readonly body: Proportions,
    /** The body the clips were made on (`ClipSet.body`). */
    private readonly plain: Proportions,
  ) {
    const r = rig.role;
    const under = (top: number): number[] => {
      const on = new Set([top]);
      for (let i = 0; i < rig.count; i++) if (on.has(rig.parent[i])) on.add(i);
      return [...on].sort((a, b) => a - b);
    };
    this.arms = [...under(r.clavicleL), ...under(r.clavicleR)];
    this.left = under(r.upperArmL);
    this.able = [r.middle1L, r.middle3L, r.middle1R, r.middle3R].every((i) => i >= 0);
    this.flat = createModelPose(rig);
  }

  /** Puts the left hand of `model`, the kinematics of `pose`, on the haft while `holds`. */
  solve(pose: Readonly<Pose>, model: ModelPose, holds: boolean, dt: number): void {
    const { rig, flat, solved, target } = this;
    const w = clamp(this.weight.to(holds && this.able ? 1 : 0, 0.05, dt), 0, 1);
    if (w < 1e-3 || !this.able) return;
    const r = rig.role;
    // Both arms on the clip's body, from the chest's turn as it is.
    const chest = rig.parent[r.clavicleL];
    for (let k = 0; k < 4; k++) flat.r[chest * 4 + k] = model.r[chest * 4 + k];
    for (let i = 0; i < this.arms.length; i++) placeBone(rig, pose, this.plain, flat, this.arms[i]);
    const larger = this.body.scale / this.plain.scale;
    let far = 0;
    for (let k = 0; k < 3; k++) {
      const d = grip(flat, r.middle1L, r.middle3L, k) - grip(flat, r.middle1R, r.middle3R, k);
      far += d * d;
      const right = grip(model, r.middle1R, r.middle3R, k);
      const own = grip(model, r.middle1L, r.middle3L, k) - model.t[r.handL * 3 + k];
      target[k] = right + d * larger - own;
    }
    const on =
      w *
      (1 -
        smoothstep(REFIT_TUNING.onHaft, REFIT_TUNING.offHaft, Math.sqrt(far) / this.plain.scale));
    if (on < 1e-3) return;
    const { t, r: q } = model;
    for (let k = 0; k < 3; k++) {
      const at = t[r.handL * 3 + k];
      target[k] = at + (target[k] - at) * on;
    }
    solveTwoBone(t, r.upperArmL, r.lowerArmL, r.handL, target, this.pole, solved);
    quatMul(q, r.upperArmL * 4, solved.upper, 0, q, r.upperArmL * 4);
    quatMul(q, r.lowerArmL * 4, solved.lower, 0, q, r.lowerArmL * 4);
    for (let k = 0; k < 3; k++) {
      t[r.lowerArmL * 3 + k] = solved.mid[k];
      const moved = solved.end[k] - t[r.handL * 3 + k];
      // The hand and its fingers go along as they are.
      for (let i = 0; i < this.left.length; i++) {
        const b = this.left[i];
        if (b !== r.upperArmL && b !== r.lowerArmL) t[b * 3 + k] += moved;
      }
    }
  }
}

/** The middle of a closed hand. */
const grip = (m: Readonly<ModelPose>, a: number, b: number, k: number): number =>
  (m.t[a * 3 + k] + m.t[b * 3 + k]) / 2;
