/** The animals of the land and the sheet of the first starting area (WP-3.22c, P-093). */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '@nickelm/wanderglobe/core';
import { offsetPoint } from '@nickelm/wanderglobe/edits';
import { COMBAT } from '../src/game/combat';
import { FREKSOLM, placeAt, SHEET, SheetHaunts, sheetOf, WAKE } from '../src/game/director';
import { foeKind, isFoeKind } from '../src/game/foes';
import { BEAST_IDS, BEASTS, isBeast, WOLVES } from '../src/game/wolves';
import type { BeastId, PackOptions } from '../src/game/wolves';
import { guardOf, PLAIN } from '../src/game/classes';
import { fightBack, foesArena } from './foesArena';
import { arena, testLayout } from './wolvesArena';

const R = 500_000;
const herd = (beast: BeastId, n = 1, more: PackOptions = {}) => {
  const a = arena(testLayout());
  a.place(0, 0, 0);
  const pack = a.wolves.spawn(a.ground.direction(0, 9), n, { beast, level: 30, ...more });
  const strike = (k = 0) =>
    a.wolves.observe([
      {
        type: 'hit',
        time: a.combat.time,
        id: 'player',
        target: pack.wolves[k].id,
      } as never,
    ]);
  return { a, pack, strike };
};

describe('an animal of the land', () => {
  it('leaves alone who walks up to it, by day and by night', () => {
    for (const id of BEAST_IDS) {
      const { a, pack } = herd(id, 2);
      a.wolves.night = true;
      a.run(12);
      expect(
        pack.wolves.every((w) => w.state === 'rest'),
        id,
      ).toBe(true);
    }
  });

  it('turns on who strikes it, without a howl, and hurts', () => {
    for (const id of BEAST_IDS) {
      const { a, pack, strike } = herd(id);
      a.run(0.5);
      strike();
      expect(pack.wolves[0].state, id).toBe('chase');
      a.run(6);
      expect(a.player.health, id).toBeLessThan(a.player.spec.health);
      expect(
        a.wolfEvents.some((e) => e.type === 'howl'),
        id,
      ).toBe(false);
    }
  });

  it('runs from who strikes another of a shy herd, and comes back', () => {
    const { a, pack, strike } = herd('hind', 4);
    a.run(0.5);
    strike();
    expect(pack.wolves.map((w) => w.state)).toEqual(['chase', 'flee', 'flee', 'flee']);
    a.run(4);
    const far = pack.wolves.slice(1).map((w) => w.fighter.feet.distanceTo(a.player.feet));
    expect(Math.min(...far)).toBeGreaterThan(20);
    a.combat.hurt(pack.wolves[0].id, 1e6, 'player');
    a.run(25);
    expect(pack.wolves.slice(1).map((w) => w.state)).toEqual(['rest', 'rest', 'rest']);
  });

  it('hunts after dark where it is told to, as the wolves of a starting area do', () => {
    const { a, pack } = herd('rav', 2, { beast: undefined, temper: 'night' });
    a.run(8);
    expect(pack.wolves.every((w) => w.state === 'rest')).toBe(true);
    expect(a.wolves.hunts(pack)).toBe(false);
    a.wolves.night = true;
    a.run(2);
    expect(pack.wolves.some((w) => w.fighting)).toBe(true);
  });

  it('is left behind by a sprint, and none is stronger than its looks', () => {
    for (const id of BEAST_IDS) {
      const { numbers: n } = BEASTS[id];
      expect(n.speed.chase, id).toBeLessThan(9 * 1.3);
      expect(n.bite.reach, id).toBeLessThanOrEqual(COMBAT.melee.reach);
    }
    const byHealth = [...BEAST_IDS].sort(
      (a, b) => BEASTS[a].numbers.health - BEASTS[b].numbers.health,
    );
    expect(byHealth).toEqual(['rav', 'hind', 'kronhjort', 'uroxe', 'backahast']);
  });

  it('goes after its home where that moves', () => {
    const { a, pack } = herd('kronhjort', 1, { range: 8 });
    for (let m = 9; m < 90; m += 0.6) {
      a.wolves.moveHome(pack, a.ground.direction(0, m));
      a.run(1);
    }
    expect(a.at(pack.wolves[0]).y).toBeGreaterThan(60);
    expect(pack.wolves[0].state).toBe('rest');
  });
});

