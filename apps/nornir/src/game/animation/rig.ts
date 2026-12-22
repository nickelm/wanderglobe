/**
 * The skeleton as the pose core sees it (P-051, section 3): bones in flat arrays, parents before
 * children, and a map from what a bone is (`BoneRole`) to its index. The names that carry a role
 * are data (`DEFAULT_BONE_NAMES`), so another skeleton needs another table and no code.
 *
 * Space: glTF model space, +y up, +z forward, +x the character's left, meters. A bone's own axes
 * are never assumed: whatever the procedural layers turn, they turn in model space.
 */
import { quatMul, quatNormalize, rotate } from './math';

const SIDES = ['L', 'R'] as const;
const LIMB_ROLES = [
  'clavicle',
  'upperArm',
  'lowerArm',
  'hand',
  'thigh',
  'calf',
  'foot',
  'ball',
] as const;
const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const;
const JOINTS = [1, 2, 3] as const;

export type Side = (typeof SIDES)[number];
export type AxialRole = 'root' | 'pelvis' | 'spine1' | 'spine2' | 'spine3' | 'neck' | 'head';
export type LimbRole = `${(typeof LIMB_ROLES)[number]}${Side}`;
export type FingerRole = `${(typeof FINGERS)[number]}${(typeof JOINTS)[number]}${Side}`;
/** What a bone is, whatever its name. */
export type BoneRole = AxialRole | LimbRole | FingerRole;

/** The roles a humanoid must have; the fingers are optional. */
export const REQUIRED_ROLES: readonly BoneRole[] = [
  'root',
  'pelvis',
  'spine1',
  'spine2',
  'spine3',
  'neck',
  'head',
  ...SIDES.flatMap((s) => LIMB_ROLES.map((r): BoneRole => `${r}${s}`)),
];

export const FINGER_ROLES: readonly BoneRole[] = SIDES.flatMap((s) =>
  FINGERS.flatMap((f) => JOINTS.map((j): BoneRole => `${f}${j}${s}`)),
);

/** The names a role may have, the first found taken; case, spaces and punctuation are ignored. */
export type BoneNameTable = Partial<Record<BoneRole, readonly string[]>>;

/** Unreal-like names first (the universal rig's), then common aliases. */
export const DEFAULT_BONE_NAMES: BoneNameTable = (() => {
  const t: Partial<Record<BoneRole, string[]>> = {
    root: ['root', 'armature_root', 'master'],
    pelvis: ['pelvis', 'hips', 'hip'],
    spine1: ['spine_01', 'spine_1', 'spine'],
    spine2: ['spine_02', 'spine_2', 'chest'],
    spine3: ['spine_03', 'spine_3', 'upper_chest', 'upperchest'],
    neck: ['neck_01', 'neck_1', 'neck'],
    head: ['head'],
  };
  const limbs: Record<(typeof LIMB_ROLES)[number], string[]> = {
    clavicle: ['clavicle', 'shoulder'],
    upperArm: ['upperarm', 'upper_arm', 'arm'],
    lowerArm: ['lowerarm', 'lower_arm', 'forearm'],
    hand: ['hand', 'wrist'],
    thigh: ['thigh', 'upperleg', 'upper_leg', 'upleg'],
    calf: ['calf', 'lowerleg', 'lower_leg', 'shin', 'leg'],
    foot: ['foot', 'ankle'],
    ball: ['ball', 'toe', 'toes', 'toebase'],
  };
  for (const s of SIDES) {
    const word = s === 'L' ? 'left' : 'right';
    const both = (n: string) => [`${n}_${s}`, `${word}_${n}`, `${n}_${word}`];
    for (const r of LIMB_ROLES) t[`${r}${s}`] = limbs[r].flatMap(both);
    for (const f of FINGERS)
      for (const j of JOINTS)
        t[`${f}${j}${s}`] = [`${f}_0${j}_${s}`, `${f}_${j}_${s}`, `${word}_hand_${f}_${j}`];
  }
  return t;
})();

