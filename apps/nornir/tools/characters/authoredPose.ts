/**
 * The pose tool behind the clips made in code (P-051): a library pose or clip underneath, and
 * over it a few channels a person would think in (where the hips are, how the chest turns, where
 * the haft of a weapon lies, where a foot stands), keyed over time and solved with inverse
 * kinematics every frame. Deterministic, and only at import time.
 *
 * Model space: +x the character's left, +y up, +z forward, meters. Turns are given in degrees as
 * yaw (positive to the left), pitch (positive forward) and lean (positive to the left).
 */
import { createTwoBoneResult, solveTwoBone } from '../../src/game/animation';
import type { Rig, Striking } from '../../src/game/animation';
import {
  quatAxis,
  quatBetween,
  quatMul,
  quatNormalize,
  rotate,
} from '../../src/game/animation/math';
import type { AssetSource, SocketFrame } from '../../src/game/character/manifest';
import { Body, emptyClip } from './clipsLib';
import type { BodyShape, DenseClip } from './clipsLib';
import { fistOf } from './sockets';
import { add, cross, dot, sub } from './vec';
import type { V3 } from './vec';

export type Q = readonly [number, number, number, number];

const DEG = Math.PI / 180;
const nums = (a: readonly number[]): number[] => a as number[];
export const unit = (a: V3): V3 => {
  const n = Math.sqrt(dot(a, a));
  if (n < 1e-9) throw new Error('A direction of no length');
  return [a[0] / n, a[1] / n, a[2] / n];
};
/** `a` without its part along the unit vector `n`. */
export const across = (a: V3, n: V3): V3 => add(a, n, -dot(a, n));

export const mul = (a: Q, b: Q): Q => {
  const o = [0, 0, 0, 1];
  quatMul(o, 0, nums(a), 0, nums(b), 0);
  return o as unknown as Q;
};
export const inv = (q: Q): Q => [-q[0], -q[1], -q[2], q[3]];
export const turn = (q: Q, v: V3): V3 => {
  const o = [0, 0, 0];
  rotate(o, 0, nums(q), 0, v[0], v[1], v[2]);
  return o as unknown as V3;
};
export const about = (axis: V3, angle: number): Q => {
  const o = [0, 0, 0, 1];
  quatAxis(o, 0, axis[0], axis[1], axis[2], angle);
  return o as unknown as Q;
};
export const between = (a: V3, b: V3): Q => {
  const o = [0, 0, 0, 1];
  quatBetween(o, 0, a[0], a[1], a[2], b[0], b[1], b[2]);
  return o as unknown as Q;
};
export const mix = (a: Q, b: Q, u: number): Q => {
  const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const angle = Math.acos(Math.min(1, Math.abs(d)));
  const s = Math.sin(angle);
  const k = s < 1e-5 ? 1 - u : Math.sin((1 - u) * angle) / s;
  const l = (s < 1e-5 ? u : Math.sin(u * angle) / s) * (d < 0 ? -1 : 1);
  const o = [0, 1, 2, 3].map((i) => a[i] * k + b[i] * l);
  quatNormalize(o, 0);
  return o as unknown as Q;
};
/** Yaw to the left, pitch forward, lean to the left (degrees). */
export const euler = (yaw: number, pitch: number, lean: number): Q =>
  mul(
    mul(about([0, 1, 0], yaw * DEG), about([1, 0, 0], pitch * DEG)),
    about([0, 0, -1], lean * DEG),
  );
/** The rotation whose y and z axes are `y` and, as nearly as can be, `z`. */
export const basis = (y: V3, z: V3): Q => {
  const v = unit(y);
  const w = unit(across(z, v));
  const u = cross(v, w);
  // From the matrix with columns u, v, w.
  const q = between([0, 1, 0], v);
  const x = turn(q, [1, 0, 0]);
  const angle = Math.atan2(dot(cross(x, u), v), dot(x, u));
  return mul(about(v, angle), q);
};

/** One key: seconds, then the channel's values. */
export type Key = readonly [number, ...number[]];

/** A key from numbers and vectors. */
export const at = (t: number, ...v: readonly (number | V3)[]): Key => [t, ...v.flat()] as Key;

