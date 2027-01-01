/**
 * The pose core (P-051): kinematics against hand-computed values, blends, the limb solver and
 * its limits, clips read for their footfalls and speed, one phase from walk to run, blows that
 * land with the wind-up, feet that stay put on a slope, and the animator under random drives. The
 * skeleton and its clips are made here: a humanoid of 65 bones whose own axes are turned every
 * way, and gaits whose feet run on known paths.
 */
import { describe, expect, it } from 'vitest';
import {
  ACTION_TRANSITIONS,
  addAdditive,
  BASE_TRANSITIONS,
  blendMasked,
  blendPoses,
  buildClip,
  CharacterAnimator,
  CLIP_ROLES,
  ClipSet,
  CombatDrive,
  ControllerDrive,
  createDrive,
  createMask,
  createModelPose,
  createModelTurns,
  createPose,
  createProportions,
  createRig,
  createTwoBoneResult,
  describeReport,
  EMOTES,
  forwardKinematics,
  gatheredAt,
  guessImpact,
  IK_TUNING,
  Inertializer,
  LIFE_ACTIONS,
  Locomotion,
  LookAt,
  makeInPlace,
  measureFootSlide,
  modelMatrices,
  orderBones,
  sampleClip,
  skinningPalette,
  solveTwoBone,
  OFF_HANDS,
  WEAPON_CLASSES,
} from '../src/game/animation';
import type {
  ActionState,
  AnimClip,
  BaseState,
  ClipTable,
  DriveEvent,
  GroundProbe,
  KeyTrack,
  Rig,
  RigData,
} from '../src/game/animation';
import { quatAngle, quatAxis, quatMul, quatNormalize, rotate } from '../src/game/animation/math';

const DEG = Math.PI / 180;
const HIP = 0.92;
const ANKLE = 0.08;
/** How far a gait lowers the body so that its legs reach (m). */
const LOWER = 0.1;

// --- A skeleton and its clips ----------------------------------------------------------------

/** Joints in model space (m), the left side; the right is mirrored. */
function skeleton(): RigData {
  const joints: [name: string, parent: string | null, x: number, y: number, z: number][] = [
    ['root', null, 0, 0, 0],
    ['pelvis', 'root', 0, 0.95, 0],
    ['spine_01', 'pelvis', 0, 1.05, 0],
    ['spine_02', 'spine_01', 0, 1.18, 0],
    ['spine_03', 'spine_02', 0, 1.31, 0],
    ['neck_01', 'spine_03', 0, 1.5, 0],
    ['Head', 'neck_01', 0, 1.6, 0.02],
    ['head_leaf', 'Head', 0, 1.8, 0.02],
  ];
  for (const [s, m] of [
    ['l', 1],
    ['r', -1],
  ] as const) {
    joints.push(
      [`clavicle_${s}`, 'spine_03', 0.04 * m, 1.45, 0],
      [`upperarm_${s}`, `clavicle_${s}`, 0.18 * m, 1.45, 0],
      [`lowerarm_${s}`, `upperarm_${s}`, 0.45 * m, 1.45, -0.01],
      [`hand_${s}`, `lowerarm_${s}`, 0.7 * m, 1.45, 0],
    );
    for (const [f, z] of [
      ['thumb', 0.04],
      ['index', 0.03],
      ['middle', 0.01],
      ['ring', -0.01],
      ['pinky', -0.03],
    ] as const)
      for (let j = 1; j <= 4; j++) {
        const name = j < 4 ? `${f}_0${j}_${s}` : `${f}_04_leaf_${s}`;
        const from = j === 1 ? `hand_${s}` : `${f}_0${j - 1}_${s}`;
        joints.push([name, from, (0.75 + 0.03 * j) * m, 1.45, z]);
      }
    joints.push(
      [`thigh_${s}`, 'pelvis', 0.1 * m, HIP, 0],
      [`calf_${s}`, `thigh_${s}`, 0.1 * m, 0.5, 0.02],
      [`foot_${s}`, `calf_${s}`, 0.1 * m, ANKLE, 0],
      [`ball_${s}`, `foot_${s}`, 0.1 * m, 0.02, 0.13],
    );
  }
  // One leaf short of 65: the toes of the left foot.
  joints.push(['ball_leaf_l', 'ball_l', 0.1, 0.02, 0.2]);
  const names = joints.map((j) => j[0]);
  const parent = joints.map((j) => (j[1] === null ? -1 : names.indexOf(j[1])));
  // Every bone but the root gets axes of its own, so nothing can lean on what they are.
  const model = joints.map((_, i) => {
    const q = [Math.sin(i * 1.7), Math.cos(i * 2.3), Math.sin(i * 0.9 + 1), Math.cos(i * 0.4)];
    if (i === 0) return [0, 0, 0, 1];
    quatNormalize(q, 0);
    return q;
  });
  const restT: number[] = [];
  const restR: number[] = [];
  joints.forEach((j, i) => {
    const p = parent[i];
    if (p < 0) {
      restT.push(0, 0, 0);
      restR.push(0, 0, 0, 1);
      return;
    }
    const back = [-model[p][0], -model[p][1], -model[p][2], model[p][3]];
    const v = [0, 0, 0];
    rotate(v, 0, back, 0, j[2] - joints[p][2], j[3] - joints[p][3], j[4] - joints[p][4]);
    const q = [0, 0, 0, 1];
    quatMul(q, 0, back, 0, model[i], 0);
    restT.push(...v);
    restR.push(...q);
  });
  return { names, parent, restT, restR };
}

const rig: Rig = createRig(skeleton());
const flat = createProportions(rig);

/** Poses the rig by hand: legs to foot targets, other bones turned in model space. */
class Author {
  private readonly pose = createPose(rig);
  private readonly model = createModelPose(rig);
  private readonly turns = createModelTurns(rig);
  private readonly solved = createTwoBoneResult();
  constructor(drop = 0) {
    this.pose.t[1] = -drop;
  }
  /** Turns a bone about a model axis, on top of the rest pose. */
  turn(name: string, x: number, y: number, z: number, angle: number): this {
    const i = rig.index(name);
    this.turns.on[i] = 1;
    quatAxis(this.turns.q, i * 4, x, y, z, angle);
    return this;
  }
  /** Rotations local to the parents, with the ankles at (z, y) if given, the feet kept flat. */
  bake(feet?: { L: [number, number, number]; R: [number, number, number] }): Float32Array {
    const { model, turns, solved } = this;
    forwardKinematics(rig, this.pose, flat, model, turns);
    if (feet)
      for (const s of ['L', 'R'] as const) {
        const { thigh, calf, foot, ball } = rig.legs[s];
        const keep = rig.restModelR.slice(foot * 4, foot * 4 + 4);
        solveTwoBone(model.t, thigh, calf, foot, feet[s], [0, 0, 1], solved, true);
        quatMul(model.r, thigh * 4, solved.upper, 0, model.r, thigh * 4);
        quatMul(model.r, calf * 4, solved.lower, 0, model.r, calf * 4);
        model.r.set(keep, foot * 4);
        quatMul(model.r, ball * 4, model.r, foot * 4, rig.restR, ball * 4);
      }
    const local = new Float32Array(rig.count * 4);
    for (let i = 0; i < rig.count; i++) {
      const p = rig.parent[i];
      if (p < 0) {
        local.set(model.r.subarray(i * 4, i * 4 + 4), i * 4);
        continue;
      }
      const m = model.r;
      quatMul(local, i * 4, [-m[p * 4], -m[p * 4 + 1], -m[p * 4 + 2], m[p * 4 + 3]], 0, m, i * 4);
    }
    // Bones under what was solved follow their parents, as in the rest pose.
    for (let i = 0; i < rig.count; i++)
      if (/leaf/.test(rig.names[i])) local.set(rig.restR.subarray(i * 4, i * 4 + 4), i * 4);
    return local;
  }
}