/** A skeleton as a loader reads it. */
export interface RigData {
  names: readonly string[];
  /** Index of each bone's parent, −1 for none; parents come before their children. */
  parent: ArrayLike<number>;
  /** Rest pose, local to the parent: 3, 4 (x, y, z, w) and 3 numbers a bone. */
  restT: ArrayLike<number>;
  restR: ArrayLike<number>;
  /** 1 where left out. */
  restS?: ArrayLike<number>;
  /** 16 a bone, column-major; the inverse of the rest pose where left out. */
  inverseBind?: ArrayLike<number>;
}

export interface RigLeg {
  thigh: number;
  calf: number;
  foot: number;
  ball: number;
  /** The bones under the thigh, itself left out, parents first. */
  below: Int16Array;
}

export interface Rig {
  readonly count: number;
  readonly names: readonly string[];
  readonly parent: Int16Array;
  readonly restT: Float32Array;
  readonly restR: Float32Array;
  readonly restS: Float32Array;
  readonly inverseBind: Float32Array;
  /** The bone of each role, −1 where the rig has none (fingers only). */
  readonly role: Readonly<Record<BoneRole, number>>;
  /** Each bone's role, or null. */
  readonly roleOf: readonly (BoneRole | null)[];
  /** The rest pose in model space: positions and rotations. */
  readonly restModelT: Float32Array;
  readonly restModelR: Float32Array;
  readonly legs: { readonly L: RigLeg; readonly R: RigLeg };
  /** The index of a bone by its name, −1 where there is none. */
  index(name: string): number;
}

const plain = (n: string) =>
  n
    .toLowerCase()
    .replace(/^.*:/, '')
    .replace(/[^a-z0-9]/g, '');

/**
 * Builds the rig. Throws with the missing roles and the names it saw where the table does not
 * cover the skeleton, and where a child comes before its parent (`orderBones` sorts them).
 */
export function createRig(data: RigData, table: BoneNameTable = DEFAULT_BONE_NAMES): Rig {
  const n = data.names.length;
  const parent = Int16Array.from(data.parent);
  if (parent.length !== n || data.restT.length !== n * 3 || data.restR.length !== n * 4)
    throw new Error(`Rig: the arrays do not hold ${n} bones`);
  for (let i = 0; i < n; i++)
    if (parent[i] >= i)
      throw new Error(
        `Rig: bone "${data.names[i]}" comes before its parent "${data.names[parent[i]]}"; use orderBones`,
      );
  const byName = new Map(data.names.map((name, i) => [name, i]));
  const byPlain = new Map<string, number>();
  data.names.forEach((name, i) => {
    if (!byPlain.has(plain(name))) byPlain.set(plain(name), i);
  });
  const role = {} as Record<BoneRole, number>;
  const roleOf: (BoneRole | null)[] = Array.from({ length: n }, () => null);
  const missing: string[] = [];
  const find = (r: BoneRole, required: boolean) => {
    const names = table[r] ?? [];
    role[r] = -1;
    for (const name of names) {
      const i = byPlain.get(plain(name));
      if (i === undefined || roleOf[i] !== null) continue;
      role[r] = i;
      roleOf[i] = r;
      return;
    }
    if (required) missing.push(`${r} (${names.slice(0, 3).join(', ') || 'no name in the table'})`);
  };
  for (const r of REQUIRED_ROLES) find(r, true);
  for (const r of FINGER_ROLES) find(r, false);
  if (missing.length > 0)
    throw new Error(
      `Rig: no bone for ${missing.length} role(s): ${missing.join('; ')}. The skeleton has: ${data.names.join(', ')}`,
    );

  const restT = Float32Array.from(data.restT);
  const restR = Float32Array.from(data.restR);
  for (let i = 0; i < n; i++) quatNormalize(restR, i * 4);
  const restS = data.restS ? Float32Array.from(data.restS) : new Float32Array(n * 3).fill(1);
  const restModelT = new Float32Array(n * 3);
  const restModelR = new Float32Array(n * 4);
  const scale = new Float32Array(n * 3);
  const v = new Float32Array(3);
  for (let i = 0; i < n; i++) {
    const p = parent[i];
    for (let k = 0; k < 3; k++)
      scale[i * 3 + k] = (p < 0 ? 1 : scale[p * 3 + k]) * restS[i * 3 + k];
    if (p < 0) {
      restModelT.set(restT.subarray(i * 3, i * 3 + 3), i * 3);
      restModelR.set(restR.subarray(i * 4, i * 4 + 4), i * 4);
      continue;
    }
    quatMul(restModelR, i * 4, restModelR, p * 4, restR, i * 4);
    rotate(
      v,
      0,
      restModelR,
      p * 4,
      restT[i * 3] * scale[p * 3],
      restT[i * 3 + 1] * scale[p * 3 + 1],
      restT[i * 3 + 2] * scale[p * 3 + 2],
    );
    for (let k = 0; k < 3; k++) restModelT[i * 3 + k] = restModelT[p * 3 + k] + v[k];
  }
  const inverseBind = data.inverseBind
    ? Float32Array.from(data.inverseBind)
    : inverseOf(restModelT, restModelR, scale, n);
  if (inverseBind.length !== n * 16) throw new Error('Rig: inverseBind does not hold 16 a bone');

  const leg = (s: Side): RigLeg => {
    const thigh = role[`thigh${s}`];
    const under = new Set([thigh]);
    const below: number[] = [];
    for (let i = thigh + 1; i < n; i++)
      if (under.has(parent[i])) {
        under.add(i);
        below.push(i);
      }
    const [calf, foot, ball] = [role[`calf${s}`], role[`foot${s}`], role[`ball${s}`]];
    if (parent[calf] !== thigh || parent[foot] !== calf || !under.has(ball))
      throw new Error(`Rig: the ${s} leg is not a chain of thigh, calf, foot and ball`);
    return { thigh, calf, foot, ball, below: Int16Array.from(below) };
  };
  return {
    count: n,
    names: [...data.names],
    parent,
    restT,
    restR,
    restS,
    inverseBind,
    role,
    roleOf,
    restModelT,
    restModelR,
    legs: { L: leg('L'), R: leg('R') },
    index: (name) => byName.get(name) ?? -1,
  };
}

