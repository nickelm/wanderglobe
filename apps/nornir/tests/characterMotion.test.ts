/**
 * What a look at the figures in motion found and must not come back (P-051), on the committed
 * files and without a GPU: blows that slide the feet, fists before the eyes, feet that jump when
 * the way changes, spells with full hands, and long things in the ground.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { CharacterAssets } from '../src/app/character/assets';
import { layOnGround } from '../src/app/character/aground';
import { CharacterFigure } from '../src/app/character/figure';
import {
  createModelPose,
  createPose,
  createProportions,
  forwardKinematics,
  sampleClip,
} from '../src/game/animation';
import type { AnimClip, ClipRole, ModelPose } from '../src/game/animation';
import type { OffHandClass, WeaponClass } from '../src/game/items';
import { bareSurface, loadForChecks } from '../tools/characters/checksLoad';
import { cast } from '../tools/characters/figureStage';

const DT = 1 / 60;
let assets: CharacterAssets;
beforeAll(async () => {
  ({ assets } = await loadForChecks());
}, 60_000);

const clipOf = (role: ClipRole): AnimClip => assets.frames.masculine.clips.get(role)!;

/** The body of the base people at each frame of a clip. */
function* posesOf(clip: AnimClip): Generator<ModelPose> {
  const { rig } = assets.frames.masculine;
  const pose = createPose(rig);
  const model = createModelPose(rig);
  const body = createProportions(rig);
  for (let f = 0; f < clip.frames; f++) {
    sampleClip(clip, rig, Math.min(f / clip.fps, clip.duration * (1 - 1e-7)), pose);
    forwardKinematics(rig, pose, body, model);
    yield model;
  }
}

async function figure(
  people: string,
  weapon: WeaponClass,
  offHand: OffHandClass | 'none' = 'none',
): Promise<CharacterFigure> {
  const who = { people, frame: 'masculine', weapon, offHand, drawn: true, weight: 'leather' };
  const f = new CharacterFigure(
    assets,
    bareSurface(assets),
    cast(assets, { ...who, key: 'motion' } as Parameters<typeof cast>[1], 3),
  );
  await f.ready;
  f.drive.stance = 'combat';
  f.drive.drawn = true;
  run(f, 1);
  return f;
}

function run(f: CharacterFigure, seconds: number, each = () => {}): void {
  for (let t = 0; t < seconds; t += DT) {
    f.update(DT);
    each();
  }
}

describe('blows', () => {
  it('of one hand and of the fist leave the feet where they stand', () => {
    const { footL, footR } = assets.frames.masculine.rig.role;
    const roles: ClipRole[] = ['attack.oneHanded.1', 'attack.oneHanded.2', 'attack.oneHanded.3'];
    for (const role of [...roles, 'attack.unarmed.3'] as ClipRole[])
      for (const foot of [footL, footR]) {
        let from: number[] | null = null;
        let far = 0;
        for (const { t } of posesOf(clipOf(role))) {
          from ??= [t[foot * 3], t[foot * 3 + 2]];
          far = Math.max(far, Math.hypot(t[foot * 3] - from[0], t[foot * 3 + 2] - from[1]));
        }
        expect(far, role).toBeLessThan(0.25);
      }
  });

  it('are waited for with the fists under the eyes', () => {
    const { head, middle1L, middle1R } = assets.frames.masculine.rig.role;
    for (const { t } of posesOf(clipOf('ready.unarmed')))
      for (const hand of [middle1L, middle1R]) {
        // The head's joint is at the base of the skull.
        expect(t[hand * 3 + 1] - t[head * 3 + 1]).toBeLessThan(-0.08);
      }
  });
});

describe('a blow that is told while another is on its way', () => {
  it('waits for it, and both land when the rules say', async () => {
    const f = await figure('lowland', 'oneHanded');
    let now = 0;
    const landed: [number, string][] = [];
    const go = (seconds: number) =>
      run(f, seconds, () => {
        now += DT;
        if (f.animator.impact) landed.push([now, f.animator.state.actionClip!]);
      });
    f.drive.events.push({ type: 'attack', windup: 0.3, variant: 3 });
    go(0.2);
    f.drive.events.push({ type: 'attack', windup: 0.35, variant: 1 });
    go(1.5);
    expect(landed.map(([, clip]) => clip)).toEqual(['Sword_Chop', 'Sword_Cut']);
    expect(landed[0][0]).toBeCloseTo(0.3, 1);
    expect(landed[1][0]).toBeCloseTo(0.55, 1);
    // Two that land together are one, and one broken off takes the next with it.
    landed.length = 0;
    f.drive.events.push({ type: 'attack', windup: 0.3, variant: 3 });
    go(0.05);
    f.drive.events.push({ type: 'attack', windup: 0.3 });
    go(1.5);
    expect(landed.map(([, clip]) => clip)).toEqual(['Sword_Chop']);
    f.drive.events.push({ type: 'attack', windup: 0.3 });
    go(0.2);
    f.drive.events.push({ type: 'attack', windup: 0.35 });
    go(DT);
    f.drive.events.push({ type: 'interrupt' });
    go(1);
    expect(landed.length).toBe(1);
    f.dispose();
  });
});

