/**
 * A swing in words (WP-2.172), as the fight's frames show it: the player's by weapon and people,
 * and a foe's while something lies on it.
 */
import { describe, expect, it } from 'vitest';
import { swingsOtherwise, swingWords } from '../src/app/proving/swingText';
import { NO_SHAPE, IN_SHAPE, playerSwing, SHAPE_GIFTS } from '../src/game/combat';
import { PEOPLES } from '../src/game/character/peoples';
import { explainSwing, WEAPONS } from '../src/game/rules';
import type { WeaponTypeId } from '../src/game/rules';

const calm = { ...NO_SHAPE, haste: 0 };
const words = (weapons: WeaponTypeId[], people = 'human', on = calm) =>
  swingWords(
    explainSwing(playerSwing(weapons, people), { ...on, haste: on.haste + on.swift }),
    weapons.length === 0,
  );

describe('a swing in words', () => {
  it('says how often and how hard, and what makes it so', () => {
    expect(words(['sword'])).toEqual({
      swing: 'Swing 3.5 s · blow 81–113',
      made: 'sword 3.6 s, quickness −0.1 s',
    });
    expect(words(['maul'], 'troll')).toEqual({
      swing: 'Swing 5.7 s · blow 165–231',
      made: 'maul 5.5 s, quickness +0.2 s',
    });
    expect(words(['sword', 'dagger'], 'alv').made).toBe('sword and dagger 3.0 s, quickness −0.2 s');
    // A dvärg's quickness is neither good nor bad, and is not spoken of.
    expect(words(['axe'], 'dvarg').made).toBe('axe 3.8 s');
    expect(words([]).made).toBe('bare hands, as a sword 3.6 s, quickness −0.1 s');
  });

  it('says what hastens it, slows it and makes it critical', () => {
    const wolf = words(['sword'], 'human', { ...calm, ...IN_SHAPE, ...SHAPE_GIFTS.wolf });
    expect(wolf.swing).toMatch(/^Swing 2.4 s · blow 89–226 critical$/);
    expect(wolf.made).toBe('sword 3.6 s, quickness −0.1 s, haste −1.2 s');
    const bear = words(['axe', 'axe'], 'human', { ...calm, ...IN_SHAPE, ...SHAPE_GIFTS.bear });
    expect(bear).toEqual({
      swing: 'Swing 3.7 s · blow 142–360 critical',
      made: 'axe and axe 3.8 s, quickness −0.1 s, blow +50%',
    });
    expect(words(['sword'], 'human', { ...calm, haste: -1 / 3 })).toEqual({
      swing: 'Swing 4.7 s · blow 81–113',
      made: 'sword 3.6 s, quickness −0.1 s, slow swing +1.2 s',
    });
    expect(words(['dagger'], 'human', { ...calm, haste: 0.6 }).made).toBe(
      'dagger 2.4 s, haste −1.4 s, no swing is under 1.5 s',
    );
    // A beast has teeth, and nothing of a weapon to tell.
    const bite = explainSwing({ interval: 1.8, damage: [9, 13], windup: 0.5, arc: 1 });
    expect(swingWords(bite)).toEqual({ swing: 'Swing 1.8 s · blow 9–13', made: '' });
  });

  it('is told of a foe only while something lies on it', () => {
    expect(swingsOtherwise(calm)).toBe(false);
    expect(swingsOtherwise({ ...calm, haste: -1 / 3 })).toBe(true);
    for (const id of ['bear', 'wolf', 'boar'])
      expect(swingsOtherwise({ ...calm, ...IN_SHAPE, ...SHAPE_GIFTS[id] })).toBe(true);
    // The stag's health changes no swing.
    expect(swingsOtherwise({ ...calm, ...IN_SHAPE, ...SHAPE_GIFTS.stag })).toBe(false);
  });

  it('is short enough for a phone’s frame, whoever swings whatever', () => {
    for (const { id } of PEOPLES)
      for (const w of Object.keys(WEAPONS) as WeaponTypeId[])
        for (const on of [{}, { haste: 1 / 3 }, { haste: -1 / 3 }])
          expect(words([w], id, { ...calm, ...on }).swing.length).toBeLessThan(28);
  });
});
