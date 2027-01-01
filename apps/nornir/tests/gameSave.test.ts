/**
 * Saving and loading (WP-2.130, D-712, D-866): the save's versioned `game` field and its
 * sub-records, the migration of format-1 records, formats this build cannot read, the refusal
 * of a save in a fight (the wolves' and the other foes'), the attempt's one slot overwritten at
 * the fall, the autosave's clock, the quiet after a load and the player's character in the
 * attempt's slot. The proving ground's session runs here on fake-indexeddb with the wolves'
 * arena (`wolvesArena.ts`) as its page.
 */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { rng } from '@nickelm/wanderglobe/core';
import { GameStore } from '@nickelm/wanderglobe/world';
import {
  characterOf,
  defaultGameState,
  fightState,
  GAME_STATE_VERSION,
  newAttempt,
  readGameState,
  SAVE_RULES,
  SaveKeeper,
  saveRefusal,
} from '../src/game/save';
import type { FightState } from '../src/game/save';
import { Combat, COMBAT } from '../src/game/combat';
import { defaultAppearance, randomAppearance } from '../src/game/character/appearance';
import { peopleById } from '../src/game/character/peoples';
import { defaultPlayer, playerOf, recordOf } from '../src/game/character/player';
import type { PlayerCharacter } from '../src/game/character/player';
import { defaultCharacter, writeCharacter } from '../src/game/character/record';
import { defaultStart, startingEquipment } from '../src/game/items';
import { migrateSave, readWorldSave, SAVE_FORMAT, SAVE_STORE, SaveStore } from '../src/app/saves';
import {
  KEEP_SLOTS,
  PROVING_PROFILE,
  ProvingSaves,
  readProvingSave,
  slotId,
} from '../src/app/proving/saves';
import type { ProvingSave } from '../src/app/proving/saves';
import { asksFresh, ProvingSession } from '../src/app/proving/session';
import type { ProvingHost } from '../src/app/proving/session';
import { arena, DEG, DT, fightBack, testLayout } from './wolvesArena';
import type { Arena } from './wolvesArena';

/** The format-1 records the build before the move wrote (saves.test.ts's fixture). */
const FORMAT_1 = (
  JSON.parse(readFileSync(join(import.meta.dirname, 'data', 'pre-move-saves.json'), 'utf8')) as {
    saves: Record<string, unknown>[];
  }
).saves;

/** The den of the arena's pack, local (x, y). */
const DEN = { x: 0, y: 40 };

/**
 * The proving ground's session on an arena: its page is the arena (the player's place, health
 * and vigor, the pack at the den), its store fake-indexeddb, its wall clock the arena's. `look`
 * is the page's character (null: a page that reports none) and when the creator kept one.
 */
function session(a: Arena, factory = new IDBFactory()) {
  const clock = { t: 1_800_000_000 };
  const notes: string[] = [];
  const look: { character: PlayerCharacter | null; keptAt: number | null } = {
    character: null,
    keptAt: null,
  };
  const host: ProvingHost = {
    layout: 'wolves test',
    snapshot: () => {
      const p = a.at();
      return {
        x: p.x,
        y: p.y,
        heading: a.pc.heading,
        feet: a.feetOver(),
        health: a.player.health,
        vigor: a.player.vigor,
        packs: a.wolves.packs.map((k) => k.size),
        led: a.wolves.packs.map((k) => k.leader !== null),
        ...(look.character ? { character: recordOf(look.character) } : {}),
      };
    },
    fight: () => fightState(a.combat, 'player', a.wolves),
    characterKeptAt: () => look.keptAt,
    restore: (save, said) => {
      if (save.game.character) look.character = playerOf(save.game.character, said);
      const p = save.proving;
      a.stand();
      a.place(p.x, p.y, p.heading / DEG);
      a.combat.revive('player');
      a.combat.clear('player');
      if (save.game.vitals) {
        a.player.health = Math.max(1, save.game.vitals.health);
        a.player.vigor = save.game.vitals.vigor;
      }
      a.wolves.clear();
      p.packs.forEach((n, i) => a.spawn(DEN.x, DEN.y, n, { leader: p.led[i] }));
      a.wolves.quiet(SAVE_RULES.quiet);
    },
    wall: () => clock.t,
  };
  const saves = new ProvingSaves(new SaveStore(factory));
  const s = new ProvingSession(saves, host, (text) => notes.push(text));
  /** One step of the page with the session's frame after the player's move. */
  const each = (more?: () => void) => () => {
    more?.();
    clock.t += DT;
    void s.frame(DT);
  };
  return { s, saves, factory, clock, notes, each, host, look };
}

const calm: FightState = { fallen: false, inCombat: false, hunted: 0 };

