/**
 * The blows of one that rages as a wolf (WP-2.169), drawn: half again as many as a
 * calm one's, each with the wind-up it always had. That every one is seen to land when the rules
 * say, on every people's body; that none is cut off before its stroke is over; and that the arms
 * go over into the next wind-up without a jerk. No interval has to be held up from below for it.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { CharacterAssets } from '../src/app/character/assets';
import { CharacterFigure } from '../src/app/character/figure';
import { changed } from '../src/app/character/wardrobe';
import { strokeOf } from '../src/app/fx/stroke';
import { armedWith } from '../src/app/proving/armory';
import { peopleById } from '../src/game/character/peoples';
import { defaultPlayer } from '../src/game/character/player';
import { SHAPE_GIFTS } from '../src/game/combat';
import { foeKind, FOES, foeSwing, foeVariant } from '../src/game/foes';
import { setDrawn } from '../src/game/items';
import { hasted } from '../src/game/rules';
import { bareSurface, loadForChecks } from '../tools/characters/checksLoad';

let assets: CharacterAssets;
beforeAll(async () => {
  assets = (await loadForChecks()).assets;
}, 60_000);

const RAGING = SHAPE_GIFTS.wolf.swift!;

/** One that strikes without a pause for `seconds`, with a sword, a dagger and that much `haste`. */
async function strikes(people: string, haste: number, fps: number, seconds: number) {
  const n = FOES.variants[foeVariant('ulvhedin', people, 'human')];
  const { interval, windup } = foeSwing(n, peopleById(people)!, ['sword', 'dagger']);
  const who = armedWith(changed(defaultPlayer(), { people }), 'sword.dagger', assets.catalog)!;
  const figure = new CharacterFigure(assets, bareSurface(assets), {
    appearance: who.appearance,
    equipment: setDrawn(who.equipment, true),
    shape: { id: 'wolf' },
  });
  await figure.ready;
  figure.drive.stance = 'combat';
  figure.drive.drawn = true;
  const { animator } = figure;
  const { rig, model, state } = animator;
  const hands = [rig.role.handR, rig.role.handL] as const;
  const before = new Float64Array(6);
  const due: number[] = [];
  const landed: number[] = [];
  /** From the end of a stroke to the next wind-up, in the clip's time (s): the least there was. */
  let spare = Infinity;
  /** How fast a hand went: at all, and in the first 0.15 s of a wind-up (m/s). */
  let fastest = 0;
  let turning = 0;
  let next = 1;
  let begun = -Infinity;
  for (let i = 1; i <= seconds * fps; i++) {
    const t = i / fps;
    // The frame before has it land there, or the stroke it had is over by now.
    if (t >= next && t < seconds - 1) {
      const { blow } = animator;
      if (blow) {
        const { strikes: by = 'right', impact, second } = blow.markers;
        for (const h of [0, 1] as const) {
          if (by !== 'both' && (by === 'left') !== (h === 1)) continue;
          const at = h === 1 && by === 'both' ? (second ?? impact!) : impact!;
          const axis = figure.haftIn(h === 0 ? 'mainHand' : 'offHand');
          const stroke = strokeOf(blow, rig, hands[h], axis, at);
          spare = Math.min(spare, state.actionTime - stroke.to);
        }
      }
      figure.drive.events.push({ type: 'attack', windup });
      due.push(t + windup);
      begun = t;
      next += hasted(interval, haste);
    }
    figure.update(1 / fps, { distance: 0, visible: true });
    for (const e of figure.events)
      if (e.type === 'impact' && !(landed.length && t - landed[landed.length - 1] < 0.2))
        landed.push(t);
    hands.forEach((bone, h) => {
      let d = 0;
      for (let k = 0; k < 3; k++) {
        const x = model.t[bone * 3 + k];
        d += (x - before[h * 3 + k]) ** 2;
        before[h * 3 + k] = x;
      }
      if (t < 1.5) return;
      fastest = Math.max(fastest, Math.sqrt(d) * fps);
      if (t - begun < 0.15) turning = Math.max(turning, Math.sqrt(d) * fps);
    });
  }
  figure.dispose();
  return { due, landed, spare, fastest, turning };
}

describe('the blows of a rage as a wolf', () => {
  it.each(foeKind('ulvhedin').peoples!)(
    'are drawn whole, each at its time, one after the other: %s',
    async (people) => {
      const calm = await strikes(people, 0, 240, 18);
      // Down to the slowest a page is played at.
      for (const fps of [15, 30, 60, 240]) {
        const rage = await strikes(people, RAGING, fps, 24);
        const what = `${people} at ${fps} frames a second`;
        // As many as were announced, and each within a frame of its moment.
        expect(rage.due.length, what).toBeGreaterThan(9);
        expect(rage.landed.length, what).toBe(rage.due.length);
        rage.landed.forEach((t, i) =>
          expect(Math.abs(t - rage.due[i]), `${what}, blow ${i}`).toBeLessThan(1.5 / fps),
        );
        // The stroke of either hand is over before the arm is drawn back again. A frame's length
        // is taken from what there is to spare: 0.025 s is left to an alv at 15 a second.
        expect(rage.spare, what).toBeGreaterThan(fps === 15 ? 0 : 0.05);
        // Into the next wind-up it goes slower than any blow it strikes unhurried.
        if (fps === 240) expect(rage.turning, what).toBeLessThan(0.8 * calm.fastest);
      }
    },
    60_000,
  );
});