/** A clip from a pose per frame at 30 a second. */
function authored(
  name: string,
  duration: number,
  loop: boolean,
  at: (u: number) => Float32Array,
  facts: { impact?: number; release?: number; drop?: (u: number) => number; travel?: number } = {},
): AnimClip {
  const frames = Math.round(duration * 30) + 1;
  const times = Array.from({ length: frames }, (_, f) => (f / (frames - 1)) * duration);
  const poses = times.map((t) => at(t / duration));
  const tracks: KeyTrack[] = rig.names.map((bone, i) => ({
    bone,
    path: 'rotation',
    times,
    values: poses.flatMap((p) => Array.from(p.subarray(i * 4, i * 4 + 4))),
  }));
  if (facts.drop || facts.travel)
    tracks.push({
      bone: 'root',
      path: 'translation',
      times,
      values: times.flatMap((t) => [
        0,
        -(facts.drop?.(t / duration) ?? 0),
        (facts.travel ?? 0) * (t / duration),
      ]),
    });
  return buildClip(rig, {
    name,
    duration,
    loop,
    tracks,
    impact: facts.impact,
    release: facts.release,
  });
}

/**
 * A gait: each foot stands for `stance` of the stride, going back at `speed`, and swings
 * forward on an arc. `down` is where in the clip the left foot comes down.
 */
function gait(
  name: string,
  speed: number,
  seconds: number,
  stance: number,
  opts: { angle?: number; down?: number; lift?: number; travel?: boolean } = {},
): AnimClip {
  const { angle = 0, down = 0, lift = 0.16 } = opts;
  const half = (speed * seconds * stance) / 2;
  const foot = (u: number, side: number): [number, number, number] => {
    const p = ((u % 1) + 1) % 1;
    let along: number;
    let y = ANKLE;
    if (p < stance) along = half - speed * seconds * p;
    else {
      const w = (p - stance) / (1 - stance);
      along = -half + 2 * half * (w * w * (3 - 2 * w));
      y += lift * Math.sin(Math.PI * w);
    }
    // Clockwise from forward is toward −x.
    return [0.1 * side - along * Math.sin(angle), y, along * Math.cos(angle)];
  };
  return authored(
    name,
    seconds,
    true,
    (u) => {
      const a = new Author(LOWER);
      const swing = Math.sin(2 * Math.PI * u) * 0.5;
      a.turn('upperarm_l', 1, 0, 0, swing).turn('upperarm_r', 1, 0, 0, -swing);
      return a.bake({ L: foot(u - down, 1), R: foot(u - down + 0.5, -1) });
    },
    opts.travel ? { travel: speed * seconds, drop: () => LOWER } : { drop: () => LOWER },
  );
}

const stand = (): { L: [number, number, number]; R: [number, number, number] } => ({
  L: [0.1, ANKLE, 0],
  R: [-0.1, ANKLE, 0],
});
const still = (name: string, loop: boolean, seconds: number, turn = 0): AnimClip =>
  authored(name, seconds, loop, () => new Author().turn('upperarm_r', 0, 0, 1, turn).bake(stand()));
/** A blow with the right arm, fastest at `impact`. */
const blow = (name: string, seconds: number, impact: number): AnimClip =>
  authored(
    name,
    seconds,
    false,
    (u) => {
      const x = (u * seconds - impact) / 0.08;
      return new Author()
        .turn('upperarm_r', 0, 1, 0, 1.6 / (1 + Math.exp(-x)))
        .turn('spine_02', 0, 1, 0, 0.4 / (1 + Math.exp(-x)))
        .bake(stand());
    },
    { impact },
  );

const WALK = 1.6;
const RUN = 4.5;
const walk = gait('walk', WALK, 1, 0.6, { down: 0.2 });
const run = gait('run', RUN, 0.66, 0.24, { down: 0.55 });
const idle = still('idle', true, 2);

const library: AnimClip[] = [
  idle,
  walk,
  run,
  gait('walkBack', 1.3, 1, 0.6, { angle: Math.PI, down: 0.4 }),
  still('ready', true, 1.5, -0.6),
  blow('slash', 0.9, 0.36),
  blow('stab', 0.7, 0.3),
  still('guard', false, 0.4, -1.2),
  authored('draw', 0.6, false, (u) => new Author().turn('upperarm_r', 1, 0, 0, u).bake(stand()), {
    release: 0.25,
  }),
  still('castStart', false, 0.3, 0.4),
  still('castLoop', true, 1, 0.8),
  blow('castRelease', 0.6, 0.2),
  authored('hit', 0.4, false, (u) =>
    new Author().turn('spine_01', 1, 0, 0, -0.4 * Math.sin(Math.PI * u)).bake(stand()),
  ),
  authored('jump', 0.3, false, (u) => new Author().turn('thigh_l', 1, 0, 0, -u).bake()),
  still('air', true, 0.8, 1),
  authored('land', 0.5, false, () => new Author().bake(stand())),
  authored('death', 1.2, false, (u) => new Author().turn('root', 1, 0, 0, -1.5 * u).bake()),
  still('sit', true, 2, -0.2),
  still('sitUp', false, 0.5, 0.2),
  still('sheathe', false, 0.6, 0.5),
  still('wave', false, 1, 2),
];
const table: ClipTable = {
  'locomotion.idle': 'idle',
  'locomotion.walk.forward': 'walk',
  'locomotion.walk.back': 'walkBack',
  'locomotion.run.forward': 'run',
  'jump.start': 'jump',
  'jump.loop': 'air',
  'jump.land': 'land',
  slide: 'sit',
  'ready.unarmed': 'ready',
  'ready.oneHanded': 'ready',
  'attack.unarmed.1': { clip: 'stab' },
  'attack.oneHanded.1': 'slash',
  'attack.oneHanded.2': { clip: 'stab', impact: 0.3 },
  'block.unarmed': 'guard',
  'draw.oneHanded': 'draw',
  'cast.start': 'castStart',
  'cast.loop': 'castLoop',
  'cast.release': 'castRelease',
  'hit.front': 'hit',
  death: 'death',
  'sit.loop': 'sit',
  'sit.up': 'sitUp',
  'sheathe.oneHanded': 'sheathe',
  'emote.wave': 'wave',
};
const clips = new ClipSet(rig, library, table);
const DT = 1 / 60;

const at = (a: Readonly<Float32Array>, i: number): [number, number, number] => [
  a[i * 3],
  a[i * 3 + 1],
  a[i * 3 + 2],
];
const apart = (a: readonly number[], b: readonly number[]) =>
  Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** A plane through the body's feet, rising by `rise` (m per m) along its forward axis. */
const slope =
  (rise: number): GroundProbe =>
  (_x, z, out) => {
    const n = Math.hypot(1, rise);
    out.height = z * rise;
    out.nx = 0;
    out.ny = 1 / n;
    out.nz = -rise / n;
    return true;
  };

// --- Tests -----------------------------------------------------------------------------------