describe('the game field and its versions', () => {
  it('defaults to health and vigor in full, and reads back what a save wrote', async () => {
    expect(defaultGameState()).toEqual({
      version: GAME_STATE_VERSION,
      vitals: { v: 1, health: COMBAT.player.health, vigor: COMBAT.vigor.max },
    });
    const a = arena(testLayout());
    a.place(12.5, -30.25, 40);
    a.player.health = 123.5;
    a.player.vigor = 42.25;
    const { s, saves } = session(a);
    await s.open(true);
    expect(await s.save()).toEqual({ ok: true, text: 'Saved attempt 1' });
    const back = await saves.slot(1);
    expect(back?.ok).toBe(true);
    const save = (back as { save: ProvingSave }).save;
    expect(save.id).toBe(slotId(1));
    expect(save.format).toBe(SAVE_FORMAT);
    expect(save.profile).toBe(PROVING_PROFILE);
    expect(save.game.vitals).toEqual({ v: 1, health: 123.5, vigor: 42.25 });
    expect(save.game.attempt).toMatchObject({ v: 1, number: 1, outcome: 'open', wins: 0 });
    expect(save.proving.x).toBeCloseTo(12.5, 6);
    expect(save.proving.y).toBeCloseTo(-30.25, 6);
    expect(save.proving.heading).toBeCloseTo(40 * DEG, 12);
  });

  it('reads a field without the sub-records still to come, and ignores keys it does not know', () => {
    // A later package adds `exploration`; this build reads the rest as written.
    const r = readGameState({
      version: 1,
      vitals: { v: 1, health: 80, vigor: 20 },
      exploration: { v: 1, chunks: [] },
    });
    expect(r.notes).toEqual([]);
    expect(r.game).toEqual({ version: 1, vitals: { v: 1, health: 80, vigor: 20 } });
    // A field without vitals reads them as full.
    expect(readGameState({ version: 1 }).game.vitals).toEqual(defaultGameState().vitals);
  });

  it('leaves out a sub-record of another version with a note, and reads a newer field for what it knows', () => {
    const r = readGameState({
      version: 1,
      vitals: { v: 2, hp: 80 },
      attempt: { v: 1, number: 3, outcome: 'open', startedAt: 5, wins: 2 },
    });
    expect(r.game.vitals).toEqual(defaultGameState().vitals);
    expect(r.game.attempt).toEqual({ v: 1, number: 3, outcome: 'open', startedAt: 5, wins: 2 });
    expect(r.notes).toEqual(['its health and vigor are of another version (2); they start full']);
    const newer = readGameState({ version: 2, vitals: { v: 1, health: 10, vigor: 0 } });
    expect(newer.game.vitals).toEqual({ v: 1, health: 10, vigor: 0 });
    expect(newer.notes[0]).toMatch(/newer version \(2\)/);
    // Out-of-range numbers are clamped; the most health is the class's, which the page knows.
    expect(
      readGameState({ version: 1, vitals: { v: 1, health: 1e9, vigor: -4 } }).game.vitals,
    ).toEqual({ v: 1, health: 1e9, vigor: 0 });
  });
});

describe('the character sub-record', () => {
  const troll = peopleById('troll')!;

  it('reads back what was written, and an old save without it as the default with no note', () => {
    const character = writeCharacter(randomAppearance(rng(3, 'save'), troll), { v: 1, worn: [] });
    const game = { ...defaultGameState(), character };
    const r = readGameState(JSON.parse(JSON.stringify(game)));
    expect(r).toEqual({ game, notes: [] });
    expect(characterOf(r.game)).toEqual(character);
    const old = readGameState({ version: 1, vitals: { v: 1, health: 80, vigor: 20 } });
    expect(old.notes).toEqual([]);
    expect(old.game.character).toBeUndefined();
    expect(characterOf(old.game)).toEqual(defaultCharacter());
  });

  it('is left out with a note when broken or of another version, the rest read', () => {
    const vitals = { v: 1, health: 80, vigor: 20 };
    for (const [character, note] of [
      ['a troll', /^its character was unreadable/],
      [null, /^its character was unreadable/],
      [{ v: 2 }, /^its character is of another version \(2\)/],
    ] as const) {
      const r = readGameState({ version: 1, vitals, character });
      expect(r.game).toEqual({ version: 1, vitals });
      expect(r.notes).toHaveLength(1);
      expect(r.notes[0]).toMatch(note);
      expect(characterOf(r.game)).toEqual(defaultCharacter());
    }
  });

  it('keeps what can be read of a character in part broken, with a note', () => {
    const appearance = { ...defaultAppearance(troll), name: 'Moss', height: 40 };
    const equipment = { v: 1 };
    const read = (a: unknown) =>
      readGameState({ version: 1, character: { v: 1, appearance: a, equipment } });
    const tall = read(appearance);
    expect(characterOf(tall.game).appearance).toEqual({ ...appearance, height: 3.2 });
    expect(tall.notes).toEqual(["its character's looks were brought within its people's (height)"]);
    const lost = read({ ...appearance, people: 'gone' });
    expect(characterOf(lost.game).appearance).toMatchObject({ name: 'Moss', people: 'human' });
    expect(lost.notes).toHaveLength(1);
    const later = read({ ...appearance, version: 3 });
    expect(characterOf(later.game)).toEqual({ ...defaultCharacter(), equipment });
    expect(later.notes[0]).toMatch(/looks are of another version \(3\)/);
    // The equipment's own reader is the host's.
    const hooked = readGameState(
      { version: 1, character: { v: 1, appearance: defaultAppearance(), equipment } },
      { equipment: () => ({ v: 1, read: true }) },
    );
    expect(characterOf(hooked.game).equipment).toEqual({ v: 1, read: true });
  });
});

