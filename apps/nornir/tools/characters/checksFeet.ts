/** (b) How far standing feet slide (P-051): each clip by itself, and each people at the game's speeds. */
import type { CharacterAssets } from '../../src/app/character/assets';
import { bodyProportions, carriageOf } from '../../src/app/character/carriage';
import { CharacterAnimator, createDrive, GAITS, measureFootSlide } from '../../src/game/animation';
import type { GroundProbe } from '../../src/game/animation';
import { defaultAppearance } from '../../src/game/character/appearance';
import { CHARACTER_TUNING } from '../../src/game/character/movement';
import { BODY_FRAMES, PEOPLES } from '../../src/game/character/peoples';
import type { BodyFrame } from '../../src/game/character/peoples';

export interface ClipSlide {
  clip: string;
  frame: BodyFrame;
  /** Its own speed (m/s) and what a standing foot slides in a step at it (m). */
  speed: number;
  slide: number;
}

export function clipSlides(assets: CharacterAssets): ClipSlide[] {
  return BODY_FRAMES.flatMap((frame) => {
    const { rig, clips } = assets.frames[frame];
    return GAITS.flatMap((g) =>
      Object.values(clips.locomotion[g] ?? {}).map((c) => ({
        clip: c.name,
        frame,
        speed: Math.hypot(c.speed.x, c.speed.z),
        slide: measureFootSlide(c, rig),
      })),
    );
  });
}

export interface MoveSlide {
  people: string;
  move: string;
  speed: number;
  steps: number;
  /** Mean and worst slide of a foot on the ground in a step (m). */
  mean: number;
  worst: number;
}

const { walk, run, backpedal } = CHARACTER_TUNING;
const MOVES: readonly (readonly [string, number, number])[] = [
  ['walk', walk, 0],
  ['run', run, 0],
  ['back at a walk', -walk * backpedal, 0],
  ['back at a run', -run * backpedal, 0],
  ['sidestep at a walk', 0, walk],
  ['sidestep at a run', 0, run],
  ['aslant at a run', run * Math.SQRT1_2, run * Math.SQRT1_2],
];
const DT = 1 / 60;
/** A foot this near over the ground stands on it (m). */
const LOW = 0.012;
const flat: GroundProbe = (_x, _z, out) => {
  out.height = 0;
  out.nx = 0;
  out.ny = 1;
  out.nz = 0;
  return true;
};

export function moveSlides(assets: CharacterAssets, seconds = 4): MoveSlide[] {
  return PEOPLES.flatMap((people) => {
    const a = defaultAppearance(people, assets.available);
    const { rig, clips: plain, own, measures } = assets.frames[a.body.frame];
    const clips = own[people.id] ?? plain;
    const proportions = bodyProportions(rig, a, people, measures);
    const carriage = carriageOf(rig, people) ?? undefined;
    return MOVES.map(([move, forward, right]): MoveSlide => {
      const animator = new CharacterAnimator(clips, { proportions, carriage });
      const drive = createDrive();
      drive.probe = flat;
      drive.velocity.forward = forward * people.gait.speed;
      drive.velocity.right = right * people.gait.speed;
      const last = { L: [0, 0], R: [0, 0] };
      const low = { L: false, R: false };
      const slid = { L: NaN, R: NaN };
      const steps: number[] = [];
      for (let t = 0; t < seconds; t += DT) {
        animator.update(drive, DT);
        if (t < 1) continue;
        for (const side of ['L', 'R'] as const) {
          const b = rig.legs[side].ball * 3;
          // The body's right is the model's −x.
          const x = animator.model.t[b] - drive.velocity.right * t;
          const z = animator.model.t[b + 2] + drive.velocity.forward * t;
          const over = animator.model.t[b + 1] - proportions.ball[side];
          if (animator.feet.feet[side].planted || over < LOW) {
            if (low[side]) slid[side] += Math.hypot(x - last[side][0], z - last[side][1]);
            else slid[side] = t < 1 + 1.5 * DT ? NaN : 0;
            low[side] = true;
          } else {
            if (low[side] && !Number.isNaN(slid[side])) steps.push(slid[side]);
            low[side] = false;
          }
          last[side] = [x, z];
        }
      }
      return {
        people: people.id,
        move,
        speed: Math.hypot(drive.velocity.forward, drive.velocity.right),
        steps: steps.length,
        mean: steps.reduce((s, v) => s + v, 0) / Math.max(1, steps.length),
        worst: Math.max(0, ...steps),
      };
    });
  });
}
