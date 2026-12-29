/**
 * The group (WP-2.220, P-070): its record and main assist, and what tank, damage dealers and healer do
 * by the plan _Tank and assist_.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { rng } from '@nickelm/wanderglobe/core';
import { friendsOf } from '../src/app/proving/provingFoes';
import { doing } from '../src/app/proving/groupFrames';
import { peopleById } from '../src/game/character/peoples';
import { CLASS_IDS, CLASSES, holdsOf } from '../src/game/classes';
import type { ClassId } from '../src/game/classes';
import { arm } from '../src/game/combat';
import { FOE_KIND_IDS, foeKind, isFoeKind, isMember, MEMBER_KINDS } from '../src/game/foes';
import { foeOutfit, foeWeapons } from '../src/game/foes';
import { GROUP, readScript, roleOf, TANK_AND_ASSIST } from '../src/game/group';
import { heldWeapons, partCatalog, phonemeNameSource } from '../src/game/items';
import type { Part } from '../src/game/items';
import { foesArena } from './foesArena';

const { parts } = JSON.parse(
  readFileSync(join(import.meta.dirname, '../assets/characters/manifest.json'), 'utf8'),
) as { parts: Part[] };
const shipped = partCatalog(parts);

type Arena = ReturnType<typeof foesArena>;

/** The player, a bärsärk of 30, with these at its side, and quiet round them. */
function party(...classes: ClassId[]) {
  const a = foesArena(undefined, { styles: 'lines' });
  a.place(0, 0);
  arm(
    a.combat,
    'player',
    { class: 'lightTank', level: 30, people: 'human' },
    { weapons: ['axe', 'axe'], shield: false, armor: 'leather' },
  );
  const mates = classes.map(
    (c, i) =>
      a.spawn(c, i ? -2 : 2, -2, {
        count: 1,
        level: 30,
        people: 'human',
        friendOf: 'player',
        ...(c === 'priest' ? { trains: 'healing' } : {}),
      } as never).foes[0],
  );
  return { a, mates, company: a.foes.companyOf('player'), me: a.combat.get('player') };
}
const foe = (a: Arena, x: number, y: number) =>
  a.spawn('barsark', x, y, { count: 1, level: 30, people: 'human' }).foes[0];
const at = (a: Arena, id: string) => a.combat.get(id);

describe('the members of a group as kinds', () => {
  it('are one a class, by its name, and no kind of foe', () => {
    expect(MEMBER_KINDS.map((k) => k.id)).toEqual(CLASS_IDS);
    for (const k of MEMBER_KINDS) {
      const { name } = CLASSES[k.id as ClassId];
      expect([k.name.singular, k.name.plural]).toEqual([name.one, name.many]);
      expect(isMember(k.id) && !isFoeKind(k.id)).toBe(true);
    }
    expect(FOE_KIND_IDS.some((id) => isMember(id))).toBe(false);
  });

  it('hold what they swing, on every people’s body', () => {
    const names = phonemeNameSource(1983, 'members');
    for (const id of CLASS_IDS)
      for (const p of foeKind(id).peoples!) {
        const people = peopleById(p)!;
        const stream = rng(7, 'nornir-foes-test').fork(`${id}/${p}`);
        const weapons = foeWeapons(foeKind(id), people, stream);
        const outfit = foeOutfit(foeKind(id), people, stream, 1983, shipped, names);
        expect(heldWeapons(outfit), `${id} ${p}`).toEqual(weapons);
        const { offHand } = outfit.items;
        if (id === 'tank' || id === 'priest') expect(offHand?.type, `${id} ${p}`).toBe('shield');
        if (id !== 'archer') continue;
        const spear = foeOutfit(foeKind(id), people, stream, 1983, shipped, names, null, 'spear');
        expect(heldWeapons(spear), `${id} ${p}`).toEqual(['spear']);
      }
  });

  it('fight by their class as the player does', () => {
    const { mates } = party('tank', 'mage');
    const [tank, mage] = mates.map((m) => m.fighter.spec);
    expect(tank.styles!.length).toBeGreaterThan(3);
    expect(tank.guard!.block).toBeDefined();
    expect(tank.cares).toMatchObject({ guard: 3 });
    expect(mage.spells!.some((s) => s.id === 'shardStrike')).toBe(true);
    expect(mage.mana).toBeGreaterThan(100);
  });

  it('are named in an address by their Swedish names, as many as there is room for', () => {
    expect(friendsOf('warrior,Healer')).toEqual(['tank', 'priest']);
    // The names the classes had (D-1390), as saved links have them.
    expect(friendsOf('huskarl,helare')).toEqual(['tank', 'priest']);
    expect(friendsOf('Bärsärk,bagskytt,helare')).toEqual(['lightTank', 'archer', 'priest']);
    expect(friendsOf(Array(9).fill('helare').join())).toHaveLength(GROUP.most - 1);
    expect(friendsOf('varg,')).toEqual([]);
    expect(friendsOf(null)).toEqual([]);
  });
});