describe('the rig', () => {
  it('finds the roles by name and has 65 bones', () => {
    expect(rig.count).toBe(65);
    expect(rig.names[rig.role.head]).toBe('Head');
    expect(rig.names[rig.role.thumb1L]).toBe('thumb_01_l');
    expect(rig.legs.L.below.length).toBe(4);
  });

  it('names the roles it misses', () => {
    const d = skeleton();
    const names = d.names.map((n) => (n === 'calf_l' ? 'mystery' : n));
    expect(() => createRig({ ...d, names })).toThrow(/calfL \(calf_L.*The skeleton has: root/s);
  });

  it('takes other names from a table, and sorts bones that come before their parents', () => {
    const d = skeleton();
    const back: RigData = {
      names: [...d.names].reverse(),
      parent: Array.from(d.parent, (p) => (p < 0 ? -1 : 64 - p)).reverse(),
      restT: d.names.flatMap((_, i) => Array.from(d.restT).slice((64 - i) * 3, (64 - i) * 3 + 3)),
      restR: d.names.flatMap((_, i) => Array.from(d.restR).slice((64 - i) * 4, (64 - i) * 4 + 4)),
    };
    expect(() => createRig(back)).toThrow(/orderBones/);
    const { data, order } = orderBones(back);
    const again = createRig(data);
    for (let i = 0; i < 65; i++) {
      expect(back.names[order[i]]).toBe(again.names[i]);
      expect(
        apart(at(again.restModelT, i), at(rig.restModelT, rig.index(again.names[i]))),
      ).toBeLessThan(1e-5);
    }
  });
});

describe('kinematics', () => {
  it('puts a bent chain where the hand computation has it', () => {
    // The left arm along +x, the elbow turned a quarter about +z: the forearm points up.
    const local = new Author().turn('lowerarm_l', 0, 0, 1, 90 * DEG).bake();
    const pose = createPose(rig);
    pose.r.set(local);
    const model = createModelPose(rig);
    forwardKinematics(rig, pose, flat, model);
    // Elbow (0.45, 1.45, −0.01), forearm (0.25, 0, 0.01) turned to (0, 0.25, 0.01).
    expect(apart(at(model.t, rig.role.handL), [0.45, 1.7, 0])).toBeLessThan(1e-5);
    expect(apart(at(model.t, rig.role.handR), [-0.7, 1.45, 0])).toBeLessThan(1e-5);
    // The skin's matrix carries a point 5 cm past the wrist at rest to 5 cm over it.
    const m = new Float32Array(65 * 16);
    const palette = new Float32Array(65 * 16);
    modelMatrices(model, flat, m);
    skinningPalette(rig, m, palette);
    const o = rig.role.handL * 16;
    const p = [0.75, 1.45, 0];
    const moved = [0, 1, 2].map(
      (k) =>
        palette[o + k] * p[0] +
        palette[o + 4 + k] * p[1] +
        palette[o + 8 + k] * p[2] +
        palette[o + 12 + k],
    );
    expect(apart(moved, [0.45, 1.75, 0])).toBeLessThan(1e-5);
  });

  it('gives identity matrices at rest', () => {
    const model = createModelPose(rig);
    forwardKinematics(rig, createPose(rig), flat, model);
    const m = new Float32Array(65 * 16);
    const palette = new Float32Array(65 * 16);
    modelMatrices(model, flat, m);
    skinningPalette(rig, m, palette);
    for (let i = 0; i < 65 * 16; i++) expect(palette[i]).toBeCloseTo((i % 16) % 5 === 0 ? 1 : 0, 4);
  });

  it('lengthens a bone, thickens another, and keeps the soles on the ground', () => {
    const long = createProportions(rig, {
      bones: {
        thighL: { length: 1.2 },
        thighR: { length: 1.2 },
        calfL: { length: 1.2 },
        calfR: { length: 1.2 },
        lowerArmL: { length: 1.4, thickness: 2 },
      },
    });
    const pose = createPose(rig);
    const model = createModelPose(rig);
    forwardKinematics(rig, pose, long, model);
    const d = apart(at(model.t, rig.role.handL), at(model.t, rig.role.lowerArmL));
    expect(d).toBeCloseTo(
      apart(at(rig.restModelT, rig.role.handL), at(rig.restModelT, rig.role.lowerArmL)) * 1.4,
      5,
    );
    expect(model.t[rig.role.footL * 3 + 1]).toBeCloseTo(ANKLE, 4);
    expect(model.t[rig.role.pelvis * 3 + 1]).toBeGreaterThan(1.09);
    // Thickness is the bone's own: the hand and the size handed on are as they were.
    expect(long.stretched[rig.role.handL]).toBe(0);
    expect(model.s[rig.role.handL * 3]).toBe(1);
    const big = createProportions(rig, { scale: 1.5 });
    forwardKinematics(rig, pose, big, model);
    expect(model.t[rig.role.head * 3 + 1]).toBeCloseTo(1.6 * 1.5, 4);
  });
});

describe('blending', () => {
  const a = createPose(rig);
  const b = createPose(rig);
  sampleClip(walk, rig, 0.3, a);
  sampleClip(run, rig, 0.1, b);
  const unit = (r: Float32Array) => {
    let worst = 0;
    for (let i = 0; i < r.length; i += 4)
      worst = Math.max(worst, Math.abs(Math.hypot(r[i], r[i + 1], r[i + 2], r[i + 3]) - 1));
    return worst;
  };

  it('normalizes by the weights, and takes the short way round', () => {
    const out = createPose(rig);
    blendPoses(out, [a, a], [3, 5]);
    for (let i = 0; i < out.r.length; i++) expect(out.r[i]).toBeCloseTo(a.r[i], 5);
    const negated = { ...b, r: b.r.map((v) => -v) };
    const same = createPose(rig);
    blendPoses(out, [a, b], [0.4, 0.6]);
    blendPoses(same, [a, negated], [0.4, 0.6]);
    expect(unit(out.r)).toBeLessThan(1e-6);
    for (let i = 0; i < out.r.length; i += 4)
      expect(quatAngle(out.r, i, same.r, i)).toBeLessThan(2e-3);
    blendPoses(out, [a, b], [0, 0]);
    expect(out.r).toEqual(a.r);
  });

  it('masks a layer to the upper body', () => {
    const mask = createMask(rig, { spine1: 1 });
    const out = createPose(rig);
    out.r.set(a.r);
    blendMasked(out, b, mask, 1);
    const { thighL, upperArmR } = rig.role;
    expect(quatAngle(out.r, thighL * 4, a.r, thighL * 4)).toBeLessThan(1e-3);
    expect(quatAngle(out.r, upperArmR * 4, b.r, upperArmR * 4)).toBeLessThan(1e-3);
    blendMasked(out, b, mask, 1, 1);
    expect(quatAngle(out.r, thighL * 4, b.r, thighL * 4)).toBeLessThan(1e-3);
  });

  it('adds a difference: reference plus the whole difference is the pose', () => {
    const out = createPose(rig);
    out.r.set(a.r);
    out.t.set(a.t);
    addAdditive(out, b, a, 1);
    for (let i = 0; i < out.r.length; i += 4)
      expect(quatAngle(out.r, i, b.r, i)).toBeLessThan(2e-3);
    for (let i = 0; i < out.t.length; i++) expect(out.t[i]).toBeCloseTo(b.t[i], 5);
  });
});

describe('the limb solver', () => {
  it('reaches what it can within a millimeter, and points the knee to the pole', () => {
    const out = createTwoBoneResult();
    const { thigh, calf, foot } = rig.legs.L;
    const model = createModelPose(rig);
    const hip = at(model.t, thigh);
    const l1 = apart(hip, at(model.t, calf));
    const l2 = apart(at(model.t, calf), at(model.t, foot));
    for (let k = 0; k < 500; k++) {
      const u = Math.sin(k * 12.9898) * 43758.5453;
      const v = Math.sin(k * 78.233) * 12543.123;
      const yaw = (u - Math.floor(u)) * 2 * Math.PI;
      const down = Math.acos((v - Math.floor(v)) * 1.6 - 0.8);
      const d = 0.25 + 0.55 * ((k % 50) / 50);
      const target = [
        hip[0] + d * Math.sin(down) * Math.sin(yaw),
        hip[1] + d * Math.cos(down),
        hip[2] + d * Math.sin(down) * Math.cos(yaw),
      ];
      solveTwoBone(model.t, thigh, calf, foot, target, [0, 0, 1], out, k % 2 === 0);
      expect(out.reached).toBe(true);
      // The turns laid onto the bones, not only the joints it reports, end at the target.
      const p = [0, 0, 0];
      const q = [0, 0, 0];
      rotate(
        p,
        0,
        out.upper,
        0,
        model.t[calf * 3] - hip[0],
        model.t[calf * 3 + 1] - hip[1],
        model.t[calf * 3 + 2] - hip[2],
      );
      rotate(
        q,
        0,
        out.lower,
        0,
        model.t[foot * 3] - model.t[calf * 3],
        model.t[foot * 3 + 1] - model.t[calf * 3 + 1],
        model.t[foot * 3 + 2] - model.t[calf * 3 + 2],
      );
      const end = [0, 1, 2].map((c) => hip[c] + p[c] + q[c]);
      expect(apart(end, target)).toBeLessThan(1e-3);
      expect(apart(end, Array.from(out.end))).toBeLessThan(1e-3);
      if (k % 2 === 0) {
        // The knee lies on the pole's side of the line from hip to ankle.
        const e = target.map((c, i) => (c - hip[i]) / d);
        expect(
          out.mid[2] - hip[2] - e[2] * (p[0] * e[0] + p[1] * e[1] + p[2] * e[2]),
        ).toBeGreaterThan(-1e-6);
      }
    }
    // Too far and too near: as far as the bend goes, and no farther.
    solveTwoBone(model.t, thigh, calf, foot, [hip[0], hip[1] - 5, hip[2]], [0, 0, 1], out);
    expect(out.reached).toBe(false);
    expect(apart(hip, Array.from(out.end))).toBeLessThanOrEqual(l1 + l2);
    solveTwoBone(model.t, thigh, calf, foot, [hip[0], hip[1] - 0.01, hip[2]], [0, 0, 1], out);
    const least = Math.sqrt(l1 * l1 + l2 * l2 + 2 * l1 * l2 * Math.cos(IK_TUNING.maxBend));
    expect(apart(hip, Array.from(out.end))).toBeCloseTo(least, 3);
  });

  it('turns the head as far as a neck goes, shared with the neck', () => {
    const look = new LookAt(rig);
    const turns = createModelTurns(rig);
    const facing = (x: number, y: number, z: number) => {
      for (let k = 0; k < 120; k++) look.update({ x, y, z }, 1, DT, turns);
      const model = createModelPose(rig);
      forwardKinematics(rig, createPose(rig), flat, model, turns);
      const q = [0, 0, 0, 1];
      const h = rig.role.head * 4;
      const r = rig.restModelR;
      quatMul(q, 0, model.r, h, [-r[h], -r[h + 1], -r[h + 2], r[h + 3]], 0);
      const f = [0, 0, 0];
      rotate(f, 0, q, 0, 0, 0, 1);
      return f;
    };
    const f = facing(1, 0.4, 2);
    expect(
      apart(
        f,
        [1, 0.4, 2].map((c) => c / Math.hypot(1, 0.4, 2)),
      ),
    ).toBeLessThan(1e-3);
    const side = facing(1, 0, -0.1);
    expect(Math.atan2(side[0], side[2])).toBeCloseTo(IK_TUNING.lookYaw, 3);
    expect(Math.asin(facing(0, 9, 1)[1])).toBeCloseTo(IK_TUNING.lookPitch, 3);
    expect(facing(0.1, 0, -1)[2]).toBeCloseTo(1, 4);
  });

  it('holds up a head that the clip bows', () => {
    const look = new LookAt(rig);
    const turns = createModelTurns(rig);
    const pose = createPose(rig);
    const model = createModelPose(rig);
    // The whole clip leans its spine forward by 25°.
    const s = rig.role.spine2 * 4;
    const lean = [0, 0, 0, 1];
    quatAxis(lean, 0, 1, 0, 0, 25 * DEG);
    const bowed = [0, 0, 0, 1];
    const rest = rig.restModelR;
    const p = rig.parent[rig.role.spine2] * 4;
    const up = [-rest[p], -rest[p + 1], -rest[p + 2], rest[p + 3]];
    quatMul(bowed, 0, up, 0, lean, 0);
    quatMul(bowed, 0, bowed, 0, rest, p);
    quatMul(pose.r, s, bowed, 0, pose.r, s);
    let clip = 0;
    for (let k = 0; k < 120; k++) {
      clip = look.bowed(model);
      look.update(null, 0, DT, turns, -0.8 * clip);
      forwardKinematics(rig, pose, flat, model, turns);
    }
    expect(clip).toBeCloseTo(-25 * DEG, 2);
    expect(look.bowed(model) + look.pitch.value).toBeCloseTo(-5 * DEG, 2);
  });
});

describe('clips', () => {
  it('finds the footfalls, the speed from the feet, and a small slide', () => {
    expect(walk.strides).toBe(1);
    expect(walk.leftDown).toBeCloseTo(0.2, 1);
    expect(walk.markers.footDownR[0]).toBeCloseTo(0.7, 1);
    expect(walk.speed.z).toBeCloseTo(WALK, 1);
    expect(run.speed.z).toBeCloseTo(RUN, 0);
    expect(measureFootSlide(walk, rig)).toBeLessThan(0.05);
    expect(measureFootSlide(walk, rig, WALK * 1.5)).toBeGreaterThan(0.3);
    const back = library.find((c) => c.name === 'walkBack')!;
    expect(back.speed.z).toBeCloseTo(-1.3, 1);
    expect(idle.speed).toEqual({ x: 0, z: 0 });
  });

  it('strips the root travel and keeps it as the speed', () => {
    // The same feet, with the root carried along: in the root's own space nothing changes.
    const c = gait('walkTravel', WALK, 1, 0.6, { travel: true });
    expect(c.speed.z).toBeCloseTo(WALK, 5);
    expect(Math.max(...Array.from(c.rootT).filter((_, i) => i % 3 === 2))).toBe(0);
    expect(c.rootT[1]).toBeCloseTo(-LOWER, 5);
    // Asked again there is nothing left to strip, and the speed stays.
    expect(makeInPlace(c, rig).speed.z).toBeCloseTo(WALK, 5);
  });

  it('guesses a blow from the hand', () => {
    expect(
      guessImpact(
        library.find((c) => c.name === 'slash')!,
        rig,
      ),
    ).toBeCloseTo(0.36, 1);
  });

  it('reports the roles that are borrowed and missing', () => {
    expect(clips.report.fallenBack).toContainEqual({
      role: 'attack.staff.3',
      to: 'attack.oneHanded.1',
    });
    expect(clips.report.absent).toContain('locomotion.sprint.forward');
    expect(clips.report.missing).toEqual([]);
    const bare = new ClipSet(rig, library, { 'locomotion.idle': 'idle', death: 'nowhere' });
    expect(bare.report.unknown).toEqual([{ role: 'death', clip: 'nowhere' }]);
    expect(bare.report.missing).toContain('attack.bow.1');
    expect(describeReport(bare.report)).toContain('missing: death');
    const known = new Set(CLIP_ROLES.map((r) => r.role));
    expect(known.size).toBe(CLIP_ROLES.length);
    for (const r of CLIP_ROLES) for (const f of r.fallbacks) expect(known.has(f)).toBe(true);
  });
});

describe('locomotion', () => {
  it('keeps the weights at one in every direction and at every speed', () => {
    const l = new Locomotion(clips.locomotion);
    for (let v = 0; v < 9; v += 0.25)
      for (let a = 0; a < 360; a += 11) {
        l.solve(v * Math.cos(a * DEG), v * Math.sin(a * DEG), a / 50);
        let sum = 0;
        for (let k = 0; k < l.count; k++) sum += l.entries[k].weight;
        expect(sum).toBeCloseTo(1, 6);
        expect(l.strideRate).toBeGreaterThanOrEqual(0);
      }
    // Backward at a run there is only the walk back, played faster.
    l.solve(-3, 0);
    expect(l.entries[0].clip.name).toBe('walkBack');
    expect(l.rate).toBeCloseTo(1.6, 5);
    // To the side there is only the way ahead, with the hips turned.
    l.solve(0, 1.6);
    expect(l.yaw).toBeCloseTo(Math.PI / 2, 5);
  });

  it('steps on the spot as it turns, with clips of its own or without', () => {
    const turnLeft = { ...walk, name: 'turnLeft' };
    for (const own of [undefined, turnLeft]) {
      const l = new Locomotion({ ...clips.locomotion, turnLeft: own, turnRight: undefined });
      l.solve(0, 0, -2);
      expect(l.moving).toBeGreaterThan(0.2);
      expect(l.strideRate).toBeGreaterThan(0);
      expect(l.entries[0].clip.name).toBe(own ? 'turnLeft' : walk.name);
      l.solve(0, 0, 0);
      expect(l.moving).toBe(0);
    }
  });

  it('strides as far as it moves, and never skips a footfall from walk to run', () => {
    const l = new Locomotion(clips.locomotion);
    const falls: string[] = [];
    let before = l.phase;
    for (let t = 0; t < 8; t += DT) {
      const v = 0.8 + (t / 8) * 5;
      l.solve(v, 0);
      l.advance(DT);
      expect(l.phase).toBeGreaterThan(before);
      expect(l.phase - before).toBeLessThan(0.1);
      before = l.phase;
      if (l.leftFootfall) falls.push('L');
      if (l.rightFootfall) falls.push('R');
      // On one phase, each clip has its left foot down at the same moment.
      for (let k = 0; k < l.count; k++) {
        const e = l.entries[k];
        if (e.clock === 'idle') continue;
        const since = (((l.timeOf(e) / e.clip.duration - e.clip.leftDown) % 1) + 1) % 1;
        const phase = l.phase - Math.floor(l.phase);
        expect(Math.min(Math.abs(since - phase), 1 - Math.abs(since - phase))).toBeLessThan(1e-6);
      }
    }
    expect(falls.length).toBeGreaterThan(18);
    falls.forEach((f, i) => expect(f).toBe(falls[0] === 'L' ? 'LR'[i % 2] : 'RL'[i % 2]));
    l.solve(WALK, 0);
    expect(l.strideRate).toBeCloseTo(WALK / walk.speed.z, 5);
  });
});

/** Runs an animator, checking that every change of state is legal and every matrix a number. */
class Actor {
  readonly drive = createDrive();
  readonly seen = new Set<string>();
  time = 0;
  constructor(readonly animator = new CharacterAnimator(clips)) {}
  step(dt = DT, ...events: DriveEvent[]): this {
    this.drive.events.push(...events);
    this.animator.update(this.drive, dt);
    this.time += dt;
    this.seen.add(this.animator.state.base).add(this.animator.state.action);
    return this;
  }
  run(seconds: number, each?: () => void): this {
    for (let k = 0; k < Math.round(seconds / DT); k++) {
      this.step();
      each?.();
    }
    return this;
  }
}

describe('the animator', () => {
  it('lands a blow when its wind-up ends, within a frame', () => {
    for (const windup of [0.05, 0.25, 0.35, 0.5, 1.5]) {
      const a = new Actor().run(0.5);
      a.drive.weaponClass = 'oneHanded';
      a.drive.drawn = true;
      a.step(DT, { type: 'attack', windup, variant: 1 });
      let t = 0;
      while (!a.animator.impact && t < 3) {
        a.step();
        t += DT;
      }
      expect(Math.abs(t - windup)).toBeLessThanOrEqual(DT + 1e-9);
      // The clip is at its marker then: the arm of the slash is halfway through.
      expect(Math.abs(a.animator.state.actionTime - 0.36)).toBeLessThan(DT * 3.01);
      a.run(1.2);
      expect(a.animator.state.action).toBe('none');
    }
  });

  it('gathers through a long wind-up and strikes at the clip’s own speed', () => {
    const marker = 0.36;
    for (const windup of [0.35, 0.5, 0.65, 1, 1.5]) {
      const a = new Actor().run(0.5);
      a.drive.weaponClass = 'oneHanded';
      a.drive.drawn = true;
      a.step(DT, { type: 'attack', windup, variant: 1 });
      const times: number[] = [a.animator.state.actionTime];
      while (!a.animator.impact) times.push(a.step().animator.state.actionTime);
      const rates = times.slice(1).map((t, i) => (t - times[i]) / DT);
      // Never backward, and never faster than recorded where the wind-up leaves the time.
      expect(Math.min(...rates)).toBeGreaterThanOrEqual(0);
      if (windup > marker) expect(Math.max(...rates)).toBeLessThan(1.001);
      const gathers = gatheredAt(a.animator.blow!, rig, marker);
      expect(gathers).toBeGreaterThan(0.05);
      expect(gathers).toBeLessThan(marker - 0.05);
      // Its first steps are as quick as they were recorded, and so is the whole of the stroke.
      expect(rates[0]).toBeGreaterThan(0.75);
      const stroke = rates.filter((_, i) => times[i] > gathers + 0.02);
      expect(stroke.length).toBeGreaterThan(3);
      for (const r of stroke) expect(r).toBeCloseTo(windup < marker ? marker / windup : 1, 1);
    }
  });

  it('starts a clip without a jump and ends up on it', () => {
    const a = new Actor().run(0.5);
    a.drive.velocity.forward = 3;
    a.run(1);
    const { model } = a.animator;
    const hand = rig.role.handR;
    let last = at(model.t, hand);
    let most = 0;
    for (let k = 0; k < 60; k++) {
      if (k === 10) a.drive.events.push({ type: 'block', on: true });
      a.step();
      most = Math.max(most, apart(at(model.t, hand), last));
      last = at(model.t, hand);
    }
    // Under 12 m/s at the hand while the arm comes up by 70° from a run.
    expect(most).toBeLessThan(12 * DT);
    expect(a.animator.state.action).toBe('block');
    a.step(DT, { type: 'block', on: false }).run(0.6);
    expect(a.animator.state.action).toBe('none');
  });

  it('goes back to a held block after a blow, and casts from start to release', () => {
    const a = new Actor();
    a.step(DT, { type: 'block', on: true }).run(0.3);
    a.step(DT, { type: 'attack', windup: 0.2 });
    expect(a.animator.state.action).toBe('attack');
    a.run(1);
    expect(a.animator.state.action).toBe('block');
    a.step(DT, { type: 'block', on: false }, { type: 'castStart' }).run(1);
    expect(a.animator.state.action).toBe('castLoop');
    a.step(DT, { type: 'castRelease' });
    let released = 0;
    a.run(1, () => (released += a.animator.released ? 1 : 0));
    expect(released).toBe(1);
    expect(a.animator.state.action).toBe('none');
    a.step(DT, { type: 'castStart' }).step(DT, { type: 'interrupt' });
    expect(a.animator.state.action).toBe('none');
  });

  it('roars once, over the way back from a blow, and is broken off by a fight', () => {
    const roarer = new ClipSet(
      rig,
      [
        ...library,
        authored('roar', 1, false, (u) => new Author().turn('head', 1, 0, 0, -u).bake(stand()), {
          impact: 0.3,
        }),
      ],
      { ...table, 'frenzy.roar': 'roar' },
    );
    const roar: DriveEvent = { type: 'frenzy', phase: 'roar' };
    const now = (a: Actor) => a.animator.state;
    const a = new Actor(new CharacterAnimator(roarer)).run(0.2).step(DT, roar);
    expect(now(a)).toMatchObject({ action: 'frenzy', doing: 'roar', actionClip: 'roar' });
    a.run(0.7);
    expect(now(a).action).toBe('frenzy');
    a.run(0.5);
    expect(now(a).action).toBe('none');
    // On the way back from a blow, where an emote would be refused; and a blow breaks it off.
    const attack: DriveEvent = { type: 'attack', windup: 0.3 };
    a.step(DT, attack).run(0.4).step(DT, { type: 'emote', emote: 'wave' });
    expect(now(a).action).toBe('attack');
    a.step(DT, roar);
    expect(now(a).action).toBe('frenzy');
    a.step(DT, attack);
    expect(now(a).action).toBe('attack');
    // A block still held comes back up after it.
    const b = new Actor(new CharacterAnimator(roarer));
    b.step(DT, { type: 'block', on: true }).step(DT, roar).run(0.5);
    expect(now(b).action).toBe('frenzy');
    b.run(1);
    expect(now(b).action).toBe('block');
  });

  it('jumps, lands and runs on; dies, holds the last frame, and rises', () => {
    const a = new Actor().run(0.2);
    a.drive.onGround = false;
    a.drive.velocity.up = 5.4;
    a.step(DT, { type: 'jump' });
    expect(a.animator.state.base).toBe('jump');
    for (let t = 0; t < 1.1; t += DT) {
      a.drive.velocity.up -= 9.81 * DT;
      a.step();
    }
    expect(a.animator.state.base).toBe('air');
    a.drive.onGround = true;
    a.drive.velocity.up = 0;
    a.step(DT, { type: 'land', speed: 5.4 });
    expect(a.animator.state.base).toBe('land');
    a.run(0.1);
    // The legs give: the pelvis is well under where it stands.
    expect(a.animator.feet.drop).toBeLessThan(-0.03);
    a.run(0.6);
    expect(a.animator.state.base).toBe('locomotion');
    a.step(DT, { type: 'attack', windup: 0.3 }).step(DT, { type: 'death' });
    expect(a.animator.state).toMatchObject({ base: 'dead', action: 'none' });
    a.run(3);
    const head = at(a.animator.model.t, rig.role.head);
    expect(head[1]).toBeLessThan(0.3);
    a.step(DT, { type: 'attack', windup: 0.3 }).run(1);
    expect(apart(at(a.animator.model.t, rig.role.head), head)).toBeLessThan(1e-3);
    a.step(DT, { type: 'revive' }).run(1.5);
    expect(a.animator.state.base).toBe('locomotion');
    expect(a.animator.model.t[rig.role.head * 3 + 1]).toBeGreaterThan(1.5);
  });

  it('swings when the rules do, even while rising or sitting down', () => {
    const attack: DriveEvent = { type: 'attack', windup: 0.3 };
    const blow = (a: Actor) => {
      let hits = 0;
      a.step(DT, attack);
      expect(a.animator.state.action).toBe('attack');
      a.run(0.5, () => (hits += a.animator.impact ? 1 : 0));
      expect(hits).toBe(1);
    };
    const a = new Actor().step(DT, { type: 'death' }).run(1.5).step(DT, { type: 'revive' });
    expect(a.animator.state.base).toBe('rise');
    blow(a);
    const b = new Actor().run(0.2);
    b.drive.sitting = true;
    b.step();
    expect(b.animator.state.base).toBe('sitDown');
    blow(b);
    b.run(3);
    expect(b.animator.state).toMatchObject({ base: 'sit', action: 'none' });
  });

  it('raises a block that was asked for while stunned once the stun ends', () => {
    const a = new Actor().step(DT, { type: 'stun', on: true });
    a.step(DT, { type: 'block', on: true }).run(0.2);
    expect(a.animator.state).toMatchObject({ base: 'stunned', action: 'none' });
    a.step(DT, { type: 'stun', on: false }).run(0.1);
    expect(a.animator.state.action).toBe('block');
  });

  it('forgets a fall that ended in the water', () => {
    const a = new Actor().run(0.1);
    a.drive.onGround = false;
    a.drive.velocity.up = -20;
    a.run(0.5);
    expect(a.animator.state.base).toBe('fall');
    a.drive.swimming = true;
    a.drive.velocity.up = 0;
    a.run(0.5);
    a.drive.swimming = false;
    a.run(0.2);
    expect(a.animator.state.base).toBe('air');
    // Down again at no speed to speak of: no hard landing.
    a.drive.onGround = true;
    a.step();
    expect(a.animator.state.base).toBe('locomotion');
  });

  it('draws the weapon into the hand on the way', () => {
    const a = new Actor();
    a.drive.weaponClass = 'oneHanded';
    a.drive.drawn = true;
    a.step(DT, { type: 'draw' });
    expect(a.animator.weaponInHand).toBe(false);
    a.run(0.2);
    expect(a.animator.weaponInHand).toBe(false);
    a.run(0.1);
    expect(a.animator.weaponInHand).toBe(true);
  });

  it('keeps standing feet on a 30° slope, still and flat to it', () => {
    for (const rise of [0, Math.tan(30 * DEG), -Math.tan(30 * DEG)])
      for (const speed of [0, 1.6, 4.5]) {
        const a = new Actor();
        a.drive.probe = slope(rise);
        a.drive.velocity.forward = speed;
        a.run(1.5);
        const { feet, model } = a.animator;
        const was = { L: [0, 0, 0], R: [0, 0, 0] };
        // Frames it has stood: in the first it comes down the last centimeter or two.
        const planted = { L: 0, R: 0 };
        let steps = 0;
        let held = 0;
        let flat = 0;
        for (let k = 0; k < 180; k++) {
          a.step();
          for (const s of ['L', 'R'] as const) {
            const f = feet.feet[s];
            const ball = at(model.t, rig.legs[s].ball);
            if (f.planted) {
              // The sole under the ankle lies on the plane; measured across it, within 1 cm. At
              // the end of a step the heel may be up.
              const off = (f.sole[1] - f.sole[2] * rise) / Math.hypot(1, rise);
              if (planted[s] > 0 && f.heel < 0.02) {
                expect(Math.abs(off)).toBeLessThan(0.01);
                flat++;
              }
              // The ball is 2 cm over the ground, as it is at rest.
              const lift = (ball[1] - ball[2] * rise) / Math.hypot(1, rise);
              if (planted[s] > 0) {
                held++;
                expect(Math.abs(lift - 0.02)).toBeLessThan(0.01);
                // It moved back by just what the body moved forward: it stood still.
                const slid = Math.hypot(ball[0] - was[s][0], ball[2] - was[s][2] + speed * DT);
                expect(slid).toBeLessThan(planted[s] > 3 ? 0.002 : 0.003);
              } else if (planted[s] === 0) steps++;
            }
            was[s] = ball;
            planted[s] = f.planted ? planted[s] + 1 : 0;
          }
        }
        expect(held).toBeGreaterThan(30);
        expect(flat).toBeGreaterThan(0.6 * held);
        if (speed > 0) expect(steps).toBeGreaterThan(4);
      }
  });

  it('slides no foot more in a blow struck on the run than in the run itself (D-1066)', () => {
    /** The most a foot that stands moves over the ground in a frame (m), of the last 1.2 s. */
    const slides = (speed: number, blow: boolean) => {
      const a = new Actor();
      a.drive.weaponClass = 'oneHanded';
      a.drive.stance = 'combat';
      a.drive.drawn = true;
      a.drive.probe = slope(0);
      a.drive.velocity.forward = speed;
      a.run(1.5);
      if (blow) a.drive.events.push({ type: 'attack', windup: 0.5, variant: 1 });
      const { feet, model } = a.animator;
      const was = { L: [0, 0, 0], R: [0, 0, 0] };
      const stood = { L: 0, R: 0 };
      let worst = 0;
      let struck = 0;
      for (let k = 0; k < 144; k++) {
        a.step();
        if (a.animator.state.action === 'attack') struck++;
        for (const s of ['L', 'R'] as const) {
          const ball = at(model.t, rig.legs[s].ball);
          if (feet.feet[s].planted && stood[s] > 0)
            worst = Math.max(
              worst,
              Math.hypot(ball[0] - was[s][0], ball[2] - was[s][2] + speed * DT),
            );
          was[s] = ball;
          stood[s] = feet.feet[s].planted ? stood[s] + 1 : 0;
        }
      }
      expect(struck > 40).toBe(blow);
      return worst;
    };
    // The troll's and the dvärg's run, the människa's, the frostalv's.
    for (const speed of [6, 7.5, 8.6])
      expect(slides(speed, true), `${speed}`).toBeLessThan(slides(speed, false) + 0.002);
  });

  it('stays up beside a drop, and lifts its feet over a step ahead', () => {
    // A hole under the left foot, deeper than a leg reaches.
    const a = new Actor();
    a.drive.probe = (x, _z, out) => {
      out.height = x > 0 ? -0.66 : 0;
      out.nx = out.nz = 0;
      out.ny = 1;
      return true;
    };
    a.run(1);
    expect(a.animator.feet.drop).toBeGreaterThan(-0.05);

    const highest = (step: number) => {
      const b = new Actor();
      b.drive.probe = (_x, z, out) => {
        out.height = z > 0.5 ? step : 0;
        out.nx = out.nz = 0;
        out.ny = 1;
        return true;
      };
      b.drive.velocity.forward = 1.6;
      b.run(1);
      let most = 0;
      for (let k = 0; k < 120; k++) {
        b.step();
        for (const s of ['L', 'R'] as const) {
          const { sole } = b.animator.feet.feet[s];
          if (sole[2] < 0.45) most = Math.max(most, sole[1]);
        }
      }
      return most;
    };
    expect(highest(0.25)).toBeGreaterThan(highest(0) + 0.1);
  });

  it('brings nothing of the old ground along when it is snapped to a new place', () => {
    const a = new Actor();
    a.drive.probe = (_x, _z, out) => {
      out.height = -0.2;
      out.nx = out.nz = 0;
      out.ny = 1;
      return true;
    };
    a.run(1);
    expect(a.animator.feet.drop).toBeCloseTo(-0.2, 1);
    a.drive.probe = null;
    a.animator.snap();
    a.step();
    expect(Math.abs(a.animator.feet.drop)).toBeLessThan(0.01);
  });

  it('holds the pose at the last level of detail, and skips updates by the divisor', () => {
    const a = new Actor();
    a.drive.velocity.forward = 3;
    a.run(0.5);
    a.animator.setDetail(1, 4);
    let changed = 0;
    for (let k = 0; k < 40; k++) changed += a.animator.update(a.drive, DT) ? 1 : 0;
    expect(changed).toBe(10);
    a.animator.setDetail(2);
    const before = a.animator.palette.slice();
    a.run(0.5);
    expect(a.animator.palette).toEqual(before);
    a.step(DT, { type: 'death' });
    expect(a.animator.state.base).toBe('dead');
    a.animator.setDetail(0);
    a.run(2);
    expect(a.animator.model.t[rig.role.head * 3 + 1]).toBeLessThan(0.3);
  });

  it('stays finite and legal under random drives', () => {
    let seed = 7;
    const rnd = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    const pick = <T>(list: readonly T[]) => list[Math.floor(rnd() * list.length)];
    const troll = createProportions(rig, {
      scale: 1.4,
      bones: { thighL: { length: 0.8 }, thighR: { length: 0.8 }, spine3: { thickness: 1.5 } },
    });
    const a = new Actor(new CharacterAnimator(clips, { proportions: troll }));
    const events: (() => DriveEvent)[] = [
      () => ({ type: 'jump' }),
      () => ({ type: 'land', speed: rnd() * 40 }),
      () => ({ type: 'attack', windup: rnd() < 0.2 ? 0 : rnd() * 2 }),
      () => ({ type: 'castStart' }),
      () => ({ type: 'castRelease' }),
      () => ({ type: 'interrupt' }),
      () => ({ type: 'block', on: rnd() < 0.5 }),
      () => ({ type: 'hit', x: rnd() - 0.5, z: rnd() - 0.5, severity: rnd() * 2 }),
      () => ({ type: 'stun', on: rnd() < 0.3 }),
      () => (rnd() < 0.2 ? { type: 'death' } : { type: 'revive' }),
      () => ({ type: 'draw' }),
      () => ({ type: 'sheathe' }),
      () => ({ type: 'emote', emote: pick(EMOTES) }),
      () => ({ type: 'life', action: pick(LIFE_ACTIONS), on: rnd() < 0.8 }),
      () => ({ type: 'frenzy', phase: 'roar' }),
    ];
    // Every change of state as it is made, several in one step included, against the lists.
    const hops: string[] = [];
    const watch = <S extends string>(
      key: 'base' | 'action',
      table: Readonly<Record<S, readonly S[]>>,
      now: S,
    ) =>
      Object.defineProperty(a.animator.state, key, {
        get: () => now,
        set: (to: S) => {
          hops.push(to);
          a.seen.add(to);
          if (!table[now].includes(to)) throw new Error(`${key}: ${now} to ${to}`);
          now = to;
        },
      });
    watch<BaseState>('base', BASE_TRANSITIONS, a.animator.state.base);
    watch<ActionState>('action', ACTION_TRANSITIONS, a.animator.state.action);
    for (let k = 0; k < 60000; k++) {
      const d = a.drive;
      if (rnd() < 0.03) {
        d.velocity.forward = rnd() < 0.3 ? 0 : (rnd() - 0.4) * 14;
        d.velocity.right = rnd() < 0.5 ? 0 : (rnd() - 0.5) * 12;
        d.turnRate = rnd() < 0.6 ? 0 : (rnd() - 0.5) * 20;
      }
      if (rnd() < 0.02) d.onGround = !d.onGround;
      d.velocity.up = d.onGround ? 0 : (rnd() - 0.6) * 20;
      if (rnd() < 0.005) d.swimming = !d.swimming;
      if (rnd() < 0.01) d.sliding = rnd() < 0.1;
      if (rnd() < 0.01) d.waterline = rnd() * 2;
      if (rnd() < 0.01) {
        d.sitting = !d.sitting;
        // Who sits down mostly stands still for it.
        if (d.sitting && rnd() < 0.7) d.velocity.forward = d.velocity.right = 0;
      }
      if (rnd() < 0.02) d.stance = pick(['relaxed', 'combat']);
      if (rnd() < 0.02) d.weaponClass = pick(WEAPON_CLASSES);
      if (rnd() < 0.02) d.offHand = pick(OFF_HANDS);
      if (rnd() < 0.02) d.drawn = !d.drawn;
      if (rnd() < 0.05)
        d.lookAt = rnd() < 0.3 ? null : { x: rnd() - 0.5, y: rnd() - 0.5, z: rnd() - 0.5 };
      if (rnd() < 0.01) d.probe = rnd() < 0.3 ? null : slope((rnd() - 0.5) * 4);
      if (rnd() < 0.002) a.animator.setDetail(pick([0, 0, 0, 1, 2]), pick([1, 2, 4]));
      if (rnd() < 0.002) a.animator.snap();
      if (rnd() < 0.08) d.events.push(pick(events)());
      a.step(rnd() < 0.02 ? 0 : rnd() < 0.02 ? 1.5 : 0.004 + rnd() * 0.03);
      const { base, action } = a.animator.state;
      if (['dead', 'stunned', 'rise', 'sitDown'].includes(base)) expect(action).toBe('none');
      let sum = 0;
      const p = a.animator.palette;
      for (let i = 0; i < p.length; i++) sum += Math.abs(p[i]);
      if (!Number.isFinite(sum) || sum > 1e4)
        throw new Error(`step ${k}: ${base} ${action} ${sum}`);
    }
    expect(hops.length).toBeGreaterThan(1000);
    for (const s of Object.keys(BASE_TRANSITIONS)) expect(a.seen).toContain(s);
    for (const s of Object.keys(ACTION_TRANSITIONS)) expect(a.seen).toContain(s);
  }, 30_000);

  it('refuses a transition that is not on the list', () => {
    const a = new Actor().step(DT, { type: 'death' });
    a.step(DT, { type: 'jump' }, { type: 'stun', on: true }, { type: 'emote', emote: 'wave' });
    expect(a.animator.state).toMatchObject({ base: 'dead', action: 'none' });
    for (const to of Object.values(BASE_TRANSITIONS))
      for (const t of to) expect(BASE_TRANSITIONS).toHaveProperty(t);
  });
});

describe('inertialization', () => {
  it('starts at the old pose and dies out', () => {
    const inertia = new Inertializer(rig);
    const from = createPose(rig);
    const to = createPose(rig);
    const out = createPose(rig);
    sampleClip(idle, rig, 0, from);
    sampleClip(
      library.find((c) => c.name === 'castLoop')!,
      rig,
      0,
      to,
    );
    const arm = rig.role.upperArmR * 4;
    const all = quatAngle(from.r, arm, to.r, arm);
    expect(all).toBeGreaterThan(0.7);
    const put = (p: typeof from) => {
      out.r.set(p.r);
      out.t.set(p.t);
      inertia.apply(out, DT);
    };
    put(from);
    put(from);
    inertia.request(0.08);
    put(to);
    expect(quatAngle(out.r, arm, from.r, arm)).toBeLessThan(0.1 * all);
    let last = all;
    for (let k = 0; k < 60; k++) {
      put(to);
      const left = quatAngle(out.r, arm, to.r, arm);
      expect(left).toBeLessThanOrEqual(last + 1e-3);
      last = left;
    }
    expect(last).toBeLessThan(2e-3);
    expect(inertia.active).toBe(false);
  });
});

describe('inertialization on a moving clip', () => {
  it('adds next to nothing when the clip asked for is the one that plays', () => {
    // The arms swing on a sine; carrying their speed on top of the clip's own shows as degrees.
    const arm = rig.role.upperArmL * 4;
    for (const dt of [DT, 1 / 144])
      for (let from = 5; from < 65; from += 6) {
        const inertia = new Inertializer(rig);
        const out = createPose(rig);
        const plain = createPose(rig);
        let worst = 0;
        for (let k = 0; k < from + 40; k++) {
          sampleClip(walk, rig, k * dt, out);
          sampleClip(walk, rig, k * dt, plain);
          if (k === from) inertia.request(0.1);
          inertia.apply(out, dt);
          worst = Math.max(worst, quatAngle(out.r, arm, plain.r, arm));
        }
        expect(worst).toBeLessThan(1 * DEG);
      }
  });
});

describe('from the rules', () => {
  it('turns combat events into one character’s', () => {
    const drive = createDrive();
    drive.weaponClass = 'oneHanded';
    const c = new CombatDrive({
      id: 'player',
      toward: (_id, out) => {
        out.x = 0;
        out.z = -1;
        return true;
      },
    });
    c.take({ type: 'combat', time: 0, id: 'player', on: true }, drive);
    c.take(
      { type: 'windup', time: 0, id: 'player', target: 'w', ability: 'auto', duration: 0.35 },
      drive,
    );
    c.take(
      { type: 'windup', time: 0, id: 'w', target: 'player', ability: 'auto', duration: 0.5 },
      drive,
    );
    c.take(
      { type: 'hit', time: 0, id: 'w', target: 'player', ability: 'auto', amount: 20, health: 9 },
      drive,
    );
    c.take({ type: 'death', time: 0, id: 'player', by: 'w', shares: { w: 1 } }, drive);
    expect(drive).toMatchObject({ stance: 'combat', drawn: true });
    expect(drive.events).toEqual([
      { type: 'draw' },
      { type: 'attack', windup: 0.35 },
      { type: 'hit', x: 0, z: -1, severity: 0.5 },
      { type: 'death' },
    ]);
  });

  it('swings the weapon in the first blow of a fight', () => {
    const a = new Actor(new CharacterAnimator(clips));
    a.drive.weaponClass = 'oneHanded';
    const c = new CombatDrive({ id: 'player' });
    a.step(DT);
    c.take(
      { type: 'windup', time: 0, id: 'player', target: 'w', ability: 'auto', duration: 0.35 },
      a.drive,
    );
    a.step(DT);
    c.take({ type: 'combat', time: 0, id: 'player', on: true }, a.drive);
    a.step(DT);
    expect(a.animator.state.action).toBe('attack');
    expect(a.animator.weaponInHand).toBe(true);
    // Its end puts the weapon away.
    c.take({ type: 'combat', time: 9, id: 'player', on: false }, a.drive);
    expect(a.drive).toMatchObject({ stance: 'relaxed', drawn: false });
    expect(a.drive.events.at(-1)).toEqual({ type: 'sheathe' });
  });

  it('stops a blow that is broken off, and lets one whose target is dead swing on', () => {
    for (const reason of ['interrupted', 'targetDead'] as const) {
      const a = new Actor(new CharacterAnimator(clips));
      const c = new CombatDrive({ id: 'player' });
      const blow = { time: 0, id: 'player', target: 'w', ability: 'auto' } as const;
      c.take({ ...blow, type: 'windup', duration: 0.4 }, a.drive);
      a.step(0.2);
      c.take({ ...blow, type: 'miss', reason }, a.drive);
      a.step(DT);
      const swings = reason === 'interrupted' ? 'none' : 'attack';
      expect(a.animator.state.action, reason).toBe(swings);
    }
  });

  it('reads the turn, the jump and the landing off the controller', () => {
    const drive = createDrive();
    const c = new ControllerDrive();
    const s = {
      velocity: { forward: 5, right: 0 },
      heading: 3.1,
      height: 10,
      onGround: true,
      lastFall: null,
    };
    c.update(s, drive, DT);
    expect(drive).toMatchObject({ turnRate: 0, onGround: true });
    c.update({ ...s, heading: -3.1, height: 10.08, onGround: false }, drive, DT);
    expect(drive.turnRate).toBeCloseTo((2 * Math.PI - 6.2) / DT, 5);
    expect(drive.events).toEqual([{ type: 'jump' }]);
    drive.events.length = 0;
    c.update({ ...s, lastFall: { speed: 6, into: 5.4, height: 1.5, depth: 0 } }, drive, DT);
    expect(drive.events).toEqual([{ type: 'land', speed: 5.4 }]);
  });
});

describe('the cost', () => {
  it('is under budget and allocates nothing that grows', () => {
    const crowd = Array.from({ length: 20 }, (_, i) => {
      const a = new Actor(new CharacterAnimator(clips, { stagger: i }));
      a.drive.velocity.forward = 2 + (i % 5) * 0.7;
      a.drive.velocity.right = i % 3 === 0 ? 1 : 0;
      a.drive.probe = slope(0.2);
      a.drive.stance = 'combat';
      a.drive.lookAt = { x: 0.4, y: 0.1, z: 1 };
      return a;
    });
    const attack: DriveEvent = { type: 'attack', windup: 0.3 };
    const hit: DriveEvent = { type: 'hit', x: 0, z: 1, severity: 0.7 };
    const frames = (n: number) => {
      for (let f = 0; f < n; f++)
        for (const a of crowd) {
          if (f % 50 === 0) a.drive.events.push(attack, hit);
          a.animator.update(a.drive, DT);
        }
    };
    frames(400);
    const best = Math.min(
      ...Array.from({ length: 6 }, () => {
        const t = performance.now();
        frames(100);
        return ((performance.now() - t) * 1000) / (100 * crowd.length);
      }),
    );
    const heap = () => process.memoryUsage();
    globalThis.gc?.();
    const before = heap();
    frames(500);
    const after = heap();
    const perUpdate = (after.heapUsed - before.heapUsed) / (500 * crowd.length);
    console.log(
      `animation core: ${best.toFixed(1)} us a character (65 bones, full detail, attack, flinch, IK); ` +
        `heap ${perUpdate.toFixed(0)} bytes an update`,
    );
    // Typed arrays would show here: not one is made in a frame.
    expect(after.arrayBuffers - before.arrayBuffers).toBeLessThan(4096);
    // The target is 60; a machine shared with other work gets some room.
    expect(best).toBeLessThan(180);
  });
});
