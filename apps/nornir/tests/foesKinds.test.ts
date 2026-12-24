/**
 * The foes' contracts (WP-2.161, P-054): the kinds with their Swedish names in four forms and a
 * gender, their lands and roles against P-054's table, what a player can learn of each; the
 * numbers' table, every row whole and in SI; and what a foe of a people looks like and carries,
 * made from the stub catalog and from the shipped parts.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { rng } from '@nickelm/wanderglobe/core';
import { bodyCapsule, validateAppearance } from '../src/game/character/appearance';
import { CHARACTER_TUNING } from '../src/game/character/controller';
import { DEFAULT_PEOPLE, peopleById, PEOPLES } from '../src/game/character/peoples';
import { COMBAT } from '../src/game/combat';
import {
  FOE_KIND_IDS,
  FOE_KINDS,
  FOE_OVERLAYS,
  foeAppearance,
  foeGear,
  foeKind,
  foeOutfit,
  FOES,
  foeVariant,
  isFoeKind,
  kindLabel,
} from '../src/game/foes';
import type { FoeNumbers, FoeVariant } from '../src/game/foes';
import {
  itemProblems,
  itemType,
  partCatalog,
  phonemeNameSource,
  SLOTS,
  slotFitsPeople,
  stubPartCatalog,
} from '../src/game/items';
import type { Part } from '../src/game/items';
import { PROVING_DOZEN, PROVING_LAYOUT, provingFoeCount } from '../src/game/proving';
import { WOLVES } from '../src/game/wolves';

const SEED = 1983;
const DEG = Math.PI / 180;
const ROOT = join(import.meta.dirname, '..');
const stub = stubPartCatalog();
const shipped = partCatalog(
  (
    JSON.parse(readFileSync(join(ROOT, 'assets/characters/manifest.json'), 'utf8')) as {
      parts: Part[];
    }
  ).parts,
);
const names = phonemeNameSource(SEED, 'foes');

/** P-054's table of monsters: name, plural, where and role of each row. */
function proposalTable(): Map<string, { plural: string; lands: string[]; role: string[] }> {
  const text = readFileSync(join(ROOT, 'docs/proposals/P-054-norse-mythology.md'), 'utf8');
  const rows = new Map<string, { plural: string; lands: string[]; role: string[] }>();
  const list = (cell: string) => cell.split(',').map((s) => s.trim().toLowerCase());
  for (const line of text.split('\n')) {
    const cells = line.split('|').map((c) => c.trim());
    if (cells.length < 7 || cells[1].startsWith('Name') || cells[1].startsWith('--')) continue;
    const [name, plural] = cells[1].split(',').map((s) => s.trim());
    if (!name || !plural) continue;
    rows.set(name, { plural, lands: list(cells[3]), role: list(cells[4]) });
  }
  return rows;
}

