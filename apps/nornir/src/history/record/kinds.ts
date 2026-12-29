/**
 * The races of the world and the realm each comes from (P-073, P-075). Everything the simulation knows
 * of a race is its way of life. A race begins in the cradle of its own realm and spreads from there: a
 * clan that has lived long enough in another realm's country takes up its speech and belongs to it
 * (`takeRoot`), and is of its old race still. A fourth realm is a row more.
 *
 * The names of races are the same in every world.
 */
import type { PaletteId } from '../../naming/types';

/** What the names, beings and customs of a realm rest on. */
export const BASES = ['norse', 'celtic', 'english'] as const;
export type Base = (typeof BASES)[number];

/** How a race lives: farmers, diggers in the mountain, folk of the woods, of banks and hills, of high and stony land, and of dry country. */
export type Way = 'field' | 'hall' | 'wood' | 'bank' | 'stone' | 'dry';

export const KINDS = {
  människor: { way: 'field' },
  dvärgar: { way: 'hall' },
  kobolds: { way: 'bank' },
  trolls: { way: 'stone' },
  /** Also whoever lives in neutral lands, whose own beings wait for P-055. */
  humans: { way: 'field' },
  firbolgs: { way: 'stone' },
  elves: { way: 'wood' },
  lurikeen: { way: 'bank' },
  // The south's names are ours, for the roles of Britons, Highlanders, Avalonians and Saracens.
  landfolk: { way: 'field' },
  fellfolk: { way: 'stone' },
  wealdings: { way: 'wood' },
  sandfarers: { way: 'dry' },
} as const satisfies Record<string, { way: Way }>;

export type PeopleKind = keyof typeof KINDS;
export const PEOPLES = Object.keys(KINDS) as readonly PeopleKind[];
export const wayOf = (kind: PeopleKind): Way => KINDS[kind].way;

/** The races that begin in each realm's cradle, the farmers first. */
const NATIVE: Readonly<Record<Base, readonly PeopleKind[]>> = {
  norse: ['människor', 'dvärgar', 'kobolds', 'trolls'],
  celtic: ['humans', 'firbolgs', 'elves', 'lurikeen'],
  english: ['landfolk', 'fellfolk', 'wealdings', 'sandfarers'],
};
/** The races native to a realm, or to neutral lands. */
export const kindsOf = (base: Base | null): readonly PeopleKind[] =>
  base ? NATIVE[base] : ['humans'];

/** The sounds each realm's languages grow from. */
export const PALETTE_OF: Readonly<Record<Base, PaletteId>> = {
  norse: 'norse',
  celtic: 'celtic',
  english: 'english',
};
