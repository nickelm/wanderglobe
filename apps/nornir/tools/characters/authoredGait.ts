/**
 * Steps in other directions than forward, made from the library's forward gaits (P-051): each
 * foot keeps the timing, the lift and the planting of the forward clip, and its path is laid
 * along the new direction. The hips turn part of the way toward it, so that the legs pass each
 * other as in a walk, and the lower spine turns back, so that the chest faces ahead.
 */
import { createTwoBoneResult, solveTwoBone } from '../../src/game/animation';
import type { Rig } from '../../src/game/animation';
import { about, inv, mix, mul, turn } from './authoredPose';
import type { Key, Q } from './authoredPose';
import { add, dot, sub } from './vec';
import type { V3 } from './vec';
import { Body, emptyClip, sampleDense } from './clipsLib';
import type { DenseClip } from './clipsLib';

const DEG = Math.PI / 180;

export interface GaitOptions {
  name: string;
  /** Where the body goes, from straight ahead to the left (degrees). */
  angle: number;
  /** Which way the hips and the feet point (degrees, to the left). */
  hips: number;
  feet?: number;
  /** Against the forward clip: the stride's length and the time it takes. */
  stride?: number;
  time?: number;
  /** The forward clip runs backward: `angle` is then the way its feet would have gone. */
  reverse?: boolean;
  /** How far apart the feet are kept, against the forward clip, and added (m). */
  spread?: number;
  wide?: number;
  /** How far the arms go toward their place in `calmPose`, 0 to 1. */
  calm?: number;
  /** Bends the chest forward by this much more (degrees). */
  pitch?: number;
}

/** A turn's part about the axis to the left (rad, in −π to π): positive with the heel up. */
const pitchOf = (q: Q): number => 2 * Math.atan2(q[3] < 0 ? -q[0] : q[0], Math.abs(q[3]));

/** Lays a forward gait along another direction. */
export function redirect(rig: Rig, from: DenseClip, still: DenseClip, o: GaitOptions): DenseClip {
  const { angle, hips, feet = hips, stride = 1, time = 1, spread = 1, wide = 0, calm = 0 } = o;
  const frames = Math.round((from.frames - 1) * time) + 1;
  const out = emptyClip(rig, o.name, frames, true, {
    pack: from.source.pack,
    file: from.source.file,
  });
  const src = new Body(rig);
  const body = new Body(rig);
  const rest = new Body(rig).solve();
  const quiet = new Body(rig).load(still, 0);
  const solved = createTwoBoneResult();
  const up: V3 = [0, 1, 0];
  const toHips = about(up, hips * DEG);
  const dir = turn(about(up, angle * DEG), [0, 0, 1]);
  // The middle the feet swing about, and the hips' highest point.
  const c = [0, 0, 0];
  let top = 0;
  for (let f = 0; f < from.frames - 1; f++) {
    const p = src.load(from, f).at('pelvis');
    for (const k of [0, 2]) c[k] += p[k] / (from.frames - 1);
    top = Math.max(top, p[1]);
  }
  const center = [c[0], 0, c[2]] as V3;
  const limbs = ['clavicle', 'upperarm', 'lowerarm'].flatMap((n) => [`${n}_l`, `${n}_r`]);

  for (let f = 0; f < frames; f++) {
    const u = f / (frames - 1);
    sampleDense(from, o.reverse ? 1 - u : u, rig, src);
    body.pose.r.set(src.pose.r);
    body.pose.t.set(src.pose.t);
    body.solve();
    for (const n of limbs) body.setLocal(n, mix(body.local(n), quiet.local(n), calm));
    body.solve();
    // The hips: turned, their bob smaller where the stride is.
    const p = src.at('pelvis');
    const flat = turn(toHips, [(p[0] - c[0]) * stride, 0, (p[2] - c[2]) * stride]);
    const to = add(add(center, flat), [0, top - (top - p[1]) * Math.min(1, stride * stride), 0]);
    const local = turn(inv(body.quat('root')), sub(to, p));
    const at = body.bone('pelvis') * 3;
    for (let k = 0; k < 3; k++) body.pose.t[at + k] += local[k];
    body.solve();
    body.turnModel('pelvis', toHips);
    const back = (share: number) => about(up, -hips * share * DEG);
    body.turnModel('spine_01', back(0.7));
    body.turnModel('spine_02', back(0.3));
    if (o.pitch) body.turnModel('spine_01', about([1, 0, 0], o.pitch * DEG));

    for (const s of ['l', 'r'] as const) {
      const [thigh, calf, foot, ball] = ['thigh', 'calf', 'foot', 'ball'].map((n) => `${n}_${s}`);
      const flatFoot = sub(rest.at(ball), rest.at(foot));
      const tilt = mul(src.quat(foot), inv(rest.quat(foot)));
      const pitch = pitchOf(tilt);
      // Where the ankle would be with the sole flat on the point it stands on.
      const under = pitch > 0 ? sub(src.at(ball), flatFoot) : src.at(foot);
      const side = turn(toHips, [(under[0] - c[0]) * spread + (s === 'l' ? wide : -wide), 0, 0]);
      const plant = add(add(add(center, side), dir, (under[2] - c[2]) * stride), [0, under[1], 0]);
      // The foot rolls over its own ball, as far as the way it goes is the way it points.
      const heading = about(up, feet * DEG);
      const roll = pitch * Math.cos((feet - angle) * DEG);
      const rolled = mul(heading, about([1, 0, 0], roll));
      const ahead = turn(heading, flatFoot);
      const ankle = roll > 0 ? sub(add(plant, ahead), turn(rolled, flatFoot)) : plant;
      const knee = sub(src.at(calf), add(src.at(thigh), sub(src.at(foot), src.at(thigh)), 0.5));
      const pole = Math.sqrt(dot(knee, knee)) < 0.02 ? ([0, 0, 1] as V3) : knee;
      solveTwoBone(
        body.model.t,
        body.bone(thigh),
        body.bone(calf),
        body.bone(foot),
        ankle as unknown as number[],
        turn(about(up, ((hips + feet) / 2) * DEG), pole) as unknown as number[],
        solved,
        true,
      );
      const before = body.quat(calf);
      body.turnModel(thigh, Array.from(solved.upper) as unknown as Q);
      const lower = Array.from(solved.lower) as unknown as Q;
      body.turnModel(calf, mul(mul(lower, before), inv(body.quat(calf))));
      body.turnModel(foot, mul(mul(rolled, rest.quat(foot)), inv(body.quat(foot))));
      // The toes keep to the ground while the heel is up.
      const toes = mul(src.quat(ball), inv(rest.quat(ball)));
      const bent = pitchOf(toes) * Math.cos((feet - angle) * DEG);
      const lay = mul(mul(heading, about([1, 0, 0], bent)), rest.quat(ball));
      body.turnModel(ball, mul(lay, inv(body.quat(ball))));
    }
    body.store(out, f);
  }
  if (from.speed) {
    const v = ((o.reverse ? -1 : 1) * from.speed.z * stride) / time;
    out.speed = { x: dir[0] * v, z: dir[2] * v };
  }
  return out;
}