/**
 * What can be keyed. A channel left out leaves its part of the body as the base has it.
 *
 * - `hips`: the pelvis's offset (m); `hipsTurn`, `chest`: turns laid onto pelvis and spine;
 * - `head`: which way the face looks, against straight ahead;
 * - `gripR`, `gripL`: where the middle of the closed hand is; `haftR`, `haftL`: which way a haft
 *   held in it points (toward the thumb's side); `palmR`, `palmL`: which way the hand itself
 *   points, from wrist to knuckles; where left out, the wrist turns as is easiest for it;
 * - `offhand`: the left hand holds the right one's haft this far up it (m, negative for the
 *   pommel's side) with a weight: [distance, weight];
 * - `elbowR`, `elbowL`: where the elbow points; `fistR`, `fistL`: 0 open to 1 closed;
 *   `pointR`: 1 with the index finger out;
 * - `footR`, `footL`: the foot's offset (left, up, forward, m), its yaw and how far its heel is
 *   raised (degrees).
 */
export type Channel =
  | 'hips'
  | 'hipsTurn'
  | 'chest'
  | 'head'
  | 'gripR'
  | 'gripL'
  | 'haftR'
  | 'haftL'
  | 'palmR'
  | 'palmL'
  | 'offhand'
  | 'elbowR'
  | 'elbowL'
  | 'fistR'
  | 'fistL'
  | 'pointR'
  | 'footR'
  | 'footL';

export type Tracks = Partial<Record<Channel, readonly Key[]>>;

/** Values between keys: a cubic that neither overshoots a key nor turns back between two. */
export function valueAt(keys: readonly Key[], t: number): number[] {
  const n = keys.length;
  if (t <= keys[0][0]) return keys[0].slice(1);
  if (t >= keys[n - 1][0]) return keys[n - 1].slice(1);
  let i = 0;
  while (keys[i + 1][0] < t) i++;
  const [a, b] = [keys[i], keys[i + 1]];
  const h = b[0] - a[0];
  const u = (t - a[0]) / h;
  const slope = (k: number, c: number): number => {
    if (k === 0 || k === n - 1) return 0;
    const h0 = keys[k][0] - keys[k - 1][0];
    const h1 = keys[k + 1][0] - keys[k][0];
    const d0 = (keys[k][c] - keys[k - 1][c]) / h0;
    const d1 = (keys[k + 1][c] - keys[k][c]) / h1;
    if (d0 * d1 <= 0) return 0;
    const [w0, w1] = [2 * h1 + h0, h1 + 2 * h0];
    return (w0 + w1) / (w0 / d0 + w1 / d1);
  };
  return Array.from({ length: a.length - 1 }, (_, k) => {
    const c = k + 1;
    const [p, q] = [a[c], b[c]];
    const [m, o] = [slope(i, c) * h, slope(i + 1, c) * h];
    const [u2, u3] = [u * u, u * u * u];
    return (
      p * (2 * u3 - 3 * u2 + 1) + m * (u3 - 2 * u2 + u) + q * (3 * u2 - 2 * u3) + o * (u3 - u2)
    );
  });
}

type SideLetter = 'l' | 'r';
const FINGERS = ['index', 'middle', 'ring', 'pinky', 'thumb'];

/** The hands' shapes, read from the library. */
export interface Hands {
  /** Local rotations of the finger bones by name. */
  open: Map<string, Q>;
  fist: Map<string, Q>;
  /** The grip in each hand bone's own axes: see `RigidMesh` in the manifest. */
  grip: Record<SideLetter, SocketFrame>;
}

const flip = (q: Q): Q => [q[0], -q[1], -q[2], q[3]];
const otherSide = (name: string): string =>
  name.replace(/_([lr])$/, (_, s: string) => (s === 'l' ? '_r' : '_l'));

/** The grip of the closed hand of a posed body, as `sockets.ts` fits it for the rigs. */
export function gripFrame(body: Body, side: SideLetter): SocketFrame {
  const hand = `hand_${side}`;
  const { origin, haft, knuckles } = fistOf(body.rig, body.model, side);
  const q = inv(body.quat(hand));
  return {
    bone: hand,
    position: turn(q, sub(origin, body.at(hand))),
    rotation: mul(q, basis(haft, knuckles)),
  };
}

/** Lays the fist onto both hands of a posed body. */
export function closeHands(body: Body, hands: Pick<Hands, 'fist'>): void {
  for (const [name, q] of hands.fist) body.setLocal(name, q);
  body.solve();
}

