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
import { bodyCapsule, faceOf, NONE, validateAppearance } from '../src/game/character/appearance';
import { CHARACTER_TUNING } from '../src/game/character/controller';
import { DEFAULT_PEOPLE, peopleById, PEOPLES } from '../src/game/character/peoples';
import { shapeById } from '../src/game/character/shapes';
import { COMBAT, SHAPE_RULE } from '../src/game/combat';
import {
  FOE_KIND_IDS,
  FOE_KINDS,
  FOE_OVERLAYS,
  foeAppearance,
  foeGear,
  foeKilt,
  foeKind,
  foeOutfit,
  FOES,
  foeShape,
  foeStyle,
  foeVariant,
  isFoeKind,
  kindLabel,
} from '../src/game/foes';
import type { FoeKindId, FoeNumbers, FoeVariant } from '../src/game/foes';
import {
  DYE_MATERIALS,
  itemProblems,
  itemType,
  partCatalog,
  phonemeNameSource,
  SLOTS,
  slotFitsPeople,
  stubPartCatalog,
} from '../src/game/items';
import type { Part } from '../src/game/items';
import {
  PROVING_BARSARK,
  PROVING_DOZEN,
  PROVING_GALTBARSARK,
  PROVING_HUSKARL,
  PROVING_LAYOUT,
  PROVING_ROVARE,
  PROVING_ULVHEDIN,
  provingFoeCount,
} from '../src/game/proving';
import { RULES } from '../src/game/rules';
import { WOLVES } from '../src/game/wolves';
import { foesArena, testLayout } from './foesArena';

