/**
 * The committed clips as the pose core plays it (P-051), on both canonical rigs: every role
 * filled, loops that close, feet that stand, and hands that stay on a haft.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  buildClip,
  CharacterAnimator,
  CLIP_ROLES,
  ClipSet,
  createDrive,
  createModelPose,
  createPose,
  createProportions,
  createRig,
  forwardKinematics,
  measureFootSlide,
  sampleClip,
} from '../src/game/animation';
import type { AnimClip, ClipTable, ModelPose, Rig } from '../src/game/animation';
import { rotate } from '../src/game/animation/math';
import { FACE_LANDMARKS } from '../src/game/character/face';
import type { CharacterManifest, ClipRecord } from '../src/game/character/manifest';
import type { BodyFrame } from '../src/game/character/peoples';
import { readAllClips } from '../tools/characters/clipsRead';
import type { ClipFile } from '../tools/characters/clipsRead';
import { readManifest } from '../tools/characters/files';

const root = join(import.meta.dirname, '..');
const json = (path: string): unknown => JSON.parse(readFileSync(join(root, path), 'utf8'));
const facts = json('tools/characters/clipsRecords.json') as {
  clips: ClipRecord[];
  clipTable: ClipTable;
  peopleClips: Record<string, { clips: ClipRecord[]; table: ClipTable }>;
};
const manifest = json('assets/characters/manifest.json') as CharacterManifest;
const rigs = manifest.rigs;

let file: ClipFile;
const built = new Map<string, { rig: Rig; clips: Map<string, AnimClip>; set: ClipSet }>();

beforeAll(async () => {
  file = await readAllClips(readManifest());
  for (const [frame, data] of Object.entries(rigs)) {
    const rig = createRig(data);
    const clips = new Map(
      [...file.clips].map(([n, c]) => [n, buildClip(rig, c, { from: file.rig })] as const),
    );
    built.set(frame, { rig, clips, set: new ClipSet(rig, clips, facts.clipTable) });
  }
}, 60_000);

/** The body at a frame of a clip, in model space. */
function posed(rig: Rig, clip: AnimClip, frame: number): ModelPose {
  const pose = createPose(rig);
  const model = createModelPose(rig);
  sampleClip(clip, rig, Math.min(frame / clip.fps, clip.duration * (1 - 1e-7)), pose);
  forwardKinematics(rig, pose, createProportions(rig), model);
  return model;
}

/** How far apart the two closed hands are (m). */
function apart(rig: Rig, { t }: Readonly<ModelPose>): number {
  const { middle1L, middle3L, middle1R, middle3R } = rig.role;
  const palm = (a: number, b: number, k: number) => (t[a * 3 + k] + t[b * 3 + k]) / 2;
  return Math.hypot(
    ...[0, 1, 2].map((k) => palm(middle1L, middle3L, k) - palm(middle1R, middle3R, k)),
  );
}

