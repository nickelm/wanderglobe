/**
 * Lays capes on hanging arms (P-051). The bind pose holds the arms level, and what is wrapped
 * over the shoulders there tears where the arms go down. So a cape is made over the body with its
 * arms hanging, takes the weights of the skin it lies on, evened out, and is taken back to the
 * bind pose by the inverse of what those weights would do to it.
 */
import {
  createModelPose,
  createModelTurns,
  createPose,
  createProportions,
  forwardKinematics,
  modelMatrices,
  skinningPalette,
} from '../../src/game/animation';
import type { Rig } from '../../src/game/animation';
import { skinMesh, vertexCount, weld } from './skinMesh';
import type { MeshData } from './skinMesh';

/** How far down the arms hang while a cape is laid on (rad): between a walk and a raised arm. */
const DOWN = (62 * Math.PI) / 180;
/** Rounds the weights are evened out in, over the cape's own edges. */
const ROUNDS = 10;

/** Each bone's matrix with the arms down. */
export function armsDown(rig: Rig): Float32Array {
  const turns = createModelTurns(rig);
  for (const [bone, sign] of [
    ['upperarm_l', -1],
    ['upperarm_r', 1],
  ] as const) {
    const i = rig.index(bone);
    turns.on[i] = 1;
    turns.q.set([0, 0, sign * Math.sin(DOWN / 2), Math.cos(DOWN / 2)], i * 4);
  }
  const model = createModelPose(rig);
  const body = createProportions(rig);
  forwardKinematics(rig, createPose(rig), body, model, turns);
  const matrices = new Float32Array(rig.count * 16);
  modelMatrices(model, body, matrices);
  const palette = new Float32Array(rig.count * 16);
  skinningPalette(rig, matrices, palette);
  return palette;
}

export const hang = (m: MeshData, palette: ArrayLike<number>): MeshData => skinMesh(m, palette);

/** Evens a mesh's weights out over its edges; places that share a point stay together. */
export function evenWeights(m: MeshData, bones: number, rounds = ROUNDS): MeshData {
  const { id, count } = weld(m.position);
  const near = Array.from({ length: count }, () => new Set<number>());
  for (let t = 0; t < m.index.length; t += 3)
    for (let c = 0; c < 3; c++) {
      const [a, b] = [id[m.index[t + c]], id[m.index[t + ((c + 1) % 3)]]];
      if (a === b) continue;
      near[a].add(b);
      near[b].add(a);
    }
  let w = new Float64Array(count * bones);
  for (let i = 0; i < vertexCount(m); i++) {
    const row = id[i] * bones;
    w.fill(0, row, row + bones);
    for (let k = 0; k < 4; k++) w[row + m.joints[i * 4 + k]] += m.weights[i * 4 + k];
  }
  for (let round = 0; round < rounds; round++) {
    const next = w.slice();
    near.forEach((list, a) => {
      if (list.size === 0) return;
      for (let b = 0; b < bones; b++) {
        let sum = 0;
        for (const o of list) sum += w[o * bones + b];
        next[a * bones + b] = 0.5 * w[a * bones + b] + (0.5 * sum) / list.size;
      }
    });
    w = next;
  }
  const joints = new Uint8Array(m.joints.length);
  const weights = new Float32Array(m.weights.length);
  for (let i = 0; i < vertexCount(m); i++) {
    const row = w.subarray(id[i] * bones, (id[i] + 1) * bones);
    const top = Array.from(row, (v, b) => [b, v] as const)
      .filter(([, v]) => v > 1e-3)
      .sort((a, b) => b[1] - a[1] || a[0] - b[0])
      .slice(0, 4);
    const total = top.reduce((s, [, v]) => s + v, 0);
    top.forEach(([b, v], k) => {
      joints[i * 4 + k] = b;
      weights[i * 4 + k] = v / total;
    });
  }
  return { ...m, joints, weights };
}

/** The mesh that `hang` would bring to where this one is. */
export function unhang(m: MeshData, palette: ArrayLike<number>): MeshData {
  const n = vertexCount(m);
  const out: MeshData = {
    ...m,
    position: new Float32Array(n * 3),
    normal: new Float32Array(n * 3),
    ...(m.buildPosition && {
      buildPosition: new Float32Array(n * 3),
      buildNormal: new Float32Array(n * 3),
    }),
  };
  const a = new Float64Array(16);
  for (let i = 0; i < n; i++) {
    a.fill(0);
    for (let k = 0; k < 4; k++)
      for (let c = 0; c < 16; c++)
        a[c] += m.weights[i * 4 + k] * palette[m.joints[i * 4 + k] * 16 + c];
    const back = inverse(a);
    const turn = (v: readonly number[]) =>
      [0, 1, 2].map((r) => back[r] * v[0] + back[r + 3] * v[1] + back[r + 6] * v[2]);
    const unit = (v: readonly number[]) => {
      const l = Math.hypot(...v) || 1;
      return v.map((x) => x / l);
    };
    const three = (list: ArrayLike<number>) => [0, 1, 2].map((k) => list[i * 3 + k]);
    out.position.set(turn(three(m.position).map((v, k) => v - a[12 + k])), i * 3);
    const normal = unit(turn(three(m.normal)));
    out.normal.set(normal, i * 3);
    if (!m.buildPosition || !m.buildNormal) continue;
    out.buildPosition!.set(turn(three(m.buildPosition)), i * 3);
    const more = three(m.buildNormal);
    const heavy = unit(turn(three(m.normal).map((v, k) => v + more[k])));
    out.buildNormal!.set(
      heavy.map((v, k) => v - normal[k]),
      i * 3,
    );
  }
  return out;
}

/** The inverse of the turning part of a matrix, 9 numbers by columns. */
function inverse(a: ArrayLike<number>): number[] {
  const [x, y, z] = [0, 4, 8].map((c) => [a[c], a[c + 1], a[c + 2]]);
  const cross = (p: readonly number[], q: readonly number[]) => [
    p[1] * q[2] - p[2] * q[1],
    p[2] * q[0] - p[0] * q[2],
    p[0] * q[1] - p[1] * q[0],
  ];
  const rows = [cross(y, z), cross(z, x), cross(x, y)];
  const det = x[0] * rows[0][0] + x[1] * rows[0][1] + x[2] * rows[0][2];
  return [0, 1, 2].flatMap((c) => rows.map((r) => r[c] / det));
}
