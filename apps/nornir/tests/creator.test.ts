/**
 * The character creator's rules and the player's character in a save (P-051): the starting
 * clothes against the committed manifest, the creator's changes and its way back, and the record
 * from the store through a reload.
 */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rng } from '@nickelm/wanderglobe/core';
import { GENERATOR_VERSION, DEFAULT_PLANET_PARAMS } from '@nickelm/wanderglobe/world';
import { colorWord, FACE_WORDS, PEOPLE_WORDS, placeWord } from '../src/app/character/creatorWords';
import { CLASS_ARMS, CreatorState } from '../src/app/character/creatorState';
import { BASE_IDS, callingOf, CLASS_IDS, classesOf, classFor, LEVELS } from '../src/game/classes';
import { DEFAULT_PROFILE, migrateSave, SAVE_FORMAT, SaveStore } from '../src/app/saves';
import type { SaveRecord } from '../src/app/saves';
import {
  defaultAppearance,
  FACE_SLIDERS,
  NONE,
  STANDARD_PARTS,
  typicalLook,
  validateAppearance,
} from '../src/game/character/appearance';
import type { CharacterManifest } from '../src/game/character/manifest';
import { PEOPLES, peopleById } from '../src/game/character/peoples';
import { defaultPlayer, playerOf, recordOf } from '../src/game/character/player';
import {
  defaultStart,
  deriveStyle,
  generateOutfit,
  itemProblems,
  NOTHING,
  partCatalog,
  phonemeNameSource,
  readEquipment,
  SLOTS,
  STARTING_ARMS,
  STARTING_DYES,
  STARTING_SETS,
  startingArms,
  startingChoiceOf,
  startingEquipment,
  startingMaterials,
  startingSets,
} from '../src/game/items';
import type { Equipment, StartingDyes } from '../src/game/items';
import { defaultGameState } from '../src/game/save';

const manifest = JSON.parse(
  readFileSync(join(import.meta.dirname, '../assets/characters/manifest.json'), 'utf8'),
) as CharacterManifest;
const catalog = partCatalog(manifest.parts);
const creator = (seed = 'test') => new CreatorState(defaultPlayer(), seed, STANDARD_PARTS, catalog);

describe('the starting clothes', () => {
  it('are whole items of parts there are, for every people and in every dye', () => {
    for (const people of PEOPLES) {
      expect(startingSets(people, catalog).length).toBeGreaterThan(0);
      expect(startingArms(people, catalog).length).toBeGreaterThan(0);
      // The manifest agrees with what the people's own list says without it.
      expect(startingSets(people, catalog)).toEqual(startingSets(people));
      for (const s of startingSets(people, catalog))
        for (const a of startingArms(people, catalog))
          for (let i = 0; i < 12; i++) {
            const dyes = Object.fromEntries(
              STARTING_DYES.map((d) => [d, startingMaterials(d)[i % startingMaterials(d).length]]),
            ) as unknown as StartingDyes;
            const e = startingEquipment({ set: s.id, arms: a.id, dyes }, people, catalog);
            expect(e.items.chest).toBeDefined();
            expect(e.items.mainHand).toBeDefined();
            for (const slot of SLOTS)
              if (e.items[slot])
                expect(itemProblems(e.items[slot], catalog, people), `${s.id} ${slot}`).toEqual([]);
          }
    }
  });

  it('leave out nothing on a people that everything fits', () => {
    const people = peopleById('human')!;
    for (const s of startingSets(people)) {
      const e = startingEquipment({ ...defaultStart(), set: s.id, arms: NOTHING }, people, catalog);
      expect(Object.keys(e.items)).toHaveLength(s.pieces.length);
    }
    for (const a of STARTING_ARMS) {
      const e = startingEquipment({ ...defaultStart(), set: NOTHING, arms: a.id }, people, catalog);
      expect(Object.keys(e.items)).toHaveLength(a.pieces.length);
    }
  });

  it('are cut for the troll or for the others, never for both', () => {
    const troll = peopleById('troll')!;
    const own = startingSets(troll, catalog);
    expect(own.map((s) => s.id)).toEqual(['vest', 'wraps', 'sack', 'iron']);
    // The same without a catalog, as before any asset is loaded.
    expect(startingSets(troll)).toEqual(own);
    for (const s of own) {
      const e = startingEquipment({ ...defaultStart(), set: s.id, arms: NOTHING }, troll, catalog);
      expect(Object.keys(e.items), s.id).toHaveLength(s.pieces.length);
    }
    for (const p of PEOPLES.filter((x) => x !== troll))
      expect(startingSets(p, catalog).filter((s) => own.includes(s))).toEqual([]);
  });

  it('are read back as they were saved, and the choice from them', () => {
    const all = STARTING_SETS.map((s) => ({ set: s.id, of: s.peoples?.[0] ?? 'dvarg' }));
    for (const { set, of } of [...all, { set: NOTHING, of: 'dvarg' }]) {
      const people = peopleById(of)!;
      for (const arms of [...startingArms(people).map((a) => a.id), NOTHING]) {
        const choice = { ...defaultStart(), set, arms };
        const e = startingEquipment(choice, people);
        const read = readEquipment(JSON.parse(JSON.stringify(e)));
        expect(read).toEqual({ equipment: e, loose: [], notes: [] });
        expect(startingChoiceOf(e, people)).toMatchObject({ set, arms });
      }
    }
  });

  it('hold a people to what it is offered: no quiver on a troll’s back, so no bow', () => {
    const people = peopleById('troll')!;
    expect(startingArms(people).map((a) => a.id)).not.toContain('bow');
    const e = startingEquipment({ ...defaultStart(), arms: 'bow' }, people);
    expect(startingChoiceOf(e, people)?.arms).toBe('sword');
  });

  it('are not taken for a choice once a piece is changed', () => {
    const e = startingEquipment(defaultStart());
    const { chest, ...items } = e.items;
    expect(startingChoiceOf({ ...e, items })).toBeNull();
    expect(
      startingChoiceOf({
        ...e,
        items: { ...items, chest: { ...chest!, id: 'x', seed: '7:chest' } },
      }),
    ).toBeNull();
  });
});

