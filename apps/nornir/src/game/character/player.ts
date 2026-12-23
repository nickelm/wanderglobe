/**
 * The player's character as the game holds it (P-051): the looks and the gear, both read. The
 * save keeps the same as plain JSON (`record.ts`), whose readers for the items are here.
 */
import {
  defaultStart,
  emptyEquipment,
  fitEquipment,
  readEquipment,
  startingEquipment,
} from '../items';
import type { Equipment } from '../items';
import { defaultAppearance } from './appearance';
import type { Appearance } from './appearance';
import { DEFAULT_PEOPLE, peopleById } from './peoples';
import { writeCharacter } from './record';
import type { CharacterReadOptions, CharacterRecord } from './record';

export interface PlayerCharacter {
  readonly appearance: Appearance;
  readonly equipment: Equipment;
}

/** Reads a record's equipment by the items' own rules; what cannot be worn is noted. */
export const CHARACTER_READERS: CharacterReadOptions = {
  equipment(raw, notes) {
    if (raw === null) return null;
    const read = readEquipment(raw);
    notes.push(...read.notes);
    // Broken as a whole it counts as never given: the starting clothes stand in.
    const whole = typeof raw === 'object' && 'items' in raw && 'v' in raw;
    return whole ? read.equipment : null;
  },
};

/** The adventurer of a player who has made none: plain, in traveling clothes, with a sword. */
export function defaultPlayer(): PlayerCharacter {
  const people = peopleById(DEFAULT_PEOPLE)!;
  return {
    appearance: defaultAppearance(people),
    equipment: startingEquipment(defaultStart(), people),
  };
}

/** A saved record's character; one that never had gear gets the starting clothes. */
export function playerOf(record: CharacterRecord, notes: string[] = []): PlayerCharacter {
  const { appearance } = record;
  const people = peopleById(appearance.people);
  if (!people) return defaultPlayer();
  if (record.equipment === null)
    return { appearance, equipment: startingEquipment(defaultStart(), people) };
  const read = readEquipment(record.equipment);
  notes.push(...read.notes);
  const { equipment, removed } = fitEquipment(read.equipment, people);
  for (const i of removed) notes.push(`“${i.name}” is not made for its people and was left out`);
  return { appearance, equipment };
}

/** The record to save. */
export function recordOf(c: PlayerCharacter, notes: string[] = []): CharacterRecord {
  return writeCharacter(c.appearance, c.equipment ?? emptyEquipment(), notes);
}