describe('the feet', () => {
  it('do not jump when the way is turned about at a run', async () => {
    for (const people of ['lowland', 'troll']) {
      const f = await figure(people, 'oneHanded');
      const { rig, model, proportions } = f.animator;
      const { footL, footR } = rig.role;
      const at = [0, 0, 0, 0, 0, 0];
      let most = 0;
      const look = (count: boolean) => {
        [footL, footR].forEach((b, i) => {
          const d = [0, 1, 2].map((k) => model.t[b * 3 + k] - at[i * 3 + k]);
          if (count) most = Math.max(most, Math.hypot(...d));
          for (let k = 0; k < 3; k++) at[i * 3 + k] = model.t[b * 3 + k];
        });
      };
      for (let i = 0; i < 12; i++) {
        f.drive.velocity.forward = i % 2 === 0 ? 7 : -4.5;
        run(f, 0.41 + 0.037 * i, () => look(i > 0));
      }
      expect(most / proportions.scale, people).toBeLessThan(0.45);
      f.dispose();
    }
  });
});

describe('spells', () => {
  it('are cast with what the hands have free', async () => {
    const sets = [
      ['oneHanded', 'none', 'Spell_Simple'],
      ['oneHanded', 'shield', 'Sword_Cast'],
      ['twoHanded', 'none', 'Sword_Cast'],
      ['staff', 'none', 'Staff_Cast'],
      ['bow', 'none', 'Bow_Cast'],
    ] as const;
    for (const [weapon, off, name] of sets) {
      const f = await figure('lowland', weapon, off);
      f.drive.events.push({ type: 'castStart' });
      run(f, 0.1);
      expect(f.animator.state.actionClip, weapon).toMatch(new RegExp(`^${name}`));
      f.dispose();
    }
  });

  it('and a guard that come while the weapon is still being drawn are those of a drawn one', async () => {
    const events = [
      [{ type: 'castStart' }, /^(Troll_)?Sword_Cast/],
      [{ type: 'castRelease' }, /^(Troll_)?Sword_Cast/],
      [{ type: 'block', on: true }, /^Shield_Block/],
    ] as const;
    for (const people of ['lowland', 'troll'])
      for (const [event, name] of events) {
        const f = await figure(people, 'oneHanded', 'shield');
        f.drive.drawn = false;
        run(f, 0.5);
        f.drive.drawn = true;
        f.drive.events.push({ type: 'draw' });
        run(f, 0.1);
        expect(f.animator.weaponInHand).toBe(false);
        f.drive.events.push({ ...event });
        run(f, 0.05);
        expect(f.animator.weaponInHand).toBe(true);
        expect(f.animator.state.actionClip, `${people} ${event.type}`).toMatch(name);
        f.dispose();
      }
  });
});

describe('long things', () => {
  it('lie on the ground, and what is clear of it stays as it is', () => {
    // A stick held at 0.3 m, a meter long to its far end, straight down.
    const m = Float32Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0.3, 0, 1]);
    const ends = Float32Array.from([0, -1, 0, 0, 0.2, 0]);
    layOnGround(m, 0, ends);
    const y = (i: number) =>
      m[13] + m[1] * ends[i * 3] + m[5] * ends[i * 3 + 1] + m[9] * ends[i * 3 + 2];
    expect(y(0)).toBeCloseTo(0, 3);
    expect(m[13]).toBeCloseTo(0.3, 6);
    expect(Math.hypot(m[4], m[5], m[6])).toBeCloseTo(1, 5);
    const clear = Float32Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1.2, 0, 1]);
    const was = clear.slice();
    layOnGround(clear, 0, ends);
    expect(clear).toEqual(was);
  });

  it('do not go into it when their bearer falls', async () => {
    for (const weapon of ['staff', 'bow', 'twoHanded'] as const) {
      const f = await figure('hill', weapon);
      const mesh = f.object.children[0] as unknown as {
        geometry: { getAttribute(n: string): { array: ArrayLike<number> } };
        skeleton: { palette: Float32Array };
      };
      const p = mesh.geometry.getAttribute('position').array;
      const joints = mesh.geometry.getAttribute('skinIndex').array;
      const { palette } = mesh.skeleton;
      const entry = f.animator.rig.count;
      const own: number[] = [];
      for (let v = 0; v * 4 < joints.length; v++) if (joints[v * 4] === entry) own.push(v);
      expect(own.length).toBeGreaterThan(20);
      f.drive.events.push({ type: 'death' });
      let low = 0;
      run(f, 2.5, () => {
        for (const v of own) {
          const [a, b, c] = [1, 5, 9].map((k) => palette[entry * 16 + k]);
          const y = a * p[v * 3] + b * p[v * 3 + 1] + c * p[v * 3 + 2] + palette[entry * 16 + 13];
          low = Math.min(low, y);
        }
      });
      expect(low, weapon).toBeGreaterThan(-0.03);
      f.dispose();
    }
  });
});
