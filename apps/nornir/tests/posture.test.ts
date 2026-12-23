/** A people's carriage on a pose (P-051): what it turns, what it leaves, and which way. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createModelPose,
  createPose,
  createProportions,
  createRig,
  forwardKinematics,
} from '../src/game/animation';
import type { CharacterManifest } from '../src/game/character/manifest';
import { peopleById } from '../src/game/character/peoples';
import type { People } from '../src/game/character/peoples';
import { addPosture, layPosture } from '../src/game/character/posture';

const manifest = JSON.parse(
  readFileSync(join(import.meta.dirname, '../assets/characters/manifest.json'), 'utf8'),
) as CharacterManifest;
const rig = createRig(manifest.rigs.masculine);

/** Where the joints are with a posture on the bind pose. */
function stand(posture: People['posture'], share?: number) {
  const pose = createPose(rig);
  addPosture(rig, layPosture(rig, posture), pose, share);
  const model = createModelPose(rig);
  forwardKinematics(rig, pose, createProportions(rig), model);
  return (bone: string) =>
    Array.from(model.t.subarray(rig.index(bone) * 3, rig.index(bone) * 3 + 3));
}
const plain = stand({});

describe('the posture', () => {
  it('bends the spine forward with a positive x, and leaves the legs', () => {
    const bent = stand({ spine: [0.3, 0, 0] });
    expect(bent('Head')[2]).toBeGreaterThan(plain('Head')[2] + 0.05);
    expect(bent('Head')[1]).toBeLessThan(plain('Head')[1]);
    for (const b of ['pelvis', 'foot_l'])
      bent(b).forEach((v, i) => expect(v).toBeCloseTo(plain(b)[i], 5));
  });

  it('is mirrored on the right side', () => {
    const at = stand({ upperArm: [0, 0, 0.4] });
    const [l, r] = [at('hand_l'), at('hand_r')];
    expect(l[1] - plain('hand_l')[1]).not.toBeCloseTo(0, 2);
    expect(l[0]).toBeCloseTo(-r[0], 3);
    expect(l[1]).toBeCloseTo(r[1], 3);
    expect(l[2]).toBeCloseTo(r[2], 3);
  });

  it('comes on by its share', () => {
    const { posture } = peopleById('troll')!;
    const z = (share: number) => stand(posture, share)('Head')[2];
    expect(z(0)).toBeCloseTo(plain('Head')[2], 6);
    expect(z(0.5)).toBeGreaterThan(z(0));
    expect(z(1)).toBeGreaterThan(z(0.5));
    // Half of it is half the turn.
    const [half, whole] = [stand({ spine: [0.2, 0, 0] }), stand({ spine: [0.4, 0, 0] }, 0.5)];
    whole('Head').forEach((v, i) => expect(v).toBeCloseTo(half('Head')[i], 2));
  });
});