describe('foe kinds: names, lands and roles', () => {
  it('has the six kinds of the first zone, their ids plain letters and unique', () => {
    expect(FOE_KINDS.map((k) => k.id)).toEqual([...FOE_KIND_IDS]);
    expect([...FOE_KIND_IDS].sort()).toEqual(
      ['barsark', 'bjara', 'draug', 'jattevarg', 'rovare', 'varg'].sort(),
    );
    expect(new Set(FOE_KIND_IDS).size).toBe(FOE_KIND_IDS.length);
    for (const id of FOE_KIND_IDS) {
      expect(id).toMatch(/^[a-z]+$/);
      expect(foeKind(id).id).toBe(id);
      expect(isFoeKind(id)).toBe(true);
    }
    expect(isFoeKind('troll')).toBe(false);
    expect(isFoeKind('orc')).toBe(false);
  });

  it('names every kind in Swedish, with a gender and four forms', () => {
    const forms = Object.fromEntries(
      FOE_KINDS.map((k) => [
        k.id,
        [k.name.gender, k.name.singular, k.name.plural, k.name.definite, k.name.definitePlural],
      ]),
    );
    expect(forms).toEqual({
      varg: ['utrum', 'varg', 'vargar', 'vargen', 'vargarna'],
      jattevarg: ['utrum', 'jättevarg', 'jättevargar', 'jättevargen', 'jättevargarna'],
      barsark: ['utrum', 'bärsärk', 'bärsärkar', 'bärsärken', 'bärsärkarna'],
      draug: ['utrum', 'draug', 'draugar', 'draugen', 'draugarna'],
      bjara: ['utrum', 'bjära', 'bjäror', 'bjäran', 'bjärorna'],
      rovare: ['utrum', 'rövare', 'rövare', 'rövaren', 'rövarna'],
    });
    for (const k of FOE_KINDS) {
      for (const form of [k.name.singular, k.name.plural, k.name.definite, k.name.definitePlural]) {
        expect(form.length).toBeGreaterThan(0);
        expect(form).toBe(form.toLocaleLowerCase('sv'));
        expect(form).toMatch(/^[a-zåäö]+$/);
      }
      // The id is the singular without its marks.
      expect(k.id).toBe(k.name.singular.replace(/[åä]/g, 'a').replace(/ö/g, 'o'));
    }
    expect(FOE_KINDS.map(kindLabel)).toEqual([
      'Varg',
      'Jättevarg',
      'Bärsärk',
      'Draug',
      'Bjära',
      'Rövare',
    ]);
  });

  it('calls no kind a troll: a troll that robs is a rövare of its people (P-054)', () => {
    for (const k of FOE_KINDS) {
      expect(k.name.singular).not.toMatch(/troll/);
      expect(k.id).not.toMatch(/troll/);
    }
    const rovare = foeKind('rovare');
    expect(rovare.being).toBe('people');
    // Every people has members who rob, and none is hostile by birth (D-1013): the usual first.
    expect(rovare.peoples).toEqual(PEOPLES.map((p) => p.id));
    expect(rovare.peoples![0]).toBe(DEFAULT_PEOPLE);
  });

  it('has the lands and roles of P-054’s table for each kind the table lists', () => {
    const table = proposalTable();
    expect(table.size).toBeGreaterThan(12);
    const listed = FOE_KINDS.filter((k) => table.has(k.name.singular));
    // The rövare came after the table (Niklas, 2026-12-24); the other five are in it.
    expect(listed.map((k) => k.id)).toEqual(['varg', 'jattevarg', 'barsark', 'draug', 'bjara']);
    for (const k of listed) {
      const row = table.get(k.name.singular)!;
      expect(k.name.plural).toBe(row.plural);
      expect([...k.lands]).toEqual(row.lands);
      expect([...k.role]).toEqual(row.role);
    }
    const rovare = foeKind('rovare');
    expect(rovare.lands.length).toBeGreaterThan(0);
    expect(rovare.role).toEqual(['ordinary', 'elite']);
  });

  it('gives each kind a body, and its peoples where the body is a people’s', () => {
    expect(Object.fromEntries(FOE_KINDS.map((k) => [k.id, [k.being, k.body]]))).toEqual({
      varg: ['animal', 'wolf'],
      jattevarg: ['monster', 'wolf'],
      barsark: ['people', 'humanoid'],
      draug: ['monster', 'humanoid'],
      bjara: ['monster', 'bjara'],
      rovare: ['people', 'humanoid'],
    });
    for (const k of FOE_KINDS) {
      if (k.body !== 'humanoid') {
        expect(k.peoples).toBeUndefined();
        continue;
      }
      expect(k.peoples!.length).toBeGreaterThan(0);
      for (const id of k.peoples!) expect(PEOPLES.some((p) => p.id === id)).toBe(true);
    }
  });

  it('says what a player can learn of each kind, in sentences with ids of their own', () => {
    for (const k of FOE_KINDS) {
      expect(k.learn.length).toBeGreaterThanOrEqual(3);
      expect(new Set(k.learn.map((l) => l.id)).size).toBe(k.learn.length);
      for (const l of k.learn) {
        expect(l.id).toMatch(/^[a-z]+$/);
        expect(l.text).toMatch(/^[A-ZÅÄÖ].*\.$/);
        expect(l.text.length).toBeLessThan(110);
      }
    }
  });

  it('has a line for the rövare of each people, by the people’s Swedish name', () => {
    const { learn, peoples } = foeKind('rovare');
    for (const id of peoples!) {
      const p = peopleById(id)!;
      const line = learn.find((l) => l.id === id);
      expect(line, id).toBeDefined();
      expect(
        line!.text.includes(p.plural) || line!.text.toLowerCase().includes(p.name.toLowerCase()),
      ).toBe(true);
    }
    // No English names, and the plurals are the Swedish ones.
    for (const l of learn)
      expect(l.text).not.toMatch(/\b(human|dwar|el(f|ve)|gnome|dvärgs|alvs|vättes|människas)/i);
  });
});

