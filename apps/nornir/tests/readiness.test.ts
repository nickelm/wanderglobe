/** Gear and buffs, and what they make of the speeds and the health (WP-2.240, D-1441). */
import { describe, expect, it } from 'vitest';
import { build, spellsOf, STRENGTHS } from '../src/game/classes';
import type { Build, ClassId } from '../src/game/classes';
import { arm } from '../src/game/combat';
import { foesArena } from './foesArena';

function one(of: Build, weapons: never[], buffed: boolean) {
  const { combat, events, run, place } = foesArena();
  place(0, 0, 0);
  combat.protect('player', {}, of.level);
  arm(combat, 'player', of, { weapons, shield: false, armor: 'cloth' });
  if (buffed) combat.strengthen('player');
  const f = combat.get('player');
  return { combat, events, run, f, every: combat.explain('player').every };
}
const at50 = (id: ClassId, more: Partial<Build> = {}): Build => ({
  class: id,
  level: 50,
  people: 'human',
  geared: true,
  ...more,
});

describe('one in the best gear and with all that strengthens', () => {
  it('casts the strike of 2.6 s in 1.5 at level 50, and in 2.5 with neither', () => {
    const { combat, f, events, run } = one(at50('mage'), ['staff'] as never[], true);
    combat.add({ ...combat.playerSpec('foe', 'Foe'), side: 'hostile', health: 9999 });
    combat.pose('foe', f.feet.clone().addScaled(f.forward, 15), Math.PI);
    run(0.1);
    combat.select('player', 'foe');
    combat.cast('player', 'shardStrike');
    run(0.1);
    const cast = events.find((e) => e.type === 'cast');
    expect((cast as { duration: number }).duration).toBeCloseTo(1.5, 1);
    expect(spellsOf(at50('mage', { geared: false }))[0].cast).toBeCloseTo(2.5, 1);
  });

  it('swings two axes in under 2.2 s, and in 3.5 or so with neither', () => {
    const axes = ['axe', 'axe'] as never[];
    expect(one(at50('lightTank'), axes, true).every).toBeLessThan(2.2);
    expect(one(at50('lightTank', { geared: false }), axes, false).every).toBeGreaterThan(3.3);
  });

  it('has the health Niklas gave for it: a caster some 1,500, a tank some 2,500', () => {
    expect(one(at50('mage'), ['staff'] as never[], true).f.full / 1500).toBeCloseTo(1, 0);
    expect(one(at50('tank'), ['sword'] as never[], true).f.full / 2500).toBeCloseTo(1, 0);
  });

  it('gets 1.5 points a level from its items, and 4 of health', () => {
    const [bare, geared] = [build(at50('tank', { geared: false })), build(at50('tank'))];
    for (const a of ['strength', 'constitution', 'dexterity', 'quickness'] as const)
      expect(geared.attributes[a] - bare.attributes[a]).toBe(75);
    expect(geared.attributes.piety).toBe(bare.attributes.piety);
    expect(geared.health - bare.health).toBeGreaterThan(200);
  });

  it('feels one of the two spells of might that are of one kind, the greater', () => {
    const { f, combat } = one(
      at50('priest', { trains: 'strengthening' }),
      ['mace'] as never[],
      true,
    );
    const { strength } = f.charmed.strengths.gifts;
    const own = f.spec.spells!.find((s) => s.id === 'ownMight')!;
    f.charmed.strengths.lay(own, 'player', combat.time);
    const { gives } = own.does as { gives: { strength: number } };
    const lent = STRENGTHS.lendMight.of(50, 0).does.gives.strength!;
    expect(f.charmed.strengths.gifts.strength).toBe(strength! + Math.max(0, gives.strength - lent));
  });

  it('keeps the buffs as its class and its spells change', () => {
    const { combat, f } = one(at50('tank'), ['sword'] as never[], true);
    const none = { weapons: ['mace'], shield: false, armor: null } as never;
    for (const id of ['shaman', 'mage', 'tank'] as const) {
      arm(combat, 'player', at50(id), none);
      expect(f.charmed.strengths.size, id).toBe(9);
    }
  });

  it('loses the buffs, not the gear, as it falls', () => {
    const { combat, f } = one(at50('tank'), ['sword'] as never[], true);
    expect(f.charmed.strengths.size).toBe(9);
    combat.fall('player', 99999 as never);
    combat.revive('player');
    expect(f.charmed.strengths.size).toBe(0);
    expect(f.spec.health).toBe(build(at50('tank')).health);
  });
});
