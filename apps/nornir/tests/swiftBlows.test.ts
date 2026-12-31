/**
 * The blows that come at the rules' paces, drawn (WP-2.172): the slow ones gathered through a long
 * wind-up and struck as fast as they were recorded, whoever strikes with whatever.
 *
 * And the blows of one that rages as a wolf (WP-2.169), drawn: half again as many as a
 * calm one's, each with the wind-up it always had. That every one is seen to land when the rules
 * say, on every people's body; that none is cut off before its stroke is over; and that the arms
 * go over into the next wind-up without a jerk. No interval has to be held up from below for it.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { CharacterAssets } from '../src/app/character/assets';
import { CharacterFigure } from '../src/app/character/figure';
import { changed } from '../src/app/character/wardrobe';
import { gatheredAt, strokeOf } from '../src/game/animation';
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
        // is taken from what there is to spare: 0.025 s is left to a frostalv at 15 a second.
        expect(rage.spare, what).toBeGreaterThan(fps === 15 ? 0 : 0.05);
        // Into the next wind-up it goes slower than any blow it strikes unhurried.
        if (fps === 240) expect(rage.turning, what).toBeLessThan(0.8 * calm.fastest);
      }
    },
    60_000,
  );
});

/** One blow with `windup`, from a guard: how fast the clip and the hand went, from when it began. */
async function blow(people: string, arms: string, variant: 1 | 2 | 3, windup?: number) {
  const fps = 120;
  const who = armedWith(changed(defaultPlayer(), { people }), arms, assets.catalog)!;
  const figure = new CharacterFigure(assets, bareSurface(assets), {
    appearance: who.appearance,
    equipment: setDrawn(who.equipment, true),
  });
  await figure.ready;
  const { animator, drive } = figure;
  const { rig, model, state } = animator;
  drive.stance = 'combat';
  drive.drawn = true;
  const seen = { distance: 0, visible: true };
  for (let i = 0; i < fps; i++) figure.update(1 / fps, seen);
  drive.events.push({ type: 'attack', windup: windup ?? 0.6, variant });
  figure.update(1 / fps, seen);
  const clip = animator.blow!;
  const lands = clip.markers.impact!;
  // As recorded, where no wind-up is given: its own.
  if (windup === undefined) {
    figure.update(4, seen);
    drive.events.push({ type: 'attack', windup: lands, variant });
    figure.update(1 / fps, seen);
  }
  const bone = clip.markers.strikes === 'left' ? rig.role.handL : rig.role.handR;
  const gathers = gatheredAt(clip, rig, lands);
  const at = () => [0, 1, 2].map((k) => model.t[bone * 3 + k]);
  const steps: { time: number; rate: number; hand: number }[] = [];
  let [time, hand] = [state.actionTime, at()];
  let took = 1 / fps;
  let landed = 0;
  while (state.action === 'attack' && state.actionTime < lands + 0.1) {
    figure.update(1 / fps, seen);
    took += 1 / fps;
    if (animator.impact) landed = took;
    const now = at();
    const far = Math.hypot(...now.map((x, k) => x - hand[k]));
    steps.push({ time: state.actionTime, rate: (state.actionTime - time) * fps, hand: far * fps });
    [time, hand] = [state.actionTime, now];
  }
  figure.dispose();
  return { steps, landed, gathers, lands };
}

describe('the guard between two blows', () => {
  /** How far a bone goes about in `seconds` of it (m), to the side, up and forward. */
  const goes = async (people: string, shape: string | null) => {
    const who = armedWith(changed(defaultPlayer(), { people }), 'sword.dagger', assets.catalog)!;
    const figure = new CharacterFigure(assets, bareSurface(assets), {
      appearance: who.appearance,
      equipment: setDrawn(who.equipment, true),
      ...(shape ? { shape: { id: shape } } : {}),
    });
    await figure.ready;
    const { animator, drive } = figure;
    drive.stance = 'combat';
    drive.drawn = true;
    const { rig, model } = animator;
    const { head, footL, footR } = rig.role;
    const box = (bones: readonly number[], seconds: number) => {
      const least = bones.map(() => [Infinity, Infinity, Infinity]);
      const most = bones.map(() => [-Infinity, -Infinity, -Infinity]);
      for (let i = 0; i < 60 * seconds; i++) {
        figure.update(1 / 60, { distance: 0, visible: true });
        bones.forEach((b, n) => {
          for (let k = 0; k < 3; k++) {
            least[n][k] = Math.min(least[n][k], model.t[b * 3 + k]);
            most[n][k] = Math.max(most[n][k], model.t[b * 3 + k]);
          }
        });
      }
      const size = who.appearance.height;
      return bones.map((_, n) => most[n].map((x, k) => (x - least[n][k]) / size));
    };
    box([head], 1.5);
    const [h, l, r] = box([head, footL, footR], 6);
    figure.dispose();
    return { head: Math.max(h[0], h[2]), feet: Math.max(...l, ...r) };
  };

  it.each(foeKind('barsark').peoples!)(
    'is no post’s: the weight goes from foot to foot, a beast’s more, and the feet stay: %s',
    async (people) => {
      const person = await goes(people, null);
      expect(person.head).toBeGreaterThan(0.04);
      expect(person.head).toBeLessThan(0.1);
      expect(person.feet).toBeLessThan(0.012);
      for (const shape of ['bear', 'wolf']) {
        const beast = await goes(people, shape);
        expect(beast.head / person.head, shape).toBeGreaterThan(1.5);
        expect(beast.feet, shape).toBeLessThan(0.02);
      }
    },
    60_000,
  );
});

describe('a blow with a long warning', () => {
  it.each([
    ['human', 'sword', 'rovare'],
    ['human', 'greatsword', 'draug'],
    ['dvarg', 'maul', 'rovare'],
    ['alv', 'sword.dagger', 'rovare'],
    ['vatte', 'sword', 'rovare'],
    ['vatte', 'mace.axe', 'barsark'],
    ['troll', 'mace.axe', 'barsark'],
    ['troll', 'maul', 'rovare'],
  ] as const)(
    'is gathered and then struck as fast as it was recorded: %s, %s, as the %s has it',
    async (people, arms, kind) => {
      const { windup } =
        FOES.variants[foeVariant(kind, kind === 'draug' ? null : people, 'human')].swing;
      for (const variant of [1, 2, 3] as const) {
        const what = `${arms} ${variant}`;
        const own = await blow(people, arms, variant);
        const slow = await blow(people, arms, variant, windup);
        expect(slow.landed, what).toBeCloseTo(windup, 1);
        const most = (b: typeof own) =>
          Math.max(...b.steps.filter((x) => x.time > b.gathers + 0.02).map((x) => x.hand));
        // Within a tenth of the recorded blow's own speed; where the wind-up is a trifle shorter
        // than the clip's, as much faster as that.
        const quicker = Math.max(1, own.lands / windup);
        expect(most(slow) / most(own), what).toBeGreaterThan(0.9);
        expect(most(slow) / most(own), what).toBeLessThan(1.1 * quicker);
        for (const x of slow.steps) {
          // It never goes back and never stops dead before it is gathered.
          if (x.time < 0.97 * slow.gathers) expect(x.rate, what).toBeGreaterThan(0.05);
          if (x.time > slow.gathers + 0.02) expect(x.rate, what).toBeGreaterThan(0.99);
        }
      }
    },
    60_000,
  );
});
