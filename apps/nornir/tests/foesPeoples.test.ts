/**
 * The rövare of all five peoples (D-1013) on synthetic ground: each people's member who robs is
 * the same kind on the same rules, with a row, a body and gear of its people. Each spawns in its
 * people's numbers, chases and strikes by its row, flees or stands by its row, and wears only what
 * was made for its people; a fight of all five replays from its seed; the scripted fights show the
 * characters the rows are for; the spots on the proving ground; and the cost of twelve.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { rng } from '@nickelm/wanderglobe/core';
import { bodyCapsule, validateAppearance } from '../src/game/character/appearance';
import { peopleById } from '../src/game/character/peoples';
import { foeGear, foeKind, foeOutfit, FOES, foeVariant } from '../src/game/foes';
import type { FoeNumbers } from '../src/game/foes';
import {
  itemProblems,
  itemType,
  partCatalog,
  phonemeNameSource,
  SLOTS,
  slotFitsPeople,
} from '../src/game/items';
import type { Part } from '../src/game/items';
import { PROVING_FOE_SPOTS, PROVING_LAYOUT, PROVING_ROVARE } from '../src/game/proving';
import { DEG, fightBack, foesArena, scriptedFight, testLayout } from './foesArena';
import type { FoesArena } from './foesArena';

const SEED = 1983;
const ROVARE = foeKind('rovare');
const PEOPLES = ROVARE.peoples!;
const row = (people: string): FoeNumbers =>
  FOES.variants[foeVariant('rovare', people, ROVARE.peoples![0])];
const FLEES = PEOPLES.filter((p) => row(p).flee.below > 0);
const STANDS = PEOPLES.filter((p) => row(p).flee.below === 0);

const hits = (a: FoesArena, id?: string) =>
  a.events.filter(
    (e): e is Extract<FoesArena['events'][number], { type: 'hit' }> =>
      e.type === 'hit' && e.target === 'player' && (id === undefined || e.id === id),
  );
/** Keeps the player on its feet, to watch a fight for as long as a test wants. */
const upright = (a: FoesArena) => () => {
  if (a.player.health < 100) a.player.health = a.player.spec.health;
};

describe('the rövare of every people: who they are', () => {
  it('spawn in their people’s numbers, on bodies of their people, as rövare', () => {
    const numbers = Object.fromEntries(
      PEOPLES.map((people) => {
        const a = foesArena();
        a.place(0, -100, 0);
        const usual = a.spawn('rovare', 0, 40, { people }).foes;
        const most = a.spawn('rovare', 40, 40, { people, count: 9 }).foes;
        const p = peopleById(people)!;
        for (const f of [...usual, ...most]) {
          expect(f.variant).toBe(foeVariant('rovare', people, PEOPLES[0]));
          expect(f.people).toBe(p);
          expect(f.fighter.name).toBe('Rövare');
          expect(f.fighter.spec.side).toBe('hostile');
          expect(f.fighter.health).toBe(row(people).health);
          expect(validateAppearance(f.appearance!, p)).toEqual([]);
          expect(f.capsule).toEqual(bodyCapsule(f.appearance!, p));
          expect(f.controller.tuning.bodyHeight).toBe(f.appearance!.height);
        }
        return [people, [usual.length, most.length]];
      }),
    );
    expect(numbers).toEqual({
      human: [2, 3],
      dvarg: [1, 2],
      alv: [2, 3],
      vatte: [4, 5],
      troll: [1, 2],
    });
  });

  it('are the small ones’ bodies too: a step and a wade within their legs', () => {
    for (const people of PEOPLES) {
      const n = row(people);
      const { height } = peopleById(people)!;
      expect(n.body.step / height.mean, people).toBeLessThan(0.26);
      expect(n.body.wade / height.mean, people).toBeLessThan(0.6);
      expect(n.speed.walk, people).toBeLessThan(n.speed.chase);
    }
  });

  it('wear only what was made for their people, armed by their row', () => {
    const shipped = partCatalog(
      (
        JSON.parse(
          readFileSync(join(import.meta.dirname, '../assets/characters/manifest.json'), 'utf8'),
        ) as { parts: Part[] }
      ).parts,
    );
    const names = phonemeNameSource(SEED, 'foes');
    for (const id of PEOPLES) {
      const people = peopleById(id)!;
      const gear = foeGear(ROVARE, people)!;
      for (let k = 0; k < 40; k++) {
        const stream = rng(SEED, 'nornir-foes-peoples').fork(`${id}/${k}`);
        const { items } = foeOutfit(ROVARE, people, stream, SEED, shipped, names);
        expect(items.chest, `${id} ${k}`).toBeDefined();
        expect(items.mainHand?.weaponClass, `${id} ${k}`).toBe(gear.weapon);
        if (gear.type) expect(items.mainHand?.type).toBe(gear.type);
        const off = items.offHand && itemType(items.offHand.type)?.offHandClass;
        expect(off ?? 'none', `${id} ${k}`).toBe(gear.offHand);
        for (const slot of SLOTS) {
          const item = items[slot];
          if (!item) continue;
          expect(slotFitsPeople(slot, people), `${id} ${slot}`).toBe(true);
          expect(itemProblems(item, shipped, people), `${id} ${slot} ${item.type}`).toEqual([]);
          for (const part of item.parts) {
            const { peoples } = shipped.get(part)!;
            if (peoples) expect(peoples, part).toContain(id);
          }
          // Nobody who robs goes in a robe: the leather and the mail are the rows'.
          expect(item.type, id).not.toBe('robe');
        }
      }
    }
  });
});

