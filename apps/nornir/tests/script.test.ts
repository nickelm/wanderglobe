/** The language of the group's plans (WP-2.221, P-072): reading, telling what is wrong, writing back. */
import { describe, expect, it } from 'vitest';
import { scriptFromLink, scriptToLink } from '../src/app/proving/scriptPanel';
import { arm } from '../src/game/combat';
import { readScript, ruleText, SCRIPT, SCRIPT_WORDS, TANK_AND_ASSIST } from '../src/game/group';
import { foesArena } from './foesArena';

const rulesOf = (body: string) => readScript(`damage:\n${body}`).plan.roles.damage.rules;
const wrong = (body: string) => readScript(`damage:\n${body}`).errors;

describe('a script', () => {
  it('that comes with the game has no line that is not understood', () => {
    const { errors, plan } = readScript(TANK_AND_ASSIST.text);
    expect(errors).toEqual([]);
    expect(plan).toEqual(TANK_AND_ASSIST);
    expect(plan.name).toBe('Tank and assist');
    expect(plan.roles.tank.aims).toEqual(['loose', 'leader', 'nearest']);
  });

  it('is the same after its rules are written back into words', () => {
    for (const { rules } of Object.values(TANK_AND_ASSIST.roles))
      for (const r of rules) {
        const [again] = rulesOf(ruleText(r));
        expect({ ...again, line: 0 }, ruleText(r)).toEqual({ ...r, line: 0 });
      }
  });

  it('understands every word its help offers', () => {
    for (const c of SCRIPT_WORDS.when) {
      expect(wrong(`when ${c}: taunt`), c).toEqual([]);
      expect(ruleText(rulesOf(`when ${c}: taunt`)[0]).toLowerCase()).toBe(
        `when ${c}: taunt`.toLowerCase(),
      );
    }
    for (const d of SCRIPT_WORDS.do)
      expect(wrong(`when a friend is under 50%: ${d}`), d).toEqual([]);
    for (const f of SCRIPT_WORDS.fight) expect(wrong(`fight ${f}`), f).toEqual([]);
  });

  it('asks what a player sees on a foe or a friend (D-1383)', () => {
    const one = (when: string, does = 'taunt') => rulesOf(`when ${when}: ${does}`)[0];
    expect(one('my target is casting').when).toEqual([
      { is: 'state', of: 'target', state: 'casting' },
    ]);
    expect(one('the healer is not held').when).toEqual([
      { is: 'state', of: 'healer', state: 'held', not: true },
    ]);
    expect(one('my target is a runemaster').when).toEqual([{ is: 'kind', class: 'mage' }]);
    // A name from before D-1390, and the class that is called as its role is.
    expect(one('my target is a runristare').when).toEqual([{ is: 'kind', class: 'mage' }]);
    expect(one('my target is a healer').when).toEqual([{ is: 'kind', role: 'healer' }]);
    expect(one('my target is a healer class').when).toEqual([{ is: 'kind', class: 'priest' }]);
    expect(one('my target is a tank').when).toEqual([{ is: 'kind', role: 'tank' }]);
    // A friend that sleeps is `them`; one that does not is nobody in particular.
    expect(one('a friend is asleep', 'cast wake on them').act).toMatchObject({ on: 'them' });
    expect(wrong('when the tank is not asleep: cast wake on them')[0].says).toMatch(/Who is/);
    expect(wrong('when my target is a dragon: taunt')[0].says).toMatch(/nothing one can ask/);
    expect(wrong('sleep a friend')[0].says).toMatch(/is no foe/);
  });

  it('is read whatever its capitals, spaces, quotes and notes', () => {
    const { plan, errors } = readScript(
      'Script  Mine # a note\r\n\r\nBärsärk:\r\n  Fight the LEADER’s target\n  When in a fight and  I am under 40% :  Second wind # so\nlonnmordare:\n  use a style',
    );
    expect(errors).toEqual([]);
    expect(plan.name).toBe('Mine');
    expect(plan.classes.lightTank!.aims).toEqual(['leader']);
    expect(plan.classes.lightTank!.rules[0].act).toEqual({ do: 'secondWind' });
    expect(plan.classes.assassin!.rules).toHaveLength(1);
  });

  it('keeps the rest where a line is not understood, and says which and why', () => {
    const { plan, errors } = readScript(
      'healer:\n  heal everybody\n  cast fireball on them\n  cast heal on them\n  when a friend is under 50% cast heal on them\n  when a friend is under 50%: cast heal on them\ndruid:\n  taunt\ntank:\n  when I am under 0%: taunt\n  guard me',
    );
    expect(errors.map((e) => e.line)).toEqual([2, 3, 4, 5, 7, 10, 11]);
    expect(errors[1].says).toBe('There is no spell “fireball”');
    expect(errors[2].says).toMatch(/Who is “them”/);
    expect(errors[4].says).toMatch(/warrior/);
    expect(plan.roles.healer.rules).toHaveLength(1);
    expect(readScript('taunt').errors[0].says).toMatch(/stands under a role/);
    expect(readScript('tank:\n taunt\ntank:\n charge').errors[0].line).toBe(3);
  });

  it('has the first plan’s list for a role that it leaves out', () => {
    const { plan } = readScript('tank:\n  taunt', TANK_AND_ASSIST);
    expect(plan.roles.tank.rules).toHaveLength(1);
    expect(plan.roles.healer.rules.map(ruleText)).toEqual(
      TANK_AND_ASSIST.roles.healer.rules.map(ruleText),
    );
    // Its lines are not lines of this text.
    expect(plan.roles.healer.rules.every((r) => r.line === 0)).toBe(true);
  });

  it('is never too long, and does nothing with what is no rule', () => {
    const many = readScript(`tank:\n${'taunt\n'.repeat(SCRIPT.rules + 3)}`);
    expect(many.plan.roles.tank.rules).toHaveLength(SCRIPT.rules);
    expect(many.errors).toHaveLength(3);
    expect(readScript('x'.repeat(SCRIPT.length + 1)).errors[0].says).toMatch(/Longer/);
    const odd = readScript(
      '__proto__:\n  taunt\nconstructor:\n  cast constructor\ntank:\n  use toString',
    );
    expect(odd.errors).toHaveLength(3);
    expect(odd.plan.roles.tank.rules).toEqual([]);
  });

  it('travels in a link', () => {
    const text = 'script Bärsärkar → först\ntank:\n  taunt';
    expect(scriptToLink(text)).toMatch(/^[\w-]+$/);
    expect(scriptFromLink(scriptToLink(text))).toBe(text);
    for (const bad of [null, '', '%%%', '_w']) expect(scriptFromLink(bad)).toBeNull();
  });
});