/**
 * The bones sorted parents first, for a skin whose joints are not. `order[i]` is the old index of
 * new bone i; the skin's joint indices change by its inverse.
 */
export function orderBones(data: RigData): { data: RigData; order: Int16Array } {
  const n = data.names.length;
  const order: number[] = [];
  const at = new Int16Array(n).fill(-1);
  while (order.length < n) {
    const before = order.length;
    for (let i = 0; i < n; i++)
      if (at[i] < 0 && (data.parent[i] < 0 || at[data.parent[i]] >= 0)) {
        at[i] = order.length;
        order.push(i);
      }
    if (order.length === before) throw new Error('Rig: the bones hang on each other in a circle');
  }
  const pick = (a: ArrayLike<number>, size: number) =>
    order.flatMap((i) => Array.from({ length: size }, (_, k) => a[i * size + k]));
  return {
    order: Int16Array.from(order),
    data: {
      names: order.map((i) => data.names[i]),
      parent: order.map((i) => (data.parent[i] < 0 ? -1 : at[data.parent[i]])),
      restT: pick(data.restT, 3),
      restR: pick(data.restR, 4),
      restS: data.restS && pick(data.restS, 3),
      inverseBind: data.inverseBind && pick(data.inverseBind, 16),
    },
  };
}

/** The inverses of the rest pose's matrices T·R·S. */
function inverseOf(t: Float32Array, r: Float32Array, s: Float32Array, n: number): Float32Array {
  const out = new Float32Array(n * 16);
  const v = new Float32Array(3);
  const q = new Float32Array(4);
  for (let i = 0; i < n; i++) {
    q[0] = -r[i * 4];
    q[1] = -r[i * 4 + 1];
    q[2] = -r[i * 4 + 2];
    q[3] = r[i * 4 + 3];
    const put = (col: number, x: number, y: number, z: number, sign: number) => {
      rotate(v, 0, q, 0, x, y, z);
      for (let k = 0; k < 3; k++) out[i * 16 + col * 4 + k] = (sign * v[k]) / s[i * 3 + k];
    };
    put(0, 1, 0, 0, 1);
    put(1, 0, 1, 0, 1);
    put(2, 0, 0, 1, 1);
    put(3, t[i * 3], t[i * 3 + 1], t[i * 3 + 2], -1);
    out[i * 16 + 15] = 1;
  }
  return out;
}
