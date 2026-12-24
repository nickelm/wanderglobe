/**
 * Short versions of the character checks (P-051) with bounds that hold the state they reached:
 * `tools/characters/checks.preview.ts` runs them whole and writes the numbers down.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { limbsOf } from '../src/app/character/abody';
import type { CharacterAssets } from '../src/app/character/assets';
import type { MeshLibrary } from '../src/app/character/library';
import { sizeOf } from '../src/app/character/carriage';
import { buildLevel } from '../src/app/character/merge';
import { BODY_FRAMES, peopleById, PEOPLES } from '../src/game/character/peoples';
import { checkClipping } from '../tools/characters/checksClip';
import { checkClothes, posesOf } from '../tools/characters/checksClothes';
import { plainBody } from '../tools/characters/checksBodies';
import { timeCosts, triangleCosts } from '../tools/characters/checksCost';
import { blowSlides, clipSlides, moveSlides } from '../tools/characters/checksFeet';
import {
  checkSkeletons,
  compareRig,
  readManifest,
  weightProblems,
} from '../tools/characters/checksFiles';
import { heldCast, heldDepths, heldFound } from '../tools/characters/checksHeld';
import { loadForChecks } from '../tools/characters/checksLoad';
import { peopleOf, wholeOutfits } from '../tools/characters/checksOutfits';

let assets: CharacterAssets;
let library: MeshLibrary;
beforeAll(async () => {
  ({ assets, library } = await loadForChecks());
}, 60_000);

describe('the files', () => {
  it('are all on the one skeleton, weights whole and on bones there are', async () => {
    const { problems, read } = await checkSkeletons();
    expect(problems).toEqual([]);
    expect(read).toHaveLength(2);
  });

  it('would be refused with a bone out of order, moved, or a weight astray', async () => {
    const rig = (await readManifest()).rigs.masculine;
    const nodes = rig.names.map((name, i) => ({
      name,
      children: Array.from(rig.parent).flatMap((p, k) => (p === i ? [k] : [])),
      translation: [0, 1, 2].map((k) => rig.restT[i * 3 + k]) as [number, number, number],
      rotation: [0, 1, 2, 3].map((k) => rig.restR[i * 4 + k]) as [number, number, number, number],
    }));
    expect(compareRig(nodes, rig)).toEqual([]);
    expect(compareRig(nodes, rig, [...rig.names].reverse())).toHaveLength(1);
    const far = nodes.map((n, i) => (i === 5 ? { ...n, translation: [0, 0, 9] as const } : n));
    expect(compareRig(far as typeof nodes, rig)).toHaveLength(1);
    expect(weightProblems([0, 1, 0, 0], [0.5, 0.5, 0, 0], 2)).toEqual([]);
    expect(weightProblems([0, 1, 0, 0], [0.5, 0.4, 0, 0], 2)).toHaveLength(1);
    expect(weightProblems([0, 7, 0, 0], [0.5, 0.5, 0, 0], 2)).toHaveLength(1);
  });
});

describe('the clips', () => {
  it('leave no state of any weapon without one', () => {
    for (const frame of BODY_FRAMES) expect(assets.frames[frame].clips.report.missing).toEqual([]);
  });

  it('keep standing feet in place, whichever way and however short the legs', () => {
    // At its own speed no walk or run slides more than a few centimeters.
    const ahead = clipSlides(assets).filter((c) =>
      /fwd|forward|^(walk|jog|sprint|run)/i.test(c.clip),
    );
    expect(ahead.length).toBeGreaterThan(2);
    const moves = moveSlides(assets, 2.5);
    for (const m of moves) expect(m.mean, `${m.people}, ${m.move}`).toBeLessThan(0.04);
  });

  it('lift the foot a troll steps with in its blows', () => {
    const blows = blowSlides(assets, [plainBody(peopleById('troll')!)]);
    expect(blows).toHaveLength(9);
    // 0.02 m at the most; it was 0.3 while the foot was dragged along the ground.
    for (const b of blows) expect(b.slide, b.clip).toBeLessThan(0.04);
  });

  it('lift the foot everyone else steps with in a blow', () => {
    const blows = blowSlides(
      assets,
      PEOPLES.filter((p) => p.id !== 'troll').map((p) => plainBody(p)),
    );
    // Four peoples, three sets of three blows.
    expect(blows).toHaveLength(36);
    // 0.044 m at the most; an alv's was 0.21 in `Staff_Thrust` while the foot stayed low.
    for (const b of blows) expect(b.slide, `${b.people}, ${b.clip}`).toBeLessThan(0.06);
  });
});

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
  }, 60_000);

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

describe('what is held', () => {
  const people = (id: string) => plainBody(peopleById(id)!);

  it('does not stay in the legs or the hips, on the people whose legs are most in its way', async () => {
    // The worst three sets of all: as the clips have them, for 1.2 s at a time.
    for (const weapon of ['staff', 'bow', 'twoHanded'] as const) {
      const rows = await heldDepths(assets, library, people('dvarg'), weapon);
      for (const r of rows) {
        // A clip that swings it through a leg takes a few frames: at most 0.13 s.
        expect(r.long, `${weapon}, ${r.doing}: ${r.legs.toFixed(3)} m`).toBeLessThan(0.2);
        expect(r.legs, `${weapon}, ${r.doing}`).toBeLessThan(0.09);
        // No blow goes through the head it is swung round: `TwoHanded_Sweep` did, by 67 mm.
        if (r.doing.startsWith('attack') && r.bone === 'Head')
          expect(r.depth, `${weapon}, ${r.doing}, the head`).toBeLessThan(0.035);
      }
    }
  }, 60_000);

  it('goes into nothing with a weapon in each hand, nor do the two go through each other', async () => {
    // Axes have the heads that catch on each other: with them everybody, the narrow frames too.
    for (const { id, frames } of PEOPLES)
      for (const [weapons, frame] of [
        ...frames.map((f) => ['axes', f] as const),
        ['swords', frames[0]] as const,
      ]) {
        const found = await heldFound(assets, library, people(id), weapons, frame);
        const { depths, pairs } = found;
        const who = `${id} ${frame}, ${weapons}`;
        for (const r of depths) {
          const what = `${who}, ${r.hand}, ${r.doing}: ${r.bone}`;
          // 34 mm at the most as measured, in the thumb a troll draws past; nothing in the legs.
          expect(r.depth, what).toBeLessThan(0.045);
          expect(r.legs, what).toBeLessThan(0.025);
          expect(r.long, what).toBe(0);
        }
        for (const p of pairs) {
          expect(p.passes, `${who}, ${p.doing}, at ${p.passed} s`).toBe(0);
          // A graze is a few frames; they were in each other for as long as a guard was held.
          expect(p.stretch, `${who}, ${p.doing}`).toBeLessThan(0.06);
        }
        expect(pairs.length).toBeGreaterThan(10);
      }
  }, 120_000);

  it('is kept out of limbs as thick as the body, not as its skirts', () => {
    const limbs = (plan: ReturnType<CharacterAssets['wardrobe']['plan']>) =>
      limbsOf(buildLevel(plan.mesh, library, 0), assets.frames.masculine.rig, plan.mesh.pieces);
    const bare = (id: string) => {
      const { appearance, equipment } = heldCast(assets, people(id), 'staff', 'masculine');
      return limbs(assets.wardrobe.plan(appearance, peopleById(id)!, equipment));
    };
    const human = bare('human');
    for (let i = 0; i < 4; i++) {
      expect(human.radius[i * 2]).toBeGreaterThan(0.05);
      expect(human.radius[i * 2]).toBeLessThan(0.14);
    }
    // Left and right alike. A troll's are thicker even before its bones stretch them.
    expect(human.radius[0]).toBeCloseTo(human.radius[4], 1);
    expect(bare('troll').radius[0]).toBeGreaterThan(human.radius[0]);
    const robed = wholeOutfits(48, assets.catalog, assets.available).filter(
      (o) => o.appearance.people === 'human' && o.appearance.body.frame === 'masculine',
    );
    const plans = robed
      .map((o) => assets.wardrobe.plan(o.appearance, peopleOf(o), o.equipment))
      .filter((p) => p.robed);
    expect(plans.length).toBeGreaterThan(0);
    for (const p of plans)
      for (let i = 0; i < 8; i++) expect(limbs(p).radius[i]).toBeLessThan(1.5 * human.radius[i]);
  });
});

describe('the budget', () => {
  it('of triangles holds at every level', () => {
    const all = triangleCosts(assets, library, wholeOutfits(30, assets.catalog, assets.available));
    const most = [0, 1, 2].map((l) => Math.max(...all.map((c) => c.triangles[l])));
    expect(most[0]).toBeLessThan(30_000);
    expect(most[1]).toBeLessThan(10_000);
    expect(most[2]).toBeLessThan(3_000);
  });

  it('of draws and of time holds for 31 characters', async () => {
    const outfits = wholeOutfits(31, assets.catalog, assets.available);
    const c = await timeCosts(assets, outfits, 60);
    expect(c.draws).toBe(31);
    expect(c.triangles).toBeLessThan(300_000);
    // Some 0.8 ms on a quiet machine; the bound allows for a busy one.
    expect(c.crowd).toBeLessThan(8);
  }, 60_000);
});