describe('foe numbers: one table', () => {
  const rows = Object.entries(FOES.variants) as [FoeVariant, FoeNumbers][];

  it('has a row for every kind on two legs and each of its peoples, and for the bjära', () => {
    const want: string[] = [];
    for (const k of FOE_KINDS) {
      if (k.body === 'wolf') continue;
      if (!k.peoples) want.push(foeVariant(k.id));
      else for (const p of k.peoples) want.push(foeVariant(k.id, p, k.peoples[0]));
    }
    expect(want.sort()).toEqual(Object.keys(FOES.variants).sort());
    expect(foeVariant('rovare')).toBe('rovare');
    expect(foeVariant('rovare', 'human', 'human')).toBe('rovare');
    expect(foeVariant('rovare', 'troll', 'human')).toBe('rovare.troll');
    expect(() => foeVariant('draug', 'alv', 'human')).toThrow(/no numbers/);
    expect(() => foeVariant('varg')).toThrow(/no numbers/);
  });

  it('has the proposed numbers of each row', () => {
    const line = (n: FoeNumbers) => [
      n.health,
      ...n.swing.damage,
      n.swing.interval,
      n.swing.windup,
      n.swing.reach,
      Math.round(n.swing.arc / DEG),
      n.speed.chase,
    ];
    expect(Object.fromEntries(rows.map(([id, n]) => [id, line(n)]))).toEqual({
      rovare: [110, 14, 18, 2.2, 0.5, 1.8, 120, 7.5],
      'rovare.dvarg': [180, 20, 24, 2.8, 0.7, 1.7, 120, 6],
      'rovare.alv': [95, 10, 13, 1.6, 0.4, 2.2, 120, 8.6],
      'rovare.vatte': [40, 5, 7, 1.8, 0.45, 1.4, 120, 7.1],
      'rovare.troll': [280, 30, 38, 3, 0.8, 2.6, 120, 6],
      barsark: [150, 15, 19, 2.2, 0.5, 1.8, 120, 7.5],
      draug: [260, 34, 42, 3.4, 1, 2.4, 150, 3.2],
      bjara: [18, 3, 5, 1.5, 0.4, 0.6, 120, 7.5],
    });
    const r = FOES.variants.rovare;
    expect([r.aggro.day, r.aggro.night, r.shout, r.group.assist]).toEqual([16, 20, 0.8, 20]);
    expect([r.flee.below, r.flee.for, r.leash, r.rest.calm, r.gone]).toEqual([
      0.25, 12, 100, 10, 3,
    ]);
    expect([r.group.min, r.group.usual, r.group.max]).toEqual([1, 2, 3]);
    const t = FOES.variants['rovare.troll'];
    expect([t.turnRate, t.flee.below, t.group.usual]).toEqual([3, 0, 1]);
    const more = (id: 'rovare.dvarg' | 'rovare.alv' | 'rovare.vatte') => {
      const n: FoeNumbers = FOES.variants[id];
      const { group, flee } = n;
      return [n.turnRate, flee.below, flee.for, flee.far, group.min, group.usual, group.max];
    };
    expect(more('rovare.dvarg')).toEqual([5, 0, 0, 0, 1, 1, 2]);
    expect(more('rovare.alv')).toEqual([11, 0.4, 4, 12, 1, 2, 3]);
    expect(more('rovare.vatte')).toEqual([10, 0.4, 8, 20, 1, 4, 5]);
    expect([
      FOES.variants['rovare.alv'].aggro.day,
      FOES.variants['rovare.alv'].aggro.night,
    ]).toEqual([20, 26]);
    expect(FOES.variants.draug.flee.below).toBe(0);
    expect([FOES.variants.draug.aggro.day, FOES.variants.draug.aggro.night]).toEqual([
      FOES.draug.wake,
      24,
    ]);
    expect([FOES.variants.draug.leash, FOES.variants.draug.gone]).toEqual([120, 2]);
    expect(FOES.variants.bjara.gone).toBe(1.5);
    expect(FOES.variants.bjara.capsule).toEqual({ radius: 0.2, height: 0.4 });
    expect(FOES.rage).toMatchObject({
      below: 0.6,
      after: 10,
      bite: 1.6,
      guard: 1,
      for: 12,
      speed: 1.25,
      haste: 1.5,
      dealt: 1.35,
      taken: 1.5,
      spent: { for: 6, speed: 0.6, haste: 0.75, taken: 1.5 },
      every: 30,
    });
    expect(FOES.draug).toEqual({ wake: 8, rise: 1.5, dayLeash: 25, dissolve: 1.8 });
    expect(FOES.bjara).toEqual({
      shy: 10,
      jink: 0.8,
      swerve: 40 * DEG,
      aside: 110 * DEG,
      watch: { at: 22, after: 6, for: 5 },
      cornered: { within: 2, for: 4 },
    });
    expect(FOES.step).toBe(WOLVES.step);
  });

  it('keeps every row whole: positive, ordered, and within what the body and the fight can do', () => {
    for (const [id, n] of rows) {
      expect(n.health, id).toBeGreaterThan(0);
      expect(n.regen, id).toBeGreaterThanOrEqual(0);
      expect(n.swing.damage[0], id).toBeLessThanOrEqual(n.swing.damage[1]);
      expect(n.swing.windup, id).toBeLessThan(n.swing.interval);
      expect(n.swing.arc, id).toBeLessThanOrEqual(Math.PI);
      // The slot lies inside the reach, and the reach inside the player's.
      expect(n.slot.inside, id).toBeLessThan(n.swing.reach);
      expect(n.swing.reach, id).toBeLessThan(COMBAT.melee.reach);
      expect(n.aggro.day, id).toBeLessThanOrEqual(n.aggro.night);
      expect(n.group.min, id).toBeLessThanOrEqual(n.group.usual);
      expect(n.group.usual, id).toBeLessThanOrEqual(n.group.max);
      expect(n.leash, id).toBeGreaterThan(n.aggro.night);
      for (const v of Object.values(n.speed)) expect(v, id).toBeGreaterThan(0);
      // The chase is slower than the player's run, so who runs gets away; a rage stays within
      // the body's burst.
      expect(n.speed.chase, id).toBeLessThan(CHARACTER_TUNING.run);
      expect(n.speed.walk, id).toBeLessThanOrEqual(n.speed.chase);
      expect(n.flee.below, id).toBeGreaterThanOrEqual(0);
      expect(n.flee.below, id).toBeLessThan(1);
      expect(n.rest.pause[0], id).toBeLessThanOrEqual(n.rest.pause[1]);
      expect(n.body.climb, id).toBeLessThan(Math.PI / 2);
      expect(n.gone, id).toBeGreaterThan(0);
    }
    expect(FOES.rage.speed).toBeLessThanOrEqual(FOES.burst);
    // A troll that robs moves at a människa's speeds by the troll's gait.
    const gait = peopleById('troll')!.gait.speed;
    const r = FOES.variants.rovare.speed;
    const t = FOES.variants['rovare.troll'].speed;
    expect(t.chase).toBeCloseTo(r.chase * gait, 6);
    expect(t.walk).toBeCloseTo(r.walk * gait, 6);
    expect(t.flee).toBeCloseTo(r.flee * gait, 6);
  });

  it('registers no overlay for the rövare: it is the base machine as it is', () => {
    expect(FOE_OVERLAYS.rovare).toBeUndefined();
    for (const id of Object.keys(FOE_OVERLAYS)) expect(isFoeKind(id)).toBe(true);
  });
});

