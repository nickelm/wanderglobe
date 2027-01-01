/** The hero's finds in the world (WP-3.39): whose they are, when they are taken up, and the bag on a visit. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { Vec3d } from '@nickelm/wanderglobe/core';
import { Bag } from '../src/app/proving/bag';
import { HeroFinds } from '../src/app/world/heroFinds';
import { defaultPlayer } from '../src/game/character/player';
import { peopleById } from '../src/game/character/peoples';
import type { Pack } from '../src/game/finds';
import { LogBook } from '../src/game/hero';
import { arm } from '../src/game/combat';
import { LEVELS } from '../src/game/classes';
import { deriveStyle, gearHealth, partCatalog, phonemeNameSource } from '../src/game/items';
import type { Part } from '../src/game/items';
import { foesArena, testLayout } from './foesArena';

const R = 500_000;
const { parts } = JSON.parse(
  readFileSync(join(import.meta.dirname, '../assets/characters/manifest.json'), 'utf8'),
) as { parts: Part[] };
const catalog = partCatalog(parts);
const at = (m: number) => new Vec3d(Math.sin(m / R), 0, Math.cos(m / R));
const feet = (m: number) => at(m).scale(R + 40);

let character = defaultPlayer();
let said: string[] = [];
let worth = 0;
let bag: Bag;
let finds: HeroFinds;
const stag = (id: string, m = 0) =>
  finds.fell(id, { name: 'Kronhjort', kind: 'kronhjort', level: 3 }, feet(m), 0, 'cloak');

beforeEach(() => {
  character = defaultPlayer();
  said = [];
  worth = 0;
  bag = new Bag({ character: () => character, change: (c) => void (character = c) });
  bag.fill(catalog);
  finds = new HeroFinds(
    {
      bag,
      log: new LogBook(() => 0),
      finder: () => ({
        of: { class: 'tank', level: 3, people: 'human' },
        people: peopleById('human')!,
        wears: character.equipment,
      }),
      makers: () => ({
        catalog,
        style: deriveStyle('1983', 'norse'),
        names: phonemeNameSource('1983', 'norse'),
      }),
      say: (t) => void said.push(t),
      worth: (gear) => void (worth += gear.length),
    },
    R,
  );
});

describe('the finds of a hero', () => {
  it('lie until it steps there; then goods are counted and gear is in the bag', () => {
    finds.begin('1983', 'hero-1');
    expect(bag.isSample).toBe(false);
    expect(bag.items).toEqual([]);
    stag('a');
    finds.step(at(30), 1, false);
    expect(said).toEqual([]);
    finds.step(at(30), 4, false);
    finds.step(at(30), 5, false);
    expect(said).toEqual(['Kronhjort left something where it fell.']);
    finds.step(at(2), 6, true);
    expect(finds.lying.all).toHaveLength(1);
    finds.step(at(2), 7, false);
    expect(finds.lying.all).toHaveLength(0);
    expect(bag.items.map((i) => i.type)).toEqual(['hideCloak']);
    expect(worth).toBe(1);
    expect(finds.carried).toMatchObject({ had: ['1983/cloak'], rolls: 1, goods: { antlers: 1 } });
    expect(bag.counted().map((c) => c.name)).toContain('a pair of antlers');
  });

  it('give the sure find once, though two of those who leave it lie there', () => {
    finds.begin('1983', 'hero-1');
    stag('a');
    stag('b');
    finds.step(at(0), 1, false);
    stag('c');
    finds.step(at(0), 2, false);
    expect(bag.items).toHaveLength(1);
    expect(finds.carried?.goods.antlers).toBe(3);
  });

  it('come back from the record, and what is worn lies in the bag no more', () => {
    finds.begin('1983', 'hero-1');
    stag('a');
    finds.step(at(0), 1, false);
    const [cloak] = bag.items;
    expect(bag.wear(cloak.id)).toBeNull();
    const kept = JSON.parse(JSON.stringify(finds.carried)) as Pack;
    expect(kept.items.map((i) => i.id)).not.toContain(cloak.id);
    finds.begin('1983', 'hero-1', kept);
    expect(finds.carried).toEqual(kept);
  });

  it('are nobody’s on a visit, where the bag has its samples', () => {
    const samples = bag.items;
    expect(samples.length).toBeGreaterThan(5);
    finds.begin('1983', 'hero-1');
    finds.end();
    expect(bag.isSample).toBe(true);
    expect(bag.items).toEqual(samples);
    stag('a');
    expect(finds.lying.all).toHaveLength(0);
    expect(finds.carried).toBeUndefined();
  });
});

describe('what a find is worth in a fight', () => {
  it('is its health, no more than a level allows', () => {
    const { combat } = foesArena(testLayout(), { seed: 1 });
    const of = { class: 'tank', level: 3, people: 'human' } as const;
    const full = (health?: number) => {
      arm(combat, 'player', of, { weapons: ['sword'], shield: false }, { health });
      return combat.get('player').full;
    };
    const bare = full();
    finds.begin('1983', 'hero-1');
    stag('a');
    finds.step(at(0), 1, false);
    bag.wear(bag.items[0].id);
    const worn = gearHealth(character.equipment);
    expect(worn).toBeGreaterThan(0);
    expect(full(worn)).toBe(bare + worn);
    expect(full(1000)).toBe(bare + LEVELS.items.health * 3);
  });
});