export function readHands(rig: Rig, fist: DenseClip, open: DenseClip, openFrame = 0): Hands {
  const body = new Body(rig);
  const take = (clip: DenseClip, frame: number, side: SideLetter) => {
    body.load(clip, frame);
    const out = new Map<string, Q>();
    for (const f of FINGERS)
      for (const j of ['01', '02', '03', '04_leaf']) {
        const name = `${f}_${j}_${side}`;
        const q = body.local(name);
        out.set(name, q);
        out.set(otherSide(name), flip(q));
      }
    return out;
  };
  const hands = { fist: take(fist, 0, 'r'), open: take(open, openFrame, 'l') };
  body.load(fist, 0);
  closeHands(body, hands);
  return { ...hands, grip: { l: gripFrame(body, 'l'), r: gripFrame(body, 'r') } };
}

/** How well a clip was solved: what to look at when a pose looks wrong. */
export interface MakeReport {
  /** The worst distance of a hand and of a foot from where it was asked to be (m). */
  handMiss: number;
  footMiss: number;
  /** The most a wrist bends and twists against the forearm (degrees). */
  wristBend: number;
  wristTwist: number;
  /** Every wrist's bend and twist, right then left, frame by frame. */
  wrists: { side: string; bend: number; twist: number; miss: number }[];
}

export interface Recipe {
  name: string;
  seconds: number;
  loop?: boolean;
  /** The clip underneath and where it is read: a frame held, or playing from that frame on. */
  base: DenseClip;
  baseFrame?: number;
  plays?: boolean;
  tracks: Tracks;
  impact?: number;
  release?: number;
  /** Which hand strikes where it is not the right one, and when the left does after it (s). */
  strikes?: Striking;
  second?: number;
  /** How long the arms take from the base clip's pose at the start and back into it (s). */
  easeIn?: number;
  easeOut?: number;
  /**
   * The middle of the round the right wrist's turns are told in (degrees). Where it turns past
   * the end of the round, the forearm's skin jumps to the other side in one frame: a clip whose
   * hand has to go that far puts that moment where the hand holds nothing.
   */
  round?: number;
}

/** How an arm that may choose holds its haft: the elbow's swing and the hand's roll (rad). */
type Ease = [swivel: number, roll: number];

/** Turns of the wrist that are easy, by the library's own clips: right side, left mirrored. */
const EASY = { from: -20 * DEG, to: 85 * DEG };
const EASY_MIDDLE = (EASY.from + EASY.to) / 2;

export interface MadeClip extends DenseClip {
  impact?: number;
  release?: number;
  strikes?: Striking;
  second?: number;
  report: MakeReport;
}

const SOURCE = { pack: 'nornir', file: 'apps/nornir/tools/characters/authored.ts' };

/** Makes clips from recipes on one rig. */
export class Puppet {
  private readonly body: Body;
  private readonly base: Body;
  private readonly start: Body;
  private readonly solved = createTwoBoneResult();
  /** The arms' choices of the frame at hand: null while they are being looked for. */
  private ease: Record<SideLetter, Ease> | null = null;
  /** The middle of the round of each wrist's turns (rad): see `Recipe.round`. */
  private round: Record<SideLetter, number> = { l: EASY_MIDDLE, r: EASY_MIDDLE };
  private found: Record<SideLetter, Ease> = { l: [0, 0], r: [0, 0] };

  constructor(
    readonly rig: Rig,
    readonly hands: Hands,
    private readonly shape?: BodyShape,
    private readonly source: AssetSource = SOURCE,
  ) {
    this.body = new Body(rig, shape);
    this.base = new Body(rig, shape);
    this.start = new Body(rig, shape);
  }

  make(recipe: Recipe): MadeClip {
    const frames = Math.round(recipe.seconds * 30) + 1;
    const { name, loop = false, base, baseFrame = 0, plays = false, impact, release } = recipe;
    const clip = emptyClip(this.rig, name, frames, loop, this.source);
    const report: MakeReport = {
      handMiss: 0,
      footMiss: 0,
      wristBend: 0,
      wristTwist: 0,
      wrists: [],
    };
    this.start.load(base, baseFrame);
    this.round.r = recipe.round === undefined ? EASY_MIDDLE : recipe.round * DEG;
    const tracks = recipe.tracks;
    // First every frame by itself, then again with the choices smoothed over time.
    const found: Record<SideLetter, Ease>[] = [];
    for (let i = 0; i < frames * 2; i++) {
      const f = i % frames;
      const again = i >= frames;
      this.ease = again ? smoothed(found, f, loop) : null;
      this.found = { l: [0, 0], r: [0, 0] };
      const from = plays ? (baseFrame + f) % (base.frames - 1) : baseFrame;
      this.base.load(base, from);
      this.body.load(base, from);
      const t = (f / (frames - 1)) * recipe.seconds;
      const values: Partial<Record<Channel, number[]>> = {};
      for (const [c, keys] of Object.entries(tracks) as [Channel, readonly Key[] | undefined][])
        if (keys) values[c] = valueAt(keys, t);
      this.solve(values, report);
      if (!again) found.push(this.found);
      else {
        const { easeIn = 0, easeOut = 0 } = recipe;
        const w = Math.min(
          easeIn ? smooth(t / easeIn) : 1,
          easeOut ? smooth((recipe.seconds - t) / easeOut) : 1,
        );
        if (w < 1) this.blendArms(w);
        this.body.store(clip, f);
      }
    }
    return {
      ...clip,
      impact,
      release,
      report,
      ...(tracks.offhand ? { haft: true } : {}),
      ...(recipe.strikes ? { strikes: recipe.strikes } : {}),
      ...(recipe.second === undefined ? {} : { second: recipe.second }),
    };
  }