describe('the migration from format 1', () => {
  it('brings each record of the build before WP-2.130 up, the game field at its defaults', () => {
    expect(FORMAT_1.length).toBeGreaterThan(0);
    for (const raw of FORMAT_1) {
      expect(raw.format).toBe(1);
      expect(raw.game).toBeUndefined();
      const m = migrateSave(raw);
      expect(m).toEqual({
        ok: true,
        save: { ...raw, format: SAVE_FORMAT, game: defaultGameState() },
        notes: ['an older save (format 1): health and vigor start full'],
      });
      const w = readWorldSave(raw);
      expect(w.ok).toBe(true);
      if (w.ok) expect(w.save.character).toEqual(raw.character);
      // The input is left as it was.
      expect(raw.format).toBe(1);
    }
  });

  it('loads a format-1 record from the store, and writes it back in format 2 when saved again', async () => {
    const factory = new IDBFactory();
    await new GameStore(SAVE_STORE, factory).put(FORMAT_1[0]);
    const saves = new SaveStore(factory);
    const loaded = await saves.load(FORMAT_1[0].id as string);
    expect(loaded?.ok).toBe(true);
    if (!loaded?.ok) return;
    // Read, not rewritten: the stored record stays format 1 until it is saved again.
    expect(
      ((await new GameStore(SAVE_STORE, factory).get(loaded.save.id)) as { format: number }).format,
    ).toBe(1);
    await saves.put(loaded.save);
    const raw = (await new GameStore(SAVE_STORE, factory).get(loaded.save.id)) as {
      format: number;
      game: unknown;
    };
    expect(raw.format).toBe(SAVE_FORMAT);
    expect(raw.game).toEqual(defaultGameState());
  });
});

