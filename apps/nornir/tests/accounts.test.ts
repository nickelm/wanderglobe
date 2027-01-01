/** The sums of the main window (WP-2.291a): their parts come to what the rules fight by. */
import { describe, expect, it } from 'vitest';
import {
  armorSums,
  attributeSums,
  defenseSums,
  giftSums,
  healthSums,
  swingSums,
} from '../src/app/proving/mainAccounts';
import {
  armorWorn,
  build,
  CLASS_IDS,
  CLASSES,
  lineStyles,
  spellLine,
  stylesOf,
} from '../src/game/classes';
import type { Build, ClassId, Spell } from '../src/game/classes';
import {
  arm,
  castsBy,
  Combat,
  explainAttribute,
  explainHealth,
  explainMana,
} from '../src/game/combat';
import { ATTRIBUTE_IDS, evadeChance, explainDefense, parryChance } from '../src/game/rules';

const PLAYER = 'player';
function one(id: ClassId, level: number, { geared = true, ready = true, hands = ['sword'] } = {}) {
  const combat = new Combat({ seed: 1, attempt: 1, styles: 'lines' });
  combat.add(combat.playerSpec());
  const of: Build = { class: id, level, people: 'troll', geared };
  const weapons = (id === 'mage' || id === 'summoner' ? ['staff'] : hands) as never;
  arm(combat, PLAYER, of, { weapons, shield: id === 'tank', armor: armorWorn(of) });
  combat.strengthen(PLAYER, ready);
  return { combat, of, me: combat.get(PLAYER) };
}
const sum = (xs: readonly { adds: number }[]) => xs.reduce((s, x) => s + x.adds, 0);

describe('where a number comes from', () => {
  it.each(CLASS_IDS)('%s: the parts come to the whole, geared and strengthened or not', (id) => {
    for (const level of [1, 20, 50])
      for (const geared of [true, false])
        for (const ready of [true, false]) {
          const { combat, of, me } = one(id, level, { geared, ready });
          for (const a of ATTRIBUTE_IDS) {
            const { parts, total } = explainAttribute(me, of, a, combat.time);
            expect(sum(parts), a).toBeCloseTo(total, 6);
            if (!ready) expect(total, a).toBe(build(of).attributes[a]);
          }
          const health = explainHealth(me, of);
          expect(health.total).toBe(me.full);
          expect(sum(health.parts)).toBeCloseTo(me.full, 6);
          const mana = explainMana(me, of);
          expect(mana === null).toBe(castsBy(of) === null);
          if (mana) expect(sum(mana.parts)).toBeCloseTo(me.fullMana, 6);
        }
  });

  it('the defense one is told of is the one that is asked of a blow', () => {
    const { combat, of, me } = one('lightTank', 50);
    const guard = combat.guardNow(me);
    const points = (a: 'dexterity' | 'quickness') => explainAttribute(me, of, a, combat.time).total;
    expect(guard.dexterity).toBe(points('dexterity'));
    expect(guard.quickness).toBe(points('quickness'));
    for (const [how, chance] of [
      ['evade', evadeChance],
      ['parry', parryChance],
    ] as const) {
      const a = explainDefense(how, guard)!;
      expect(a.total).toBe(chance(guard));
      expect(a.total).toBeCloseTo(Math.min(a.most, a.base + a.rank + a.attributes), 9);
    }
    expect(explainDefense('block', guard)).toBeNull();
  });

  it('a curse and a disease are parts too, and no attribute goes under 0', () => {
    const { combat, of, me } = one('tank', 20, { ready: false });
    me.charmed.curses.strength = { points: 30, until: 99 };
    me.ails.diseased = 99;
    const weak = explainAttribute(me, of, 'strength', combat.time);
    expect(weak.parts.map((p) => p.from)).toEqual(
      expect.arrayContaining(['people', 'level', 'gear', 'curse', 'disease']),
    );
    expect(sum(weak.parts)).toBeCloseTo(weak.total, 6);
    me.charmed.curses.strength.points = 9999;
    const none = explainAttribute(me, of, 'strength', combat.time);
    expect(none.total).toBe(0);
    expect(sum(none.parts)).toBeCloseTo(0, 6);
  });

  it('the rows of a swing come to its time, with haste and at the floor', () => {
    const seconds = (s: string) => Number(s.replace('−', '-').replace(' s', ''));
    for (const hands of [['dagger'], ['greataxe'], ['axe', 'axe']])
      for (const level of [5, 50])
        for (const ready of [true, false]) {
          const { combat, me } = one('lightTank', level, { ready, hands });
          const [time] = swingSums(combat, me);
          const all = time.rows.reduce((s, r) => s + seconds(r.value), 0);
          expect(all, time.rows.map((r) => `${r.name} ${r.value}`).join()).toBeCloseTo(
            seconds(time.total!),
            1,
          );
        }
  });

  it('of two of a kind the greater counts, and the other says so', () => {
    const { combat, of, me } = one('priest', 50, { ready: false });
    const { strengths } = me.charmed;
    const gift = (id: string, strength: number): Spell =>
      ({ id, name: id, does: { kind: 'strengthen', gives: { strength }, lasts: 99 } }) as never;
    strengths.lay(gift('ownMight', 70), PLAYER, 0);
    strengths.lay(gift('lendMight', 50), PLAYER, 0);
    strengths.lay(gift('lendStrength', 20), PLAYER, 0);
    expect(strengths.gifts.strength).toBe(90);
    const said = (id: string) => giftSums(me, of, strengths.held.get(id)!);
    expect(said('ownMight').why).toBe('');
    expect(said('lendMight').why).toMatch(/greater/);
    expect(said('lendMight').view.rows[0].value).toBe('nothing now');
    expect(combat.explain(PLAYER).might).toBeGreaterThan(1);
  });

  it('says it all without a hole, for every class', () => {
    for (const id of CLASS_IDS)
      for (const level of [1, 50]) {
        const { combat, of, me } = one(id, level);
        const all = [
          ...ATTRIBUTE_IDS.flatMap((a) => attributeSums(combat, me, of, a)),
          ...healthSums(me, of),
          ...swingSums(combat, me),
          ...(['evade', 'parry', 'block'] as const).flatMap((h) => defenseSums(combat, me, h)),
          ...armorSums(combat, me),
          ...[...me.charmed.strengths.held.values()].map((h) => giftSums(me, of, h).view),
        ];
        expect(JSON.stringify(all)).not.toMatch(/undefined|NaN|null|Infinity|\[object/);
      }
  });
});

describe('the lines', () => {
  it('give by themselves what they give with the weapon in hand', () => {
    const of: Build = { class: 'tank', level: 50, people: 'human' };
    const held = stylesOf(of, { weapons: ['sword'] as never, shield: true });
    expect(held).toEqual([...lineStyles(of, 'sword'), ...lineStyles(of, 'shield')]);
    expect(lineStyles(of, 'twoWeapons')).toEqual([]);
  });

  it('a spell is of a line of its class, or comes with the level', () => {
    for (const id of CLASS_IDS) {
      const { of, me } = one(id, 50);
      for (const s of me.spec.spells ?? []) {
        const line = spellLine(of, s.id);
        if (line) expect(CLASSES[id].lines, `${id}: ${s.id}`).toContain(line);
      }
    }
  });
});