describe('the rövare of every people: the fight, by its row', () => {
  it.each(PEOPLES)('%s: sees, shouts, chases and strikes by its row', (people) => {
    const n = row(people);
    const a = foesArena();
    a.place(0, 0, 0);
    const [f] = a.spawn('rovare', 0, n.aggro.day - 1, { count: 1, people }).foes;
    let top = 0;
    const { interval, damage } = f.fighter.spec.swing!;
    a.run(26, () => {
      upright(a)();
      top = Math.max(top, f.speed);
    });
    expect(a.foeEvents.some((e) => e.type === 'shout' && e.id === f.id)).toBe(true);
    expect(f.state).toBe('chase');
    expect(top).toBeGreaterThan(n.speed.chase - 0.15);
    expect(top).toBeLessThanOrEqual(n.speed.chase + 0.01);
    const blows = hits(a, f.id);
    expect(blows.length).toBeGreaterThan(3);
    for (const b of blows) {
      expect(b.amount).toBeGreaterThanOrEqual(Math.round(damage[0]));
      expect(b.amount).toBeLessThanOrEqual(Math.round(damage[1]));
    }
    for (let i = 1; i < blows.length; i++)
      expect(blows[i].time - blows[i - 1].time).toBeCloseTo(interval, 1);
    const w = a.events.find((e) => e.type === 'windup' && e.id === f.id);
    expect(w && w.type === 'windup' ? w.duration : 0).toBe(n.swing.windup);
    expect(a.combat.distance(f.fighter, a.player)).toBeLessThanOrEqual(n.swing.reach);
  });

  it.each(PEOPLES)('%s: a player who runs gets away', (people) => {
    const a = foesArena();
    a.place(0, 0, 180);
    const [f] = a.spawn('rovare', 0, 10, { count: 1, people }).foes;
    a.runUntil(5, () => f.state === 'chase');
    a.run(1);
    const from = a.apart(f);
    a.run(8, () => a.runToward(180));
    expect(a.apart(f)).toBeGreaterThan(from + 1);
    expect(a.player.dead).toBe(false);
  });

  it.each(FLEES)(
    '%s: runs when it is badly hurt, and comes back to a fight that goes on',
    (people) => {
      const n = row(people);
      const a = foesArena();
      a.place(0, 0, 0);
      const [f, other] = a.spawn('rovare', 0, 12, { count: 2, people }).foes;
      a.runUntil(8, () => f.state === 'chase' && other.state === 'chase');
      // A little over its share of its health it stands; under it, it runs.
      a.combat.hurt(f.id, f.fighter.health - n.flee.below * n.health - 1, 'player');
      a.run(1, upright(a));
      expect(f.state).toBe('chase');
      a.combat.hurt(f.id, 2, 'player');
      expect(a.runUntil(2, () => f.state === 'flee', upright(a))).toBeLessThan(2);
      const from = a.apart(f);
      a.run(1.2, upright(a));
      expect(a.apart(f)).toBeGreaterThan(from + 3);
      expect(other.state).toBe('chase');
      const back = a.runUntil(n.flee.for + 1, () => f.state === 'chase', upright(a));
      expect(back).toBeGreaterThan(n.flee.for - 1.5);
      expect(back).toBeLessThan(n.flee.for + 0.1);
      // Once in a fight: it does not run again.
      a.run(6, upright(a));
      expect(f.state).toBe('chase');
    },
  );

  it.each(FLEES)('%s: hurt in its own wind-up, it ends its blow and then runs', (people) => {
    const n = row(people);
    const a = foesArena();
    a.place(0, 0, 0);
    const [f] = a.spawn('rovare', 0, 12, { count: 1, people }).foes;
    const winding = () => a.events.some((e) => e.type === 'windup' && e.id === f.id);
    expect(a.runUntil(10, winding, upright(a))).toBeLessThan(10);
    a.run(0.1, upright(a));
    const heading = f.controller.heading;
    a.combat.hurt(f.id, f.fighter.health - n.flee.below * n.health + 1, 'player');
    a.run(0.1, upright(a));
    expect(f.state).toBe('chase');
    expect(f.controller.heading).toBeCloseTo(heading, 6);
    expect(a.runUntil(2, () => f.state === 'flee', upright(a))).toBeLessThan(n.swing.windup);
    const fled = a.foeEvents.find((e) => e.type === 'state' && e.state === 'flee')!;
    a.run(3, upright(a));
    // The blow landed before it turned, and none comes from a foe that runs.
    const blows = hits(a, f.id);
    expect(blows).toHaveLength(1);
    expect(blows[0].time).toBeLessThanOrEqual(fled.time);
  });

  it.each(STANDS)('%s: stands to the last', (people) => {
    const a = foesArena();
    a.place(0, 0, 0);
    const [f] = a.spawn('rovare', 0, 12, { count: 1, people }).foes;
    a.runUntil(8, () => f.state === 'chase');
    a.combat.hurt(f.id, f.fighter.health - 1, 'player');
    a.run(6, upright(a));
    expect(f.state).toBe('chase');
    expect(f.fighter.target).toBe('player');
    a.combat.hurt(f.id, 1, 'player');
    a.run(f.n.gone + 0.2, upright(a));
    expect(a.foes.all).toHaveLength(0);
  });

  it('the alv is there first, then the människa and the vätte; the dvärg and the troll last', () => {
    const arrives = Object.fromEntries(
      PEOPLES.map((people) => {
        const a = foesArena();
        a.place(0, 0, 0);
        const [f] = a.spawn('rovare', 0, 15.5, { count: 1, people }).foes;
        return [people, a.runUntil(10, () => a.apart(f) < 4)];
      }),
    );
    expect(arrives.alv).toBeLessThan(arrives.human);
    expect(arrives.human).toBeLessThan(arrives.vatte);
    expect(arrives.vatte).toBeLessThan(arrives.dvarg);
    expect(arrives.vatte).toBeLessThan(arrives.troll);
  });

  it('five vättar stand all round the player, clear of each other', () => {
    const a = foesArena();
    a.place(0, 0, 0);
    const { foes } = a.spawn('rovare', 0, 12, { people: 'vatte', count: 5 });
    a.run(9, upright(a));
    expect(foes.every((f) => f.state === 'chase')).toBe(true);
    const angles = foes
      .map((f) => {
        const p = a.at(f);
        return Math.atan2(p.x, p.y);
      })
      .sort((x, y) => x - y);
    const gaps = angles.map((x, i) =>
      i === 0 ? x - angles[angles.length - 1] + 2 * Math.PI : x - angles[i - 1],
    );
    // Nowhere round the player is open: five of them, no gap wider than a third of the circle.
    expect(Math.max(...gaps)).toBeLessThan(120 * DEG);
    expect(Math.min(...gaps)).toBeGreaterThan(30 * DEG);
    // Each lands its blows from where it stands.
    for (const f of foes) expect(hits(a, f.id).length, f.id).toBeGreaterThan(0);
  });
});

