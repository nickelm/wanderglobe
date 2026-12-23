/**
 * The character in a save (P-051): the `character` sub-record of the game's field
 * (`save/gameState.ts`), how the player's character looks and what it wears and carries.
 *
 * Equipment is plain JSON here, read by the items' own reader through a hook, so this file knows
 * nothing of items. Without a hook it is kept as stored, for the host to read later. Reading and
 * writing never throw: what cannot be read stands at its default, with a note in words.
 */
import {
  APPEARANCE_VERSION,
  clampAppearance,
  defaultAppearance,
  defaultPeople,
  upgradeAppearance,
  validateAppearance,
} from './appearance';
import type { Appearance } from './appearance';
import { peopleById } from './peoples';
import type { People } from './peoples';

export const CHARACTER_VERSION = 1;

export interface CharacterRecord {
  v: 1;
  appearance: Appearance;
  /** The items' own JSON; null for none. */
  equipment: unknown;
}

export interface CharacterReadOptions {
  /** The people of an id; the shipped ones by default. */
  people?: (id: string) => People | null;
  /**
   * Reads the stored equipment (null for none) and returns what the record is to hold, adding
   * notes for what it leaves out; undefined when it is unreadable.
   */
  equipment?: (raw: unknown, notes: string[]) => unknown;
}

/** The character of a save that has none: the default adventurer, with no equipment. */
export function defaultCharacter(): CharacterRecord {
  return { v: CHARACTER_VERSION, appearance: defaultAppearance(), equipment: null };
}

const isObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

/** A plain JSON copy; null with a note if there is none. */
function plain(x: unknown, notes: string[]): unknown {
  if (x === undefined || x === null) return null;
  try {
    const text = JSON.stringify(x) as string | undefined;
    if (text !== undefined) return JSON.parse(text) as unknown;
  } catch {
    // A cycle, a bigint or a throwing getter: noted below.
  }
  notes.push("its character's equipment was unreadable and was left out");
  return null;
}

/**
 * Reads a stored character: null without a note when there is none, null with one when it is of
 * another version or broken. Never throws.
 */
export function readCharacter(
  raw: unknown,
  notes: string[],
  opts: CharacterReadOptions = {},
): CharacterRecord | null {
  if (raw === undefined) return null;
  try {
    if (!isObject(raw) || typeof raw.v !== 'number' || !Number.isFinite(raw.v)) {
      notes.push('its character was unreadable; the default one stands in');
      return null;
    }
    if (raw.v !== CHARACTER_VERSION) {
      notes.push(`its character is of another version (${raw.v}); the default one stands in`);
      return null;
    }
    return {
      v: CHARACTER_VERSION,
      appearance: readAppearance(raw.appearance, notes, opts.people ?? peopleById),
      equipment: readEquipment(raw.equipment, notes, opts.equipment),
    };
  } catch {
    notes.push('its character was unreadable; the default one stands in');
    return null;
  }
}

/** The looks held to their people's rules, with a note for whatever that changed. */
function readAppearance(
  stored: unknown,
  notes: string[],
  peopleOf: (id: string) => People | null,
): Appearance {
  const raw = upgradeAppearance(stored);
  if (!isObject(raw) || typeof raw.version !== 'number') {
    notes.push("its character's looks were unreadable; the default ones stand in");
    return defaultAppearance();
  }
  if (raw.version !== APPEARANCE_VERSION) {
    notes.push(
      `its character's looks are of another version (${raw.version}); the default ones stand in`,
    );
    return defaultAppearance();
  }
  let people: People | null = null;
  try {
    if (typeof raw.people === 'string') people = peopleOf(raw.people);
  } catch {
    // A people that cannot be looked up is one not known.
  }
  if (!people) {
    const instead = defaultPeople();
    notes.push(`its character's people is not known; it is one of the ${instead.plural} now`);
    return clampAppearance(raw, instead);
  }
  const bad = validateAppearance(raw, people);
  if (bad.length > 0)
    notes.push(`its character's looks were brought within its people's (${bad.join(', ')})`);
  return clampAppearance(raw, people);
}

function readEquipment(
  raw: unknown,
  notes: string[],
  hook: CharacterReadOptions['equipment'],
): unknown {
  const stored = plain(raw, notes);
  if (!hook) return stored;
  try {
    const read = hook(stored, notes);
    if (read !== undefined) return plain(read, notes);
  } catch {
    // Noted below.
  }
  notes.push("its character's equipment was unreadable and was left out");
  return null;
}

/**
 * The record to save, sharing nothing with what it was made from. Never throws; looks outside
 * their people's rules are held to them as on reading, and equipment that is not plain JSON is
 * left out, each with a note in `notes`.
 */
export function writeCharacter(
  appearance: Appearance,
  equipment: unknown = null,
  notes: string[] = [],
  peopleOf: (id: string) => People | null = peopleById,
): CharacterRecord {
  return {
    v: CHARACTER_VERSION,
    appearance: readAppearance(appearance, notes, peopleOf),
    equipment: plain(equipment, notes),
  };
}