describe.each(['masculine', 'feminine'])('the clips on the %s rig', (frame) => {
  it('fill every role that must be filled', () => {
    const { set } = built.get(frame)!;
    expect(set.report.missing).toEqual([]);
    expect(set.report.unknown).toEqual([]);
    // What borrows another role's clip is known, and nothing else does.
    expect(set.report.fallenBack.map((f) => `${f.role} <- ${f.to}`)).toEqual(['fall <- jump.loop']);
    for (const { role, loop } of CLIP_ROLES) {
      const c = set.get(role);
      if (c && loop) expect(c.loop, role).toBe(true);
    }
  });

  it('say when blows land and things leave the hand', () => {
    const { set } = built.get(frame)!;
    for (const { role } of CLIP_ROLES) {
      const c = set.get(role);
      if (!c) continue;
      const { impact, release } = c.markers;
      if (role.startsWith('attack.')) expect(impact, role).toBeGreaterThan(0.1);
      if (/^(attack\.bow|draw|sheathe|cast\.release)/.test(role))
        expect(release, role).toBeGreaterThan(0);
      for (const t of [impact, release]) if (t !== undefined) expect(t).toBeLessThan(c.duration);
    }
  });

  it('last a sensible time and close their loops', () => {
    const { rig, clips } = built.get(frame)!;
    for (const c of clips.values()) {
      expect(c.duration, c.name).toBeGreaterThan(0.3);
      expect(c.duration, c.name).toBeLessThan(12);
      expect(c.rotations.every(Number.isFinite), c.name).toBe(true);
      expect(c.pelvisT.every(Number.isFinite), c.name).toBe(true);
      if (!c.loop) continue;
      const last = (c.frames - 1) * rig.count * 4;
      let worst = 0;
      for (let i = 0; i < rig.count * 4; i += 4) {
        let d = 0;
        for (let k = 0; k < 4; k++) d += c.rotations[i + k] * c.rotations[last + i + k];
        worst = Math.max(worst, 2 * Math.acos(Math.min(1, Math.abs(d))));
      }
      expect((worst * 180) / Math.PI, c.name).toBeLessThan(0.3);
    }
  });

  it('keep the standing feet still at their own speed', () => {
    const { rig, set } = built.get(frame)!;
    for (const gait of ['walk', 'brisk', 'run', 'sprint'] as const)
      for (const [direction, c] of Object.entries(set.locomotion[gait] ?? {})) {
        const name = `${gait} ${direction}`;
        expect(c.strides, name).toBe(1);
        expect(c.markers.footDownL.length + c.markers.footDownR.length, name).toBe(2);
        // Along the way of a standing foot, its roll from heel to toe included (m).
        // A quick sidestep's soles stand across the way and roll sideways the most.
        const most = gait === 'brisk' && direction !== 'forward' ? 0.12 : 0.1;
        expect(measureFootSlide(c, rig), name).toBeLessThan(most);
      }
    // Steps to the side go to that side, and steps back go back.
    const { walk, run } = set.locomotion;
    for (const g of [walk!, run!]) {
      expect(g.left!.speed.x).toBeGreaterThan(0.8);
      expect(g.right!.speed.x).toBeCloseTo(-g.left!.speed.x, 2);
      expect(g.back!.speed.z).toBeLessThan(-0.8);
    }
  });

  it('stand on the ground', () => {
    const { rig, clips } = built.get(frame)!;
    for (const name of ['Idle_Loop', 'Sword_Idle', 'TwoHanded_Ready', 'Bow_Ready', 'Walk_Loop']) {
      const c = clips.get(name)!;
      for (let f = 0; f < c.frames; f += 4) {
        const m = posed(rig, c, f);
        const lift = Math.min(
          ...[rig.legs.L, rig.legs.R].flatMap((l) =>
            [l.foot, l.ball].map((b) => m.t[b * 3 + 1] - rig.restModelT[b * 3 + 1]),
          ),
        );
        expect(Math.abs(lift), `${name} ${f}`).toBeLessThan(0.008);
      }
    }
  });

  it('keep both hands on a haft', () => {
    const { rig, clips } = built.get(frame)!;
    for (const name of ['TwoHanded_Ready', 'TwoHanded_Cut', 'Staff_Ready', 'Staff_Swing']) {
      const own = buildClip(file.rig, file.clips.get(name)!);
      const c = clips.get(name)!;
      for (let f = 0; f < c.frames; f += 3)
        expect(
          Math.abs(apart(rig, posed(rig, c, f)) - apart(file.rig, posed(file.rig, own, f))),
          `${name} ${f}`,
        ).toBeLessThan(0.005);
    }
  });

  it('keep a haft out of the body', () => {
    const { rig, clips } = built.get(frame)!;
    const { position, rotation } = manifest.sockets[frame as BodyFrame].hand_r;
    for (const [name, end] of [
      ...['Ready', 'Cut', 'Sweep', 'Chop', 'Block'].map((n) => [`TwoHanded_${n}`, 0.48] as const),
      ...['Ready', 'Swing', 'Thrust', 'Block'].map((n) => [`Staff_${n}`, 0.92] as const),
    ]) {
      const c = clips.get(name)!;
      let inside = 0;
      for (let f = 0; f < c.frames; f++) {
        const m = posed(rig, c, f);
        const hand = rig.index('hand_r');
        const place = (v: readonly number[]): number[] => {
          const o = [0, 0, 0];
          rotate(o, 0, m.r, hand * 4, v[0], v[1], v[2]);
          return o.map((x, k) => x + m.t[hand * 3 + k]);
        };
        const along = [0, 0, 0];
        rotate(along, 0, [...rotation], 0, 0, 1, 0);
        const spine = [rig.role.pelvis, rig.role.spine1, rig.role.spine2, rig.role.spine3];
        // From the right hand down to the far end of the longest haft.
        let near = Infinity;
        for (let u = 0; u <= end; u += 0.03) {
          const p = place(position.map((x, k) => x - along[k] * u));
          for (const b of spine)
            near = Math.min(near, Math.hypot(...p.map((x, k) => x - m.t[b * 3 + k])));
        }
        if (near < 0.1) inside++;
      }
      // A fast blow may graze the shirt for a frame or two.
      expect(inside, name).toBeLessThanOrEqual(2);
    }
  });

  it('put the rim of the round shield between the teeth, and keep it there', () => {
    const { rig, set } = built.get(frame)!;
    const bite = set.get('frenzy.bite')!;
    const [from, to] = bite.markers.hold!;
    expect(bite.markers.impact).toBeLessThanOrEqual(from);
    const { head, handL } = rig.role;
    const mouth = FACE_LANDMARKS[frame as BodyFrame].mouth.map(
      (v, k) => v - rig.restModelT[head * 3 + k],
    );
    const { position, rotation } = manifest.sockets[frame as BodyFrame]['hand_l.shield'];
    const put = (q: Float32Array | number[], i: number, v: readonly number[]) => {
      const o = [0, 0, 0];
      rotate(o, 0, q, i * 4, v[0], v[1], v[2]);
      return o;
    };
    const rest = rig.restModelR.slice(head * 4, head * 4 + 4).map((v, k) => (k < 3 ? -v : v));
    for (let f = Math.ceil(bite.markers.impact! * bite.fps); f <= to * bite.fps; f++) {
      const { t, r } = posed(rig, bite, f);
      const lips = put(r, head, put(rest, 0, mouth)).map((v, k) => v + t[head * 3 + k]);
      const grip = put(r, handL, position).map((v, k) => v + t[handL * 3 + k]);
      // Along the shield's axes: right and up on its face, and out of it.
      const at = [0, 1, 2].map((axis) => {
        const e = put(
          r,
          handL,
          put(
            [...rotation],
            0,
            [0, 1, 2].map((k) => (k === axis ? 1 : 0)),
          ),
        );
        return e.reduce((sum, v, k) => sum + v * (lips[k] - grip[k]), 0);
      });
      // Its radius is 0.3 m: a finger's width of it is behind the lips.
      expect(Math.hypot(at[0], at[1]), `frame ${f}`).toBeGreaterThan(0.27);
      expect(Math.hypot(at[0], at[1]), `frame ${f}`).toBeLessThan(0.3);
      expect(Math.abs(at[2]), `frame ${f}`).toBeLessThan(0.015);
    }
  });

  it('let the draug go stooped at its own pace, and never run', () => {
    const { rig, clips, set } = built.get(frame)!;
    const own = new ClipSet(rig, clips, { ...facts.clipTable, ...facts.peopleClips.draug.table });
    expect(own.report.missing).toEqual([]);
    const headAt = (of: ClipSet, forward: number) => {
      const animator = new CharacterAnimator(of);
      const drive = createDrive();
      Object.assign(drive.velocity, { forward });
      const names = new Set<string>();
      let high = 0;
      for (let k = 0; k < 240; k++) {
        animator.update(drive, 1 / 60);
        if (k < 120) continue;
        const l = animator.locomotion;
        for (let i = 0; i < l.count; i++)
          if (l.entries[i].weight > 0) names.add(l.entries[i].clip.name);
        high = Math.max(high, animator.model.t[rig.role.head * 3 + 1]);
      }
      return { names: [...names].sort(), high };
    };
    expect(headAt(own, 0).names).toEqual(['Draug_Idle']);
    expect(headAt(own, 1.6).names).toEqual(['Draug_Stride', 'Draug_Walk']);
    // As fast as it comes after a player.
    expect(headAt(own, 3.2).names).toEqual(['Draug_Stride']);
    for (const v of [0, 1.6, 3.2])
      expect(headAt(own, v).high).toBeLessThan(headAt(set, v).high - 0.1);
  });

  it('keep the feet on the ground and the hands on the haft in the mix of gaits', () => {
    const { rig, set } = built.get(frame)!;
    const ready = apart(rig, posed(rig, set.get('ready.twoHanded')!, 0));
    for (const [forward, right] of [
      [1.6, 0],
      [3, 0],
      [5.5, 0],
      [3.9, 3.9],
      [-3, 0],
      [0, 1.6],
    ]) {
      const animator = new CharacterAnimator(set);
      const drive = createDrive();
      Object.assign(drive.velocity, { forward, right });
      Object.assign(drive, { stance: 'combat', weaponClass: 'twoHanded', drawn: true });
      for (let k = 0; k < 240; k++) {
        animator.update(drive, 1 / 60);
        if (k < 120) continue;
        const name = `${forward}, ${right} at ${k}`;
        const { t } = animator.model;
        for (const { ball } of [rig.legs.L, rig.legs.R])
          expect(t[ball * 3 + 1] - rig.restModelT[ball * 3 + 1], name).toBeGreaterThan(-0.005);
        expect(Math.abs(apart(rig, animator.model) - ready), name).toBeLessThan(0.01);
      }
    }
  });
});

it('are all in the files', () => {
  const own = Object.values(facts.peopleClips).map((p) => p.clips.length);
  expect(file.clips.size).toBe(own.reduce((a, b) => a + b, facts.clips.length));
});