describe("a fight with an animal of one's own level", () => {
  /** The scripted player against one: the mean time (s) and the health left of 600 over forty fights. */
  const fights = (beast: BeastId) => {
    const rs = [1983, 7, 4242, 11].flatMap((seed) =>
      Array.from({ length: 10 }, (_, k) => {
        const a = foesArena(testLayout(), {
          seed,
          attempt: k + 1,
          chances: true,
          guard: guardOf(PLAIN, { weapons: ['sword'], shield: false, armor: 'leather' }),
        });
        a.place(0, 0, 0);
        const pack = a.wolves.spawn(a.ground.direction(0, 3), 1, { beast, level: 30 });
        a.wolves.observe([
          { type: 'hit', time: 0, id: 'player', target: pack.wolves[0].id } as never,
        ]);
        const script = fightBack(a, { pursue: true });
        const time = a.runUntil(90, () => a.player.dead || !pack.wolves[0]?.alive, script);
        return { time, left: a.player.health };
      }),
    );
    const mean = (of: (r: (typeof rs)[number]) => number) =>
      rs.reduce((s, r) => s + of(r), 0) / rs.length;
    return {
      time: mean((r) => r.time),
      left: mean((r) => r.left),
      lost: rs.filter((r) => r.left <= 0).length,
    };
  };

  it('is easier than one with a robber, but for the bäckahäst', () => {
    const rows = Object.fromEntries(BEAST_IDS.map((id) => [id, fights(id)]));
    console.table(rows);
    // A robber alone takes 14 s and leaves 420 (`foesBalance.test.ts`).
    for (const id of ['rav', 'hind', 'kronhjort', 'uroxe'] as const) {
      expect(rows[id].left, id).toBeGreaterThan(400);
      expect(rows[id].lost, id).toBe(0);
    }
    expect(rows.rav.left).toBeGreaterThan(rows.kronhjort.left);
    expect(rows.backahast.left).toBeLessThan(400);
    expect(rows.backahast.lost).toBe(0);
  }, 60_000);
});