/**
 * The feet's keys for turning on the spot to the left: in the body's own frame a standing foot
 * goes round it the other way. `turn` is the whole turn of one stride (rad), as
 * `LOCOMOTION_TUNING.turnStrides` has it.
 */
export function turningFeet(
  rig: Rig,
  still: DenseClip,
  seconds: number,
  whole: number,
): { footL: Key[]; footR: Key[]; hips: Key[]; hipsTurn: Key[]; chest: Key[] } {
  const body = new Body(rig).load(still, 0);
  const stand = 0.62;
  const n = Math.round(seconds * 30);
  const out = {
    footL: [] as Key[],
    footR: [] as Key[],
    hips: [] as Key[],
    hipsTurn: [] as Key[],
    chest: [] as Key[],
  };
  for (let f = 0; f <= n; f++) {
    const t = (f / n) * seconds;
    const angle: number[] = [];
    for (const [side, late] of [
      ['l', 0],
      ['r', 0.5],
    ] as const) {
      const u = (f / n - late + 1) % 1;
      const half = (whole * stand) / 2;
      let a: number;
      let lift = 0;
      if (u <= stand) a = half - (u / stand) * 2 * half;
      else {
        const w = (u - stand) / (1 - stand);
        a = -half + 2 * half * w * w * (3 - 2 * w);
        lift = 0.07 * Math.sin(Math.PI * w);
      }
      const b = body.at(`ball_${side}`);
      const p = turn(about([0, 1, 0], a), [b[0], 0, b[2]]);
      angle.push(a / DEG);
      const key: Key = [t, p[0] - b[0], lift, p[2] - b[2], a / DEG, lift * 180];
      out[side === 'l' ? 'footL' : 'footR'].push(key);
    }
    const lead = (angle[0] + angle[1]) / 2;
    const bob = -0.02 - 0.012 * Math.cos((4 * Math.PI * f) / n);
    out.hips.push([t, 0, bob, 0]);
    out.hipsTurn.push([t, lead * 0.35, 0, 0]);
    out.chest.push([t, -lead * 0.35 + 4, 2, 0]);
  }
  return out;
}
