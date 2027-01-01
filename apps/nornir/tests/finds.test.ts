/** What foes leave, how it is taken up, and the gear among it (WP-3.39). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { rng, Vec3d } from '@nickelm/wanderglobe/core';
import { describe, expect, it } from 'vitest';
import { CLASSES, heaviestAt, WEAPON_LINE } from '../src/game/classes';
import type { ClassId } from '../src/game/classes';
import { PEOPLES } from '../src/game/character/peoples';
import {
  coinWords, goodWords, leaves, LYING, Lying, readPack, someGear, SURE, sureGear,
} from '../src/game/finds'; // prettier-ignore
import type { Finder, Makers, SureId } from '../src/game/finds';
import {
  ARMOR_WEIGHTS, defaultStart, deriveStyle, equip, partCatalog, phonemeNameSource, startingEquipment,
} from '../src/game/items'; // prettier-ignore
import type { Part } from '../src/game/items';
import type { WeaponTypeId } from '../src/game/rules';

const manifest = JSON.parse(
  readFileSync(join(import.meta.dirname, '../assets/characters/manifest.json'), 'utf8'),
) as { parts: Part[] };
const makers: Makers = {
  catalog: partCatalog(manifest.parts),
  style: deriveStyle('1983', 'norse'),
  names: phonemeNameSource('1983', 'norse'),
};
const stream = (k: string | number) => rng('1983', 'test-finds').fork(String(k));
const CLASS_IDS = Object.keys(CLASSES) as ClassId[];
const finders = CLASS_IDS.flatMap((id) =>
  PEOPLES.map((people): Finder => ({
    of: { class: id, level: 5, people: people.id },
    people,
    wears: startingEquipment(defaultStart(), people),
  })),
);

describe('what a foe leaves', () => {
  it('is by its kind: hides and meat from animals, coins from people', () => {
    const stag = leaves('kronhjort', 3, stream(0));
    expect(stag).toMatchObject({ coins: 0, gear: false, goods: { antlers: 1, deerskin: 1 } });
    expect(leaves('uroxe', 3, stream(1)).goods.beef).toBeGreaterThanOrEqual(2);
    const robbers = Array.from({ length: 400 }, (_, k) => leaves('rovare', 5, stream(k)));
    for (const r of robbers) {
      expect(r.goods).toEqual({});
      expect(r.coins).toBeGreaterThanOrEqual(15);
      expect(r.coins).toBeLessThanOrEqual(35);
    }
    const share = robbers.filter((r) => r.gear).length / robbers.length;
    expect(share).toBeGreaterThan(0.1);
    expect(share).toBeLessThan(0.2);
  });

  it('is the same for the same find', () => {
    expect(leaves('rav', 1, stream('a'))).toEqual(leaves('rav', 1, stream('a')));
  });

  it('is said in words', () => {
    expect(goodWords('foxPelt', 1)).toBe('a fox pelt');
    expect(goodWords('antlers', 2)).toBe('2 pairs of antlers');
    expect(coinWords(23)).toBe('23 copper');
    expect(coinWords(10_105)).toBe('1 gold 1 silver 5 copper');
    expect(coinWords(0)).toBe('no coins');
  });
});

describe('the gear one finds', () => {
  it('can be worn or wielded by its finder, whoever that is', () => {
    for (const [k, f] of finders.entries()) {
      const most = ARMOR_WEIGHTS.indexOf(heaviestAt(f.of));
      const all = [
        ...(Object.keys(SURE) as SureId[]).map((s) =>
          sureGear(s, 5, stream(`${k} ${s}`), f, makers),
        ),
        ...Array.from({ length: 12 }, (_, i) => someGear(5, stream(`${k} ${i}`), f, makers)),
      ];
      for (const item of all) {
        expect(item, `${f.of.class} ${f.people.id}`).not.toBeNull();
        const { type, slot, armorWeight } = item!;
        expect(equip(f.wears, item!, { people: f.people }).ok, item!.name).toBe(true);
        if (armorWeight && slot !== 'cloak')
          expect(ARMOR_WEIGHTS.indexOf(armorWeight), item!.name).toBeLessThanOrEqual(most);
        const { lines, damage } = CLASSES[f.of.class];
        if (slot === 'mainHand' && type !== f.wears.items.mainHand?.type) {
          const line = WEAPON_LINE[type as WeaponTypeId];
          expect((line && lines.includes(line)) || type in damage.with, item!.name).toBe(true);
        }
      }
    }
  });

  it('gives a viking a hide cloak, a weapon like its own and leather for its chest', () => {
    const f = finders.find((x) => x.of.class === 'tank' && x.people.id === 'human')!;
    const viking = { ...f, of: { ...f.of, level: 4 } };
    const made = (s: SureId) => sureGear(s, 5, stream(s), viking, makers)!;
    expect(made('cloak').type).toBe('hideCloak');
    expect(made('arms').type).toBe(f.wears.items.mainHand!.type);
    expect(made('chest')).toMatchObject({ type: 'jerkin', rarity: 'rare' });
    for (const s of ['cloak', 'arms', 'chest'] as const)
      expect(made(s).stats.health, s).toBeGreaterThan(0);
  });
});

describe('what lies on the ground', () => {
  const R = 500_000;
  const at = (m: number) => new Vec3d(Math.sin(m / R), 0, Math.cos(m / R));
  it('is taken up by whoever steps to it, once', () => {
    const lying = new Lying<string>(R);
    lying.put('a', at(0), 'pelt', 0);
    lying.put('b', at(20), 'coins', 0);
    expect(lying.take(at(LYING.reach - 0.5), 1).map((l) => l.what)).toEqual(['pelt']);
    expect(lying.take(at(0), 2)).toEqual([]);
    expect(lying.take(at(20), 3).map((l) => l.what)).toEqual(['coins']);
  });
  it('is gone after a while', () => {
    const lying = new Lying<string>(R);
    lying.put('a', at(20), 'pelt', 0);
    lying.take(at(0), LYING.stays - 1);
    expect(lying.all).toHaveLength(1);
    lying.take(at(0), LYING.stays);
    expect(lying.all).toHaveLength(0);
  });
});

describe('the bag in the record', () => {
  const f = finders[0];
  const item = sureGear('cloak', 3, stream('bag'), f, makers)!;
  it('reads back as it was written, goods it does not know among them', () => {
    const pack = {
      v: 1, items: [item], goods: { foxPelt: 3, moonDust: 2 }, coins: 41, had: ['1983/cloak'], rolls: 9,
    } as const; // prettier-ignore
    const notes: string[] = [];
    expect(readPack(JSON.parse(JSON.stringify(pack)) as never, notes)).toEqual(pack);
    expect(notes).toEqual([]);
  });
  it('keeps aside what it cannot read, and looks at it again', () => {
    const notes: string[] = [];
    const broken = { v: 99, id: 'later' };
    const read = readPack({ v: 1, items: [item, broken], coins: -3 }, notes)!;
    expect(read.items).toEqual([item]);
    expect(read.aside).toEqual([broken]);
    expect(read.coins).toBe(0);
    expect(notes).toHaveLength(1);
    expect(readPack({ v: 1, aside: [item] }, [])!.items).toEqual([item]);
    expect(readPack({ v: 2 }, [])).toBeNull();
  });
});