describe('the sheet of Freksolm', () => {
  const haunts = new SheetHaunts(FREKSOLM, R);
  const middle = haunts.at([0, 0]);

  it('belongs to its village in its world alone', () => {
    expect(sheetOf('1983', middle, R)).toBe(FREKSOLM);
    expect(sheetOf('1984', middle, R)).toBeNull();
    expect(sheetOf('1983', offsetPoint(middle, 1, 900, 0, R), R)).toBeNull();
    expect(haunts.covers(middle)).toBe(true);
    expect(haunts.covers(offsetPoint(middle, 1, 3_000, 0, R))).toBe(false);
  });

  it('names beings the rules know, harder ones farther out, and only the robbers attack by day', () => {
    for (const h of haunts.all) expect(isBeast(h.kind) || isFoeKind(h.kind), h.id).toBe(true);
    for (const p of FREKSOLM.places) {
      const away = Math.hypot(...p.at);
      expect(away, p.id).toBeGreaterThan(200);
      expect(away, p.id).toBeLessThan(SHEET.area);
      if (p.people) expect(foeKind(p.kind as 'rovare').peoples).toContain(p.people);
    }
    const attacks = FREKSOLM.places.filter(
      (p) => (isBeast(p.kind) ? BEASTS[p.kind].temper : (p.temper ?? 'hostile')) === 'hostile',
    );
    // A bjära runs from everybody.
    expect(new Set(attacks.map((p) => p.kind))).toEqual(new Set(['bjara', 'rovare']));
    for (const p of attacks) if (p.kind === 'rovare') expect(p.levels[0]).toBeGreaterThanOrEqual(5);
  });

  it('never asks for more at once than may be alive', () => {
    // On a grid over the whole area: everybody who could be awake round one place.
    let most = 0;
    for (let e = -2_000; e <= 2_000; e += 100)
      for (let n = -1_000; n <= 2_000; n += 100) {
        const d = haunts.at([e, n]);
        const alive = haunts
          .near(d.x, d.y, d.z, WAKE.near)
          .filter((h) => !h.beat)
          .reduce((s, h) => s + h.count, 0);
        most = Math.max(most, alive);
      }
    console.log(`at most ${most} of the camps awake at once`);
    expect(most).toBeLessThanOrEqual(WAKE.most);
  });

  it('has its people in the same places at every visit, and nobody on another', () => {
    const again = new SheetHaunts(FREKSOLM, R);
    expect(again.all).toEqual(haunts.all);
    const beasts = haunts.all.filter((h) => !h.beat && h.count === 1);
    for (const a of beasts)
      for (const b of beasts)
        if (a !== b) {
          const apart = new Vec3d(...a.dir).distanceTo(new Vec3d(...b.dir)) * R;
          expect(apart, `${a.id} ${b.id}`).toBeGreaterThan(8);
        }
  });

  it('keeps one who hunts busy for a quarter of an hour', () => {
    // A hero of level 1 to 3 goes from each kill to the nearest animal of its like, at a run.
    const hunted = haunts.all.filter((h) => !h.beat && h.level <= 3);
    const back = new Map<string, number>();
    const here = middle.clone();
    let time = 0;
    let waited = 0;
    let longest = 0;
    let kills = 0;
    while (time < 900) {
      const [next] = hunted
        .filter((h) => (back.get(h.id) ?? 0) <= time)
        .map((h) => ({ h, away: new Vec3d(...h.dir).distanceTo(here) * R }))
        .sort((a, b) => a.away - b.away);
      if (!next) {
        time++;
        waited++;
        continue;
      }
      longest = Math.max(longest, next.away / 9);
      // Ten seconds for each of a group, its loot and a breath among them.
      time += next.away / 9 + 10 * next.h.count;
      here.set(...next.h.dir);
      kills += next.h.count;
      back.set(next.h.id, time + SHEET.again.animal);
    }
    console.log(
      `${kills} kills in 15 min, waited ${waited} s, longest run ${longest.toFixed(0)} s`,
    );
    expect(waited).toBeLessThan(30);
    expect(longest).toBeLessThan(120);
    expect(kills).toBeGreaterThan(30);
  });

  it('sends those that roam round their way, whether anybody looks or not', () => {
    const stag = haunts.all.find((h) => h.id === 's.roams-hjort.0')!;
    const where = (t: number) => new Vec3d(...placeAt(stag, t, R));
    expect(where(0).distanceTo(new Vec3d(...stag.dir)) * R).toBeLessThan(0.01);
    expect(where(100).distanceTo(where(0)) * R).toBeCloseTo(100 * SHEET.pace, 0);
    const round = stag.beat!.points.reduce((s, p, i, all) => {
      const q = all[(i + 1) % all.length];
      return s + new Vec3d(...p).distanceTo(new Vec3d(...q)) * R;
    }, 0);
    expect(where(round / SHEET.pace).distanceTo(where(0)) * R).toBeLessThan(0.5);
    // It is met where it is, not where it began.
    const t = round / SHEET.pace / 2;
    const d = where(t);
    expect(haunts.near(d.x, d.y, d.z, 50).map((h) => h.id)).toContain(stag.id);
  });
});

it('the wolves themselves are as they were', () => {
  const a = arena(testLayout());
  a.place(0, 0, 0);
  const pack = a.spawn(0, 15, 2);
  expect([pack.temper, pack.beast, pack.range]).toEqual(['hostile', null, null]);
  expect(pack.wolves[0].n).toBe(WOLVES);
});