describe('foe looks: a member of its people, armed by its kind', () => {
  const humanoid = FOE_KINDS.filter((k) => k.body === 'humanoid');
  const stream = (key: string) => rng(SEED, 'nornir-foes-test').fork(key);

  it('draws valid looks from the foe’s stream, the same for the same stream', () => {
    for (const k of humanoid)
      for (const id of k.peoples!) {
        const people = peopleById(id)!;
        const a = foeAppearance(k, people, stream(`${k.id}/${id}`));
        expect(validateAppearance(a, people), `${k.id} ${id}`).toEqual([]);
        expect(a.people).toBe(id);
        expect(foeAppearance(k, people, stream(`${k.id}/${id}`))).toEqual(a);
        expect(foeAppearance(k, people, stream(`${k.id}/${id}/other`))).not.toEqual(a);
        const c = bodyCapsule(a, people);
        expect(c.height).toBe(a.height);
        expect(c.radius / c.height).toBeCloseTo(people.capsule.radius / people.capsule.height, 9);
      }
  });

  it('tells a rövare by no skin: every shade of its people turns up', () => {
    const human = peopleById('human')!;
    const seen = new Set<number>();
    for (let k = 0; k < 200; k++)
      seen.add(foeAppearance(foeKind('rovare'), human, stream(`skin/${k}`)).skin.index);
    expect(seen.size).toBe(human.skin.length);
  });

  it('gives the draug the pallor and the build of the dead who will not lie still', () => {
    const human = peopleById('human')!;
    for (let k = 0; k < 20; k++) {
      const a = foeAppearance(foeKind('draug'), human, stream(`draug/${k}`));
      expect(a.skin.index).toBe(human.skin.length - 1);
      expect(a.skin.warm).toBe(-1);
      expect(a.proportions.build).toBe(0.8);
    }
  });

  it('can make each kind’s weapon and off hand for each of its peoples', () => {
    const want: Record<string, [string, string, string]> = {
      rovare: ['oneHanded', 'none', 'leather'],
      'rovare.dvarg': ['oneHanded', 'shield', 'mail'],
      'rovare.alv': ['oneHanded', 'none', 'leather'],
      'rovare.vatte': ['oneHanded', 'none', 'leather'],
      'rovare.troll': ['twoHanded', 'none', 'leather'],
      barsark: ['oneHanded', 'shield', 'leather'],
      draug: ['twoHanded', 'none', 'mail'],
    };
    for (const k of humanoid)
      for (const id of k.peoples!) {
        const people = peopleById(id)!;
        const gear = foeGear(k, people)!;
        const variant = foeVariant(k.id, id, k.peoples![0]);
        expect([gear.weapon, gear.offHand, gear.weight], variant).toEqual(want[variant]);
        expect(gear.wear).toBeGreaterThanOrEqual(0);
        expect(gear.wear).toBeLessThanOrEqual(1);
        // No slot the people cannot use.
        expect(slotFitsPeople('mainHand', people)).toBe(true);
        if (gear.offHand !== 'none') expect(slotFitsPeople('offHand', people)).toBe(true);
        if (gear.type !== undefined) expect(itemType(gear.type)?.weaponClass).toBe(gear.weapon);
        for (const catalog of [stub, shipped]) {
          const e = foeOutfit(k, people, stream(`outfit/${variant}`), SEED, catalog, names);
          const main = e.items.mainHand;
          expect(main?.weaponClass, variant).toBe(gear.weapon);
          if (gear.type !== undefined) expect(main?.type).toBe(gear.type);
          if (gear.offHand === 'none') expect(e.items.offHand).toBeUndefined();
          else expect(itemType(e.items.offHand!.type)?.offHandClass).toBe(gear.offHand);
          for (const slot of SLOTS) {
            const item = e.items[slot];
            if (!item) continue;
            expect(slotFitsPeople(slot, people), `${variant} ${slot}`).toBe(true);
            expect(itemProblems(item, catalog, people), `${variant} ${slot}`).toEqual([]);
            expect(item.rarity).toBe('common');
            expect(item.wear).toBe(gear.wear);
          }
          // The same stream draws the same outfit.
          expect(foeOutfit(k, people, stream(`outfit/${variant}`), SEED, catalog, names)).toEqual(
            e,
          );
        }
      }
    expect(foeGear(foeKind('draug'), peopleById('human')!)!.wear).toBe(1);
  });

  it('arms the troll with a maul and dresses it in what was cut its size', () => {
    const troll = peopleById('troll')!;
    const e = foeOutfit(foeKind('rovare'), troll, stream('troll'), SEED, shipped, names);
    expect(e.items.mainHand?.type).toBe('maul');
    expect(Object.keys(e.items).sort()).toEqual(['chest', 'mainHand']);
    expect(e.items.chest?.parts).toEqual(['troll.vest']);
  });
});