describe('the creator', () => {
  it('keeps every random draw within its people, the same for the same seed', () => {
    const [a, b, other] = [creator('a'), creator('a'), creator('b')];
    for (const people of PEOPLES)
      for (let i = 0; i < 20; i++) {
        for (const c of [a, b, other]) {
          c.setPeople(people.id);
          c.randomize();
        }
        expect(a.appearance.people).toBe(people.id);
        expect(validateAppearance(a.appearance, people, STANDARD_PARTS)).toEqual([]);
        for (const slot of SLOTS)
          if (a.equipment.items[slot])
            expect(itemProblems(a.equipment.items[slot], catalog, people)).toEqual([]);
        expect(b.character).toEqual(a.character);
        expect(other.appearance).not.toEqual(a.appearance);
      }
  });

  it('draws few bald heads', () => {
    const c = creator();
    let bald = 0;
    for (let i = 0; i < 300; i++) {
      c.randomize();
      if (c.appearance.hair.style === NONE) bald++;
    }
    expect(bald).toBeGreaterThan(0);
    expect(bald).toBeLessThan(30);
  });

  it('undoes and redoes, a drag as one step, and resets', () => {
    const c = creator();
    const start = c.character;
    for (let i = 1; i <= 20; i++) c.edit({ height: 1.75 + i / 100 }, 'height');
    c.endGesture();
    c.edit({ height: 1.6 }, 'height');
    c.endGesture();
    c.edit({ skin: { index: 2 } });
    expect(c.appearance).toMatchObject({ height: 1.6, skin: { index: 2, light: 0 } });
    c.undo();
    c.undo();
    expect(c.appearance.height).toBeCloseTo(1.95);
    c.undo();
    expect(c.character).toEqual(start);
    expect(c.canUndo).toBe(false);
    c.redo();
    c.redo();
    c.redo();
    expect(c.canRedo).toBe(false);
    expect(c.appearance.skin.index).toBe(2);
    c.reset();
    expect(c.character).toEqual(start);
    c.undo();
    expect(c.appearance.skin.index).toBe(2);
  });

  it('takes no step for a change that changes nothing', () => {
    const c = creator();
    c.edit({ height: c.appearance.height });
    c.setPeople('human');
    c.setStart({ set: c.start!.set });
    expect(c.canUndo).toBe(false);
  });

  it('carries the person over to another people and back, through one with less to choose', () => {
    const c = creator();
    c.setFrame('feminine');
    c.edit({ hair: { style: 'buns' }, height: 2, name: 'Ilna' });
    c.setStart({ set: 'forest', dyes: { main: 'cloth.pine' } });
    c.setPeople('troll');
    expect(c.appearance).toMatchObject({ body: { frame: 'masculine' }, height: 3.2, name: 'Ilna' });
    expect(c.start?.set).toBe('vest');
    expect(c.equipment.items.head).toBeUndefined();
    c.setPeople('vatte');
    expect(c.appearance).toMatchObject({
      body: { frame: 'feminine' },
      hair: { style: 'buns' },
      height: 1.25,
    });
    expect(c.start).toMatchObject({ set: 'forest', dyes: { main: 'cloth.pine' } });
    expect(c.equipment.items.head).toBeDefined();
  });

  it('gives looks left alone to the people and the body, and keeps those chosen', () => {
    const c = creator();
    const own = (id: string, frame: 'masculine' | 'feminine') =>
      typicalLook(peopleById(id)!, frame);
    c.setPeople('dvarg');
    expect(c.appearance).toMatchObject(own('dvarg', 'masculine'));
    c.setFrame('feminine');
    expect(c.appearance).toMatchObject(own('dvarg', 'feminine'));
    c.edit({ hair: { color: '#17120f' }, face: 'hawk' });
    c.setPeople('troll');
    c.setPeople('alv');
    const { hair, eyes } = own('alv', 'feminine');
    expect(c.appearance).toMatchObject({
      face: 'hawk',
      hair: { style: hair.style, color: '#17120f' },
      eyes,
    });
    // One people's plain member is not another's.
    const faces = PEOPLES.filter((p) => p.surface.kind === 'skin').map((p) => p.typical.face);
    expect(new Set(faces).size).toBe(faces.length);
  });

  it('takes the beard off with the masculine body and gives it back', () => {
    const c = creator();
    c.edit({ facialHair: 'beard' });
    c.setFrame('feminine');
    expect(c.appearance.facialHair).toBe(NONE);
    c.setFrame('masculine');
    expect(c.appearance.facialHair).toBe('beard');
  });

  it('keeps a name typed by hand through random draws', () => {
    const c = creator();
    c.randomize();
    const drawn = c.appearance.name;
    c.randomize();
    c.randomize();
    expect(c.appearance.name).not.toBe(drawn);
    c.edit({ name: 'Osk' });
    c.randomize();
    expect(c.appearance.name).toBe('Osk');
  });

  it('leaves gear from elsewhere alone, less what another people cannot wear', () => {
    const own = startingEquipment(defaultStart());
    const items = Object.fromEntries(
      Object.entries(own.items).map(([k, i]) => [k, { ...i, id: `found-${k}`, seed: '7:found' }]),
    );
    const c = new CreatorState(
      { appearance: defaultPlayer().appearance, equipment: { ...own, items } },
      1,
      STANDARD_PARTS,
      catalog,
    );
    expect(c.start).toBeNull();
    c.randomize();
    expect(c.equipment.items).toEqual(items);
    c.setPeople('troll');
    expect(Object.keys(c.equipment.items)).toEqual(['mainHand']);
    c.setStart({ set: 'vest' });
    expect(c.equipment.items.chest?.parts).toEqual(['troll.vest']);
  });

  it('leaves on nobody what was generated for others, before the assets are loaded too', () => {
    const [human, troll] = ['human', 'troll'].map((id) => peopleById(id)!);
    const mail = (people: typeof human) =>
      generateOutfit(
        {
          stream: rng(1983, 'nornir-test').fork(people.id),
          style: deriveStyle(1983, 'test'),
          level: 10,
          weight: 'mail',
          people,
        },
        catalog,
        phonemeNameSource(1983, 'test'),
      ).equipment;
    const worn = (e: Equipment) =>
      SLOTS.filter((s) => e.items[s] && !['mainHand', 'offHand', 'back'].includes(s));
    const [forHuman, forTroll] = [mail(human), mail(troll)];
    expect(worn(forHuman).length).toBeGreaterThan(5);
    expect(worn(forTroll).length).toBeGreaterThan(3);
    // A troll's record in a human's mail keeps what it holds; in its own it keeps it all.
    const saved = (people: typeof human, equipment: Equipment) =>
      playerOf(recordOf({ appearance: defaultAppearance(people), equipment })).equipment;
    expect(worn(saved(troll, forHuman))).toEqual([]);
    expect(saved(troll, forHuman).items.mainHand).toEqual(forHuman.items.mainHand);
    expect(saved(troll, forTroll)).toEqual(forTroll);
    expect(saved(human, forHuman)).toEqual(forHuman);

    const c = new CreatorState({ appearance: defaultAppearance(human), equipment: forHuman }, 1);
    c.setPeople('troll');
    expect(worn(c.equipment)).toEqual([]);
    // What only the catalog can tell gives way once it is there.
    const d = new CreatorState({ appearance: defaultAppearance(troll), equipment: forTroll }, 1);
    d.setPeople('human');
    d.setAssets(STANDARD_PARTS, catalog);
    expect(worn(d.equipment)).toEqual([]);
  });

  it('knows which dyes the clothes show', () => {
    const c = creator();
    expect(c.dyesUsed).toEqual(['main', 'second', 'leather']);
    c.setStart({ set: NOTHING, arms: 'sword' });
    expect(c.dyesUsed).toEqual([]);
  });
});