  /** Where a hand of a posed library frame holds a haft: for keys that start from it. */
  gripOf(clip: DenseClip, frame: number, side: SideLetter): { at: V3; haft: V3; palm: V3 } {
    const b = new Body(this.rig, this.shape).load(clip, frame);
    const g = this.hands.grip[side];
    const q = b.quat(g.bone);
    const r = mul(q, g.rotation);
    return {
      at: add(b.at(g.bone), turn(q, g.position)),
      haft: turn(r, [0, 1, 0]),
      palm: turn(r, [0, 0, 1]),
    };
  }

  private blendArms(w: number): void {
    for (const s of ['l', 'r'])
      for (const n of this.rig.names)
        if (
          /^(clavicle|upperarm|lowerarm|hand|index|middle|ring|pinky|thumb)/.test(n) &&
          n.endsWith(s)
        )
          this.body.setLocal(n, mix(this.base.local(n), this.body.local(n), w));
    this.body.solve();
  }

  private solve(v: Partial<Record<Channel, number[]>>, report: MakeReport): void {
    const { body, base, start } = this;
    if (v.hips) body.moveHips(v.hips as unknown as V3);
    if (v.hipsTurn) body.turnModel('pelvis', euler(v.hipsTurn[0], v.hipsTurn[1], v.hipsTurn[2]));
    if (v.chest) {
      const q = euler(v.chest[0] / 3, v.chest[1] / 3, v.chest[2] / 3);
      for (const n of ['spine_01', 'spine_02', 'spine_03']) body.turnModel(n, q);
    }
    if (v.head || v.chest || v.hipsTurn) {
      const rest = this.rig.role.head * 4;
      const want: Q = v.head
        ? mul(
            euler(v.head[0], v.head[1], v.head[2]),
            Array.from(this.rig.restModelR.subarray(rest, rest + 4)) as unknown as Q,
          )
        : base.quat('Head');
      const need = mul(want, inv(body.quat('Head')));
      body.turnModel('neck_01', mix([0, 0, 0, 1], need, 0.45));
      body.turnModel('Head', mul(want, inv(body.quat('Head'))));
    }
    for (const s of ['l', 'r'] as const) {
      const k = v[s === 'l' ? 'footL' : 'footR'];
      if (k || v.hips || v.hipsTurn) this.foot(s, k ?? [0, 0, 0, 0, 0], report);
    }
    for (const s of ['r', 'l'] as const) {
      const S = s === 'l' ? 'L' : 'R';
      let at = v[`grip${S}`] as unknown as V3 | undefined;
      let haft = v[`haft${S}`] as unknown as V3 | undefined;
      if (at) at = add(at, sub(base.at('spine_03'), start.at('spine_03')));
      if (s === 'l' && v.offhand) {
        const g = this.hands.grip.r;
        const q = body.quat('hand_r');
        const along = turn(mul(q, g.rotation), [0, 1, 0]);
        const on = add(add(body.at('hand_r'), turn(q, g.position)), along, v.offhand[0]);
        const weight = v.offhand[1];
        if (weight >= 0.999 || !at || !haft) {
          at = on;
          haft = along;
        } else {
          at = add(at, sub(on, at), weight);
          haft = unit(add(haft, sub(along, unit(haft)), weight));
        }
      }
      const palm = v[`palm${S}`] as unknown as V3 | undefined;
      const elbow = v[`elbow${S}`] as unknown as V3 | undefined;
      if (at && haft) this.arm(s, at, unit(haft), palm, elbow, report);
      const fist = v[`fist${S}`]?.[0];
      if (fist !== undefined) this.fingers(s, fist, s === 'r' ? (v.pointR?.[0] ?? 0) : 0);
    }
  }

