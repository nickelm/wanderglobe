/**
 * The player's character on the page (P-051): one record that the creator sets, a save brings
 * along, and whatever draws the player reads. Setting it tells the listeners.
 *
 * `rememberCharacter` keeps it in the saves' store under a profile of its own, so that a new walk,
 * a reload and the proving ground start with it. It is there from the first line of the page on
 * as the default adventurer; `recallCharacter` puts the kept one in its place. A save brings its
 * own along and does not go through here: the shell's walk (which keeps it, `rememberSaved`), and
 * the proving ground's attempt (`proving/session.ts`, which does not, and asks when this one was
 * kept).
 */
import { defaultPlayer, playerOf, recordOf } from '../../game/character/player';
import type { PlayerCharacter } from '../../game/character/player';
import { defaultGameState } from '../../game/save';
import { migrateSave, SAVE_FORMAT } from '../saves';
import type { SaveStore } from '../saves';

export type { PlayerCharacter } from '../../game/character/player';

/** The profile and id of the record that keeps the player's character; no list shows it. */
export const CHARACTER_PROFILE = 'character';
export const CHARACTER_SAVE_ID = 'character-player';

let current: PlayerCharacter = defaultPlayer();
let made = false;
const listeners = new Set<(c: PlayerCharacter) => void>();

/** The character now. Take it as read-only: a change goes through `setCurrentCharacter`. */
export function currentCharacter(): PlayerCharacter {
  return current;
}

/** Whether the player has made one, or a save brought one; false for the default adventurer. */
export function characterIsMade(): boolean {
  return made;
}

export function setCurrentCharacter(c: PlayerCharacter): void {
  current = c;
  made = true;
  for (const f of [...listeners]) f(c);
}

/** Calls `f` at every change from now on; returns what ends it. */
export function onCharacterChange(f: (c: PlayerCharacter) => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

/**
 * Keeps the character for the next visit, as of `savedAt` (seconds since the Unix epoch): now,
 * where the player has just made it. Rejects if the store cannot be written.
 */
export async function rememberCharacter(
  store: SaveStore,
  c: PlayerCharacter = current,
  savedAt = Date.now() / 1000,
): Promise<void> {
  await store.put({
    id: CHARACTER_SAVE_ID,
    format: SAVE_FORMAT,
    name: c.appearance.name,
    profile: CHARACTER_PROFILE,
    savedAt,
    game: { ...defaultGameState(), character: recordOf(c) },
  });
}

/**
 * Keeps the current character, which a save written at `savedAt` brought along: it is as old as
 * that save, so that loading an old walk does not make its character the newest. Where the very
 * same character is kept already, its time stands: the creator puts a change into the walk's save
 * without writing the save's own time anew.
 */
export async function rememberSaved(store: SaveStore, savedAt: number): Promise<void> {
  const c = current;
  const read = await store.read(CHARACTER_SAVE_ID, migrateSave);
  const kept = read?.ok ? read.save.game.character : undefined;
  if (kept && JSON.stringify(recordOf(playerOf(kept))) === JSON.stringify(recordOf(c))) return;
  await rememberCharacter(store, c, savedAt);
}

/**
 * Takes up the character kept by an earlier visit, if there is one. Resolves to when it was kept
 * (seconds since the Unix epoch), or to null when none is kept or it cannot be read. Never rejects.
 */
export async function recallCharacter(store: SaveStore): Promise<number | null> {
  try {
    const read = await store.read(CHARACTER_SAVE_ID, migrateSave);
    if (!read) return null;
    if (!read.ok) {
      console.warn(`The player's character: ${read.reason}`);
      return null;
    }
    const notes = [...read.notes];
    const record = read.save.game.character;
    // A choice made while this was read stands.
    if (record && !made) setCurrentCharacter(playerOf(record, notes));
    if (notes.length) console.info(`The player's character: ${notes.join('; ')}.`);
    return record ? read.save.savedAt : null;
  } catch (e) {
    console.warn("The player's character could not be read", e);
    return null;
  }
}