describe('a group by a script of one’s own', () => {
  const group = (text: string) => {
    const a = foesArena(undefined, { styles: 'lines' });
    a.place(0, 0);
    arm(
      a.combat,
      'player',
      { class: 'lightTank', level: 30, people: 'human' },
      { weapons: ['axe', 'axe'], shield: false, armor: 'leather' },
    );
    const call = (c: 'tank' | 'priest', x: number) =>
      a.spawn(c, x, -2, {
        count: 1,
        level: 30,
        people: 'human',
        friendOf: 'player',
        ...(c === 'priest' ? { trains: 'healing' } : {}),
      } as never).foes[0];
    const mates = [call('tank', 2), call('priest', -2)];
    const company = a.foes.companyOf('player');
    const { plan, errors } = readScript(text, TANK_AND_ASSIST);
    expect(errors).toEqual([]);
    company.plan = plan;
    return { a, tank: mates[0], priest: mates[1], company };
  };

  it('does what its rules say, and tells which it did', () => {
    const { a, tank, priest, company } = group(
      'healer:\n  when the leader is under 90%: cast small heal on the leader\n  when a friend is under 90%: cast great heal on them\ntank:\n  protect the leader',
    );
    a.combat.hurt(tank.id, 0.5 * tank.fighter.full);
    a.combat.hurt('player', 0.2 * a.combat.get('player').full);
    a.run(0.5);
    expect(tank.fighter.cares.protect).toBe('player');
    expect(company.did(tank.id)!.line).toBe(5);
    expect(priest.fighter.casting).toMatchObject({ target: 'player', spell: { id: 'smallHeal' } });
    expect(company.did(priest.id)!.line).toBe(2);
    // The leader is well again, and the tank's turn comes.
    expect(a.runUntil(20, () => company.did(priest.id)!.line === 3)).toBeLessThan(20);
  });

  it('has a class’s own list go before its role’s', () => {
    const { a, tank } = group('huskarl:\n  fight a foe on me\ntank:\n  fight the nearest foe');
    const foe = a.spawn('barsark', 0, 8, { count: 1, level: 30, people: 'human' }).foes[0];
    a.foes.engage(foe, 'player');
    a.run(1);
    expect(tank.fighter.target).toBeNull();
    // It turns to whoever hurts it, and then it is on the tank.
    a.combat.hurt(foe.id, 100, tank.id);
    expect(a.runUntil(10, () => tank.fighter.target === foe.id)).toBeLessThan(10);
  });
});