describe('the record of a group', () => {
  it('has the tank as its main assist, then the leader, or whoever was chosen', () => {
    const { a, mates, company } = party('tank', 'mage');
    const [tank, mage] = mates;
    expect(company.assist).toBe(tank.fighter);
    company.chosen = mage.id;
    expect(company.assist).toBe(mage.fighter);
    a.combat.hurt(mage.id, 1e6);
    expect(company.assist).toBe(tank.fighter);
    a.combat.hurt(tank.id, 1e6);
    expect(company.assist!.id).toBe('player');
  });

  it('lets one go, and all', () => {
    const { a, mates, company } = party('tank', 'mage');
    company.chosen = mates[0].id;
    a.foes.dismissFriend(mates[0]);
    expect(company.members).toEqual([mates[1]]);
    expect(company.chosen).toBeNull();
    a.foes.reset();
    expect(company.members.map((m) => roleOf(m.fighter))).toEqual(['damage']);
    a.foes.dismissFriends('player');
    expect(company.members).toEqual([]);
  });

  it('goes along, each at its own place', () => {
    const { a, mates } = party('tank', 'mage');
    a.pc.input.forward = 1;
    a.pc.input.run = true;
    a.run(6);
    a.pc.input.forward = 0;
    a.run(4);
    for (const m of mates) expect(a.apart(m)).toBeLessThan(2 * GROUP.place + GROUP.go);
    expect(a.apart(mates[0], mates[1])).toBeGreaterThan(1.5);
  });
});