describe('foes on the proving ground', () => {
  it('lists a dozen: a jättevarg over three vargar, two of each on two legs, a troll and a bjära', () => {
    expect(provingFoeCount()).toBe(12);
    expect(PROVING_DOZEN.map((s) => [s.kind, s.people ?? '', s.count + (s.pack ?? 0)])).toEqual([
      ['jattevarg', '', 4],
      ['barsark', '', 2],
      ['draug', '', 2],
      ['rovare', '', 2],
      ['rovare', 'troll', 1],
      ['bjara', '', 1],
    ]);
    for (const s of PROVING_DOZEN) {
      const k = foeKind(s.kind);
      if (s.people) expect(k.peoples).toContain(s.people);
      if (k.body !== 'wolf') {
        const n: FoeNumbers = FOES.variants[foeVariant(s.kind, s.people, k.peoples?.[0])];
        expect(s.count).toBeGreaterThanOrEqual(n.group.min);
        expect(s.count).toBeLessThanOrEqual(n.group.max);
      }
      // On the patch, clear of its edge.
      expect(Math.abs(s.x)).toBeLessThan(PROVING_LAYOUT.half - 10);
      expect(Math.abs(s.y)).toBeLessThan(PROVING_LAYOUT.half - 10);
    }
    const den = PROVING_LAYOUT.pieces.find((p) => p.kind === 'den')!;
    expect(PROVING_DOZEN[0]).toMatchObject({ x: den.x, y: den.y });
  });
});
