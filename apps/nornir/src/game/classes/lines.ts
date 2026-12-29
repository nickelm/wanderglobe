/**
 * The lines a class trains (P-066, D-1202 to D-1204). A line is a skill that training points raise,
 * rank by rank, and that has a style or a spell at set ranks. Ids are plain English words; the
 * names are the original's (D-1390).
 */
import type { WeaponTypeId } from '../rules';

/** What a line is made of: styles of a weapon in the hands, spells, or a skill of the body. */
export type LineKind = 'styles' | 'spells' | 'skill';

const line = (name: string, kind: LineKind) => ({ name, kind }) as const;

export const LINES = {
  sword: line('Sword', 'styles'),
  axe: line('Axe', 'styles'),
  hammer: line('Hammer', 'styles'),
  spear: line('Spear', 'styles'),
  shield: line('Shield', 'styles'),
  twoWeapons: line('Left axe', 'styles'),
  hiddenStrike: line('Critical strike', 'styles'),
  bow: line('Composite bow', 'styles'),
  parry: line('Parry', 'skill'),
  stealth: line('Stealth', 'skill'),
  poison: line('Envenom', 'skill'),
  strikes: line('Darkness', 'spells'),
  binding: line('Suppression', 'spells'),
  bolts: line('Runecarving', 'spells'),
  companion: line('Summoning', 'spells'),
  healing: line('Mending', 'spells'),
  strengthening: line('Augmentation', 'spells'),
  frid: line('Pacification', 'spells'),
  caverns: line('Subterranean', 'spells'),
  beasts: line('Beastcraft', 'spells'),
} as const;
export type LineId = keyof typeof LINES;

export const LINE_IDS = Object.keys(LINES) as LineId[];

/**
 * The line that trains a weapon, in one hand and in two alike (D-1203). A dagger goes with the
 * swords. A staff has none: whoever carries one lives by spells.
 */
export const WEAPON_LINE: Readonly<Record<WeaponTypeId, LineId | null>> = {
  dagger: 'sword',
  sword: 'sword',
  greatsword: 'sword',
  axe: 'axe',
  greataxe: 'axe',
  mace: 'hammer',
  maul: 'hammer',
  spear: 'spear',
  bow: 'bow',
  staff: null,
};