describe('a format this build cannot read', () => {
  it('is refused with a reason, and nothing throws', () => {
    expect(migrateSave({ id: 'a', format: SAVE_FORMAT + 1 })).toEqual({
      ok: false,
      reason: `The save was written by a newer build (format ${SAVE_FORMAT + 1}); this one reads formats 1 to ${SAVE_FORMAT}.`,
    });
    const garbage: unknown[] = [
      null,
      undefined,
      7,
      'save',
      [],
      {},
      { id: 'a' },
      { id: 'a', format: 0 },
      { id: 'a', format: 1.5 },
      { id: 'a', format: '2' },
      { id: '', format: 2 },
      { id: 'a', format: 2, game: 5 },
      { id: 'a', format: 2, game: { version: 'x', vitals: 'full', attempt: [] } },
      { id: 'a', format: 2, profile: PROVING_PROFILE, proving: { v: 1, x: 'n' } },
      { id: 'a', format: 2, world: {}, character: { position: [1, 2] } },
    ];
    for (const g of garbage) {
      expect(() => migrateSave(g)).not.toThrow();
      expect(() => readWorldSave(g)).not.toThrow();
      expect(() => readProvingSave(g)).not.toThrow();
      expect(readWorldSave(g).ok).toBe(false);
      expect(readProvingSave(g).ok).toBe(false);
    }
    // A field of the wrong shape loads with its defaults and a note.
    const odd = migrateSave({ id: 'a', format: 2, game: 5 });
    expect(odd.ok && odd.notes).toEqual([
      'its game state was unreadable; health and vigor start full',
    ]);
    // A proving ground's place of a later version is refused, and a shell save is not the proving ground's.
    const later = readProvingSave({
      id: slotId(1),
      format: 2,
      profile: PROVING_PROFILE,
      game: { version: 1, attempt: { v: 1, number: 1, outcome: 'open', startedAt: 0, wins: 0 } },
      proving: { v: 2, x: 0, y: 0, heading: 0 },
    });
    expect(later).toEqual({
      ok: false,
      reason: 'The save’s place is of another version (2); this build reads version 1.',
    });
    expect(readProvingSave(FORMAT_1[0])).toEqual({
      ok: false,
      reason: 'The save is not the proving ground’s.',
    });
  });

  it('on the proving ground: a newer slot is not loaded, and the page begins a new attempt saying why', async () => {
    const a = arena(testLayout());
    a.place(0, 0, 0);
    const factory = new IDBFactory();
    await new GameStore(SAVE_STORE, factory).put({
      id: slotId(4),
      format: SAVE_FORMAT + 1,
      profile: PROVING_PROFILE,
      name: 'From a later build',
      savedAt: 1_900_000_000,
    });
    const { s } = session(a, factory);
    const text = await s.open(false);
    expect(text).toMatch(
      /^Attempt 5 begins \(the last save cannot be read: The save was written by a newer build/,
    );
    const load = await s.load();
    expect(load.ok).toBe(false);
    expect(load.text).toMatch(/^Cannot load: The save was written by a newer build \(format 3\)/);
  });
});

describe('no save in a fight', () => {
  it('is refused while wolves hunt the player and while it is in combat, with the reason; allowed once the fight is over', async () => {
    const a = arena(testLayout());
    a.place(0, -60, 0);
    a.spawn(DEN.x, DEN.y, 2);
    const { s, saves, each } = session(a);
    await s.open(true);
    expect((await s.save()).ok).toBe(true);
    const before = await saves.slot(1);
    // Into the pack's sight: the howl, then the chase, before any blow.
    a.place(0, 24, 180);
    const howl = a.runUntil(5, () => a.wolves.all.some((w) => w.fighting), each());
    expect(howl).toBeLessThan(1);
    expect(a.player.inCombat).toBe(false);
    expect(await s.save()).toEqual({ ok: false, text: 'You cannot save while vargar hunt you' });
    // The first bite: in combat.
    a.runUntil(10, () => a.events.some((e) => e.type === 'hit' && e.target === 'player'), each());
    a.run(DT);
    expect(a.player.inCombat).toBe(true);
    expect(saveRefusal(fightState(a.combat, 'player', a.wolves))).toBe(
      'You cannot save in a fight',
    );
    expect(await s.save()).toEqual({ ok: false, text: 'You cannot save in a fight' });
    // A refused save wrote nothing: the slot is the one from before the fight.
    expect(await saves.slot(1)).toEqual(before);
    // The player fights back until no wolf hunts it and the combat window has closed.
    const script = fightBack(a);
    const t = a.runUntil(
      120,
      () => saveRefusal(fightState(a.combat, 'player', a.wolves)) === null,
      each(script),
    );
    expect(t).toBeLessThan(120);
    expect(a.player.dead).toBe(false);
    a.run(DT * 2, each());
    await s.settle();
    // The fight survived is a success, saved by itself.
    expect(s.lastWhy).toBe('success');
    expect(s.attempt.wins).toBe(1);
    expect((await s.save()).ok).toBe(true);
  });
});

describe("the attempt's slot", () => {
  it('is overwritten at the fall, marked failed, so a reload cannot undo the defeat', async () => {
    const a = arena(testLayout());
    a.place(0, -60, 0);
    a.spawn(DEN.x, DEN.y, 4);
    const { s, saves, factory, each } = session(a);
    expect(await s.open(true)).toBe('Attempt 1 begins');
    expect((await s.save()).ok).toBe(true);
    const saved = await saves.slot(1);
    expect(saved?.ok && saved.save.proving.y).toBeCloseTo(-60, 3);
    // The player walks up to a pack of four and does not fight back: it falls.
    a.place(0, 24, 0);
    a.runUntil(
      60,
      () => a.player.dead,
      each(() => a.stand()),
    );
    expect(a.player.dead).toBe(true);
    a.run(DT * 4, each());
    await s.settle();
    expect(s.lastWhy).toBe('failure');
    // One slot for the attempt, overwritten: failed, where it fell, at no health.
    const entries = await saves.entries();
    expect(entries.map((e) => e.id)).toEqual([slotId(1)]);
    const failed = await saves.slot(1);
    expect(failed?.ok).toBe(true);
    if (!failed?.ok) return;
    expect(failed.save.game.attempt).toMatchObject({ number: 1, outcome: 'failed' });
    expect(failed.save.game.attempt?.endedAt).toBeGreaterThan(failed.save.game.attempt!.startedAt);
    expect(failed.save.game.vitals?.health).toBe(0);
    expect(Math.hypot(failed.save.proving.x, failed.save.proving.y - 24)).toBeLessThan(10);
    // Neither a save nor a load goes back on it.
    expect(await s.save()).toEqual({ ok: false, text: 'You have fallen: this attempt is over' });
    expect(await s.load()).toEqual({
      ok: false,
      text: 'Attempt 1 ended in a fall; it cannot be loaded',
    });
    // The page reloaded: the failed attempt is not resumed; the next begins.
    const b = arena(testLayout());
    b.place(0, 0, 0);
    const again = session(b, factory);
    expect(await again.s.open(false)).toBe('Attempt 2 begins (attempt 1 ended in a fall)');
    expect(b.player.dead).toBe(false);
    expect((await again.s.save()).ok).toBe(true);
    expect((await again.saves.entries()).map((e) => e.id)).toEqual([slotId(2), slotId(1)]);
  });

  it('keeps the newest attempts only', async () => {
    const a = arena(testLayout());
    a.place(0, 0, 0);
    const { s, saves } = session(a);
    await s.open(true);
    for (let k = 0; k < KEEP_SLOTS + 3; k++) {
      expect((await s.save()).ok).toBe(true);
      s.begin();
    }
    const ids = (await saves.entries()).map((e) => e.id);
    expect(ids).toHaveLength(KEEP_SLOTS);
    expect(ids[0]).toBe(slotId(KEEP_SLOTS + 3));
    expect(ids).not.toContain(slotId(3));
  });
});

describe("the autosave's clock", () => {
  it('counts the other hunters with the wolves, and refuses a save while a foe hunts', () => {
    const combat = new Combat({ seed: 1983, attempt: 1 });
    combat.add(combat.playerSpec());
    // Hunters by the foes' rules (`Foes.hunting`, WP-2.161): how many hunt a fighter now.
    const camp = { hunting: (player: string) => (player === 'player' ? 2 : 0) };
    const ruin = { hunting: () => 1 };
    const none = { hunting: () => 0 };
    // Without the list the state is as it was, and the words are the wolves'.
    expect(fightState(combat, 'player')).toEqual({ fallen: false, inCombat: false, hunted: 0 });
    expect(saveRefusal({ fallen: false, inCombat: false, hunted: 2 })).toBe(
      'You cannot save while vargar hunt you',
    );
    expect(fightState(combat, 'player', null, [none])).toEqual({
      fallen: false,
      inCombat: false,
      hunted: 0,
      others: 0,
    });
    expect(saveRefusal(fightState(combat, 'player', null, [none]))).toBeNull();
    const hunted = fightState(combat, 'player', null, [camp, ruin, none]);
    expect(hunted).toEqual({ fallen: false, inCombat: false, hunted: 3, others: 3 });
    expect(saveRefusal(hunted)).toBe('You cannot save while foes hunt you');
    const k = new SaveKeeper(newAttempt(1, 0));
    expect(k.ask(hunted)).toBe('You cannot save while foes hunt you');
    expect(k.frame(61, hunted, 61)).toBeNull();
    expect(k.frame(1 / 60, fightState(combat, 'player', null, [none]), 62)).toBe('success');
  });

  it('saves every 60 s of play, held back by a fight, and at success and failure', () => {
    const k = new SaveKeeper(newAttempt(1, 0));
    const dt = 1 / 120;
    const run = (seconds: number, f: FightState) => {
      const out: { t: number; why: string }[] = [];
      for (let i = 0; i < Math.round(seconds / dt); i++) {
        t += dt;
        const why = k.frame(dt, f, t);
        if (why) out.push({ t, why });
      }
      return out;
    };
    let t = 0;
    // 59.9 s: nothing; at 60 s the autosave, then every 60 s.
    expect(run(59.9, calm)).toEqual([]);
    const first = run(0.2, calm);
    expect(first.map((e) => e.why)).toEqual(['autosave']);
    expect(first[0].t).toBeCloseTo(60, 1);
    expect(run(60, calm).map((e) => Math.round(e.t))).toEqual([120]);
    // Hunted from 150 s to 200 s, past the autosave due at 180 s: held back, then the fight's
    // end is a success, which starts the clock again.
    expect(run(30, calm)).toEqual([]);
    expect(run(50, { fallen: false, inCombat: false, hunted: 2 })).toEqual([]);
    expect(k.autosaveIn).toBe(0);
    const end = run(dt, calm);
    expect(end.map((e) => e.why)).toEqual(['success']);
    expect(k.attempt.wins).toBe(1);
    expect(run(59.5, calm)).toEqual([]);
    expect(run(1, calm).map((e) => e.why)).toEqual(['autosave']);
    // A manual save also starts the clock again.
    run(30, calm);
    expect(k.ask(calm)).toBeNull();
    expect(k.autosaveIn).toBeCloseTo(60, 6);
    // The fall: one failure, then nothing more in this attempt.
    expect(run(1, { fallen: true, inCombat: true, hunted: 1 }).map((e) => e.why)).toEqual([
      'failure',
    ]);
    expect(k.attempt.outcome).toBe('failed');
    expect(run(120, calm)).toEqual([]);
    // The next attempt's clock starts at zero.
    k.begin(2, t);
    expect(run(59.9, calm)).toEqual([]);
    expect(run(0.2, calm).map((e) => e.why)).toEqual(['autosave']);
  });

  it('writes the slot on the page every 60 s of play', async () => {
    const a = arena(testLayout());
    a.place(0, 0, 0);
    const { s, saves, each } = session(a);
    await s.open(true);
    a.run(59.5, each());
    await s.settle();
    expect(await saves.slot(1)).toBeNull();
    a.run(1, each());
    await s.settle();
    expect(s.lastWhy).toBe('autosave');
    const slot = await saves.slot(1);
    expect(slot?.ok && slot.save.name).toBe('Attempt 1 (autosave)');
  });
});

describe('the quiet after a load', () => {
  it('keeps the wolves from taking aggro for 60 s, then they see the player again', async () => {
    const a = arena(testLayout());
    a.place(0, 26, 180);
    a.spawn(DEN.x, DEN.y, 2);
    // A moment's quiet to save in sight of the den, then the pack comes.
    a.wolves.quiet(1);
    const { s, each } = session(a);
    await s.open(true);
    expect((await s.save()).ok).toBe(true);
    a.runUntil(5, () => a.wolves.all.some((w) => w.fighting), each());
    expect(a.wolves.all.some((w) => w.fighting)).toBe(true);
    // Load: back at the save's place in sight of the den, the pack resting there, quiet.
    expect((await s.load()).text).toBe('Loaded attempt 1 · the vargar are quiet for 60 s');
    expect(a.wolves.all.every((w) => w.state === 'rest')).toBe(true);
    expect(Math.hypot(a.at().x, a.at().y - 26)).toBeLessThan(0.01);
    const loadedAt = a.wolves.time;
    const howls = () => a.wolfEvents.filter((e) => e.type === 'howl' && e.time > loadedAt);
    a.run(59.5, each());
    expect(howls()).toEqual([]);
    expect(a.wolves.all.every((w) => w.state === 'rest')).toBe(true);
    expect(a.wolves.quietLeft).toBeGreaterThan(0);
    a.runUntil(2, () => howls().length > 0, each());
    expect(howls().length).toBeGreaterThan(0);
    const after = howls()[0].time - loadedAt;
    expect(after).toBeGreaterThanOrEqual(60);
    expect(after).toBeLessThan(60 + 0.3);
  });

  it('holds after the page is reopened, which resumes the newest open attempt where it was saved', async () => {
    const a = arena(testLayout());
    a.place(-8, 30, 90);
    a.spawn(DEN.x, DEN.y, 3);
    a.wolves.quiet(1);
    a.player.health = 150;
    const { s, factory } = session(a);
    await s.open(true);
    expect((await s.save()).ok).toBe(true);
    // The page again, as after a reload.
    const b = arena(testLayout());
    b.place(0, 0, 0);
    const again = session(b, factory);
    expect(await again.s.open(false)).toBe('Attempt 1 resumed · the vargar are quiet for 60 s');
    expect(b.at().x).toBeCloseTo(-8, 3);
    expect(b.at().y).toBeCloseTo(30, 3);
    expect(b.pc.heading).toBeCloseTo(90 * DEG, 9);
    expect(b.player.health).toBe(150);
    expect(b.wolves.packs.map((p) => p.size)).toEqual([3]);
    expect(b.wolves.quietLeft).toBe(SAVE_RULES.quiet);
    b.run(30, again.each());
    expect(b.wolfEvents.filter((e) => e.type === 'howl')).toEqual([]);
  });

  it('puts back a pack’s jättevarg, and reads a slot from before it was saved as one without', async () => {
    const a = arena(testLayout());
    a.place(-8, 30, 90);
    a.spawn(DEN.x, DEN.y, 3, { leader: true });
    a.wolves.quiet(1);
    const { s, saves } = session(a);
    await s.open(true);
    expect((await s.save()).ok).toBe(true);
    a.wolves.clear();
    expect((await s.load()).ok).toBe(true);
    expect(a.wolves.packs.map((p) => p.size)).toEqual([3]);
    expect(a.wolves.all.map((w) => w.leader)).toEqual([false, false, false, true]);
    const read = await saves.slot(1);
    if (!read?.ok) throw new Error('the slot cannot be read');
    const place = (over: object) => {
      const r = readProvingSave({ ...read.save, proving: { ...read.save.proving, ...over } });
      if (!r.ok) throw new Error(r.reason);
      return [r.save.proving.packs, r.save.proving.led];
    };
    expect(place({ led: undefined })).toEqual([[3], [false]]);
    // A size it cannot read is left out with its leader.
    expect(place({ packs: [9, 2, 4], led: [true, true] })).toEqual([
      [2, 4],
      [true, false],
    ]);
  });
});

describe('a browser whose IndexedDB fails', () => {
  /** A factory whose open throws, as WebKit's private windows did before iOS 15. */
  const throwing = {
    open: () => {
      throw new Error('InvalidStateError: the database is not available');
    },
  } as unknown as IDBFactory;
  /** A factory whose open never answers (blocked). */
  const hanging = { open: () => ({}) } as unknown as IDBFactory;

  it('plays on and says why: a store that refuses to open', async () => {
    const a = arena(testLayout());
    a.place(0, 0, 0);
    const { s, each } = session(a, throwing);
    expect(await s.open(false)).toMatch(
      /^Attempt 1 · saving is unavailable \(InvalidStateError: the database is not available\)$/,
    );
    expect(await s.save()).toEqual({
      ok: false,
      text: 'Could not save: saving is unavailable (InvalidStateError: the database is not available)',
    });
    expect((await s.load()).text).toMatch(/^Cannot load: saving is unavailable/);
    // The game runs on; the autosave fails quietly into the notices.
    a.run(61, each());
    await s.settle();
    expect(s.status()).toMatch(/^#1 · saving is unavailable/);
  });

  it('plays on and says why: a store that never answers', async () => {
    vi.useFakeTimers();
    try {
      const a = arena(testLayout());
      a.place(0, 0, 0);
      const { s } = session(a, hanging);
      const opened = s.open(false);
      await vi.advanceTimersByTimeAsync(5001);
      expect(await opened).toBe('Attempt 1 · saving is unavailable (the store did not answer)');
    } finally {
      vi.useRealTimers();
    }
  });

  it('plays on without IndexedDB at all', async () => {
    const a = arena(testLayout());
    a.place(0, 0, 0);
    const { host } = session(a);
    const s = new ProvingSession(null, host);
    expect(await s.open(false)).toBe('Attempt 1 · saving is not available in this browser');
    expect(await s.save()).toEqual({
      ok: false,
      text: 'Cannot save: saving is not available in this browser',
    });
    expect(s.frame(61)).toBeNull();
  });
});

describe("the character in the attempt's slot", () => {
  const people = (id: string) => peopleById(id)!;
  /** A people's typical adventurer in its starting clothes. */
  const dressed = (id: string): PlayerCharacter => ({
    appearance: defaultAppearance(people(id)),
    equipment: startingEquipment(defaultStart(), people(id)),
  });
  const troll = dressed('troll');
  const dvarg = dressed('dvarg');
  const SAVED_AT = 1_800_000_000;
  /** A slot as stored, of attempt 1; `character` undefined leaves the key out, as an old build did. */
  const slot = (character?: unknown) => ({
    id: slotId(1),
    format: SAVE_FORMAT,
    name: 'Attempt 1 (manual)',
    profile: PROVING_PROFILE,
    savedAt: SAVED_AT,
    game: {
      version: 1,
      vitals: { v: 1, health: 150, vigor: 30 },
      attempt: { v: 1, number: 1, outcome: 'open', startedAt: SAVED_AT - 100, wins: 0 },
      ...(character === undefined ? {} : { character }),
    },
    proving: { v: 1, layout: 'wolves test', x: -8, y: 30, heading: 90 * DEG, feet: 0, packs: [3] },
  });
  /** A page opened on a store that holds `raw`, with `c` as its character. */
  const pageOn = async (raw: unknown, c: PlayerCharacter | null = defaultPlayer()) => {
    const factory = new IDBFactory();
    await new GameStore(SAVE_STORE, factory).put(raw as { id: string });
    const a = arena(testLayout());
    a.place(0, 0, 0);
    const page = session(a, factory);
    page.look.character = c;
    return { a, ...page };
  };
  const stored = async (saves: ProvingSaves) => {
    const read = await saves.slot(1);
    if (!read?.ok) throw new Error('the slot cannot be read');
    return read.save;
  };

  it('is written with every save and comes back when the page is reopened', async () => {
    const a = arena(testLayout());
    a.place(-8, 30, 90);
    const { s, saves, factory, look } = session(a);
    look.character = troll;
    await s.open(true);
    expect((await s.save()).ok).toBe(true);
    expect((await stored(saves)).game.character).toEqual(recordOf(troll));
    // The page again, as after a reload: the default adventurer until the attempt is resumed.
    const b = arena(testLayout());
    b.place(0, 0, 0);
    const again = session(b, factory);
    again.look.character = defaultPlayer();
    expect(await again.s.open(false)).toBe('Attempt 1 resumed · the vargar are quiet for 60 s');
    expect(again.look.character).toEqual(troll);
    expect(b.at().x).toBeCloseTo(-8, 3);
  });

  it('comes back at a load, over a change made since the save', async () => {
    const a = arena(testLayout());
    a.place(0, 0, 0);
    const { s, look } = session(a);
    look.character = troll;
    await s.open(true);
    expect((await s.save()).ok).toBe(true);
    look.character = dvarg;
    expect(await s.load()).toEqual({
      ok: true,
      text: 'Loaded attempt 1 · the vargar are quiet for 60 s',
    });
    expect(look.character).toEqual(troll);
  });

  it('is left as it is by a slot from before there was one, and the next save writes it', async () => {
    const { s, a, saves, look } = await pageOn(slot(), dvarg);
    expect(await s.open(false)).toBe('Attempt 1 resumed · the vargar are quiet for 60 s');
    expect(look.character).toBe(dvarg);
    expect(a.at().y).toBeCloseTo(30, 3);
    expect(a.player.health).toBe(150);
    expect('character' in (await stored(saves)).game).toBe(false);
    expect((await s.save()).ok).toBe(true);
    expect((await stored(saves)).game.character).toEqual(recordOf(dvarg));
  });

  it('reads a people under its former id, and one no longer known as the default people with a note', async () => {
    const former = { ...recordOf(dvarg), appearance: { ...dvarg.appearance, people: 'hill' } };
    const renamed = await pageOn(slot(former));
    expect(await renamed.s.open(false)).toBe('Attempt 1 resumed · the vargar are quiet for 60 s');
    expect(renamed.look.character).toEqual(dvarg);
    const gone = { ...recordOf(dvarg), appearance: { ...dvarg.appearance, people: 'gone' } };
    const lost = await pageOn(slot(gone));
    await lost.s.open(true);
    const load = await lost.s.load();
    expect(load.ok).toBe(true);
    expect(load.text).toMatch(/people is not known/);
    expect(lost.look.character?.appearance.people).toBe('human');
  });

  it('takes off the gear its people cannot wear, with a note', async () => {
    const human = dressed('human');
    const worn = Object.keys(human.equipment.items);
    const barred = people('troll').forbidden.slots.filter((k) => worn.includes(k));
    expect(barred.length).toBeGreaterThan(0);
    const { s, look } = await pageOn(slot({ ...recordOf(troll), equipment: human.equipment }));
    const text = await s.open(false);
    expect(text).toMatch(/^Attempt 1 resumed · the vargar are quiet for 60 s \(/);
    expect(text).toMatch(/is not made for its people and was left out/);
    const items = look.character!.equipment.items as Record<string, unknown>;
    expect(look.character!.appearance.people).toBe('troll');
    for (const k of barred) expect(items[k]).toBeUndefined();
    // What it can carry stays.
    expect(items.mainHand).toEqual(human.equipment.items.mainHand);
  });

  it('loads the rest of a slot whose character is broken or of another version, saying so', async () => {
    for (const [character, note] of [
      [7, /its character was unreadable/],
      [{ v: 2 }, /its character is of another version \(2\)/],
    ] as const) {
      const { s, a, look } = await pageOn(slot(character), dvarg);
      await s.open(true);
      const load = await s.load();
      expect(load.ok).toBe(true);
      expect(load.text).toMatch(note);
      expect(look.character).toBe(dvarg);
      expect(a.at().x).toBeCloseTo(-8, 3);
      expect(a.at().y).toBeCloseTo(30, 3);
      expect(a.player.health).toBe(150);
      expect(a.wolves.packs.map((p) => p.size)).toEqual([3]);
    }
  });

  it('gives way to a character the creator kept after the slot was written, which the next save writes', async () => {
    // Kept later: the resume and the load leave the page's character.
    const newer = await pageOn(slot(recordOf(troll)), dvarg);
    newer.look.keptAt = SAVED_AT + 10;
    expect(await newer.s.open(false)).toBe('Attempt 1 resumed · the vargar are quiet for 60 s');
    expect(newer.look.character).toBe(dvarg);
    expect(newer.a.at().y).toBeCloseTo(30, 3);
    expect((await newer.s.load()).ok).toBe(true);
    expect(newer.look.character).toBe(dvarg);
    expect((await stored(newer.saves)).game.character).toEqual(recordOf(troll));
    newer.clock.t = SAVED_AT + 20;
    expect((await newer.s.save()).ok).toBe(true);
    expect((await stored(newer.saves)).game.character).toEqual(recordOf(dvarg));
    // That save is the newer of the two now: a load brings its character back.
    newer.look.character = troll;
    expect((await newer.s.load()).ok).toBe(true);
    expect(newer.look.character).toEqual(dvarg);
    // Kept earlier, at the same second, or never: the slot's character replaces the page's.
    for (const keptAt of [SAVED_AT - 10, SAVED_AT, null]) {
      const older = await pageOn(slot(recordOf(troll)), dvarg);
      older.look.keptAt = keptAt;
      await older.s.open(false);
      expect(older.look.character).toEqual(troll);
      older.look.character = dvarg;
      expect((await older.s.load()).ok).toBe(true);
      expect(older.look.character).toEqual(troll);
    }
  });

  it('begins a new attempt where the page’s address names a wardrobe, as for a place or a pack', () => {
    const asks = (address: string) => asksFresh(new URLSearchParams(address));
    for (const address of ['', 'dev', 'touch=1&seed=7', 'figure=plain'])
      expect(asks(address)).toBe(false);
    for (const address of [
      'fresh',
      'at=1,2,90',
      'wolves=3',
      'people=troll',
      'frame=feminine',
      'weapon=axe',
      'dev&armor=watch',
    ])
      expect(asks(address)).toBe(true);
  });

  it('is left out of the slot of a page that reports none, and is in the slot of the fall', async () => {
    const a = arena(testLayout());
    a.place(0, -60, 0);
    a.spawn(DEN.x, DEN.y, 4);
    const { s, saves, look, each } = session(a);
    await s.open(true);
    expect((await s.save()).ok).toBe(true);
    expect('character' in (await stored(saves)).game).toBe(false);
    // The player walks up to a pack of four and does not fight back: it falls.
    look.character = troll;
    a.place(0, 24, 0);
    a.runUntil(
      60,
      () => a.player.dead,
      each(() => a.stand()),
    );
    a.run(DT * 4, each());
    await s.settle();
    const fallen = await stored(saves);
    expect(fallen.game.attempt?.outcome).toBe('failed');
    expect(fallen.game.character).toEqual(recordOf(troll));
  });
});
