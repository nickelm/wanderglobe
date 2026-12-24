/**
 * (b) How far standing feet slide (P-051): each clip by itself, each people at the game's speeds
 * on flat ground and on a slope, and each people's heavy blows, in which a foot steps.
 */
import type { CharacterAssets } from '../../src/app/character/assets';
import { bodyProportions, carriageOf } from '../../src/app/character/carriage';
import { CharacterAnimator, createDrive, GAITS, measureFootSlide } from '../../src/game/animation';
import type { AnimSet, AttackVariant, GroundProbe } from '../../src/game/animation';
import { defaultAppearance } from '../../src/game/character/appearance';
import { CHARACTER_TUNING, uphillShare } from '../../src/game/character/movement';
import { BODY_FRAMES, PEOPLES } from '../../src/game/character/peoples';
import { clipsInShape, shapeBody, shapeById, SHAPES } from '../../src/game/character/shapes';
import type { BodyFrame, People } from '../../src/game/character/peoples';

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
const DEG = Math.PI / 180;
/** A foot this near over the ground stands on it (m). */
const LOW = 0.012;

/**
 * Ground that rises `grade` (rise over run) toward (`toX`, `toZ`), a unit way in the body's own
 * space, through the place of its feet: what a body on a slope has under it at every moment.
 */
function plane(grade: number, toX: number, toZ: number): GroundProbe {
  const n = Math.hypot(1, grade);
  return (x, z, out) => {
    out.height = grade * (x * toX + z * toZ);
    out.nx = (-grade * toX) / n;
    out.ny = 1 / n;
    out.nz = (-grade * toZ) / n;
    return true;
  };
}

/** One people at a speed (m/s, forward and right) on a plane, watched from the first second on. */
function strides(
  assets: CharacterAssets,
  people: People,
  forward: number,
  right: number,
  seconds: number,
  [grade, toX, toZ]: readonly [number, number, number] = [0, 0, 1],
): Pick<SlopeSlide, 'speed' | 'steps' | 'mean' | 'worst' | 'sunk'> {
  const a = defaultAppearance(people, assets.available);
  const { rig, clips: plain, own, measures } = assets.frames[a.body.frame];
  const clips = own[people.id] ?? plain;
  const proportions = bodyProportions(rig, a, people, measures);
  const carriage = carriageOf(rig, people) ?? undefined;
  const animator = new CharacterAnimator(clips, { proportions, carriage });
  const drive = createDrive();
  drive.probe = plane(grade, toX, toZ);
  drive.velocity.forward = forward * people.gait.speed;
  drive.velocity.right = right * people.gait.speed;
  const across = Math.hypot(1, grade);
  const last = { L: [0, 0], R: [0, 0] };
  const low = { L: 0, R: 0 };
  const slid = { L: NaN, R: NaN };
  const steps: number[] = [];
  let sunk = 0;
  for (let t = 0; t < seconds; t += DT) {
    animator.update(drive, DT);
    if (t < 1) continue;
    for (const side of ['L', 'R'] as const) {
      const b = rig.legs[side].ball * 3;
      const [mx, mz] = [animator.model.t[b], animator.model.t[b + 2]];
      // The body's right is the model's −x.
      const x = mx - drive.velocity.right * t;
      const z = mz + drive.velocity.forward * t;
      // Its distance from the plane, which goes through the body's feet.
      const up = animator.model.t[b + 1] - grade * (mx * toX + mz * toZ);
      const over = up / across - proportions.ball[side];
      const { planted } = animator.feet.feet[side];
      if (!planted) sunk = Math.max(sunk, -over);
      // A foot that swings uphill may pass under the ground before it: that is `sunk`, no slide.
      if (planted || (over < LOW && (grade === 0 || over > -LOW))) {
        if (low[side]) {
          const flat = Math.hypot(x - last[side][0], z - last[side][1]);
          // Along the slope: what it moves sideways, and with that up or down.
          const rise = grade * ((x - last[side][0]) * toX + (z - last[side][1]) * toZ);
          slid[side] += grade ? Math.hypot(flat, rise) : flat;
        } else slid[side] = t < 1 + 1.5 * DT ? NaN : 0;
        low[side]++;
      } else {
        // On a slope a foot on its way through the ground is no stay on it.
        if (low[side] > (grade ? 2 : 0) && !Number.isNaN(slid[side])) steps.push(slid[side]);
        low[side] = 0;
      }
      last[side] = [x, z];
    }
  }
  return {
    speed: Math.hypot(drive.velocity.forward, drive.velocity.right),
    steps: steps.length,
    mean: steps.reduce((s, v) => s + v, 0) / Math.max(1, steps.length),
    worst: Math.max(0, ...steps),
    sunk,
  };
}

/** Who is looked at: every people, and the shapes, which move on the same clips (`shapes.ts`). */
export const BODIES: readonly People[] = [...PEOPLES, ...SHAPES.map(shapeBody)];

export function moveSlides(assets: CharacterAssets, seconds = 4): MoveSlide[] {
  return BODIES.flatMap((people) =>
    MOVES.map(([move, forward, right]): MoveSlide => {
      const { sunk: _, ...slide } = strides(assets, people, forward, right, seconds);
      return { people: people.id, move, ...slide };
    }),
  );
}