describe('the rövare of every people: determinism and the characters', () => {
  it('replay a fight of all five from its seed and attempt', () => {
    const trace = (attempt: number, seed = SEED) => {
      const a = foesArena(testLayout(), { seed, attempt });
      a.place(0, 0, 0);
      PEOPLES.forEach((people, i) => {
        const to = (2 * Math.PI * i) / PEOPLES.length;
        a.spawn('rovare', 12 * Math.sin(to), 12 * Math.cos(to), { people });
      });
      const script = fightBack(a, { pursue: true });
      a.run(30, () => {
        script();
        upright(a)();
      });
      return JSON.stringify({
        events: a.events,
        foes: a.foeEvents,
        at: a.foes.all.map((f) => [a.at(f), f.state, f.fighter.health, f.appearance]),
      });
    };
    const one = trace(1);
    expect(trace(1)).toBe(one);
    expect(trace(2)).not.toBe(one);
    expect(trace(1, 7)).not.toBe(one);
  });

  it('are what their rows are for, against the scripted player', () => {
    const rows: Record<string, unknown> = {};
    const fights = (
      label: string,
      people: string,
      count: number,
      opts: Parameters<typeof scriptedFight>[4] = {},
    ) => {
      const all = Array.from({ length: 10 }, (_, k) =>
        scriptedFight('rovare', { people, count }, SEED, k + 1, { pursue: true, ...opts }),
      );
      const mean = (pick: (r: (typeof all)[number]) => number) =>
        Math.round((all.reduce((s, r) => s + pick(r), 0) / all.length) * 10) / 10;
      const out = {
        won: all.filter((r) => r.won).length,
        of: all.length,
        time: mean((r) => r.time),
        health: mean((r) => r.health),
        blows: mean((r) => r.blows),
        fled: mean((r) => r.fled),
      };
      rows[label] = out;
      return out;
    };
    const human = fights('a människa', 'human', 1);
    const dvarg = fights('a dvärg', 'dvarg', 1);
    const stepped = fights('a dvärg, stepping out', 'dvarg', 1, { dodge: 0.65 });
    const dvargar = fights('two dvärgar', 'dvarg', 2);
    const alver = fights('two alver', 'alv', 2);
    const vatte = fights('a vätte', 'vatte', 1);
    const four = fights('four vättar', 'vatte', 4);
    const five = fights('five vättar', 'vatte', 5);
    console.table(rows);
    // Each can be beaten, one more of them always costs more.
    for (const r of [dvarg, dvargar, alver, vatte, four, five]) expect(r.won).toBe(r.of);
    // The dvärg takes longer to fell than a människa and hurts more; its blow is one to leave.
    expect(dvarg.time).toBeGreaterThan(human.time + 1);
    expect(dvarg.health).toBeLessThan(human.health);
    expect(stepped.health).toBeGreaterThan(dvarg.health + 20);
    expect(dvargar.health).toBeLessThan(dvarg.health - 40);
    // The alver run, both of them, and strike often.
    expect(alver.fled).toBe(2);
    expect(alver.health).toBeLessThan(190);
    // A vätte alone is nothing; the band is a fight.
    expect(vatte.health).toBeGreaterThan(190);
    expect(four.health).toBeLessThan(vatte.health - 20);
    expect(five.health).toBeLessThan(four.health - 10);
  });
});