describe('tank and assist', () => {
  it('has the tank take a foe off a friend, and the others strike the foe it fights', () => {
    const { a, mates } = party('tank', 'mage');
    const [tank, mage] = mates;
    const one = foe(a, 0, 9);
    const two = foe(a, 5, 9);
    a.foes.engage(one, mage.id);
    a.foes.engage(two, 'player');
    const took = a.runUntil(20, () => one.fighter.target === tank.id);
    expect(took).toBeLessThan(20);
    a.run(0.5);
    expect([one.id, two.id]).toContain(tank.fighter.target);
    if (!mage.fighter.dead) expect(mage.fighter.target).toBe(tank.fighter.target);
  });

  it('has a member strike what the chosen one does', () => {
    const { a, mates, company, me } = party('tank', 'mage');
    const one = foe(a, -5, 12);
    const two = foe(a, 5, 12);
    company.chosen = 'player';
    a.foes.engage(one, 'player');
    a.foes.engage(two, mates[0].id);
    a.combat.engage('player', one.id);
    a.run(0.5);
    expect(me.inCombat).toBe(false);
    expect(mates[1].fighter.target).toBe(one.id);
    expect(doing(a.combat, mates[1].fighter)).not.toBe('');
  });

  it('has the tank guard and protect the healer first', () => {
    const { a, mates } = party('tank', 'priest');
    a.run(1);
    const { cares } = mates[0].fighter;
    // Nobody stands near enough for its shield, but its healer is within its call.
    expect(cares.protect).toBe(mates[1].id);
    a.put(mates[1], a.at(mates[0]).x + 1.5, a.at(mates[0]).y);
    a.run(0.3);
    expect(cares.guard).toBe(mates[1].id);
    a.combat.hurt(mates[1].id, 1e6);
    a.run(1);
    expect(mates[0].fighter.cares.protect).toBe('player');
  });

  it('has the healer heal the most hurt, and raise the fallen, the leader too', () => {
    const { a, mates, me } = party('tank', 'priest');
    const [tank, priest] = mates;
    a.combat.hurt(tank.id, 0.3 * tank.fighter.full);
    a.combat.hurt('player', 0.6 * me.full);
    a.run(1);
    expect(priest.fighter.casting?.target).toBe('player');
    expect(doing(a.combat, priest.fighter)).toMatch(/^.*heal.* → You$/i);
    a.combat.hurt('player', 1e6);
    expect(me.dead).toBe(true);
    expect(a.runUntil(30, () => !me.dead)).toBeLessThan(30);
  });

  it('has the healer go to one who fell too far off', () => {
    const { a, mates } = party('tank', 'priest');
    const [tank, priest] = mates;
    a.put(tank, 0, 60);
    a.combat.hurt(tank.id, 1e6);
    a.run(1);
    expect(a.runUntil(40, () => !tank.fighter.dead)).toBeLessThan(40);
    expect(priest.fighter.dead).toBe(false);
  });

  it('has the healer strengthen all while it is quiet', () => {
    const { a, mates, me } = party('tank', 'priest');
    a.run(60);
    for (const f of [me, ...mates.map((m) => m.fighter)])
      expect(f.charmed.strengths.size, f.name).toBeGreaterThan(0);
  });

  it('has a bågskytt take its spear while a foe is on it, and its bow again after', () => {
    const { a, mates } = party('archer');
    const [archer] = mates;
    const one = foe(a, 2, 4);
    a.foes.engage(one, archer.id);
    expect(archer.arms).toEqual(['bow']);
    expect(a.runUntil(15, () => archer.arms[0] === 'spear')).toBeLessThan(15);
    expect(archer.fighter.spec.spells!.some((s) => s.shot)).toBe(false);
    a.combat.hurt(one.id, 1e6);
    a.run(1);
    expect(archer.arms).toEqual(['bow']);
  });

  it('has rules for every role, and no healer that aims at a foe', () => {
    const { roles } = TANK_AND_ASSIST;
    for (const { rules } of Object.values(roles)) expect(rules.length).toBeGreaterThan(3);
    expect(roles.healer.aims).toEqual([]);
  });
});