  private fingers(side: SideLetter, fist: number, point: number): void {
    const rest = this.rig.restR;
    for (const [name, open] of this.hands.open) {
      if (!name.endsWith('_' + side)) continue;
      let q = mix(open, this.hands.fist.get(name)!, fist);
      if (point > 0 && name.startsWith('index')) {
        const i = this.rig.index(name) * 4;
        q = mix(q, Array.from(rest.subarray(i, i + 4)) as unknown as Q, point);
      }
      this.body.setLocal(name, q);
    }
    this.body.solve();
  }

  private foot(side: SideLetter, k: readonly number[], report: MakeReport): void {
    const { body, base } = this;
    const [foot, ball, calf, thigh] = ['foot', 'ball', 'calf', 'thigh'].map((n) => `${n}_${side}`);
    const yaw = about([0, 1, 0], k[3] * DEG);
    const turned = mul(yaw, about([1, 0, 0], k[4] * DEG));
    const pivot = add(base.at(ball), [k[0], k[1], k[2]]);
    const target = add(pivot, turn(turned, sub(base.at(foot), base.at(ball))));
    const pole = turn(yaw, sub(base.at(calf), mid(base.at(thigh), base.at(foot))));
    const straight = Math.sqrt(dot(pole, pole)) < 0.02;
    this.limb(thigh, calf, foot, target, straight ? turn(yaw, [0, 0, 1]) : pole);
    const q = body.quat(foot);
    body.turnModel(foot, mul(mul(turned, base.quat(foot)), inv(q)));
    body.turnModel(ball, mul(mul(yaw, base.quat(ball)), inv(body.quat(ball))));
    const d = sub(body.at(foot), target);
    report.footMiss = Math.max(report.footMiss, Math.sqrt(dot(d, d)));
  }

  private limb(a: string, b: string, c: string, target: V3, pole: V3): void {
    const { body, solved } = this;
    solveTwoBone(
      body.model.t,
      body.bone(a),
      body.bone(b),
      body.bone(c),
      target,
      pole,
      solved,
      true,
    );
    const upper = Array.from(solved.upper) as unknown as Q;
    const lower = Array.from(solved.lower) as unknown as Q;
    const before = body.quat(b);
    body.turnModel(a, upper);
    body.turnModel(b, mul(mul(lower, before), inv(body.quat(b))));
  }