describe('the rövare of every people: the proving ground and the cost', () => {
  it('stand at their spots on open, dry, level ground, out of sight of the start', () => {
    const a = foesArena(PROVING_LAYOUT, { obstacles: true });
    const s0 = PROVING_LAYOUT.spawn;
    a.place(s0.x, s0.y, 0);
    expect(PROVING_ROVARE.map((s) => [s.people, s.count])).toEqual([
      ['dvarg', 2],
      ['alv', 2],
      ['vatte', 5],
    ]);
    for (const s of PROVING_ROVARE) {
      const n = row(s.people!);
      expect(s.count).toBeGreaterThanOrEqual(n.group.min);
      expect(s.count).toBeLessThanOrEqual(n.group.max);
      expect(Math.abs(s.x)).toBeLessThan(PROVING_LAYOUT.half - 10);
      expect(Math.abs(s.y)).toBeLessThan(PROVING_LAYOUT.half - 10);
      expect(a.spawn('rovare', s.x, s.y, { count: s.count, people: s.people }).foes).toHaveLength(
        s.count,
      );
      const r = n.group.home;
      for (let dx = -r; dx <= r; dx += 2)
        for (let dy = -r; dy <= r; dy += 2) {
          if (Math.hypot(dx, dy) > r) continue;
          expect(Math.abs(a.ground.groundAt(s.x + dx, s.y + dy) ?? NaN)).toBeLessThan(0.3);
          expect(a.ground.waterLevel(a.ground.direction(s.x + dx, s.y + dy))).toBeNull();
        }
      // Out of the sight of whoever fights at another group's spot.
      for (const [name, o] of Object.entries(PROVING_FOE_SPOTS))
        if (name !== s.label)
          expect(Math.hypot(o.x - s.x, o.y - s.y), `${s.label}, ${name}`).toBeGreaterThan(
            n.aggro.night + r,
          );
    }
    a.run(3);
    a.foes.night = true;
    a.run(3);
    expect(a.foes.hunting('player')).toBe(0);
    expect(a.foes.all.every((f) => f.state === 'rest')).toBe(true);
    for (const f of a.foes.all) expect(Math.abs(a.feetOver(f))).toBeLessThan(0.3);
  });

  it("run twelve of the five peoples' rules and movement within the wolves' budget", () => {
    const a = foesArena();
    a.place(0, 0, 0);
    a.spawn('rovare', 0, 12, { people: 'vatte', count: 5 });
    a.spawn('rovare', 12, 2, { people: 'alv', count: 2 });
    a.spawn('rovare', -12, 2, { people: 'dvarg', count: 2 });
    a.spawn('rovare', 7, -11, { people: 'human', count: 2 });
    a.spawn('rovare', -7, -11, { people: 'troll', count: 1 });
    a.run(2.5, upright(a));
    const fighting = () => a.foes.all.filter((f) => f.fighting).length;
    expect(fighting()).toBe(12);
    const keep = upright(a);
    const frames = 600;
    const t0 = performance.now();
    for (let k = 0; k < frames; k++) {
      a.combat.step(1 / 60);
      const ev = a.combat.drain();
      a.wolves.observe(ev);
      a.wolves.step(1 / 60);
      a.wolves.drain();
      a.foes.observe(ev);
      a.foes.step(1 / 60);
      a.foes.drain();
      keep();
    }
    const ms = (performance.now() - t0) / frames;
    expect(fighting()).toBe(12);
    console.info(
      `twelve rövare of the five peoples: ${ms.toFixed(3)} ms a frame (Node, this machine's CPU)`,
    );
    expect(ms).toBeLessThan(4);
  });
});
