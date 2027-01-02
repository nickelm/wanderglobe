/** The hero's record (WP-3.37, P-097): every version there has been still reads, and nothing is lost. */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Vec3d } from '@nickelm/wanderglobe/core';
import { CHARACTER_READERS } from '../src/game/character/player';
import { nearest, placeTitle, placeWords, readHero, wakesAt, writeHero } from '../src/game/hero';
import type { HeroRecord, PlacePart } from '../src/game/hero';

/**
 * A hero as each version of the record wrote it, oldest first. They are never edited: whoever changes
 * the record adds the file that the new version writes.
 */
const DIR = join(import.meta.dirname, 'data', 'heroes');
const FILES = readdirSync(DIR).sort();
const raw = (file: string) =>
  (JSON.parse(readFileSync(join(DIR, file), 'utf8')) as { hero: Record<string, unknown> }).hero;
const hero = (from: unknown): HeroRecord => {
  const read = readHero(from, CHARACTER_READERS);
  if (!read.ok) throw new Error(read.reason);
  return read.hero;
};
const NEWEST = FILES[FILES.length - 1]!;

describe('a hero of any version', () => {
  it.each(FILES)('reads from %s without a loss', (file) => {
    const read = readHero(raw(file), CHARACTER_READERS);
    expect(read).toMatchObject({ ok: true, notes: [] });
    const h = hero(raw(file));
    expect(h.unread).toBeUndefined();
    expect(h.character.appearance.name).toBe('Torvald');
    expect(h.training).toMatchObject({ class: 'tank', base: 'fighter', level: 7 });
    expect(h.place?.near?.name).toBe('Freksolm');
  });

  it('has what it found and did, from the version on that keeps them', () => {
    const h = hero(raw('2027-01c-v1.json'));
    expect(h.pack).toMatchObject({ coins: 123, goods: { foxPelt: 4 } });
    expect(h.pack?.items).toHaveLength(1);
    expect(h.log?.evenings[0].kills.rav).toBe(9);
    expect(h.names).toEqual({ v: 1, last: 'Laeknir', title: 'Battle Enforcer' });
  });

  it('has the points it was given, and none where they are more than there are', () => {
    expect(hero(raw('2027-01c-v1.json')).points).toBeUndefined();
    const now = raw('2027-01d-v1.json');
    expect(hero(now).points?.given).toEqual({ strength: 10, constitution: 12, dexterity: 6 });
    const much = hero({ ...now, points: { v: 1, given: { strength: 40 } } });
    expect(much.points).toBeUndefined();
    expect(much.unread).toHaveProperty('points');
  });

  it('comes back from the newest as it was, to the letter', () => {
    const h = hero(raw(NEWEST));
    expect(writeHero(h)).toEqual(raw(NEWEST));
    expect(hero(JSON.parse(JSON.stringify(writeHero(h))))).toEqual(h);
  });
});

describe('what this build cannot read', () => {
  const now = raw(NEWEST);

  it('is kept and written back, a part it never heard of too', () => {
    const later = { ...now, purse: { v: 3, coin: 41 }, bars: { v: 9, what: 'else' } };
    const read = readHero(later, CHARACTER_READERS);
    if (!read.ok) throw new Error(read.reason);
    expect(read.hero.bars).toBeUndefined();
    expect(read.notes).toHaveLength(1);
    expect(writeHero(read.hero)).toEqual(later);
  });

  it('gives way where the hero has since got the same part anew', () => {
    const h = hero({ ...now, training: { v: 9 } });
    expect(h.training).toBeUndefined();
    const t = hero(now).training!;
    expect(writeHero({ ...h, training: t }).training).toEqual(t);
  });

  it('makes one of a class that is gone another of its base, at its level', () => {
    const h = hero({
      ...now,
      training: { v: 1, class: 'paladin', base: 'fighter', level: 7, trains: 'halberd' },
    });
    expect(h.training).toMatchObject({ base: 'fighter', level: 7 });
    expect(h.training!.trains).toBeUndefined();
  });

  it('takes one below the level of the choice as of its base', () => {
    const at = (level: number) =>
      hero({ ...now, training: { v: 1, class: 'lightTank', base: 'fighter', level } }).training;
    expect(at(1)).toMatchObject({ class: 'tank', base: 'fighter', level: 1 });
    expect(at(5)).toMatchObject({ class: 'lightTank', level: 5 });
  });

  it('refuses a newer container and what is no hero, in words', () => {
    for (const bad of [null, 7, {}, { ...now, v: 2 }, { ...now, id: '' }]) {
      const read = readHero(bad, CHARACTER_READERS);
      expect(read.ok).toBe(false);
      if (!read.ok) expect(read.reason).toMatch(/hero/);
    }
    expect(readHero({ ...now, v: 2 })).toMatchObject({ ok: false, name: 'Torvald' });
  });

  it('never throws, whatever a part holds', () => {
    for (const key of ['training', 'bars', 'place', 'realm', 'played', 'madeAt'])
      for (const junk of [null, 0, 'x', [], {}, { v: 1 }, { v: '1', sets: 3, level: NaN }])
        expect(readHero({ ...now, [key]: junk }, CHARACTER_READERS).ok).toBe(true);
  });
});

describe('a hero in a world made anew', () => {
  const R = 500_000;
  const place = hero(raw(NEWEST)).place!;
  const at = new Vec3d(...place.position).normalize();
  const towns = {
    names: ['Ost', 'Freksolm', 'Vest'],
    points: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  };
  const starts = [
    { realm: 'celtic' as const, dir: new Vec3d(0, 0, 1), village: 'Vest' },
    { realm: 'norse' as const, dir: new Vec3d(1, 0, 0), village: 'Ost' },
  ];
  const lost: PlacePart = { ...place, near: { name: 'Gone', off: 20 } };

  it('wakes in the village it was near, wherever that lies now', () => {
    const woken = wakesAt(place, 'norse', towns, null)!;
    expect(woken.village).toBe('Freksolm');
    expect(woken.dir.y).toBe(1);
  });

  it('wakes where its realm begins if there is no such village, once that is known', () => {
    expect(wakesAt(lost, 'norse', towns, null)).toBeNull();
    expect(wakesAt(lost, 'norse', towns, starts)).toMatchObject({ village: 'Ost' });
    expect(wakesAt(lost, 'norse', towns, starts)!.say).toMatch(/Gone/);
    // A realm this world has not: any of them, before none.
    expect(wakesAt(lost, 'english', towns, starts)).toMatchObject({ village: 'Vest' });
  });

  it('wakes in the nearest village of a world without realms', () => {
    const near = nearest(towns, at, R)!;
    expect(wakesAt(lost, 'norse', towns, [])!.village).toBe(near.name);
    expect(wakesAt(lost, 'norse', { names: [], points: [] }, [])).toBeNull();
  });

  it('is told of in words', () => {
    expect(placeWords({ near: { name: 'Ost', off: 400 } })).toBe('in or near Ost');
    expect(placeWords({ near: { name: 'Ost', off: 8_400 } })).toBe('8 km from Ost');
    expect(placeTitle({ name: 'Ost', off: 40 })).toBe('Ost');
    expect(placeTitle({ name: 'Ost', off: 1_400 })).toBe('Near Ost');
    expect(placeTitle(undefined)).toBe('Far from any village');
    expect(placeWords({})).toMatch(/far/);
  });
});
