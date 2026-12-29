/**
 * The three realms' bases and the kinds of beings that live in them (P-073, D-1339). Everything the
 * simulation knows of a kind is its way of life; which kinds a realm has, what its languages sound
 * like and what land suits it are rows here, so that a fourth realm is a row more.
 *
 * The names of kinds are the same in every world. The north's are P-054's. The west's are Irish and
 * Gaelic folklore's; the south's are England's, Cornwall's and France's.
 */
import type { PaletteId } from '../../naming/types';

/** What the names, beings and customs of a realm rest on. */
export const BASES = ['norse', 'celtic', 'english'] as const;
export type Base = (typeof BASES)[number];

/** How a kind lives: farmers, diggers in the mountain, folk of the woods, of banks and hills, and giants. */
export type Way = 'field' | 'hall' | 'wood' | 'bank' | 'stone';

interface Kind {
  way: Way;
  base: Base | null;
}

export const KINDS = {
  människor: { way: 'field', base: 'norse' },
  dvärgar: { way: 'hall', base: 'norse' },
  alver: { way: 'wood', base: 'norse' },
  vättar: { way: 'bank', base: 'norse' },
  trolls: { way: 'stone', base: 'norse' },
  /** People, in Irish and Gaelic. */
  daoine: { way: 'field', base: 'celtic' },
  /** Small craftspeople of Irish tales, who live under the hills and know where the gold lies. */
  leipreacháin: { way: 'hall', base: 'celtic' },
  /** The people of the mounds, who live under the hills beside the farms and have a share of the harvest. */
  'aos sí': { way: 'bank', base: 'celtic' },
  /** Giants of the Irish and Gaelic tales. */
  fathaigh: { way: 'stone', base: 'celtic' },
  landfolk: { way: 'field', base: 'english' },
  /** Cornwall's small miners, whose hammers are heard in the rock. */
  knockers: { way: 'hall', base: 'english' },
  /** The fées of France's and England's woods. */
  fays: { way: 'wood', base: 'english' },
  /** Household folk of northern England who live in mounds and holes and work the farms by night. */
  hobs: { way: 'bank', base: 'english' },
  giants: { way: 'stone', base: 'english' },
  /** Whoever lives in neutral lands; their own beings wait for P-055. */
  humans: { way: 'field', base: null },
} as const satisfies Record<string, Kind>;

export type PeopleKind = keyof typeof KINDS;
export const PEOPLES = Object.keys(KINDS) as readonly PeopleKind[];
export const wayOf = (kind: PeopleKind): Way => KINDS[kind].way;
/** The kinds of a realm, or of neutral lands, the farmers first. */
export const kindsOf = (base: Base | null): PeopleKind[] =>
  PEOPLES.filter((k) => KINDS[k].base === base);

/** The sounds each realm's languages grow from. */
export const PALETTE_OF: Readonly<Record<Base, PaletteId>> = {
  norse: 'norse',
  celtic: 'celtic',
  english: 'english',
};
