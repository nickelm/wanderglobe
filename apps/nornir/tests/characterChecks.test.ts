/**
 * Short versions of the character checks (P-051) with bounds that hold the state they reached:
 * `tools/characters/checks.preview.ts` runs them whole and writes the numbers down.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { CharacterAssets } from '../src/app/character/assets';
import type { MeshLibrary } from '../src/app/character/library';
import { BODY_FRAMES, peopleById, PEOPLES } from '../src/game/character/peoples';
import { plainBody } from '../tools/characters/checksBodies';
import { timeCosts, triangleCosts } from '../tools/characters/checksCost';
import { blowSlides, clipSlides, moveSlides } from '../tools/characters/checksFeet';
import {
  checkSkeletons,
  compareRig,
  readManifest,
  weightProblems,
} from '../tools/characters/checksFiles';
import { loadForChecks } from '../tools/characters/checksLoad';
import { wholeOutfits } from '../tools/characters/checksOutfits';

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
    // Five peoples, three sets of three blows.
    expect(blows).toHaveLength(45);
    // 0.044 m at the most; a frostalv's was 0.21 in `Staff_Thrust` while the foot stayed low.
    for (const b of blows) expect(b.slide, `${b.people}, ${b.clip}`).toBeLessThan(0.06);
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