describe('the words', () => {
  it('name every people and tell the ends of a slider apart', () => {
    for (const p of PEOPLES) expect(PEOPLE_WORDS[p.id], p.id).toBeTruthy();
    for (const s of FACE_SLIDERS)
      expect(placeWord(-1, FACE_WORDS[s])).not.toBe(placeWord(1, FACE_WORDS[s]));
    expect(placeWord(0, FACE_WORDS.nose)).toBe('average');
  });

  it('call colors what they are', () => {
    expect(colorWord('#17120f')).toBe('black');
    expect(colorWord('#4a7391')).toContain('blue');
    expect(colorWord('#6a4528')).toContain('brown');
    expect(colorWord('#ece8df')).toMatch(/white|pale/);
  });
});

describe('the character in the store', () => {
  const found = { ...defaultPlayer() };
  const troll = () => {
    const c = creator('store');
    c.setPeople('troll');
    c.randomize();
    return c.character;
  };
  /** The page after a reload: the module's state is new, the store is not. */
  const reload = async () => {
    vi.resetModules();
    return import('../src/app/character/current');
  };
  let store: SaveStore;
  beforeEach(() => {
    store = new SaveStore(new IDBFactory());
  });
  afterEach(() => void vi.restoreAllMocks());

  it('is the dressed default before there is one, and comes back after a reload', async () => {
    let page = await reload();
    await page.recallCharacter(store);
    expect(page.characterIsMade()).toBe(false);
    expect(page.currentCharacter()).toEqual(found);
    expect(page.currentCharacter().equipment.items.chest).toBeDefined();
    const c = troll();
    const heard: unknown[] = [];
    const end = page.onCharacterChange((x) => heard.push(x));
    page.setCurrentCharacter(c);
    end();
    page.setCurrentCharacter(c);
    expect(heard).toEqual([c]);
    await page.rememberCharacter(store);
    page = await reload();
    expect(page.characterIsMade()).toBe(false);
    await page.recallCharacter(store);
    expect(page.characterIsMade()).toBe(true);
    expect(page.currentCharacter()).toEqual(c);
    // It is no walk: the start screen's list does not show it.
    expect(await store.list()).toEqual([]);
  });

  it('gives way to a choice made while it was read', async () => {
    const page = await reload();
    await page.rememberCharacter(store, troll());
    const reading = page.recallCharacter(store);
    page.setCurrentCharacter(found);
    await reading;
    expect(page.currentCharacter()).toBe(found);
  });

  it('tells when it was kept, and nothing where none is', async () => {
    let page = await reload();
    expect(await page.recallCharacter(store)).toBeNull();
    vi.spyOn(Date, 'now').mockReturnValue(1_800_000_123_000);
    await page.rememberCharacter(store, troll());
    page = await reload();
    expect(await page.recallCharacter(store)).toBe(1_800_000_123);
    expect(page.characterIsMade()).toBe(true);
    // A choice made meanwhile stands, and the time is told all the same.
    page = await reload();
    const reading = page.recallCharacter(store);
    page.setCurrentCharacter(found);
    expect(await reading).toBe(1_800_000_123);
    expect(page.currentCharacter()).toBe(found);
    // A record this build cannot read tells none.
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await store.put({
      id: page.CHARACTER_SAVE_ID,
      format: SAVE_FORMAT + 1,
      name: '',
      profile: page.CHARACTER_PROFILE,
      savedAt: 5,
      game: defaultGameState(),
    });
    expect(await (await reload()).recallCharacter(store)).toBeNull();
  });

  it('is as old as the walk that brought it, unless it is the one kept already', async () => {
    const page = await reload();
    const kept = async () => {
      const read = await store.read(page.CHARACTER_SAVE_ID, migrateSave);
      if (!read?.ok) throw new Error('none is kept');
      return [read.save.savedAt, playerOf(read.save.game.character!)] as const;
    };
    // None is kept: the walk's is.
    page.setCurrentCharacter(troll());
    await page.rememberSaved(store, 100);
    expect(await kept()).toEqual([100, troll()]);
    // The creator keeps another, and an old walk brings the troll back.
    vi.spyOn(Date, 'now').mockReturnValue(500_000);
    page.setCurrentCharacter(found);
    await page.rememberCharacter(store);
    expect((await kept())[0]).toBe(500);
    page.setCurrentCharacter(troll());
    await page.rememberSaved(store, 200);
    expect(await kept()).toEqual([200, troll()]);
    // The creator changed the walk's own character: the walk loaded again leaves the time.
    await page.rememberCharacter(store);
    page.setCurrentCharacter(playerOf(recordOf(troll())));
    await page.rememberSaved(store, 200);
    expect(await kept()).toEqual([500, troll()]);
  });

  it('falls back with a note where the kept one is broken', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const page = await reload();
    await page.rememberCharacter(store, troll());
    const raw = { ...recordOf(troll()), appearance: 7, equipment: 'gone' };
    await store.put({
      id: page.CHARACTER_SAVE_ID,
      format: SAVE_FORMAT,
      name: '',
      profile: page.CHARACTER_PROFILE,
      savedAt: 1,
      game: { ...defaultGameState(), character: raw as never },
    });
    await page.recallCharacter(store);
    expect(page.currentCharacter()).toEqual(found);
    expect(info.mock.calls.flat().join(' ')).toMatch(/looks were unreadable/);
  });

  const walk = (game: SaveRecord['game']): SaveRecord => ({
    id: 'walk',
    format: SAVE_FORMAT,
    name: 'By the river',
    profile: DEFAULT_PROFILE,
    world: {
      params: { ...DEFAULT_PLANET_PARAMS, seed: 'amber' },
      tectonicN: 256,
      globalN: 1024,
      generatorVersion: GENERATOR_VERSION,
    },
    character: { position: [1, 2, 3], heading: 0 },
    worldTime: 5,
    weather: 'fair',
    savedAt: 100,
    game,
  });

  it('goes into a walk’s save and leaves the rest of it', async () => {
    const fresh = defaultGameState();
    await store.put(walk({ ...fresh, vitals: { ...fresh.vitals!, health: 7 } }));
    const before = (await store.get('walk'))!;
    expect(before.game.character).toBeUndefined();
    const c = troll();
    await store.setCharacter('walk', recordOf(c));
    const after = (await store.get('walk'))!;
    expect(playerOf(after.game.character!)).toEqual(c);
    expect({ ...after, game: { ...after.game, character: undefined } }).toEqual({
      ...before,
      game: { ...before.game, character: undefined },
    });
    await store.setCharacter('no such save', recordOf(c));
  });

  it('dresses a record without gear, and keeps the underclothes of one that chose them', () => {
    const { appearance } = found;
    const bare = recordOf({ appearance, equipment: { v: 1, items: {}, drawn: false } });
    expect(playerOf(bare).equipment.items).toEqual({});
    expect(playerOf({ ...bare, equipment: null })).toEqual(found);
  });
});

