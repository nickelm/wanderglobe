/**
 * Short versions of the checks of what is held (P-051), apart from `characterChecks.test.ts` so that the
 * slow ones run beside each other. `tools/characters/checks.preview.ts` runs them whole.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { limbsOf } from '../src/app/character/abody';
import type { CharacterAssets } from '../src/app/character/assets';
import type { MeshLibrary } from '../src/app/character/library';
import { buildLevel } from '../src/app/character/merge';
import { peopleById, PEOPLES } from '../src/game/character/peoples';
import { plainBody } from '../tools/characters/checksBodies';
import { armsInHead, heldCast, heldDepths, heldFound } from '../tools/characters/checksHeld';
import { loadForChecks } from '../tools/characters/checksLoad';
import { peopleOf, wholeOutfits } from '../tools/characters/checksOutfits';

let assets: CharacterAssets;
let library: MeshLibrary;
beforeAll(async () => {
  ({ assets, library } = await loadForChecks());
}, 60_000);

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

  // Axes have the heads that catch on each other: with them everybody, the narrow frames too.
  it.each(PEOPLES)(
    'goes into nothing with a weapon in each hand, nor do the two go through each other: $id',
    async ({ id, frames }) => {
      for (const [weapons, frame] of [
        ...frames.map((f) => ['axes', f] as const),
        ['swords', frames[0]] as const,
      ]) {
        const found = await heldFound(assets, library, people(id), weapons, frame);
        const { depths, pairs } = found;
        const who = `${id} ${frame}, ${weapons}`;
        for (const r of depths) {
          const what = `${who}, ${r.hand}, ${r.doing}: ${r.bone}`;
          // Nothing in the legs. Only a sword at the size it is drawn (D-1219) grazes the hip on its way
          // out and back, for two frames: 66 mm on the dvärg, the shortest in the leg, and 78 mm on
          // the firbolg, broad of hip.
          const passing = weapons === 'swords' && /draw|sheathe/.test(r.doing);
          const graze = id === 'firbolg' ? 0.085 : 0.075;
          expect(r.depth, what).toBeLessThan(passing ? graze : 0.045);
          expect(r.legs, what).toBeLessThan(passing ? graze : 0.025);
          if (passing) expect(r.long, what).toBeLessThan(0.05);
          else expect(r.long, what).toBe(0);
        }
        for (const p of pairs) {
          expect(p.passes, `${who}, ${p.doing}, at ${p.passed} s`).toBe(0);
          // A graze is a few frames; they were in each other for as long as a guard was held.
          // But a troll's axes, whose heads are the largest, rest on each other where its guard crosses
          // them and as it draws breath for the roar.
          const rests = id === 'troll' && weapons === 'axes' && /block|breath/.test(p.doing);
          expect(p.stretch, `${who}, ${p.doing}`).toBeLessThan(rests ? 0.4 : 0.06);
        }
        // The set and the roar, and each blow that takes over while the weapons are thrust up.
        expect(pairs.length).toBeGreaterThan(20);
        // 31 mm in the troll's blow with both hands; as the weapons go up, nobody's do.
        const arms = await armsInHead(assets, library, people(id), frame);
        expect(arms.depth, `${who}, ${arms.doing}, the arms`).toBeLessThan(0.035);
        if (/roar|up/.test(arms.doing)) expect(arms.depth, who).toBeLessThan(0.02);
      }
    },
    120_000,
  );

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