  private arm(
    side: SideLetter,
    at: V3,
    haft: V3,
    palm: V3 | undefined,
    elbow: V3 | undefined,
    report: MakeReport,
  ): void {
    const { body } = this;
    const [clavicle, upper, lower, hand] = ['clavicle', 'upperarm', 'lowerarm', 'hand'].map(
      (n) => `${n}_${side}`,
    );
    const grip = this.hands.grip[side];
    const out: V3 = side === 'l' ? [1, 0, 0] : [-1, 0, 0];
    // The shoulder follows a hand that reaches across, up or far forward, a little.
    const chest = body.quat('spine_03');
    const aim = unit(sub(at, body.at(upper)));
    const lay = turn(chest, turn(inv(this.start.quat('spine_03')), [out[0] * 0.75, -0.55, 0.35]));
    const reach = mix([0, 0, 0, 1], between(unit(lay), aim), 0.18);
    body.turnModel(clavicle, reach);
    const wanted = elbow ?? turn(chest, [out[0] * 0.5, -0.8, -0.3]);
    const rest = this.rig.restR.subarray(body.bone(hand) * 4, body.bone(hand) * 4 + 4);
    const sign = side === 'r' ? 1 : -1;
    const forearmNow = () => unit(sub(body.at(hand), body.at(lower)));
    /** The hand's turn with a roll about the haft away from the forearm's own way. */
    const holding = (roll: number): Q => {
      const along = palm ? unit(palm) : forearmNow();
      const flat = across(along, haft);
      const z = Math.sqrt(dot(flat, flat)) > 0.05 ? flat : across([0, 0, 1], haft);
      return mul(basis(haft, turn(about(haft, roll), z)), inv(grip.rotation as Q));
    };
    const put = (swivel: number, roll: number, steps: number): Q => {
      const pole = turn(about(unit(sub(at, body.at(upper))), swivel), wanted);
      let r = body.quat(hand);
      for (let i = 0; i < steps; i++) {
        r = holding(roll);
        this.limb(upper, lower, hand, sub(at, turn(r, grip.position)), pole);
      }
      return r;
    };
    /** The wrist's twist and bend (rad), supination positive for either hand. */
    const wrist = (r: Q): { twist: number; bend: number } => {
      const neutral = mul(body.quat(lower), Array.from(rest) as unknown as Q);
      const forearm = forearmNow();
      const need = mul(r, inv(neutral));
      let twist = 2 * Math.atan2(dot([need[0], need[1], need[2]], forearm), need[3]) * sign;
      const center = this.round[side];
      while (twist > center + Math.PI) twist -= 2 * Math.PI;
      while (twist < center - Math.PI) twist += 2 * Math.PI;
      const swing = mul(about(forearm, -twist * sign), need);
      return { twist, bend: 2 * Math.acos(Math.min(1, Math.abs(swing[3]))) };
    };
    if (!this.ease && !palm) {
      let best = Infinity;
      for (let a = -60; a <= 60; a += 15) {
        put(a * DEG, 0, 4);
        for (let b = -60; b <= 60; b += 10) {
          const { twist, bend } = wrist(holding(b * DEG));
          const over = Math.max(0, twist - EASY.to, EASY.from - twist) / DEG;
          const cost = (bend / DEG) ** 2 + 2 * over ** 2 + 0.25 * a * a + 0.1 * b * b;
          if (cost < best) {
            best = cost;
            this.found[side] = [a * DEG, b * DEG];
          }
        }
      }
    }
    const [swivel, roll] = (this.ease ?? this.found)[side];
    const r = put(swivel, roll, 8);
    // The wrist's twist is the forearm's: half of it goes there.
    const { twist, bend } = wrist(r);
    body.turnModel(lower, about(forearmNow(), twist * sign * 0.55));
    body.turnModel(hand, mul(r, inv(body.quat(hand))));
    if (!this.ease) return;
    const d = sub(add(body.at(hand), turn(body.quat(hand), grip.position)), at);
    report.handMiss = Math.max(report.handMiss, Math.sqrt(dot(d, d)));
    report.wristTwist = Math.max(report.wristTwist, Math.abs(twist) / DEG);
    report.wristBend = Math.max(report.wristBend, bend / DEG);
    report.wrists.push({ side, bend: bend / DEG, twist: twist / DEG, miss: Math.sqrt(dot(d, d)) });
  }
}

const smooth = (u: number): number => {
  const c = Math.min(1, Math.max(0, u));
  return c * c * (3 - 2 * c);
};

/** The arms' choices round a frame, averaged with a bell of about three frames. */
function smoothed(
  found: readonly Record<SideLetter, Ease>[],
  f: number,
  loop: boolean,
): Record<SideLetter, Ease> {
  const last = found.length - 1;
  const out: Record<SideLetter, Ease> = { l: [0, 0], r: [0, 0] };
  let sum = 0;
  for (let d = -6; d <= 6; d++) {
    const g = loop ? (((f + d) % last) + last) % last : Math.min(last, Math.max(0, f + d));
    const w = Math.exp(-(d * d) / 12);
    sum += w;
    for (const s of ['l', 'r'] as const)
      for (const k of [0, 1] as const) out[s][k] += found[g][s][k] * w;
  }
  for (const s of ['l', 'r'] as const) for (const k of [0, 1] as const) out[s][k] /= sum;
  return out;
}

const mid = (a: V3, b: V3): V3 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];

/** The clip seen in a mirror: left and right change places. */
export function mirrored(rig: Rig, clip: DenseClip, name: string): DenseClip {
  const out = emptyClip(rig, name, clip.frames, clip.loop, clip.source);
  const n = rig.count;
  for (let f = 0; f < clip.frames; f++) {
    for (let i = 0; i < n; i++) {
      const from = (f * n + i) * 4;
      const to = (f * n + rig.index(otherSide(rig.names[i]))) * 4;
      out.r[to] = clip.r[from];
      out.r[to + 1] = -clip.r[from + 1];
      out.r[to + 2] = -clip.r[from + 2];
      out.r[to + 3] = clip.r[from + 3];
    }
    for (const k of [0, 1, 2]) {
      out.root[f * 3 + k] = clip.root[f * 3 + k] * (k === 0 ? -1 : 1);
      out.pelvis[f * 3 + k] = clip.pelvis[f * 3 + k] * (k === 0 ? -1 : 1);
    }
  }
  if (clip.speed) out.speed = { x: -clip.speed.x, z: clip.speed.z };
  return out;
}