const SEED = 1983;
const perSecond = (n: FoeNumbers) => ('perSecond' in n.blow ? n.blow.perSecond : NaN);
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
  it('has the nine kinds of the first zone, their ids plain letters and unique', () => {
    expect(FOE_KINDS.map((k) => k.id)).toEqual([...FOE_KIND_IDS]);
    expect([...FOE_KIND_IDS].sort()).toEqual(
      [
        'barsark',
        'bjara',
        'draug',
        'galtbarsark',
        'huskarl',
        'jattevarg',
        'rovare',
        'ulvhedin',
        'varg',
      ].sort(),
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
      ulvhedin: ['utrum', 'ulvhedin', 'ulvhednar', 'ulvhedinen', 'ulvhednarna'],
      galtbarsark: ['utrum', 'galtbärsärk', 'galtbärsärkar', 'galtbärsärken', 'galtbärsärkarna'],
      huskarl: ['utrum', 'huskarl', 'huskarlar', 'huskarlen', 'huskarlarna'],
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
      'Ulvhedin',
      'Galtbärsärk',
      'Huskarl',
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
    // The rövare, the ulvhedin and the galtbärsärk came after the table; the others are in it.
    expect(listed.map((k) => k.id)).toEqual(['varg', 'jattevarg', 'barsark', 'draug', 'bjara']);
    for (const k of listed) {
      const row = table.get(k.name.singular)!;
      expect(k.name.plural).toBe(row.plural);
      expect([...k.lands]).toEqual(row.lands);
      expect([...k.role]).toEqual(row.role);
    }
    // An ulvhedin, a galtbärsärk and a huskarl are met where a bärsärk is, as what it is.
    const barsark = foeKind('barsark');
    for (const id of ['ulvhedin', 'galtbarsark', 'huskarl'] as const)
      for (const k of ['being', 'peoples', 'mixed', 'body', 'lands', 'role'] as const)
        expect(foeKind(id)[k], `${id} ${k}`).toEqual(barsark[k]);
    const rovare = foeKind('rovare');
    expect(rovare.lands.length).toBeGreaterThan(0);
    expect(rovare.role).toEqual(['ordinary', 'elite']);
  });

  it('gives each kind a body, and its peoples where the body is a people’s', () => {
    expect(Object.fromEntries(FOE_KINDS.map((k) => [k.id, [k.being, k.body]]))).toEqual({
      varg: ['animal', 'wolf'],
      jattevarg: ['monster', 'wolf'],
      barsark: ['people', 'humanoid'],
      ulvhedin: ['people', 'humanoid'],
      galtbarsark: ['people', 'humanoid'],
      huskarl: ['people', 'humanoid'],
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
      ...('perSecond' in n.blow ? [n.blow.perSecond] : [...n.blow.damage, n.blow.interval]),
      n.swing.windup,
      n.stand,
      Math.round(n.swing.arc / DEG),
      n.speed.chase,
    ];
    expect(Object.fromEntries(rows.map(([id, n]) => [id, line(n)]))).toEqual({
      rovare: [110, 6.8, 0.5, 1.4, 120, 7.5],
      'rovare.dvarg': [180, 7.5, 0.7, 1.3, 120, 6],
      'rovare.alv': [95, 7.1, 0.4, 1.8, 120, 8.6],
      'rovare.vatte': [40, 3.3, 0.45, 1, 120, 7.1],
      'rovare.troll': [280, 8.3, 0.8, 2.2, 120, 6],
      barsark: [235, 6.4, 0.5, 1.4, 120, 7.5],
      'barsark.dvarg': [350, 6.6, 0.7, 1.3, 120, 6],
      'barsark.alv': [185, 5.1, 0.4, 1.8, 120, 8.6],
      'barsark.vatte': [80, 2.4, 0.45, 1, 120, 7.1],
      'barsark.troll': [380, 8.2, 0.8, 2.2, 120, 6],
      ulvhedin: [245, 6.7, 0.5, 1.4, 120, 7.5],
      'ulvhedin.dvarg': [370, 6.9, 0.7, 1.3, 120, 6],
      'ulvhedin.alv': [195, 5.4, 0.4, 1.8, 120, 8.6],
      'ulvhedin.vatte': [85, 2.5, 0.45, 1, 120, 7.1],
      'ulvhedin.troll': [400, 8.6, 0.8, 2.2, 120, 6],
      galtbarsark: [315, 6.7, 0.5, 1.4, 120, 7.5],
      'galtbarsark.dvarg': [475, 6.9, 0.7, 1.3, 120, 6],
      'galtbarsark.alv': [250, 5.4, 0.4, 1.8, 120, 8.6],
      'galtbarsark.vatte': [110, 2.5, 0.45, 1, 120, 7.1],
      'galtbarsark.troll': [515, 8.6, 0.8, 2.2, 120, 6],
      huskarl: [235, 5.1, 0.5, 1.4, 120, 7.5],
      'huskarl.dvarg': [350, 5.3, 0.7, 1.3, 120, 6],
      'huskarl.alv': [185, 4.1, 0.4, 1.8, 120, 8.6],
      'huskarl.vatte': [80, 1.9, 0.45, 1, 120, 7.1],
      'huskarl.troll': [420, 8.2, 0.8, 2.2, 120, 6],
      draug: [260, 7.5, 1, 2, 150, 3.2],
      bjara: [18, 3, 5, 1.5, 0.4, 0.2, 120, 7.5],
    });
    const r = FOES.variants.rovare;
    expect([r.aggro.day, r.aggro.night, r.shout, r.group.assist]).toEqual([16, 20, 0.8, 20]);
    expect([r.flee.below, r.flee.for, r.leash, r.rest.calm, r.gone]).toEqual([
      0.25, 12, 100, 10, 3,
    ]);
    expect([r.group.min, r.group.usual, r.group.max]).toEqual([1, 2, 3]);
    const t = FOES.variants['rovare.troll'];
    expect([t.turnRate, t.slot.keeps, t.flee.below, t.group.usual]).toEqual([2, true, 0, 1]);
    // The others go to their places round the target; the troll alone turns where it stands.
    expect(rows.filter(([, n]) => n.slot.keeps).map(([id]) => id)).toEqual([
      'rovare.troll',
      'barsark.troll',
      'ulvhedin.troll',
      'galtbarsark.troll',
      'huskarl.troll',
    ]);
    // A bärsärk is to its people's rövare what the människa is to hers: as it moves, sees, reaches
    // and winds up, it is of its people, with more health. Calm it does about as much a second, or
    // less: its rage has the rest (WP-2.172).
    for (const p of ['', '.dvarg', '.alv', '.vatte', '.troll'] as const) {
      const n: FoeNumbers = FOES.variants[`barsark${p}`];
      const robber: FoeNumbers = FOES.variants[`rovare${p}`];
      for (const k of ['speed', 'accel', 'turnRate', 'body', 'aggro', 'flee', 'slot'] as const)
        expect(n[k], `${p} ${k}`).toEqual(robber[k]);
      expect(n.swing, `${p} swing`).toEqual(robber.swing);
      const share = perSecond(n) / perSecond(robber);
      expect(share, p).toBeGreaterThan(0.7);
      expect(share, p).toBeLessThan(1.05);
      const more = n.health / robber.health;
      if (p === '.troll') expect(more).toBeCloseTo(1.36, 2);
      else if (p === '') expect(more).toBeCloseTo(235 / 110, 2);
      else expect(Math.abs(more - 1.95)).toBeLessThan(0.06);
    }
    // An ulvhedin is its people's bärsärk in all but its health and its damage a second, each one
    // share of the bärsärk's for all (the second since WP-2.172).
    for (const p of ['', '.dvarg', '.alv', '.vatte', '.troll'] as const) {
      const { health, blow, ...wolf }: FoeNumbers = FOES.variants[`ulvhedin${p}`];
      const { health: bear, blow: calm, ...rest }: FoeNumbers = FOES.variants[`barsark${p}`];
      expect(wolf, p).toEqual(rest);
      expect(Math.abs(health - 1.05 * bear), p).toBeLessThanOrEqual(2.5);
      const more =
        'perSecond' in blow && 'perSecond' in calm && blow.perSecond - 1.05 * calm.perSecond;
      expect(Math.abs(Number(more)), p).toBeLessThanOrEqual(0.05 + 1e-9);
    }
    // A galtbärsärk is its people's bärsärk in all but its health and its blow, and in when it is roused.
    for (const p of ['', '.dvarg', '.alv', '.vatte', '.troll'] as const) {
      const { health, blow, atOnce, ...boar }: FoeNumbers = FOES.variants[`galtbarsark${p}`];
      const { health: bear, blow: heavy, ...rest }: FoeNumbers = FOES.variants[`barsark${p}`];
      const dps = (b: FoeNumbers['blow']) => ('perSecond' in b ? b.perSecond : NaN);
      expect(Math.abs(dps(blow) - 1.05 * dps(heavy)), p).toBeLessThanOrEqual(0.05 + 1e-9);
      expect(boar, p).toEqual(rest);
      expect(atOnce, p).toBe(true);
      expect(Math.abs(health - 1.35 * bear), p).toBeLessThanOrEqual(2.5);
    }
    // A huskarl moves, reaches and winds up as its people's bärsärk. It never flees, and has a shield
    // and mail, which fits no troll.
    for (const p of ['', '.dvarg', '.alv', '.vatte', '.troll'] as const) {
      const { health, blow, flee, gear, ...stag }: FoeNumbers = FOES.variants[`huskarl${p}`];
      const row: FoeNumbers = FOES.variants[`barsark${p}`];
      const { health: bear, blow: heavy, flee: _flees, gear: _pair, ...rest } = row;
      const dps = (b: FoeNumbers['blow']) => ('perSecond' in b ? b.perSecond : NaN);
      const [more, harder] = p === '.troll' ? [1.1, 1] : [1, 0.8];
      expect(Math.abs(dps(blow) - harder * dps(heavy)), p).toBeLessThanOrEqual(0.05 + 1e-9);
      expect(stag, p).toEqual(rest);
      expect([flee.below, gear?.offHand, gear?.weight], p).toEqual([
        0,
        'shield',
        p === '.troll' ? 'leather' : 'mail',
      ]);
      expect(Math.abs(health - more * bear), p).toBeLessThanOrEqual(2.5);
    }
    expect(rows.filter(([, n]) => n.atOnce).every(([id]) => id.startsWith('galtbarsark'))).toBe(
      true,
    );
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
      rouse: 1.6,
      guard: 0.5,
      turn: 0.7,
      shape: SHAPE_RULE,
      speed: 1.25,
      taken: 1.5,
      spent: { for: 6, speed: 0.6, haste: -1 / 3, taken: 1.5 },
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
      if ('perSecond' in n.blow) expect(n.blow.perSecond, id).toBeGreaterThan(0);
      else {
        expect(n.blow.damage[0], id).toBeLessThanOrEqual(n.blow.damage[1]);
        expect(n.blow.interval, id).toBeGreaterThanOrEqual(RULES.swing.least);
      }
      // Shorter than the shortest swing there can be: a blow is over before the next is announced.
      expect(n.swing.windup, id).toBeLessThan(RULES.swing.least);
      expect(n.swing.arc, id).toBeLessThanOrEqual(Math.PI);
      // One stands well inside its reach, which is the player's own for whoever has a weapon.
      expect(n.stand, id).toBeGreaterThan(0);
      expect(n.stand + n.slot.hold, id).toBeLessThan(n.swing.reach);
      if ('perSecond' in n.blow) expect(n.swing.reach, id).toBe(COMBAT.melee.reach);
      else expect(n.swing.reach, id).toBeLessThan(COMBAT.melee.reach);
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
      expect(['#77736d', '#b9b5ad']).toContain(a.hair.color);
    }
  });

  it('draws a bärsärk’s people from its seed where nobody says which, a rövare’s never', () => {
    const peoples = foeKind('barsark').peoples!;
    const drawn = (kind: 'barsark' | 'rovare', seed: number) => {
      const a = foesArena(testLayout(), { seed });
      return Array.from({ length: 8 }, () => a.spawn(kind, 0, 60).people!.id);
    };
    const count = new Map<string, number>();
    for (let seed = 1; seed <= 50; seed++) {
      const those = drawn('barsark', seed);
      expect(drawn('barsark', seed)).toEqual(those);
      expect(new Set(drawn('rovare', seed))).toEqual(new Set(['human']));
      for (const id of those) count.set(id, (count.get(id) ?? 0) + 1);
    }
    // Four hundred draws, of any people alike.
    expect([...count.keys()].sort()).toEqual([...peoples].sort());
    for (const [id, n] of count) expect(n, id).toBeGreaterThan(50);
    // One that is asked for is what was asked for, and its group is of the one people.
    const a = foesArena();
    const g = a.spawn('barsark', 0, 60, { people: 'vatte', count: 3 });
    expect(g.foes.map((f) => f.people!.id)).toEqual(['vatte', 'vatte', 'vatte']);
  });

  it('makes every vätte that fights old at first sight: gray, bearded, hard-faced, heavy', () => {
    const vatte = peopleById('vatte')!;
    const human = peopleById('human')!;
    const gray = ['#77736d', '#b9b5ad', '#ece8df'];
    const styles = new Set<string>();
    const colors = new Set<string>();
    // The one kind it is met as, and any other that were given its people.
    for (const id of ['rovare', 'barsark', 'draug'] as const)
      for (let k = 0; k < 400; k++) {
        const a = foeAppearance(foeKind(id), vatte, rng(k, 'nornir-foes-test').fork(`old/${id}`));
        expect(validateAppearance(a, vatte)).toEqual([]);
        // The feminine body has nothing that says old at once: they all have the other.
        expect(a.body.frame).toBe('masculine');
        expect(a.facialHair).toBe('beard');
        expect(gray).toContain(a.hair.color);
        expect(a.hair.style).not.toBe(NONE);
        expect(a.face).toBe('weathered');
        const face = faceOf(a, vatte);
        expect(face.nose).toBe(1);
        expect(face.jaw).toBeGreaterThan(0.65);
        expect(face.browRidge).toBeGreaterThan(0.65);
        expect(face.cheeks).toBe(-1);
        // Not a child's large eyes, nor a child's large head on a slight body.
        expect(face.eyeSize).toBeLessThan(0);
        expect(a.proportions.build).toBeGreaterThanOrEqual(0.7);
        expect(a.proportions.shoulders).toBeGreaterThanOrEqual(0.6);
        expect(a.proportions.head).toBeLessThanOrEqual(-0.7);
        styles.add(a.hair.style);
        colors.add(a.hair.color);
      }
    expect([...styles].sort()).toEqual(['long', 'parted']);
    expect(colors.size).toBe(3);
    // Nothing on the head hides the hair, though the människor who rob wear their caps.
    const head = (p: typeof vatte, k: number) =>
      foeOutfit(foeKind('rovare'), p, rng(k, 'nornir-foes-test'), SEED, shipped, names).items.head;
    let caps = 0;
    for (let k = 0; k < 100; k++) {
      expect(head(vatte, k)).toBeUndefined();
      if (head(human, k)) caps++;
    }
    expect(caps).toBeGreaterThan(50);
  });

  it('dresses the draug in the grave’s grays, its forearms and hands bare, with nothing for a road', () => {
    const human = peopleById('human')!;
    const cold = ['cloth.slate', 'cloth.woad', 'cloth.pine', 'cloth.soot'];
    const own = new Set<string>();
    for (let k = 0; k < 150; k++) {
      const e = foeOutfit(foeKind('draug'), human, stream(`grave/${k}`), k, shipped, names);
      own.add(foeStyle(foeKind('draug'), human, k).palette.cloth[0]);
      for (const slot of ['back', 'head', 'hands'] as const) expect(e.items[slot]).toBeUndefined();
      expect(e.items.chest?.type).toBe('tunic');
      for (const item of Object.values(e.items)) {
        expect(itemProblems(item, shipped, human)).toEqual([]);
        for (const id of item.parts) {
          const part = shipped.get(id)!;
          expect(part.slot).not.toBe('pouch');
          expect(part.covers).not.toContain('forearms');
          expect(part.covers).not.toContain('hands');
        }
        if (item.slot === 'mainHand') continue;
        for (const id of Object.values(item.materials)) {
          const { kind } = DYE_MATERIALS[id];
          if (kind === 'cloth') expect(cold).toContain(id);
          if (kind === 'leather') expect(['leather.grey', 'leather.black']).toContain(id);
        }
      }
    }
    expect([...own].sort()).toEqual(['cloth.pine', 'cloth.slate', 'cloth.woad']);
  });

  it('gives the bärsärk nothing on its back, where a rövare may carry a pack', () => {
    const human = peopleById('human')!;
    const packs = (id: 'barsark' | 'rovare') =>
      Array.from({ length: 100 }, (_, k) =>
        foeOutfit(foeKind(id), human, stream(`back/${k}`), SEED, shipped, names),
      ).filter((e) => e.items.back).length;
    expect(packs('barsark')).toBe(0);
    expect(packs('rovare')).toBeGreaterThan(10);
  });

  it('dresses each people’s rövare in colors of their own, in every world', () => {
    const rovare = foeKind('rovare');
    const wearsIn = new Set<string>();
    for (let world = 0; world < 60; world++) {
      const styles = PEOPLES.map((p) => foeStyle(rovare, p, world));
      expect(foeStyle(rovare, PEOPLES[0], world)).toEqual(styles[0]);
      expect(new Set(styles.map((s) => s.id)).size).toBe(PEOPLES.length);
      expect(new Set(styles.map((s) => s.palette.cloth[0])).size).toBe(PEOPLES.length);
      expect(new Set(styles.map((s) => s.palette.leather[0])).size).toBe(PEOPLES.length);
      // Not the draug's grays, blues and cold greens.
      for (const s of styles) {
        expect(['cloth.slate', 'cloth.woad', 'cloth.pine']).not.toContain(s.palette.cloth[0]);
        expect(s.palette.leather).not.toContain('leather.grey');
      }
      wearsIn.add(styles[0].palette.cloth[0]);
      // A band keeps to its one leather.
      PEOPLES.forEach((p, i) => {
        const draw = stream(`band/${world}/${p.id}`);
        const { items } = foeOutfit(rovare, p, draw, world, shipped, names);
        for (const item of Object.values(items)) {
          const main = item.materials.primary!;
          if (item.armorWeight === 'leather') expect(main).toBe(styles[i].palette.leather[0]);
          if (item.slot === 'cloak') expect(main).toBe(styles[i].palette.cloth[0]);
        }
      });
    }
    // Which people wears which is the world's draw.
    expect(wearsIn.size).toBe(5);
  });

  it('can make each kind’s weapon and off hand for each of its peoples', () => {
    const want: Record<string, [string, string, string]> = {
      rovare: ['oneHanded', 'none', 'leather'],
      'rovare.dvarg': ['oneHanded', 'shield', 'mail'],
      'rovare.alv': ['oneHanded', 'none', 'leather'],
      'rovare.vatte': ['oneHanded', 'none', 'leather'],
      'rovare.troll': ['twoHanded', 'none', 'leather'],
      barsark: ['oneHanded', 'oneHanded', 'leather'],
      'barsark.dvarg': ['oneHanded', 'oneHanded', 'leather'],
      'barsark.alv': ['oneHanded', 'oneHanded', 'leather'],
      'barsark.vatte': ['oneHanded', 'oneHanded', 'leather'],
      'barsark.troll': ['oneHanded', 'oneHanded', 'leather'],
      ulvhedin: ['oneHanded', 'oneHanded', 'leather'],
      'ulvhedin.dvarg': ['oneHanded', 'oneHanded', 'leather'],
      'ulvhedin.alv': ['oneHanded', 'oneHanded', 'leather'],
      'ulvhedin.vatte': ['oneHanded', 'oneHanded', 'leather'],
      'ulvhedin.troll': ['oneHanded', 'oneHanded', 'leather'],
      galtbarsark: ['oneHanded', 'oneHanded', 'leather'],
      'galtbarsark.dvarg': ['oneHanded', 'oneHanded', 'leather'],
      'galtbarsark.alv': ['oneHanded', 'oneHanded', 'leather'],
      'galtbarsark.vatte': ['oneHanded', 'oneHanded', 'leather'],
      'galtbarsark.troll': ['oneHanded', 'oneHanded', 'leather'],
      huskarl: ['oneHanded', 'shield', 'mail'],
      'huskarl.dvarg': ['oneHanded', 'shield', 'mail'],
      'huskarl.alv': ['oneHanded', 'shield', 'mail'],
      'huskarl.vatte': ['oneHanded', 'shield', 'mail'],
      'huskarl.troll': ['oneHanded', 'shield', 'leather'],
      draug: ['twoHanded', 'none', 'cloth'],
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
          // A huskarl may have a weapon for both hands in place of its row's and the shield.
          const both = k.id === 'huskarl' && main?.weaponClass === 'twoHanded';
          if (!both) expect(main?.weaponClass, variant).toBe(gear.weapon);
          if (gear.type !== undefined) expect(main?.type).toBe(gear.type);
          if (both || gear.offHand === 'none') expect(e.items.offHand).toBeUndefined();
          else {
            const other = itemType(e.items.offHand!.type);
            expect(other?.offHandClass ?? other?.weaponClass).toBe(gear.offHand);
          }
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

  it.each(PEOPLES.map((p) => p.id))(
    'gives a bärsärk two axes, a hide and a bare head: %s',
    (id) => {
      const people = peopleById(id)!;
      const count = new Map<string, number>();
      const N = 600;
      for (let k = 0; k < N; k++) {
        const { items } = foeOutfit(
          foeKind('barsark'),
          people,
          stream(`pair/${k}`),
          k,
          shipped,
          names,
        );
        for (const slot of ['mainHand', 'offHand'] as const) {
          const { type, weaponClass } = items[slot]!;
          expect(weaponClass).toBe('oneHanded');
          const key = `${slot} ${type}`;
          count.set(key, (count.get(key) ?? 0) + 1);
        }
        expect(items.head).toBeUndefined();
        // No cloak fits a troll: it has the vest of hide cut its size.
        if (id === 'troll') {
          expect(items.cloak).toBeUndefined();
          expect(items.chest).toMatchObject({ type: 'jerkin', parts: ['troll.vest'] });
        } else expect(items.cloak).toMatchObject({ type: 'hideCloak' });
      }
      const of = (key: string) => (count.get(key) ?? 0) / N;
      expect([...count.keys()].filter((k) => !/ (axe|sword|mace)$/.test(k))).toEqual([]);
      expect(of('mainHand axe') + of('offHand axe')).toBeGreaterThan(1.5);
      for (const odd of ['sword', 'mace'])
        expect(of(`mainHand ${odd}`) + of(`offHand ${odd}`), odd).toBeGreaterThan(0.08);
    },
  );

  it.each([
    ['human', 'cloak'],
    ['alv', 'cloak'],
    ['troll', 'chest'],
  ] as const)('puts the hide of the bear it goes into on a bärsärk (%s: its %s)', (id, slot) => {
    const people = peopleById(id)!;
    const kind = foeKind('barsark');
    const hides = new Set<string>();
    for (const fur of ['brown', 'black', 'gray', 'pale']) {
      const draw = (shape: { id: string; fur: string } | null) =>
        foeOutfit(kind, people, stream('hide'), SEED, shipped, names, shape).items;
      const { [slot]: hide, ...rest } = draw({ id: 'bear', fur });
      hides.add(hide!.materials.primary!);
      expect(DYE_MATERIALS).toHaveProperty([hide!.materials.primary!]);
      // Nothing else it wears or bears is another for it.
      const { [slot]: _, ...plain } = draw(null);
      expect(rest).toEqual(plain);
    }
    expect(hides.size).toBe(4);
  });

  it.each(PEOPLES.map((p) => p.id))(
    'tells an ulvhedin from a bärsärk before either changes: %s',
    (id) => {
      const people = peopleById(id)!;
      const kind = foeKind('ulvhedin');
      const furs = new Map<string, number>();
      const other = new Map<string, number>();
      const N = 300;
      for (let k = 0; k < N; k++) {
        const shape = foeShape(kind, stream(`wolf/${k}`))!;
        expect(shape.id).toBe('wolf');
        const fur = shape.fur!;
        furs.set(fur, (furs.get(fur) ?? 0) + 1);
        const { items } = foeOutfit(kind, people, stream(`wolf/${k}`), k, shipped, names, shape);
        // Two light blades and never an axe, where no bärsärk is without one; and never a shield.
        const held = [items.mainHand!.type, items.offHand!.type];
        expect(held).toContain('sword');
        expect(['sword,sword', 'dagger,sword']).toContain([...held].sort().join());
        const second = held.includes('dagger') ? 'dagger' : 'sword';
        other.set(second, (other.get(second) ?? 0) + 1);
        // Bareheaded, nothing on its back but the hide, which is gray or black after its coat.
        expect(items.head ?? items.back).toBeUndefined();
        const hide = id === 'troll' ? items.chest! : items.cloak!;
        expect(hide.type).toBe(id === 'troll' ? 'jerkin' : 'hideCloak');
        expect(hide.materials.primary).toBe(`leather.${shape.fur === 'gray' ? 'grey' : 'black'}`);
        // No brown leather, a bear's, on the rest of it either.
        for (const item of Object.values(items))
          if (item.armorWeight === 'leather')
            expect(['leather.grey', 'leather.black']).toContain(item.materials.primary);
      }
      expect([...furs.keys()].sort()).toEqual(['black', 'gray']);
      expect(furs.get('gray')! / N).toBeGreaterThan(0.5);
      expect(furs.get('black')! / N).toBeGreaterThan(0.2);
      expect(other.get('dagger')! / N).toBeGreaterThan(0.6);
      expect(other.get('sword')! / N).toBeGreaterThan(0.1);
      // Its coats are two of the wolf's own.
      const coats = shapeById('wolf')!.furs.map((f) => f.id);
      for (const fur of furs.keys()) expect(coats).toContain(fur);
    },
  );

  it.each(PEOPLES.map((p) => p.id))(
    'tells a galtbärsärk from both before any of them changes: %s',
    (id) => {
      const people = peopleById(id)!;
      const kind = foeKind('galtbarsark');
      const furs = new Map<string, number>();
      const N = 300;
      const hides = { rust: 'leather.chestnut', pale: 'leather.tan' } as Record<string, string>;
      for (let k = 0; k < N; k++) {
        const shape = foeShape(kind, stream(`boar/${k}`))!;
        expect(shape.id).toBe('boar');
        const fur = shape.fur!;
        furs.set(fur, (furs.get(fur) ?? 0) + 1);
        const { items } = foeOutfit(kind, people, stream(`boar/${k}`), k, shipped, names, shape);
        // Two maces: no bärsärk is without an axe, and no ulvhedin without a sword.
        expect([items.mainHand!.type, items.offHand!.type]).toEqual(['mace', 'mace']);
        expect(items.head ?? items.back).toBeUndefined();
        const hide = id === 'troll' ? items.chest! : items.cloak!;
        expect(hide.type).toBe(id === 'troll' ? 'jerkin' : 'hideCloak');
        expect(hide.materials.primary).toBe(hides[fur]);
        expect(foeKilt(kind, shape)).toBe(hides[fur]);
        for (const item of Object.values(items))
          if (item.armorWeight === 'leather')
            expect(Object.values(hides)).toContain(item.materials.primary);
      }
      expect([...furs.keys()].sort()).toEqual(['pale', 'rust']);
      expect(furs.get('rust')! / N).toBeGreaterThan(0.6);
      const coats = shapeById('boar')!.furs.map((f) => f.id);
      for (const fur of furs.keys()) expect(coats).toContain(fur);
    },
  );

  it.each(PEOPLES.map((p) => p.id))(
    'tells a huskarl from those who rage by what it bears and wears: %s',
    (id) => {
      const people = peopleById(id)!;
      const kind = foeKind('huskarl');
      const furs = new Map<string, number>();
      const arms = new Map<string, number>();
      const N = 300;
      const hides = { red: 'leather.oxblood', brown: 'leather.umber' } as Record<string, string>;
      for (let k = 0; k < N; k++) {
        const shape = foeShape(kind, stream(`stag/${k}`))!;
        expect(shape.id).toBe('stag');
        const fur = shape.fur!;
        furs.set(fur, (furs.get(fur) ?? 0) + 1);
        const { items } = foeOutfit(kind, people, stream(`stag/${k}`), k, shipped, names, shape);
        // A shield beside a one-handed weapon, and nothing beside one for both hands.
        const { type, weaponClass } = items.mainHand!;
        arms.set(type, (arms.get(type) ?? 0) + 1);
        const shield = items.offHand && itemType(items.offHand.type)?.offHandClass;
        expect(shield).toBe(weaponClass === 'oneHanded' ? 'shield' : undefined);
        expect(items.back).toBeUndefined();
        const hide = id === 'troll' ? items.chest! : items.cloak!;
        expect(hide.type).toBe(id === 'troll' ? 'jerkin' : 'hideCloak');
        expect(hide.materials.primary).toBe(hides[fur]);
        expect(foeKilt(kind, shape)).toBe(hides[fur]);
        if (id !== 'troll') expect(items.chest!.armorWeight).toBe('mail');
      }
      expect([...furs.keys()].sort()).toEqual(['brown', 'red']);
      expect(furs.get('red')! / N).toBeGreaterThan(0.6);
      const coats = shapeById('stag')!.furs.map((f) => f.id);
      for (const fur of furs.keys()) expect(coats).toContain(fur);
      expect([...arms.keys()].sort()).toEqual([
        'axe',
        'greataxe',
        'greatsword',
        'mace',
        'maul',
        'sword',
      ]);
      const oneHanded = (arms.get('axe')! + arms.get('sword')! + arms.get('mace')!) / N;
      expect(oneHanded).toBeGreaterThan(0.45);
      expect(oneHanded).toBeLessThan(0.65);
    },
  );

  it('dyes a troll’s own kilt after the wolf’s coat, and leaves a bärsärk’s and a rövare’s', () => {
    const of = (kind: FoeKindId, id: string, fur: string) => foeKilt(foeKind(kind), { id, fur });
    expect(of('ulvhedin', 'wolf', 'gray')).toBe('leather.grey');
    expect(of('ulvhedin', 'wolf', 'black')).toBe('leather.black');
    for (const { id } of shapeById('bear')!.furs) expect(of('barsark', 'bear', id)).toBeNull();
    expect(foeKilt(foeKind('rovare'), null)).toBeNull();
  });

  it('arms the troll with a maul and dresses it, poor and rough, in what was cut its size', () => {
    const troll = peopleById('troll')!;
    const kind = foeKind('rovare');
    const count = new Map<string, number>();
    const sums = new Set<number>();
    const N = 600;
    for (let k = 0; k < N; k++) {
      const { items } = foeOutfit(kind, troll, stream(`troll/${k}`), k, shipped, names);
      expect(items.mainHand?.type).toBe('maul');
      // The hide vest always, over the kilt that is its body's; the rest as it was found.
      expect(items.chest?.parts).toEqual(['troll.vest']);
      const { palette } = foeStyle(kind, troll, k);
      const own = [...palette.cloth, ...palette.leather];
      for (const [slot, item] of Object.entries(items)) {
        if (slot === 'mainHand') continue;
        for (const id of item.parts) {
          expect(id).toMatch(/^troll\./);
          count.set(id, (count.get(id) ?? 0) + 1);
        }
        // Its people's colors, hide and cloth; no armor of iron but the pot.
        for (const m of Object.values(item.materials))
          if (DYE_MATERIALS[m].kind !== 'metal') expect(own).toContain(m);
        expect(item.armorWeight === 'plate').toBe(slot === 'head' && item.type === 'helm');
        expect(item.armorWeight).not.toBe('mail');
        expect(item.wear).toBe(0.6);
      }
      sums.add(Object.keys(items).length);
    }
    const share = (part: string) => (count.get(part) ?? 0) / N;
    expect([...count.keys()].sort()).toEqual([
      'troll.armguards',
      'troll.bracers',
      'troll.cap',
      'troll.footwraps',
      'troll.legwraps',
      'troll.pot',
      'troll.vest',
    ]);
    // Now and then the cooking pot, more often the cap, oftenest the bare mane.
    expect(share('troll.pot')).toBeGreaterThan(0.08);
    expect(share('troll.pot')).toBeLessThan(0.22);
    expect(share('troll.cap')).toBeGreaterThan(share('troll.pot'));
    expect(share('troll.cap') + share('troll.pot')).toBeLessThan(0.6);
    // Every other piece is there on some and missing on others, from the vest alone to all of it.
    for (const id of ['armguards', 'bracers', 'footwraps', 'legwraps']) {
      expect(share(`troll.${id}`), id).toBeGreaterThan(0.3);
      expect(share(`troll.${id}`), id).toBeLessThan(0.85);
    }
    expect([...sums].sort()).toEqual([2, 3, 4, 5, 6, 7]);
  });
});

describe('foes on the proving ground', () => {
  it('lists a dozen: a jättevarg over three vargar, two of each on two legs, a troll and a bjära', () => {
    expect(provingFoeCount()).toBe(12);
    expect(PROVING_DOZEN.map((s) => [s.kind, s.people ?? '', s.count + (s.pack ?? 0)])).toEqual([
      ['jattevarg', '', 4],
      ['barsark', 'human', 2],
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

  it.each([
    ['ulvhedin', PROVING_ULVHEDIN, [...PROVING_GALTBARSARK, ...PROVING_HUSKARL]],
    ['galtbarsark', PROVING_GALTBARSARK, [...PROVING_ULVHEDIN, ...PROVING_HUSKARL]],
    ['huskarl', PROVING_HUSKARL, [...PROVING_ULVHEDIN, ...PROVING_GALTBARSARK]],
  ] as const)(
    'has a spot of its own for an %s of each people, clear of all else',
    (kind, own, them) => {
      expect(own.map((s) => s.people)).toEqual(foeKind(kind).peoples);
      const others = [...PROVING_DOZEN, ...PROVING_ROVARE, ...PROVING_BARSARK, ...them];
      expect(others.some((s) => s.kind === kind)).toBe(false);
      const aggro = FOES.variants.barsark.aggro.day;
      own.forEach((s, i) => {
        const n: FoeNumbers = FOES.variants[foeVariant(kind, s.people, 'human')];
        expect(s.count).toBe(n.group.usual);
        expect(Math.max(Math.abs(s.x), Math.abs(s.y))).toBeLessThan(PROVING_LAYOUT.half - 10);
        for (const o of [...others, ...own.slice(i + 1), PROVING_LAYOUT.spawn])
          expect(Math.hypot(s.x - o.x, s.y - o.y), s.label).toBeGreaterThan(aggro + 8);
        for (const p of PROVING_LAYOUT.pieces)
          if (p.kind !== 'den')
            expect(Math.hypot(s.x - p.x, s.y - p.y), `${s.label} ${p.kind}`).toBeGreaterThan(8);
      });
    },
  );
});