export interface SlopeSlide extends MoveSlide {
  /** How steep the ground is (degrees). */
  slope: number;
  /** The deepest the ball of a foot that swings goes under the ground (m). */
  sunk: number;
}

/** The ways over a slope: a gait, forward and right, and where the ground rises to in the body's space. */
const SLOPE_MOVES: readonly (readonly [string, 'walk' | 'run', number, number, number, number])[] =
  [
    ['walk up', 'walk', 1, 0, 0, 1],
    ['run up', 'run', 1, 0, 0, 1],
    ['walk down', 'walk', 1, 0, 0, -1],
    ['run down', 'run', 1, 0, 0, -1],
    ['walk across', 'walk', 1, 0, 1, 0],
    ['run across', 'run', 1, 0, 1, 0],
    ['sidestep up at a run', 'run', 0, 1, -1, 0],
  ];

/**
 * Each people at the game's speeds on slopes, up to the steepest it climbs: a run slows uphill
 * as the controller has it. The speeds are over the ground's plan; the slide is along the slope.
 */
export function slopeSlides(
  assets: CharacterAssets,
  degrees: readonly number[] = [30, 40],
  seconds = 4,
  peoples: readonly People[] = BODIES,
): SlopeSlide[] {
  return degrees.flatMap((slope) =>
    peoples.flatMap((people) =>
      SLOPE_MOVES.map(([move, gait, forward, right, toX, toZ]): SlopeSlide => {
        const grade = Math.tan(slope * DEG);
        // The grade along the way: the body's right is the model's −x.
        const climbs = grade * (forward * toZ - right * toX);
        const speed = gait === 'run' ? run * uphillShare(climbs) : walk;
        const on = [grade, toX, toZ] as const;
        return {
          people: people.id,
          move,
          slope,
          ...strides(assets, people, forward * speed, right * speed, seconds, on),
        };
      }),
    ),
  );
}

export interface BlowSlide {
  people: string;
  weapon: string;
  blow: AttackVariant;
  clip: string;
  /**
   * The furthest a foot goes over the ground in one stay on it (m): from where it came down, and
   * all of its way. Which foot, and when in the blow (s).
   */
  slide: number;
  way: number;
  foot: string;
  at: number;
}

/** How long a blow is watched (s): the troll's go on for two and a half. */
const BLOW = 3;

/**
 * Each people's blows with what it holds in both hands, one weapon or two, standing on flat ground: a foot that
 * steps in a blow is held by the solver until the clip lifts it, and one that steps too low is
 * dragged after it.
 */
export function blowSlides(
  assets: CharacterAssets,
  peoples: readonly People[] = BODIES,
  sets: readonly Exclude<AnimSet, 'unarmed'>[] = ['twoHanded', 'staff', 'dual'],
): BlowSlide[] {
  return peoples.flatMap((people) => {
    const a = defaultAppearance(people, assets.available);
    const { rig, clips: plain, own, measures } = assets.frames[a.body.frame];
    const shape = shapeById(people.id);
    const proportions = bodyProportions(rig, a, people, measures);
    const carriage = carriageOf(rig, people) ?? undefined;
    return sets.flatMap((weapon) =>
      ([1, 2, 3] as const).map((blow): BlowSlide => {
        const held = weapon === 'dual' ? 'oneHanded' : weapon;
        const clips = own[shape ? clipsInShape(shape, held) : people.id] ?? plain;
        const animator = new CharacterAnimator(clips, { proportions, carriage });
        const drive = createDrive();
        drive.stance = 'combat';
        drive.weaponClass = held;
        if (weapon === 'dual') drive.offHand = 'dual';
        drive.drawn = true;
        for (let t = 0; t < 1; t += DT) animator.update(drive, DT);
        drive.events.push({ type: 'attack', windup: 0.35, variant: blow });
        const out: BlowSlide = {
          people: people.id,
          weapon,
          blow,
          clip: '',
          slide: 0,
          way: 0,
          foot: '',
          at: 0,
        };
        const from = { L: [0, 0], R: [0, 0] };
        const last = { L: [0, 0], R: [0, 0] };
        const low = { L: false, R: false };
        const way = { L: 0, R: 0 };
        for (let t = 0; t < BLOW; t += DT) {
          animator.update(drive, DT);
          out.clip ||= animator.state.actionClip ?? '';
          for (const side of ['L', 'R'] as const) {
            const b = rig.legs[side].ball * 3;
            const [x, z] = [animator.model.t[b], animator.model.t[b + 2]];
            const over = animator.model.t[b + 1] - proportions.ball[side];
            if (animator.feet.feet[side].planted || over < LOW) {
              if (!low[side]) [from[side], way[side]] = [[x, z], 0];
              else way[side] += Math.hypot(x - last[side][0], z - last[side][1]);
              const far = Math.hypot(x - from[side][0], z - from[side][1]);
              if (far > out.slide) Object.assign(out, { slide: far, foot: side, at: t });
              out.way = Math.max(out.way, way[side]);
              low[side] = true;
            } else low[side] = false;
            last[side] = [x, z];
          }
        }
        return out;
      }),
    );
  });
}
