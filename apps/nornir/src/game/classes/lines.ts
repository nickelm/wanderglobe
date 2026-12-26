/**
 * The lines a class trains (P-066, D-1202 to D-1204). A line is a skill that training points raise,
 * rank by rank, and that has a style or a spell at set ranks. Ids are plain English words; the names
 * are the game's.
 */
import type { WeaponTypeId } from '../rules';

/** What a line is made of: styles of a weapon in the hands, spells, or a skill of the body. */
export type LineKind = 'styles' | 'spells' | 'skill';

const line = (name: string, kind: LineKind) => ({ name, kind }) as const;

export const LINES = {
  sword: line('Svärd', 'styles'),
  axe: line('Yxa', 'styles'),
  hammer: line('Hammare', 'styles'),
  spear: line('Spjut', 'styles'),
  shield: line('Sköld', 'styles'),
  twoWeapons: line('Två vapen', 'styles'),
  hiddenStrike: line('Lönnhugg', 'styles'),
  bow: line('Båge', 'styles'),
  parry: line('Parering', 'skill'),
  stealth: line('Smygande', 'skill'),
  poison: line('Gift', 'skill'),
  strikes: line('Slag', 'spells'),
  binding: line('Bindning', 'spells'),
  bolts: line('Pilar', 'spells'),
  companion: line('Följeslagare', 'spells'),
  draining: line('Tappning', 'spells'),
  healing: line('Helande', 'spells'),
  strengthening: line('Styrkande', 'spells'),
  frid: line('Frid', 'spells'),
  beasts: line('Vargen', 'spells'),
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
  bow: 'bow',
  staff: null,
};