describe('a group that can hold a foe (WP-2.222)', () => {
  const asleep = (a: Arena, id: string) => at(a, id).holds.on('sleep', a.combat.time);

  it('puts one that nobody fights to sleep, and leaves it asleep', () => {
    const { a, mates } = party('tank', 'priest');
    const all = [foe(a, -4, 12), foe(a, 4, 12)];
    for (const f of all) a.foes.engage(f, 'player');
    a.runUntil(15, () => all.some((f) => asleep(a, f.id)));
    const sleeper = all.find((f) => asleep(a, f.id))!;
    const other = all.find((f) => f !== sleeper)!;
    expect(sleeper).toBeDefined();
    a.run(0.3);
    // Nobody of the group takes it as a target while the other stands.
    a.runUntil(
      10,
      () => at(a, other.id).dead,
      () => {
        if (!asleep(a, sleeper.id)) return;
        for (const m of mates) expect(m.fighter.target).not.toBe(sleeper.id);
      },
    );
    expect(at(a, sleeper.id).health).toBe(at(a, sleeper.id).full);
  });

  it('puts a crowd to sleep with one spell', () => {
    const { a, mates } = party('tank', 'summoner');
    const [, m] = mates;
    a.foes.companyOf('player').plan = readScript(
      'damage:\n  fight the main assist’s target\n  sleep the crowd\ntank:\n  fight the nearest foe',
    ).plan;
    a.combat.learn(m.id, holdsOf({ class: 'summoner', level: 30, trains: 'strikes' }), 500);
    const all = [foe(a, 0, 8), foe(a, -2, 17), foe(a, 0, 18), foe(a, 2, 17)];
    for (const f of all) a.foes.engage(f, 'player');
    a.runUntil(12, () => all.filter((f) => asleep(a, f.id)).length > 1);
    expect(all.filter((f) => asleep(a, f.id)).length).toBeGreaterThan(1);
    expect(
      a.events.filter((e) => e.type === 'castEnd' && e.id === m.id && e.how === 'done'),
    ).toHaveLength(1);
  });

  it('casts no burst where that would wake somebody', () => {
    const { a } = party('tank', 'mage');
    const company = a.foes.companyOf('player');
    company.plan = readScript('damage:\n  fight the leader’s target\n  burst').plan;
    const all = [foe(a, -2, 14), foe(a, 0, 14), foe(a, 2, 14)];
    for (const f of all) a.foes.engage(f, 'player');
    for (const f of all) at(a, f.id).holds.until.sleep = a.combat.time + 60;
    a.combat.select('player', all[1].id);
    a.run(8);
    expect(a.events.some((e) => e.type === 'cast' && e.spell === 'shardBurst')).toBe(false);
    for (const f of all) at(a, f.id).holds.until.sleep = -Infinity;
    a.runUntil(8, () => a.events.some((e) => e.type === 'cast' && e.spell === 'shardBurst'));
    expect(a.events.some((e) => e.type === 'cast' && e.spell === 'shardBurst')).toBe(true);
  });

  it('leaves the leader’s target alone while that sleeps', () => {
    const { a, mates, me } = party('tank');
    const all = [foe(a, -3, 8), foe(a, 3, 8)];
    for (const f of all) a.foes.engage(f, 'player');
    a.combat.select('player', all[0].id);
    at(a, all[0].id).holds.until.sleep = a.combat.time + 60;
    me.spares = all[0].id;
    a.run(6);
    expect(asleep(a, all[0].id)).toBe(true);
    expect(mates[0].fighter.target).toBe(all[1].id);
  });

  it('wakes a friend that sleeps, and breaks free', () => {
    const { a, mates } = party('tank', 'priest');
    const [tank, healer] = mates;
    const one = foe(a, 0, 12);
    a.foes.engage(one, 'player');
    a.run(1);
    tank.fighter.freeAt = 1e9;
    a.combat.get(one.id).spec.swing!.damage = [0, 0];
    tank.fighter.holds.until.sleep = a.combat.time + 50;
    a.runUntil(8, () => !asleep(a, tank.id));
    expect(asleep(a, tank.id)).toBe(false);
    healer.fighter.holds.until.stun = a.combat.time + 50;
    a.run(0.5);
    expect(healer.fighter.out(a.combat.time)).toBeNull();
    expect(healer.fighter.freeAt).toBeGreaterThan(a.combat.time + 800);
  });
});

it('fights the same fight twice', () => {
  const fight = () => {
    const { a, mates } = party('tank', 'priest');
    const all = [foe(a, -4, 12), foe(a, 0, 12), foe(a, 4, 12)];
    for (const f of all) a.foes.engage(f, 'player');
    a.run(15);
    return [...mates, ...all].map((m) => [Math.round(at(a, m.id)?.health), a.at(m).x.toFixed(4)]);
  };
  expect(fight()).toEqual(fight());
});
