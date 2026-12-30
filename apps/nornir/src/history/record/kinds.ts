/**
 * The races of the world and the realm each comes from (P-073, P-075). Everything the simulation knows
 * of a race is its way of life. A race begins in the cradle of its own realm and spreads from there: a
 * clan that has lived long enough in another realm's country takes up its speech and belongs to it
 * (`takeRoot`), and is of its old race still. A fourth realm is a row more.
 *
 * The names of races are the same in every world. Humans are one race with a name in each realm: a clan of
 * människor that comes to belong to the Celtic realm are celts from then on.
 */
import type { PaletteId } from '../../naming/types';

/** What the names, beings and customs of a realm rest on. */
export const BASES = ['norse', 'celtic', 'english'] as const;
export type Base = (typeof BASES)[number];

/** How a race lives: farmers, diggers in the mountain, folk of the woods, of banks and hills, and of high and stony land. */
export type Way = 'field' | 'hall' | 'wood' | 'bank' | 'stone';

export const KINDS = {
  /** One race everywhere, called what the country they belong to calls them (`raceName`). */
  humans: { way: 'field' },
  dvärgar: { way: 'hall' },
  kobolds: { way: 'bank' },
  trolls: { way: 'stone' },
  frostalver: { way: 'wood' },
  firbolgs: { way: 'stone' },
  elves: { way: 'wood' },
  lurikeen: { way: 'bank' },
  highlanders: { way: 'stone' },
  avalonians: { way: 'wood' },
  inconnu: { way: 'bank' },
} as const satisfies Record<string, { way: Way }>;

export type PeopleKind = keyof typeof KINDS;
export const PEOPLES = Object.keys(KINDS) as readonly PeopleKind[];
export const wayOf = (kind: PeopleKind): Way => KINDS[kind].way;

/** The races that begin in each realm's cradle, the farmers first. */
const NATIVE: Readonly<Record<Base, readonly PeopleKind[]>> = {
  norse: ['humans', 'dvärgar', 'kobolds', 'trolls', 'frostalver'],
  celtic: ['humans', 'firbolgs', 'elves', 'lurikeen'],
  english: ['humans', 'highlanders', 'avalonians', 'inconnu'],
};
/** The races native to a realm, or to neutral lands. */
export const kindsOf = (base: Base | null): readonly PeopleKind[] =>
  base ? NATIVE[base] : ['humans'];

/** What humans are called in each realm; `humans` in neutral lands, whose own beings wait for P-055. */
export const HUMANS: Readonly<Record<Base, string>> = {
  norse: 'människor',
  celtic: 'celts',
  english: 'britons',
};
/** What a race is called among the peoples of a realm. Every race but the humans has one name. */
export const raceName = (kind: PeopleKind, base: Base | null): string =>
  kind === 'humans' && base ? HUMANS[base] : kind;

/** The sounds each realm's languages grow from. */
export const PALETTE_OF: Readonly<Record<Base, PaletteId>> = {
  norse: 'norse',
  celtic: 'celtic',
  english: 'english',
};
