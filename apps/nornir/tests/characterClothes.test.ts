/**
 * Short versions of the checks of the clothes (P-051), apart from `characterChecks.test.ts` so that the
 * slow ones run beside each other. `tools/characters/checks.preview.ts` runs them whole.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { CharacterAssets } from '../src/app/character/assets';
import type { MeshLibrary } from '../src/app/character/library';
import { sizeOf } from '../src/app/character/carriage';
import { checkClipping } from '../tools/characters/checksClip';
import { checkClothes, posesOf } from '../tools/characters/checksClothes';
import { loadForChecks } from '../tools/characters/checksLoad';
import { peopleOf, wholeOutfits } from '../tools/characters/checksOutfits';

let assets: CharacterAssets;
let library: MeshLibrary;
beforeAll(async () => {
  ({ assets, library } = await loadForChecks());
}, 60_000);

describe('clothes', () => {
  it('let little through what lies over them', () => {
    // One outfit of each weight and people in turn, each in a sixteenth of the poses.
    const some = wholeOutfits(48, assets.catalog, assets.available).filter((_, i) => i % 5 === 2);
    const { outfits, poses } = checkClothes(assets, library, some, { most: 1, share: 1 / 8 });
    expect(poses).toBeGreaterThan(60);
    const mean = outfits.reduce((s, o) => s + o.mean, 0) / outfits.length;
    // Square meters: a hand's back is 0.008.
    expect(mean).toBeLessThan(0.008);
  }, 60_000);

  it('hang over the legs of someone who runs: a troll’s kilt, a robe', () => {
    const outfits = wholeOutfits(48, assets.catalog, assets.available);
    // What of the legs shows through going ahead and back, in a mean pose and at the most (m²).
    // Legs that cross in a sidestep still come through a robe.
    const shows = (key: string, outer: string, region: string) => {
      const o = outfits.find((x) => x.key.startsWith(key))!;
      const { rig, measures } = assets.frames[o.appearance.body.frame];
      const { stand, poses } = posesOf(assets, o, 6, 0.1);
      const gaits = poses.filter((p) => /^(Walk|Jog|Run|Sprint)_(?!.*(Left|Right))/.test(p.clip));
      expect(gaits.length).toBeGreaterThan(30);
      const plan = assets.wardrobe.plan(o.appearance, peopleOf(o), o.equipment);
      const size = sizeOf(o.appearance, measures);
      const { found } = checkClipping(plan, library, rig, stand, gaits, size);
      const skin = found.filter((f) => f.inner === 'skin' && f.outer === outer);
      return skin.find((f) => f.region === region) ?? { seen: 0, mean: 0 };
    };
    // 0.0045 and 0.0009; it was 0.11 and 0.012 with no share for the calves.
    const kilt = shows('gear/41 troll', 'troll.kilt', 'thighs');
    expect(kilt.seen).toBeLessThan(0.02);
    expect(kilt.mean).toBeLessThan(0.003);
    // 0.0004 and 0.00003; it was 0.0066 and 0.0012.
    const robe = shows('gear/12 alv', 'nornir.robe', 'shins');
    expect(robe.seen).toBeLessThan(0.002);
    expect(robe.mean).toBeLessThan(0.0003);
  }, 60_000);

  it('stay on a troll in cloth, leather, mail and plate', () => {
    const own = wholeOutfits(48, assets.catalog, assets.available).filter((o) =>
      o.key.includes('troll'),
    );
    expect(own.length).toBeGreaterThan(5);
    // A fourth of the poses: an eighth is 14, and two or three hard ones among them tell nothing.
    const { outfits, poses } = checkClothes(assets, library, own, { most: 1, share: 1 / 4 });
    expect(poses).toBeGreaterThan(60);
    // 0.0012 to 0.0036 m² of whatever lies beneath.
    for (const o of outfits) expect(o.mean, o.key).toBeLessThan(0.005);
  }, 120_000);

  it('are found out where a garment does not follow the body', () => {
    const o = wholeOutfits(48, assets.catalog, assets.available).find((x) =>
      x.key.includes('human masculine cloth'),
    )!;
    const { rig, measures } = assets.frames[o.appearance.body.frame];
    const { stand, poses } = posesOf(assets, o, 1);
    const plan = assets.wardrobe.plan(o.appearance, peopleOf(o), o.equipment);
    const chest = o.equipment.items.chest!.parts[0];
    // The same garment, hung on the hips alone.
    const stiff = Object.create(library) as MeshLibrary;
    Object.assign(stiff, {
      get(mesh: string, level: number) {
        const m = library.get(mesh, level);
        if (!m || !mesh.startsWith(chest)) return m;
        const joints = m.joints!.map((_, i) => (i % 4 === 0 ? rig.role.pelvis : 0));
        return { ...m, joints, weights: m.weights!.map((_, i) => (i % 4 === 0 ? 255 : 0)) };
      },
    });
    // What is left out cannot come through: here all of it is there.
    const pieces = plan.mesh.pieces.map((p) => ({ ...p, hide: 0 }));
    const whole = { ...plan, mesh: { ...plan.mesh, pieces } };
    const seen = (l: MeshLibrary, at = poses.filter((_, i) => i % 4 === 0)) =>
      checkClipping(whole, l, rig, stand, at, sizeOf(o.appearance, measures)).byPose.reduce(
        (s, v) => s + v,
        0,
      );
    expect(seen(library, [stand])).toBeLessThan(1e-4);
    expect(seen(stiff)).toBeGreaterThan(1.5 * seen(library));
  }, 60_000);
});