describe('the class a new hero chooses', () => {
  it('is its base alone until the level of the choice', () => {
    expect(BASE_IDS.map((b) => classesOf(b).length)).toEqual([2, 2, 2, 2]);
    expect(callingOf('lightTank', LEVELS.classAt - 1)).toBe('viking');
    expect(callingOf('lightTank', LEVELS.classAt)).toBe('berserker');
    expect(classFor('lightTank', 1)).toBe('tank');
    expect(classFor('lightTank', LEVELS.classAt)).toBe('lightTank');
  });

  it('has arms there are, and leaves alone what the player picked', () => {
    const ids = STARTING_ARMS.map((a) => a.id);
    for (const id of CLASS_IDS) expect(ids).toContain(CLASS_ARMS[id]);
    const of = (fresh: boolean) =>
      new CreatorState(defaultPlayer(), 'test', STANDARD_PARTS, catalog, 'tank', fresh);
    const state = of(true);
    expect(state.start!.arms).toBe('shield');
    expect(state.canUndo).toBe(false);
    state.setClass('lightTank');
    expect(state.start!.arms).toBe('dual');
    state.undo();
    expect([state.class, state.start!.arms]).toEqual(['tank', 'shield']);
    state.setStart({ arms: 'axe' });
    state.setClass('archer');
    expect([state.class, state.start!.arms]).toEqual(['archer', 'axe']);
    state.randomize();
    expect([state.class, state.start!.arms]).toEqual(['archer', 'bow']);
    state.reset();
    expect([state.class, state.start!.arms]).toEqual(['tank', 'shield']);
    // One that is there already keeps what it carries.
    expect(of(false).start!.arms).toBe(defaultStart().arms);
  });
});
